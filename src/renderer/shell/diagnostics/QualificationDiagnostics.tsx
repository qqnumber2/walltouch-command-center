import { buildProfile, type InterfaceBuildProfile } from "../../../shared/buildProfile";
import {
  parseQualificationRendererRoute,
  type QualificationRoute
} from "../../../shared/qualificationContracts";
import { InputWorkloadTarget } from "./InputWorkloadTarget";
import { TouchTrialCollector } from "./TouchTrialCollector";
import type { TouchTrialRuntimeBinding } from "../../../shared/touchTrialContracts";

export interface QualificationDiagnosticsProps {
  readonly profile?: InterfaceBuildProfile;
  readonly route?: QualificationRoute | null;
  readonly touchTrialRuntimeBinding?: TouchTrialRuntimeBinding;
}

export function QualificationDiagnostics({
  profile = buildProfile,
  route = parseQualificationRendererRoute(profile, window.location.search),
  touchTrialRuntimeBinding
}: QualificationDiagnosticsProps = {}) {
  if (profile !== "qualification") return null;
  if (route === "qualification-input") return <InputWorkloadTarget />;
  if (route === "qualification-touch") return <TouchTrialCollector profile={profile} runtimeBinding={touchTrialRuntimeBinding} />;
  return null;
}
