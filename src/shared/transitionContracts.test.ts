import { providerTransitionAcknowledgementSchema, providerTransitionPrepareSchema } from "./transitionContracts";

describe("provider transition contracts", () => {
  it("accepts only strict semantic prepare and acknowledgement messages", () => {
    expect(providerTransitionPrepareSchema.parse({ generation: 1, kind: "provider-launch", moduleId: "chatgpt", private: true }))
      .toEqual({ generation: 1, kind: "provider-launch", moduleId: "chatgpt", private: true });
    expect(providerTransitionAcknowledgementSchema.parse({ generation: 1 })).toEqual({ generation: 1 });
    expect(providerTransitionPrepareSchema.safeParse({ generation: 1, kind: "provider-launch", moduleId: "chatgpt", private: true, url: "https://example.com" }).success).toBe(false);
    expect(providerTransitionAcknowledgementSchema.safeParse({ generation: -1 }).success).toBe(false);
  });
});
