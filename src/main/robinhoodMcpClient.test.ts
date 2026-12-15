import { RobinhoodMcpClient, RobinhoodMcpError, parseRobinhoodPortfolio } from "./robinhoodMcpClient";

const accountsResponse = {
  structuredContent: {
    data: {
      accounts: [
        { account_number: "RH-00000000", is_default: true, agentic_allowed: false },
        { account_number: "RH-12345678", nickname: "Agentic", agentic_allowed: true }
      ]
    }
  }
};

const portfolioResponse = {
  structuredContent: {
    data: {
      total_value: "12500.00",
      equity_value: "10000.00",
      options_value: "2500.00",
      cash: "0.00",
      buying_power: { buying_power: "1250.50", display_currency: "USD" },
      currency: "USD",
      updated_at: "2026-09-03T16:00:00.000Z"
    }
  }
};

describe("RobinhoodMcpClient", () => {
  const historyDiscovery = { tools: [
    { name: "get_equity_positions", inputSchema: { properties: { account_number: { type: "string" } }, required: ["account_number"] } },
    { name: "get_equity_historicals", annotations: { readOnlyHint: true }, inputSchema: { properties: {
      symbols: { type: ["null", "array"], items: { type: "string" } },
      start_time: { type: "string" }, end_time: { type: "string" }, interval: { type: "string" }, bounds: { type: "string" }, adjustment_type: { type: "string" }
    }, required: ["symbols", "start_time"] } }
  ] };
  it("loads one year of real daily prices in one batch for the ten largest valued holdings, cleaning and bounding samples", async () => {
    const historyCalls: unknown[] = [];
    const now = new Date("2026-09-11T12:00:00.000Z");
    const client = new RobinhoodMcpClient({
      listTools: async () => historyDiscovery,
      callTool: async ({ name, arguments: args }) => {
        if (name === "get_accounts") return accountsResponse;
        if (name === "get_portfolio") return portfolioResponse;
        if (name === "get_equity_positions") return { data: { positions: Array.from({ length: 12 }, (_, i) => ({ symbol: `S${i}`, quantity: "1", market_value: String(i + 1) })) } };
        historyCalls.push(args);
        const bars = Array.from({ length: 405 }, (_, i) => ({ begins_at: new Date(now.getTime() - (i + 1) * 60_000).toISOString(), close_price: String(i + 1) }));
        return { data: { results: [
          { symbol: "S11", bars: [
            { begins_at: "2026-09-10T12:00:00Z", close_price: "22" },
            { begins_at: "2026-09-09T12:00:00Z", close_price: "20" },
            { begins_at: "2026-09-09T12:00:00.000Z", close_price: "21" },
            { begins_at: "2026-09-08T12:00:00Z", close_price: "19", interpolated: true },
            { begins_at: "invalid", close_price: "19" },
            { begins_at: "2026-09-07T12:00:00Z", close_price: "0" },
            { begins_at: "2027-01-01T12:00:00Z", close_price: "30" }
          ] }, { symbol: "S10", bars },
          { symbol: "S9", bars: [{ begins_at: "2026-09-09T12:00:00Z", close_price: "4" }, { begins_at: "2026-09-10T12:00:00Z", close_price: "5" }] }
        ] } };
      }
    }, () => now);
    const result = (await client.loadPortfolio()).portfolio;
    expect(historyCalls).toEqual([{ symbols: ["S11", "S10", "S9", "S8", "S7", "S6", "S5", "S4", "S3", "S2"], start_time: "2025-09-11T00:00:00.000Z", end_time: now.toISOString(), interval: "day", bounds: "regular", adjustment_type: "split" }]);
    expect(result.holdingsState).toBe("available");
    expect(result.holdings?.find(item => item.symbol === "S11")).toMatchObject({ priceHistoryState: "partial", priceHistory: [{ at: "2026-09-09T12:00:00.000Z", value: 21 }, { at: "2026-09-10T12:00:00.000Z", value: 22 }] });
    const bounded = result.holdings?.find(item => item.symbol === "S10");
    expect(bounded?.priceHistoryState).toBe("partial");
    expect(bounded?.priceHistory).toHaveLength(400);
    expect(bounded?.priceHistory?.[0]?.at).toBe(new Date(now.getTime() - 400 * 60_000).toISOString());
    expect(result.holdings?.find(item => item.symbol === "S9")?.priceHistoryState).toBe("available");
    expect(result.holdings?.find(item => item.symbol === "S8")?.priceHistoryState).toBe("unavailable");
    expect(result.holdings?.[0]).not.toHaveProperty("priceHistory");
  });
  it.each([
    { label: "loads a known symbol when its market value is unavailable", positions: [{ symbol: "UNVALUED", quantity: "1", current_price: "25" }], symbols: ["UNVALUED"] },
    { label: "prioritizes finite values before filling the remaining history slot", positions: [
      { symbol: "UNVALUED", quantity: "1" },
      ...Array.from({ length: 9 }, (_, i) => ({ symbol: `V${i}`, quantity: "1", market_value: String(i === 8 ? -100 : i) })),
      { symbol: "OTHER", quantity: "1" }
    ], symbols: ["V8", "V7", "V6", "V5", "V4", "V3", "V2", "V1", "V0", "UNVALUED"] }
  ])("$label", async ({ positions, symbols }) => {
    const historyCalls: unknown[] = [];
    const client = new RobinhoodMcpClient({
      listTools: async () => historyDiscovery,
      callTool: async ({ name, arguments: args }) => {
        if (name === "get_accounts") return accountsResponse;
        if (name === "get_portfolio") return portfolioResponse;
        if (name === "get_equity_positions") return { data: { positions } };
        historyCalls.push(args.symbols);
        return { data: { results: [{ symbol: "UNVALUED", bars: [
          { begins_at: "2026-09-09T12:00:00Z", close_price: "24" },
          { begins_at: "2026-09-10T12:00:00Z", close_price: "25" }
        ] }] } };
      }
    }, () => new Date("2026-09-11T12:00:00Z"));
    const result = (await client.loadPortfolio()).portfolio;
    expect(historyCalls).toEqual([symbols]);
    expect(result.holdings?.find(item => item.symbol === "UNVALUED")).toMatchObject({
      value: null, priceHistoryState: "available", priceHistory: [
        { at: "2026-09-09T12:00:00.000Z", value: 24 },
        { at: "2026-09-10T12:00:00.000Z", value: 25 }
      ]
    });
    if (positions.some(item => item.symbol === "OTHER")) {
      expect(result.holdings?.find(item => item.symbol === "OTHER")).not.toHaveProperty("priceHistory");
    }
  });
  it("preserves holdings and the current summary when optional price history fails", async () => {
    const client = new RobinhoodMcpClient({
      listTools: async () => historyDiscovery,
      callTool: async ({ name }) => {
        if (name === "get_accounts") return accountsResponse;
        if (name === "get_portfolio") return portfolioResponse;
        if (name === "get_equity_positions") return { data: { positions: [{ symbol: "ABC", quantity: "2", market_value: "100" }] } };
        throw new Error("history unavailable");
      }
    });
    expect((await client.loadPortfolio()).portfolio).toMatchObject({ totalValue: 12500, holdingsState: "available", holdings: [{ symbol: "ABC", value: 100, priceHistory: [], priceHistoryState: "unavailable" }] });
  });
  it.each([false, true])("does not call a history tool with unverified read-only status or unknown required arguments (%s)", async unknownRequired => {
    const historyTool = historyDiscovery.tools[1]!;
    const callTool = vi.fn(async ({ name }: { name: string }) => {
      if (name === "get_accounts") return accountsResponse;
      if (name === "get_portfolio") return portfolioResponse;
      return { data: { positions: [{ symbol: "ABC", quantity: "2", market_value: "100" }] } };
    });
    const client = new RobinhoodMcpClient({ callTool, listTools: async () => ({ tools: [historyDiscovery.tools[0], {
      ...historyTool, annotations: { readOnlyHint: unknownRequired },
      inputSchema: { ...historyTool.inputSchema, required: unknownRequired ? ["symbols", "start_time", "account_number"] : ["symbols", "start_time"] }
    }] }) });
    expect((await client.loadPortfolio()).portfolio.holdings?.[0]?.priceHistoryState).toBe("unsupported");
    expect(callTool.mock.calls.map(([request]) => request.name)).toEqual(["get_accounts", "get_portfolio", "get_equity_positions"]);
  });
  it("accepts the live nullable-array schema and nested quotes, deriving returns from supplied prices and cost", async () => {
    const client = new RobinhoodMcpClient({
      listTools: async () => ({ tools: [{ name: "get_equity_positions", inputSchema: { type: "object", properties: { account_number: { type: "string" } }, required: ["account_number"] } }, { name: "get_equity_quotes", inputSchema: { type: "object", properties: { symbols: { type: ["null", "array"], items: { type: "string" } } }, required: ["symbols"] } }] }),
      callTool: async ({ name }) => {
        if (name === "get_accounts") return accountsResponse;
        if (name === "get_portfolio") return portfolioResponse;
        if (name === "get_equity_positions") return { data: { positions: [{ symbol: "ABC", quantity: "2.5", average_buy_price: "80" }] } };
        return { data: { results: [{ quote: { symbol: "ABC", last_trade_price: "100", adjusted_previous_close: "96", previous_close: "96" }, close: { symbol: "ABC", price: "96" } }] } };
      }
    });
    const [holding] = (await client.loadPortfolio()).portfolio.holdings!;
    expect(holding).toMatchObject({ symbol: "ABC", quantity: 2.5, price: 100, value: 250, dayChange: 10, totalChange: 50, totalChangePercent: 25 });
    expect(holding?.dayChangePercent).toBeCloseTo(4.1666667);
  });
  it.each([
    { quote: { last_trade_price: "120", previous_close: "100" }, want: { price: 120, value: 240, dayChange: 40, dayChangePercent: 20, totalChange: 80, totalChangePercent: 50 } },
    { quote: { last_trade_price: "120" }, want: { price: 120, value: 240, dayChange: null, dayChangePercent: null, totalChange: 80, totalChangePercent: 50 } },
    { quote: { last_trade_price: "0" }, want: { price: 100, value: 200, dayChange: 4, dayChangePercent: 2, totalChange: 40, totalChangePercent: 25 } },
    { quote: { last_trade_price: "-1" }, want: { price: 100, value: 200, dayChange: 4, dayChangePercent: 2, totalChange: 40, totalChangePercent: 25 } }
  ])("keeps holding values coherent with a valid quote and ignores nonpositive quotes $quote", async ({ quote, want }) => {
    const client = new RobinhoodMcpClient({
      listTools: async () => ({ tools: [{ name: "get_equity_positions", inputSchema: { properties: { account_number: { type: "string" } } } }, { name: "get_equity_quotes", inputSchema: { properties: { symbols: { type: "array" } } } }] }),
      callTool: async ({ name }) => {
        if (name === "get_accounts") return accountsResponse;
        if (name === "get_portfolio") return portfolioResponse;
        if (name === "get_equity_positions") return { data: { positions: [{ symbol: "ABC", quantity: "2", average_buy_price: "80", current_price: "100", market_value: "200", day_change: "4", day_change_percent: "2", total_return: "40", total_return_percent: "25" }] } };
        return { data: [{ symbol: "ABC", ...quote }] };
      }
    });
    const { portfolio } = await client.loadPortfolio();
    const { dayChangePercent, ...otherFields } = want;
    expect(portfolio.holdings?.[0]).toMatchObject(otherFields);
    if (dayChangePercent === null) expect(portfolio.holdings?.[0]?.dayChangePercent).toBeNull();
    else expect(portfolio.holdings?.[0]?.dayChangePercent).toBeCloseTo(dayChangePercent);
    expect(portfolio.totalValue).toBe(12500);
  });
  it.each([
    { price: "1e308", reference: "80", want: { price: 100, value: 200, dayChange: 4, dayChangePercent: 2, totalChange: 40, totalChangePercent: 25 } },
    { price: "120", reference: "5e-324", want: { price: 120, value: 240, dayChange: 240, dayChangePercent: null, totalChange: 240, totalChangePercent: null } },
    { price: "120", reference: "1e308", want: { price: 120, value: 240, dayChange: null, dayChangePercent: -100, totalChange: null, totalChangePercent: -100 } }
  ])("keeps account refresh usable when quote valuation or returns overflow $price / $reference", async ({ price, reference, want }) => {
    const client = new RobinhoodMcpClient({
      listTools: async () => ({ tools: [{ name: "get_equity_positions", inputSchema: { properties: { account_number: { type: "string" } } } }, { name: "get_equity_quotes", inputSchema: { properties: { symbols: { type: "array" } } } }] }),
      callTool: async ({ name }) => {
        if (name === "get_accounts") return accountsResponse;
        if (name === "get_portfolio") return portfolioResponse;
        if (name === "get_equity_positions") return { data: [{ symbol: "ABC", quantity: "2", average_buy_price: reference, current_price: "100", market_value: "200", day_change: "4", day_change_percent: "2", total_return: "40", total_return_percent: "25" }] };
        return { data: [{ symbol: "ABC", last_trade_price: price, previous_close: reference }] };
      }
    });
    const { portfolio } = await client.loadPortfolio();
    expect(portfolio).toMatchObject({ totalValue: 12500, holdingsState: "available", holdings: [want] });
  });
  it("uses each matching position cost for duplicate nested-instrument symbols and clears unsupported returns", async () => {
    const client = new RobinhoodMcpClient({
      listTools: async () => ({ tools: [{ name: "get_equity_positions", inputSchema: { properties: { account_number: { type: "string" } } } }, { name: "get_equity_quotes", inputSchema: { properties: { symbols: { type: "array" } } } }] }),
      callTool: async ({ name }) => {
        if (name === "get_accounts") return accountsResponse;
        if (name === "get_portfolio") return portfolioResponse;
        if (name === "get_equity_positions") return { data: [
          { instrument: { symbol: "ABC" }, quantity: "2", average_buy_price: "80", current_price: "100", total_return: "40" },
          { symbol: "ABC", quantity: "3", average_buy_price: "90", current_price: "100", total_return: "30" },
          { symbol: "XYZ", quantity: "1", current_price: "100", total_return: "30", total_return_percent: "40" }
        ] };
        return { data: [{ quote: { symbol: "ABC", last_trade_price: "120" } }, { symbol: "XYZ", last_trade_price: "120" }] };
      }
    });
    expect((await client.loadPortfolio()).portfolio.holdings).toMatchObject([
      { symbol: "ABC", price: 120, value: 240, totalChange: 80, totalChangePercent: 50 },
      { symbol: "ABC", price: 120, value: 360, totalChange: 90, totalChangePercent: 33.33333333333333 },
      { symbol: "XYZ", price: 120, value: 120, totalChange: null, totalChangePercent: null }
    ]);
  });
  it("loads discovered read-only positions and preserves missing prices", async () => {
    const client = new RobinhoodMcpClient({
      listTools: async () => ({ tools: [{ name: "get_equity_positions", inputSchema: { type: "object", properties: { account_number: { type: "string" } }, required: ["account_number"] } }] }),
      callTool: async ({ name, arguments: args }) => {
        if (name === "get_accounts") return accountsResponse;
        if (name === "get_portfolio") return portfolioResponse;
        expect(name).toBe("get_equity_positions");
        expect(args).toEqual({ account_number: "RH-00000000" });
        return { structuredContent: { data: { positions: [{ symbol: "ABC", name: "Example", quantity: "2.5", market_value: "250", current_price: "100", day_change: "5", total_return: "25" }, { symbol: "XYZ", quantity: "1" }] } } };
      }
    });
    const result = await client.loadPortfolio();
    expect(result.portfolio).toMatchObject({ holdingsState: "available", holdings: [{ symbol: "ABC", name: "Example", quantity: 2.5, price: 100, value: 250, dayChange: 5, totalChange: 25 }, { symbol: "XYZ", price: null, value: null, dayChange: null }] });
  });

  it("keeps the summary when positions are unavailable", async () => {
    const client = new RobinhoodMcpClient({ listTools: async () => ({ tools: [] }), callTool: async ({ name }) => name === "get_accounts" ? accountsResponse : portfolioResponse });
    expect((await client.loadPortfolio()).portfolio).toMatchObject({ totalValue: 12500, holdingsState: "unsupported", holdings: [] });
  });
  it("uses discovered quote arrays to fill prices and values without inventing returns", async () => {
    const calls: string[] = [];
    const client = new RobinhoodMcpClient({
      listTools: async () => ({ tools: [{ name: "get_equity_positions", inputSchema: { type: "object", properties: { account_number: { type: "string" } } } }, { name: "get_equity_quotes", inputSchema: { type: "object", properties: { symbols: { type: "array", items: { type: "string" } } }, required: ["symbols"] } }] }),
      callTool: async ({ name, arguments: args }) => {
        calls.push(name);
        if (name === "get_accounts") return accountsResponse;
        if (name === "get_portfolio") return portfolioResponse;
        if (name === "get_equity_positions") return { data: [{ symbol: "ABC", quantity: "2.5" }] };
        expect(args).toEqual({ symbols: ["ABC"] });
        return { data: [{ symbol: "ABC", last_trade_price: "100" }] };
      }
    });
    expect((await client.loadPortfolio()).portfolio.holdings).toEqual([{ symbol: "ABC", name: null, quantity: 2.5, price: 100, value: 250, dayChange: null, dayChangePercent: null, totalChange: null, totalChangePercent: null, priceHistoryState: "unsupported" }]);
    expect(calls).toEqual(["get_accounts", "get_portfolio", "get_equity_positions", "get_equity_quotes"]);
  });
  it("locally allowlists only get_accounts and get_portfolio", async () => {
    const callTool = vi.fn(async ({ name }: { name: string }) => name === "get_accounts" ? accountsResponse : portfolioResponse);
    const client = new RobinhoodMcpClient({ callTool });

    await expect(client.call("place_order" as never)).rejects.toEqual(new RobinhoodMcpError("tool-not-allowed"));
    expect(callTool).not.toHaveBeenCalled();
    await expect(client.loadPortfolio()).resolves.toMatchObject({
      accountLabel: "•••• 0000",
      portfolio: { totalValue: 12_500, buyingPower: 1_250.5 }
    });
    expect(callTool.mock.calls.map(([request]) => request.name)).toEqual(["get_accounts", "get_portfolio"]);
    expect(callTool).toHaveBeenLastCalledWith({ name: "get_portfolio", arguments: { account_number: "RH-00000000" } });
  });

  it("parses structured responses without inventing daily change", () => {
    expect(parseRobinhoodPortfolio(accountsResponse, portfolioResponse, () => new Date("2026-09-03T17:00:00.000Z"))).toEqual({
      accountLabel: "•••• 0000",
      portfolio: {
        totalValue: 12_500,
        buyingPower: 1_250.5,
        assetClassValues: [
          { assetClass: "Cash", value: 0 },
          { assetClass: "Equity", value: 10_000 },
          { assetClass: "Options", value: 2_500 }
        ],
        change: null,
        changePercent: null,
        currency: "USD",
        asOf: "2026-09-03T16:00:00.000Z"
      }
    });
  });

  it("accepts JSON text content, preserves supplied daily change, and rejects malformed data", () => {
    const accounts = { content: [{ type: "text", text: JSON.stringify({ data: { accounts: [{ account_number: "87654321", is_default: true }] } }) }] };
    const portfolio = { content: [{ type: "text", text: JSON.stringify({ data: { total_value: 200, buying_power: 50, currency: "USD", day_change: -5, day_change_percent: -2.44, asset_class_values: [{ asset_class: "equity", value: 200 }] } }) }] };
    expect(parseRobinhoodPortfolio(accounts, portfolio, () => new Date("2026-09-03T17:00:00.000Z"))).toMatchObject({
      accountLabel: "•••• 4321",
      portfolio: { change: -5, changePercent: -2.44, asOf: "2026-09-03T17:00:00.000Z" }
    });
    expect(() => parseRobinhoodPortfolio({}, {}, () => new Date())).toThrow("invalid-response");
  });
});
