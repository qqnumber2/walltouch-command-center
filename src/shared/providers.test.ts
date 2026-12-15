import { describe, expect, it } from "vitest";
import { buildProviders, edgeLaunchRouteFor } from "./providers";

describe("main-owned Edge launch routes", () => {
  it("keeps Traffic Lab out of every Edge route", () => {
    expect(edgeLaunchRouteFor("trafficLab")).toBeUndefined();
    expect(buildProviders().find(({ id }) => id === "trafficLab")).toMatchObject({ launchMode: "embeddedLocal" });
  });

  it("keeps Pokemon out of every Edge route", () => {
    expect(edgeLaunchRouteFor("pokemon")).toBeUndefined();
    expect(buildProviders().find(({ id }) => id === "pokemon")).toMatchObject({ launchMode: "embeddedLocal" });
  });

  it("routes neutral Edge without any URL and preserves exact external provider descriptors", () => {
    expect(edgeLaunchRouteFor("edge")).toEqual({ kind: "browser" });
    expect(edgeLaunchRouteFor("edge")).not.toHaveProperty("url");
    expect(edgeLaunchRouteFor("calendar")).toBeUndefined();
    expect(edgeLaunchRouteFor("photos")).toBeUndefined();
  });

  it("does not classify the native Tasks & Lists route as an external provider", () => {
    expect(buildProviders().some((provider) => provider.id === "tasks")).toBe(false);
    expect(edgeLaunchRouteFor("tasks")).toBeUndefined();
  });
});
