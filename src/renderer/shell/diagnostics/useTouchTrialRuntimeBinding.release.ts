import type { HomeLayoutState, ModuleId } from "../../../shared/contracts";
import type { HomeLayoutV1 } from "../../../shared/homeLayout";

export interface UseTouchTrialRuntimeBindingOptions {
  readonly activeModule: ModuleId;
  readonly arrangeDraft: HomeLayoutV1 | null;
  readonly homeLayout: HomeLayoutV1;
  closeArrange(restoreFocus?: boolean): void;
  applyHomeLayoutState(state: HomeLayoutState): void;
  activateModule(moduleId: ModuleId): void;
  openArrangeFromState(state: HomeLayoutState): void;
}

export const useTouchTrialRuntimeBinding: (options: UseTouchTrialRuntimeBindingOptions) => undefined = () => undefined;
