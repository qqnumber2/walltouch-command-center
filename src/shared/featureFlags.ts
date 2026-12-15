import type { InterfaceBuildProfile } from "./buildProfile";

export interface FeatureFlags {
  readonly immersiveInterfaceEnabled: boolean;
  readonly qualificationDiagnosticsEnabled: boolean;
}

export function featureFlagsFor(profile: InterfaceBuildProfile): FeatureFlags {
  return Object.freeze({
    immersiveInterfaceEnabled: profile !== "legacy",
    qualificationDiagnosticsEnabled: profile === "qualification"
  });
}
