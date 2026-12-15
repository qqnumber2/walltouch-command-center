import { describe, expect, it } from "vitest";
import { externalDockShouldBeVisible, moduleUsesShellWindow } from "./externalDockPolicy";

describe("external dock visibility", () => {
  it.each(["today", "home-control", "media", "board", "apps"] as const)("keeps primary destination %s in the shell window", (activeModule) => {
    expect(moduleUsesShellWindow({ activeModule, photoProvider: "google" })).toBe(true);
    expect(externalDockShouldBeVisible({ shellVisible: false, activeModule, photoProvider: "google" })).toBe(false);
  });

  it.each(["trafficLab", "pokemon", "chatgpt"] as const)("keeps %s in WallTouch", (activeModule) => {
    expect(moduleUsesShellWindow({ activeModule, photoProvider: "google" })).toBe(true);
  });

  it("keeps the native Calendar and Tasks & Lists destinations in the shell window", () => {
    expect(moduleUsesShellWindow({ activeModule: "calendar", photoProvider: "google" })).toBe(true);
    expect(externalDockShouldBeVisible({ shellVisible: false, activeModule: "calendar", photoProvider: "google" })).toBe(false);
    expect(moduleUsesShellWindow({ activeModule: "tasks", photoProvider: "google" })).toBe(true);
    expect(externalDockShouldBeVisible({ shellVisible: false, activeModule: "tasks", photoProvider: "google" })).toBe(false);
  });

  it("keeps the native Portfolio destination in the shell window", () => {
    expect(moduleUsesShellWindow({ activeModule: "robinhood", photoProvider: "google" })).toBe(true);
    expect(externalDockShouldBeVisible({ shellVisible: false, activeModule: "robinhood", photoProvider: "google" })).toBe(false);
  });

  it.each([
    { shellVisible: true, activeModule: "calendar" as const, photoProvider: "google" as const, expected: false },
    { shellVisible: false, activeModule: "today" as const, photoProvider: "google" as const, expected: false },
    { shellVisible: false, activeModule: "calendar" as const, photoProvider: "google" as const, expected: false },
    { shellVisible: false, activeModule: "photos" as const, photoProvider: "local" as const, expected: false },
    { shellVisible: false, activeModule: "photos" as const, photoProvider: "google" as const, expected: false }
  ])("returns $expected for shell=$shellVisible module=$activeModule photos=$photoProvider", ({ shellVisible, activeModule, photoProvider, expected }) => {
    expect(externalDockShouldBeVisible({ shellVisible, activeModule, photoProvider })).toBe(expected);
  });
  it.each(["local", "google", "onedrive"] as const)("keeps Photos native with legacy %s preferences", photoProvider => {
    expect(moduleUsesShellWindow({ activeModule: "photos", photoProvider })).toBe(true);
  });
});
