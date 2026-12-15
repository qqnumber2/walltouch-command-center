import type { TouchTrialRuntimeBinding } from "../../../shared/touchTrialContracts";

export interface InstrumentationSurfaceProps {
  readonly touchTrialRuntimeBinding?: TouchTrialRuntimeBinding;
}

export const InstrumentationSurface: (props: InstrumentationSurfaceProps) => null = () => null;
