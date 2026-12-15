import { QualificationDiagnostics } from "./QualificationDiagnostics";
import type { TouchTrialRuntimeBinding } from "../../../shared/touchTrialContracts";

export interface InstrumentationSurfaceProps {
  readonly touchTrialRuntimeBinding?: TouchTrialRuntimeBinding;
}

export function InstrumentationSurface({ touchTrialRuntimeBinding }: InstrumentationSurfaceProps) {
  return <QualificationDiagnostics touchTrialRuntimeBinding={touchTrialRuntimeBinding} />;
}
