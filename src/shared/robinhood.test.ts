import {
  robinhoodConnectionSnapshotSchema,
  robinhoodMcpEndpoint,
  robinhoodNoPayloadRequestSchema,
  robinhoodHoldingSchema,
  robinhoodPortfolioSummarySchema
} from "./robinhood";

describe("Robinhood shared contracts", () => {
  it("accepts optional bounded stock price history while rejecting invalid points and oversized payloads", () => {
    const holding = { symbol: "ABC", name: null, quantity: 1, price: 100, value: 100, dayChange: null, dayChangePercent: null, totalChange: null, totalChangePercent: null };
    expect(robinhoodHoldingSchema.safeParse(holding).success).toBe(true);
    const point = { at: "2026-09-10T00:00:00.000Z", value: 100 };
    expect(robinhoodHoldingSchema.safeParse({ ...holding, priceHistory: [point], priceHistoryState: "partial" }).success).toBe(true);
    for (const priceHistory of [[{ ...point, value: 0 }], [{ ...point, at: "invalid" }], Array.from({ length: 401 }, () => point)]) {
      expect(robinhoodHoldingSchema.safeParse({ ...holding, priceHistory }).success).toBe(false);
    }
  });
  it("pins the official MCP endpoint and accepts nullable provider change data", () => {
    expect(robinhoodMcpEndpoint).toBe("https://agent.robinhood.com/mcp/trading");
    expect(robinhoodPortfolioSummarySchema.parse({
      totalValue: 12_500,
      buyingPower: 1_250,
      assetClassValues: [
        { assetClass: "stocks", value: 10_000 },
        { assetClass: "crypto", value: 2_500 }
      ],
      change: null,
      changePercent: null,
      currency: "USD",
      asOf: "2026-09-03T16:00:00.000Z"
    })).toMatchObject({ change: null, changePercent: null });
  });

  it("keeps renderer snapshots compact and rejects credentials or transport controls", () => {
    const snapshot = {
      state: "needs-action" as const,
      accountLabel: null,
      updatedAt: null,
      reason: "authorization-required" as const
    };
    expect(robinhoodConnectionSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    for (const extra of [
      { accessToken: "secret" },
      { refreshToken: "secret" },
      { clientSecret: "secret" },
      { endpoint: robinhoodMcpEndpoint },
      { tool: "place_order" }
    ]) {
      expect(robinhoodConnectionSnapshotSchema.safeParse({ ...snapshot, ...extra }).success).toBe(false);
    }
    expect(robinhoodNoPayloadRequestSchema.safeParse({}).success).toBe(true);
    expect(robinhoodNoPayloadRequestSchema.safeParse({ tool: "get_portfolio" }).success).toBe(false);
  });
});
