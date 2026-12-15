import {
  moduleIdSchema,
  normalizeLegacyRoute,
  primaryDestinationIds
} from "./navigation";

describe("navigation contracts", () => {
  it("defines the six ordered primary destinations", () => {
    expect(primaryDestinationIds).toEqual(["today", "home-control", "media", "remote", "board", "apps"]);
  });

  it("normalizes only the legacy home route at the migration boundary", () => {
    expect(normalizeLegacyRoute("home")).toBe("today");
    expect(normalizeLegacyRoute("home-control")).toBe("home-control");
    expect(() => normalizeLegacyRoute("https://example.com")).toThrow();
    expect(moduleIdSchema.safeParse("home").success).toBe(false);
  });
});
