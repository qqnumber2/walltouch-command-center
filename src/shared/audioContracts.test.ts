import {
  audioEventSchema,
  audioHostCommandSchema,
  audioHostStatusSchema,
  audioRequestSchema
} from "./audioContracts";

describe("audio contracts", () => {
  it("allows only the three global semantic events", () => {
    for (const event of ["commit", "failure", "swipe"]) expect(audioEventSchema.parse(event)).toBe(event);
    for (const event of ["contact", "selection", "success", "shield", "provider", "theme", "click", ""])
      expect(() => audioEventSchema.parse(event)).toThrow();
  });

  it("requires an exact public request envelope", () => {
    expect(audioRequestSchema.parse({ event: "commit" })).toEqual({ event: "commit" });
    expect(() => audioRequestSchema.parse({ event: "commit", provider: "private" })).toThrow();
    expect(() => audioRequestSchema.parse("commit")).toThrow();
  });

  it("allows only exact play and closed-lifecycle clear commands", () => {
    expect(audioHostCommandSchema.parse({ type: "play", event: "swipe" })).toEqual({ type: "play", event: "swipe" });
    for (const reason of ["lock", "suspend", "blur", "shield", "audio-context-resume", "host-reset"])
      expect(audioHostCommandSchema.parse({ type: "clear", reason })).toEqual({ type: "clear", reason });
    expect(() => audioHostCommandSchema.parse({ type: "clear", reason: "navigation" })).toThrow();
    expect(() => audioHostCommandSchema.parse({ type: "play", event: "commit", gain: 1 })).toThrow();
  });

  it("keeps host status narrow and strict", () => {
    expect(audioHostStatusSchema.parse({ status: "ready" })).toEqual({ status: "ready" });
    expect(audioHostStatusSchema.parse({ status: "failed" })).toEqual({ status: "failed" });
    expect(() => audioHostStatusSchema.parse({ status: "ready", detail: "paths forbidden" })).toThrow();
  });
});
