import { wakeGenerationSchema } from "./wakeGuardContracts";

describe("WakeGuard renderer contract", () => {
  it("accepts only a strict safe generation and closed semantic mode", () => {
    expect(wakeGenerationSchema.parse({ generation: 0, mode: "block" })).toEqual({ generation: 0, mode: "block" });
    expect(wakeGenerationSchema.parse({ generation: 12, mode: "consume-next" })).toEqual({ generation: 12, mode: "consume-next" });
    expect(wakeGenerationSchema.parse({ generation: 12, mode: "clear" })).toEqual({ generation: 12, mode: "clear" });
    expect(wakeGenerationSchema.safeParse({ generation: -1, mode: "block" }).success).toBe(false);
    expect(wakeGenerationSchema.safeParse({ generation: 1, mode: "clear", source: "console" }).success).toBe(false);
  });
});
