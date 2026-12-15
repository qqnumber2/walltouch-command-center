import { z } from "zod";

export const robinhoodMcpEndpoint = "https://agent.robinhood.com/mcp/trading" as const;

const timestampSchema = z.string().max(35).datetime({ offset: true });
const boundedLabelSchema = z.string().trim().min(1).max(120);

export const robinhoodAssetClassValueSchema = z.strictObject({
  assetClass: z.string().trim().min(1).max(80),
  value: z.number().finite()
});

export const robinhoodPriceHistoryPointSchema = z.strictObject({
  at: timestampSchema,
  value: z.number().finite().positive()
});
export const robinhoodPriceHistoryStateSchema = z.enum(["available", "partial", "unsupported", "unavailable"]);

export const robinhoodHoldingSchema = z.strictObject({
  symbol: z.string().trim().min(1).max(32),
  name: boundedLabelSchema.nullable(),
  quantity: z.number().finite(),
  price: z.number().finite().nullable(),
  value: z.number().finite().nullable(),
  dayChange: z.number().finite().nullable(),
  dayChangePercent: z.number().finite().nullable(),
  totalChange: z.number().finite().nullable(),
  totalChangePercent: z.number().finite().nullable(),
  priceHistory: z.array(robinhoodPriceHistoryPointSchema).max(400).optional(),
  priceHistoryState: robinhoodPriceHistoryStateSchema.optional()
});
export const robinhoodHoldingsStateSchema = z.enum(["available", "partial", "unsupported", "unavailable"]);
export type RobinhoodHolding = z.infer<typeof robinhoodHoldingSchema>;

export const robinhoodPortfolioSummarySchema = z.strictObject({
  holdings: z.array(robinhoodHoldingSchema).max(500).optional(),
  holdingsState: robinhoodHoldingsStateSchema.optional(),
  totalValue: z.number().finite(),
  buyingPower: z.number().finite(),
  assetClassValues: z.array(robinhoodAssetClassValueSchema).min(1).max(32),
  change: z.number().finite().nullable(),
  changePercent: z.number().finite().nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  asOf: timestampSchema
});

export const robinhoodConnectionStateSchema = z.enum([
  "disconnected",
  "authorizing",
  "connected",
  "needs-action",
  "stale",
  "offline",
  "error"
]);

export const robinhoodConnectionReasonSchema = z.enum([
  "authorization-required",
  "authorization-expired",
  "agentic-onboarding-required",
  "provider-unavailable"
]);

export const robinhoodConnectionSnapshotSchema = z.strictObject({
  state: robinhoodConnectionStateSchema,
  accountLabel: boundedLabelSchema.nullable(),
  updatedAt: timestampSchema.nullable(),
  reason: robinhoodConnectionReasonSchema.optional()
});

export const robinhoodNoPayloadRequestSchema = z.strictObject({});

export type RobinhoodPortfolioSummary = z.infer<typeof robinhoodPortfolioSummarySchema>;
export type RobinhoodConnectionSnapshot = z.infer<typeof robinhoodConnectionSnapshotSchema>;

export interface RobinhoodShellApi {
  getRobinhoodConnection(): Promise<RobinhoodConnectionSnapshot>;
  connectRobinhood(): Promise<RobinhoodConnectionSnapshot>;
  refreshRobinhood(): Promise<RobinhoodConnectionSnapshot>;
  disconnectRobinhood(): Promise<RobinhoodConnectionSnapshot>;
}
