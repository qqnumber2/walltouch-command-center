import { describe, expect, it } from "vitest";
import { embeddedLocalAppStatusSchema, embeddedLocalViewportSchema } from "./embeddedLocalApps";

describe("embedded local app contracts", () => {
  it("accepts finite geometry for a closed local module id", () => {
    expect(embeddedLocalViewportSchema.parse({
      moduleId: "trafficLab",
      bounds: { x: 12.5, y: 24, width: 700, height: 900 },
      dockTop: 980
    })).toEqual({ moduleId: "trafficLab", bounds: { x: 12.5, y: 24, width: 700, height: 900 }, dockTop: 980 });
  });

  it("rejects non-finite, URL-bearing, or non-local viewport payloads", () => {
    for (const payload of [
      { moduleId: "trafficLab", bounds: { x: Number.NaN, y: 0, width: 10, height: 10 }, dockTop: 20 },
      { moduleId: "pokemon", bounds: { x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 10 }, dockTop: 20 },
      { moduleId: "edge", bounds: null, dockTop: 20 },
      { moduleId: "pokemon", bounds: null, dockTop: 20, url: "http://127.0.0.1:3000/" }
    ]) expect(() => embeddedLocalViewportSchema.parse(payload)).toThrow();
  });

  it("accepts only non-secret lifecycle statuses", () => {
    expect(embeddedLocalAppStatusSchema.parse({ moduleId: "pokemon", state: "error" })).toEqual({ moduleId: "pokemon", state: "error" });
    expect(() => embeddedLocalAppStatusSchema.parse({ moduleId: "pokemon", state: "error", detail: "private stack" })).toThrow();
  });
});
