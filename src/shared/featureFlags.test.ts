import { describe, expect, it } from "vitest";
import { featureFlagsFor } from "./featureFlags";

describe("profile-driven feature flags", () => {
  it("keeps the immersive interface disabled for legacy builds", () => {
    expect(featureFlagsFor("legacy")).toEqual({ immersiveInterfaceEnabled: false, qualificationDiagnosticsEnabled: false });
  });

  it("enables V2 and diagnostics only for qualification builds", () => {
    expect(featureFlagsFor("qualification")).toEqual({ immersiveInterfaceEnabled: true, qualificationDiagnosticsEnabled: true });
  });

  it("enables V2 without qualification diagnostics for release builds", () => {
    expect(featureFlagsFor("release")).toEqual({ immersiveInterfaceEnabled: true, qualificationDiagnosticsEnabled: false });
  });
});
