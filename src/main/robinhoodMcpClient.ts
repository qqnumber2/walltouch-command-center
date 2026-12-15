import { z } from "zod";
import { robinhoodHoldingSchema, robinhoodPortfolioSummarySchema, type RobinhoodHolding, type RobinhoodPortfolioSummary } from "../shared/robinhood";

export const robinhoodAllowedTools = Object.freeze(["get_accounts", "get_portfolio", "get_equity_positions", "get_equity_quotes", "get_equity_historicals"] as const);
export type RobinhoodAllowedTool = (typeof robinhoodAllowedTools)[number];

export class RobinhoodMcpError extends Error {
  constructor(readonly reason: "tool-not-allowed" | "invalid-response" | "provider-unavailable") {
    super(reason);
    this.name = "RobinhoodMcpError";
  }
}

export interface RobinhoodToolCaller {
  callTool(request: { readonly name: string; readonly arguments: Readonly<Record<string, string | string[]>> }): Promise<unknown>;
  listTools?(): Promise<unknown>;
}

export interface RobinhoodPortfolioResult {
  readonly accountLabel: string | null;
  readonly portfolio: RobinhoodPortfolioSummary;
}

export class RobinhoodMcpClient {
  constructor(
    private readonly client: RobinhoodToolCaller,
    private readonly now: () => Date = () => new Date()
  ) {}

  async call(name: RobinhoodAllowedTool, args: Readonly<Record<string, string | string[]>> = {}): Promise<unknown> {
    if (!robinhoodAllowedTools.includes(name)) throw new RobinhoodMcpError("tool-not-allowed");
    try {
      return await this.client.callTool({ name, arguments: structuredClone(args) });
    } catch (error) {
      if (error instanceof RobinhoodMcpError) throw error;
      throw new RobinhoodMcpError("provider-unavailable");
    }
  }

  async loadPortfolio(): Promise<RobinhoodPortfolioResult> {
    const accounts = await this.call("get_accounts");
    const accountNumber = selectedAccountNumber(accounts);
    const portfolio = await this.call("get_portfolio", { account_number: accountNumber });
    const result = parseRobinhoodPortfolio(accounts, portfolio, this.now);
    if (!this.client.listTools) return result;
    let holdings: RobinhoodHolding[] = [];
    let holdingsState: NonNullable<RobinhoodPortfolioSummary["holdingsState"]> = "unsupported";
    try {
      const discovery = await this.client.listTools();
      const available = isRecord(discovery) && Array.isArray(discovery.tools) ? discovery.tools.filter(isRecord) : [];
      const positionsTool = available.find(tool => tool.name === "get_equity_positions");
      const input = positionsTool && isRecord(positionsTool.inputSchema) ? positionsTool.inputSchema : null;
      const positionProperties = input && isRecord(input.properties) ? input.properties : null;
      const required = input && Array.isArray(input.required) ? input.required : [];
      // Only a documented, discovered read tool with understood arguments may run.
      if (positionsTool && positionProperties && isRecord(positionProperties.account_number) && positionProperties.account_number.type === "string" && required.every(key => key === "account_number")) {
        const raw = unwrapData(unwrapToolResult(await this.call("get_equity_positions", { account_number: accountNumber })));
        const entries = Array.isArray(raw) ? raw : valueForKeys(raw, ["positions", "equity_positions", "results"]);
        if (!Array.isArray(entries)) throw new RobinhoodMcpError("invalid-response");
        const holdingPositions = entries.slice(0, 500).flatMap(position => {
          const holding = parseHolding(position);
          return holding ? [{ position, holding }] : [];
        });
        holdings = holdingPositions.map(item => item.holding);
        holdingsState = holdings.length !== entries.length || Boolean(valueForKeys(raw, ["next_cursor", "next", "next_page_token"])) ? "partial" : "available";
        const quotesTool = available.find(tool => tool.name === "get_equity_quotes");
        const quoteSchema = quotesTool && isRecord(quotesTool.inputSchema) ? quotesTool.inputSchema : null;
        const properties = quoteSchema && isRecord(quoteSchema.properties) ? quoteSchema.properties : null;
        const quoteRequired = quoteSchema && Array.isArray(quoteSchema.required) ? quoteSchema.required : [];
        if (properties && isRecord(properties.symbols) && (properties.symbols.type === "array" || (Array.isArray(properties.symbols.type) && properties.symbols.type.includes("array"))) && quoteRequired.every(key => key === "symbols")) {
          for (let index = 0; index < holdings.length; index += 20) {
            const symbols = holdings.slice(index, index + 20).map(item => item.symbol);
            try {
              const rawQuotes = unwrapData(unwrapToolResult(await this.call("get_equity_quotes", { symbols })));
              const quoteEntries = Array.isArray(rawQuotes) ? rawQuotes : valueForKeys(rawQuotes, ["quotes", "results"]);
              const quotes = Array.isArray(quoteEntries) ? quoteEntries.map(item => isRecord(item) && isRecord(item.quote) ? item.quote : item) : null;
              if (Array.isArray(quotes)) holdings = holdings.map((holding, holdingIndex) => {
                const quote = quotes.find(item => isRecord(item) && optionalString(item, ["symbol", "ticker"]) === holding.symbol);
                if (!isRecord(quote)) return holding;
                const price = optionalNumber(quote, ["last_trade_price", "price", "mark_price"]);
                if (price === null || price <= 0) return holding;
                const value = price * holding.quantity;
                if (!Number.isFinite(value)) return holding;
                const position = holdingPositions[holdingIndex]?.position;
                const averageCost = isRecord(position) ? optionalNumber(position, ["average_buy_price", "average_cost", "average_price"]) : null;
                const previousClose = optionalNumber(quote, ["adjusted_previous_close", "previous_close"]);
                return {
                  // Quote-derived fields must share this price, not an older position valuation.
                  ...holding, price, value,
                  dayChange: previousClose !== null && previousClose > 0 ? finiteReturn((price - previousClose) * holding.quantity) : null,
                  dayChangePercent: previousClose !== null && previousClose > 0 ? finiteReturn((price / previousClose - 1) * 100) : null,
                  totalChange: averageCost !== null && averageCost >= 0 ? finiteReturn((price - averageCost) * holding.quantity) : null,
                  totalChangePercent: averageCost !== null && averageCost > 0 ? finiteReturn((price / averageCost - 1) * 100) : null
                };
              });
            } catch { /* Position data remains useful when quotes are unavailable. */ }
          }
        }
      }
      holdings = await this.loadPriceHistory(holdings, available);
    } catch { holdingsState = "unavailable"; }
    return { ...result, portfolio: robinhoodPortfolioSummarySchema.parse({ ...result.portfolio, holdings, holdingsState }) };
  }

  private async loadPriceHistory(holdings: RobinhoodHolding[], tools: Record<string, unknown>[]): Promise<RobinhoodHolding[]> {
    const tool = tools.find(item => item.name === "get_equity_historicals");
    if (!supportsPriceHistory(tool)) return holdings.map(holding => ({ ...holding, priceHistoryState: "unsupported" }));
    // A single daily-price request bounds provider work independently of account size.
    const symbols = [...new Set([...holdings]
      .sort((left, right) => {
        const leftValue = left.value !== null && Number.isFinite(left.value) ? Math.abs(left.value) : -Infinity;
        const rightValue = right.value !== null && Number.isFinite(right.value) ? Math.abs(right.value) : -Infinity;
        return rightValue - leftValue;
      })
      .map(holding => holding.symbol))].slice(0, 10);
    if (!symbols.length) return holdings;
    try {
      const end = this.now();
      const start = new Date(end);
      start.setUTCFullYear(start.getUTCFullYear() - 1);
      start.setUTCHours(0, 0, 0, 0);
      const raw = unwrapData(unwrapToolResult(await this.call("get_equity_historicals", {
        symbols, start_time: start.toISOString(), end_time: end.toISOString(),
        interval: "day", bounds: "regular", adjustment_type: "split"
      })));
      const results = valueForKeys(raw, ["results"]);
      if (!Array.isArray(results)) throw new RobinhoodMcpError("invalid-response");
      return holdings.map(holding => {
        if (!symbols.includes(holding.symbol)) return holding;
        const result = results.find(item => isRecord(item) && item.symbol === holding.symbol);
        return { ...holding, ...parsePriceHistory(isRecord(result) ? result.bars : undefined, start.getTime(), end.getTime()) };
      });
    } catch {
      return holdings.map(holding => symbols.includes(holding.symbol)
        ? { ...holding, priceHistory: [], priceHistoryState: "unavailable" } : holding);
    }
  }
}

function supportsPriceHistory(tool: Record<string, unknown> | undefined): boolean {
  if (!tool || !isRecord(tool.annotations) || tool.annotations.readOnlyHint !== true || !isRecord(tool.inputSchema)) return false;
  const { properties, required } = tool.inputSchema;
  if (!isRecord(properties) || !Array.isArray(required)) return false;
  const strings = ["start_time", "end_time", "interval", "bounds", "adjustment_type"];
  const symbols = properties.symbols;
  return isRecord(symbols) && (symbols.type === "array" || (Array.isArray(symbols.type) && symbols.type.includes("array")))
    && isRecord(symbols.items) && symbols.items.type === "string"
    && strings.every(key => isRecord(properties[key]) && properties[key].type === "string")
    && required.includes("symbols") && required.includes("start_time")
    && required.every(key => key === "symbols" || strings.includes(key as string));
}

function parsePriceHistory(raw: unknown, start: number, end: number): Pick<RobinhoodHolding, "priceHistory" | "priceHistoryState"> {
  if (!Array.isArray(raw)) return { priceHistory: [], priceHistoryState: "unavailable" };
  const points = new Map<number, number>();
  let partial = false;
  for (const bar of raw) {
    const at = isRecord(bar) ? validTimestamp(optionalString(bar, ["begins_at"])) : null;
    const time = at ? Date.parse(at) : NaN;
    const value = isRecord(bar) ? optionalNumber(bar, ["close_price"]) : null;
    if (!isRecord(bar) || bar.interpolated === true || !Number.isFinite(time) || time < start || time > end || value === null || value <= 0) {
      partial = true;
      continue;
    }
    if (points.has(time)) partial = true;
    points.set(time, value);
  }
  const sorted = [...points].sort(([left], [right]) => left - right);
  const priceHistory = sorted.slice(-400).map(([time, value]) => ({ at: new Date(time).toISOString(), value }));
  return { priceHistory, priceHistoryState: priceHistory.length < 2 ? "unavailable" : partial || sorted.length > 400 ? "partial" : "available" };
}

function finiteReturn(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

function parseHolding(value: unknown): RobinhoodHolding | null {
  if (!isRecord(value)) return null;
  const instrument = isRecord(value.instrument) ? value.instrument : value;
  const symbol = optionalString(value, ["symbol", "ticker"]) ?? optionalString(instrument, ["symbol", "ticker"]);
  const quantity = optionalNumber(value, ["quantity", "shares"]);
  if (!symbol || quantity === null) return null;
  const parsed = robinhoodHoldingSchema.safeParse({
    symbol, quantity,
    name: optionalString(value, ["name", "display_name"]) ?? optionalString(instrument, ["name", "simple_name"]),
    price: optionalNumber(value, ["current_price", "price", "last_trade_price", "mark_price"]),
    value: optionalNumber(value, ["market_value", "equity", "value"]),
    dayChange: optionalNumber(value, ["day_change", "daily_change"]),
    dayChangePercent: optionalNumber(value, ["day_change_percent", "daily_change_percent"]),
    totalChange: optionalNumber(value, ["total_return", "total_gain", "unrealized_gain_loss"]),
    totalChangePercent: optionalNumber(value, ["total_return_percent", "total_gain_percent", "unrealized_gain_loss_percent"])
  });
  return parsed.success ? parsed.data : null;
}

export function parseRobinhoodPortfolio(
  rawAccounts: unknown,
  rawPortfolio: unknown,
  now: () => Date = () => new Date()
): RobinhoodPortfolioResult {
  try {
    const accountsRoot = unwrapData(unwrapToolResult(rawAccounts));
    const portfolioRoot = unwrapData(unwrapToolResult(rawPortfolio));
    const account = selectedAccountRecord(accountsRoot);
    const portfolio = firstRecord(valueForKeys(portfolioRoot, ["portfolio", "portfolios"])) ?? firstRecord(portfolioRoot);
    if (!account || !portfolio) throw new RobinhoodMcpError("invalid-response");

    const totalValue = requiredNumber(portfolio, ["total_value", "totalValue", "total_equity", "equity", "market_value"]);
    const buyingPowerNode = valueForKeys(portfolio, ["buying_power", "buyingPower"]);
    const buyingPower = isRecord(buyingPowerNode)
      ? requiredNumber(buyingPowerNode, ["buying_power", "buyingPower", "unleveraged_buying_power"])
      : requiredNumber(portfolio, ["buying_power", "buyingPower"]);
    const currency = (
      optionalString(portfolio, ["currency", "currency_code", "currencyCode"])
      ?? (isRecord(buyingPowerNode) ? optionalString(buyingPowerNode, ["display_currency", "currency"]) : null)
      ?? optionalString(account, ["buying_power_currency", "currency"])
    )?.toUpperCase();
    if (!currency) throw new RobinhoodMcpError("invalid-response");
    const explicitAssetClasses = valueForKeys(portfolio, [
      "asset_class_values", "assetClassValues", "asset_classes", "assetClasses"
    ]);
    const assetClassValues = explicitAssetClasses === undefined
      ? parseTopLevelAssetClassValues(portfolio)
      : parseAssetClassValues(explicitAssetClasses);
    const change = optionalNumber(portfolio, ["day_change", "daily_change", "dayChange", "dailyChange"]);
    const changePercent = optionalNumber(portfolio, [
      "day_change_percent", "daily_change_percent", "dayChangePercent", "dailyChangePercent"
    ]);
    const providerTimestamp = optionalString(portfolio, ["updated_at", "updatedAt", "as_of", "asOf", "timestamp"]);
    const accountNumber = optionalString(account, ["account_number", "accountNumber", "account_id", "accountId"]);
    const summary = robinhoodPortfolioSummarySchema.parse({
      totalValue,
      buyingPower,
      assetClassValues,
      change,
      changePercent,
      currency,
      asOf: validTimestamp(providerTimestamp) ?? now().toISOString()
    });
    return Object.freeze({ accountLabel: maskAccount(accountNumber), portfolio: summary });
  } catch (error) {
    if (error instanceof RobinhoodMcpError) throw error;
    throw new RobinhoodMcpError("invalid-response");
  }
}

function unwrapToolResult(value: unknown): unknown {
  if (!isRecord(value)) return value;
  if (isRecord(value.structuredContent)) return value.structuredContent;
  if (Array.isArray(value.content)) {
    for (const item of value.content) {
      if (!isRecord(item)) continue;
      if (isRecord(item.json)) return item.json;
      if (item.type !== "text" || typeof item.text !== "string" || item.text.length > 1_000_000) continue;
      try {
        return JSON.parse(item.text);
      } catch {
        // Ignore non-JSON explanatory content and keep looking.
      }
    }
  }
  return value;
}

function unwrapData(value: unknown): unknown {
  return isRecord(value) && (isRecord(value.data) || Array.isArray(value.data)) ? value.data : value;
}

function selectedAccountNumber(rawAccounts: unknown): string {
  const root = unwrapData(unwrapToolResult(rawAccounts));
  const selected = selectedAccountRecord(root);
  const accountNumber = selected && optionalString(selected, ["account_number", "accountNumber", "account_id", "accountId"]);
  if (!accountNumber) throw new RobinhoodMcpError("invalid-response");
  return accountNumber;
}

function selectedAccountRecord(root: unknown): Record<string, unknown> | null {
  const records = Array.isArray(valueForKeys(root, ["accounts", "account"]))
    ? (valueForKeys(root, ["accounts", "account"]) as unknown[]).filter(isRecord)
    : [firstRecord(root)].filter((item): item is Record<string, unknown> => item !== null);
  // This is a read-only household summary, not an agentic trading session.
  return records.find((account) => account.is_default === true)
    ?? records[0]
    ?? null;
}

function valueForKeys(record: unknown, keys: readonly string[]): unknown {
  if (!isRecord(record)) return undefined;
  for (const key of keys) if (key in record) return record[key];
  return undefined;
}

function firstRecord(value: unknown): Record<string, unknown> | null {
  if (isRecord(value)) return value;
  if (Array.isArray(value)) return value.find(isRecord) ?? null;
  return null;
}

function requiredNumber(record: Record<string, unknown>, keys: readonly string[]): number {
  const value = optionalNumber(record, keys);
  if (value === null) throw new RobinhoodMcpError("invalid-response");
  return value;
}

function optionalNumber(record: Record<string, unknown>, keys: readonly string[]): number | null {
  const value = valueForKeys(record, keys);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function optionalString(record: Record<string, unknown>, keys: readonly string[]): string | null {
  const value = valueForKeys(record, keys);
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function parseAssetClassValues(value: unknown): Array<{ assetClass: string; value: number }> {
  const result: Array<{ assetClass: string; value: number }> = [];
  if (isRecord(value)) {
    for (const [assetClass, rawValue] of Object.entries(value)) {
      const amount = numeric(rawValue);
      if (amount !== null) result.push({ assetClass, value: amount });
    }
  } else if (Array.isArray(value)) {
    for (const item of value) {
      if (!isRecord(item)) continue;
      const assetClass = optionalString(item, ["asset_class", "assetClass", "name", "type"]);
      const amount = optionalNumber(item, ["value", "market_value", "marketValue", "equity"]);
      if (assetClass && amount !== null) result.push({ assetClass, value: amount });
    }
  }
  if (result.length === 0) throw new RobinhoodMcpError("invalid-response");
  return result.sort((left, right) => left.assetClass.localeCompare(right.assetClass));
}

function parseTopLevelAssetClassValues(portfolio: Record<string, unknown>): Array<{ assetClass: string; value: number }> {
  const result: Array<{ assetClass: string; value: number }> = [];
  for (const [key, rawValue] of Object.entries(portfolio)) {
    if (key === "cash") {
      const amount = numeric(rawValue);
      if (amount !== null) result.push({ assetClass: "Cash", value: amount });
      continue;
    }
    if (!key.endsWith("_value") || key === "total_value") continue;
    const amount = numeric(rawValue);
    if (amount === null) continue;
    const label = key.slice(0, -"_value".length)
      .split("_")
      .filter(Boolean)
      .map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`)
      .join(" ");
    if (label) result.push({ assetClass: label, value: amount });
  }
  if (result.length === 0) throw new RobinhoodMcpError("invalid-response");
  return result.sort((left, right) => left.assetClass.localeCompare(right.assetClass));
}

function numeric(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function validTimestamp(value: string | null): string | null {
  return value && z.string().datetime({ offset: true }).safeParse(value).success ? value : null;
}

function maskAccount(value: string | null): string | null {
  if (!value) return null;
  const compact = value.replace(/\s+/g, "");
  return compact.length >= 4 ? `•••• ${compact.slice(-4)}` : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
