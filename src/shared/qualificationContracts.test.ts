import { describe, expect, it } from "vitest";
import {
  parseQualificationLaunchRoute,
  parseQualificationRendererRoute,
  qualificationLaunchArgument
} from "./qualificationContracts";

describe("qualification route contracts", () => {
  it("accepts exactly one closed qualification route only in the qualification profile", () => {
    expect(parseQualificationLaunchRoute("qualification", ["electron.exe", qualificationLaunchArgument("qualification-input")]))
      .toBe("qualification-input");
    expect(parseQualificationLaunchRoute("qualification", ["electron.exe", qualificationLaunchArgument("qualification-touch")]))
      .toBe("qualification-touch");
    expect(parseQualificationLaunchRoute("qualification", ["electron.exe"])).toBeNull();
  });

  it("rejects malformed, duplicate, or nonqualification route authority", () => {
    expect(() => parseQualificationLaunchRoute("release", ["electron.exe", qualificationLaunchArgument("qualification-input")])).toThrow(/qualification profile/i);
    expect(() => parseQualificationLaunchRoute("legacy", ["electron.exe", "--walltouch-qualification-route=anything"])).toThrow(/qualification profile/i);
    expect(() => parseQualificationLaunchRoute("qualification", ["electron.exe", "--walltouch-qualification-route=anything"])).toThrow(/route/i);
    expect(() => parseQualificationLaunchRoute("qualification", [
      "electron.exe",
      qualificationLaunchArgument("qualification-input"),
      qualificationLaunchArgument("qualification-touch")
    ])).toThrow(/exactly one/i);
  });

  it("parses the renderer query only when its profile and closed route agree", () => {
    expect(parseQualificationRendererRoute("qualification", "?qualificationRoute=qualification-input")).toBe("qualification-input");
    expect(parseQualificationRendererRoute("qualification", "?safe=1&qualificationRoute=qualification-touch")).toBe("qualification-touch");
    expect(parseQualificationRendererRoute("qualification", "")).toBeNull();
    expect(() => parseQualificationRendererRoute("release", "?qualificationRoute=qualification-input")).toThrow(/qualification profile/i);
    expect(() => parseQualificationRendererRoute("qualification", "?qualificationRoute=qualification-input&qualificationRoute=qualification-touch")).toThrow(/exactly one/i);
    expect(() => parseQualificationRendererRoute("qualification", "?qualificationRoute=unknown")).toThrow(/route/i);
  });
});
