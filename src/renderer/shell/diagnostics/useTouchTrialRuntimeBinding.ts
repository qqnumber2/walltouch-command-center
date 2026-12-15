import { useCallback, useMemo, useState } from "react";
import type { HomeLayoutState, ModuleId } from "../../../shared/contracts";
import { qualificationLayoutFixtures, type HomeLayoutV1 } from "../../../shared/homeLayout";
import { buildProfile } from "../../../shared/buildProfile";
import { parseQualificationRendererRoute } from "../../../shared/qualificationContracts";
import type { TouchTrialRuntimeBinding, TouchTrialRuntimeContext, TouchTrialWorkflow } from "../../../shared/touchTrialContracts";

declare const __WALLTOUCH_BUILD_PROFILE__: string | undefined;

export interface UseTouchTrialRuntimeBindingOptions {
  readonly activeModule: ModuleId;
  readonly arrangeDraft: HomeLayoutV1 | null;
  readonly homeLayout: HomeLayoutV1;
  closeArrange(restoreFocus?: boolean): void;
  applyHomeLayoutState(state: HomeLayoutState): void;
  activateModule(moduleId: ModuleId): void;
  openArrangeFromState(state: HomeLayoutState): void;
}

export function useTouchTrialRuntimeBinding({
  activeModule,
  arrangeDraft,
  homeLayout,
  closeArrange,
  applyHomeLayoutState,
  activateModule,
  openArrangeFromState
}: UseTouchTrialRuntimeBindingOptions): TouchTrialRuntimeBinding | undefined {
  const [requestedContext, setRequestedContext] = useState<TouchTrialRuntimeContext | null>(null);
  const routeEnabled = qualificationProfileEnabled()
    && parseQualificationRendererRoute(buildProfile, window.location.search) === "qualification-touch";
  const applyContext = useCallback((context: TouchTrialRuntimeContext): void => {
    if (!routeEnabled) throw new Error("Touch trial runtime binding is unavailable");
    const layout = qualificationLayoutFixtures[context.layoutFixture];
    if (!layout) throw new Error("Unknown touch trial layout fixture");
    const layoutState: HomeLayoutState = { layout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" };
    closeArrange(false);
    applyHomeLayoutState(layoutState);
    activateModule(touchTrialModule(context.workflow));
    if (context.workflow === "arrange-home") openArrangeFromState(layoutState);
    setRequestedContext(context);
  }, [activateModule, applyHomeLayoutState, closeArrange, openArrangeFromState, routeEnabled]);
  const visibleLayout = arrangeDraft ?? homeLayout;
  const appliedContext = routeEnabled
    && requestedContext !== null
    && touchTrialModule(requestedContext.workflow) === activeModule
    && (requestedContext.workflow === "arrange-home") === (arrangeDraft !== null)
    && sameHomeLayout(visibleLayout, qualificationLayoutFixtures[requestedContext.layoutFixture])
      ? requestedContext
      : null;

  return useMemo(() => routeEnabled ? {
    appliedContext,
    applyContext,
    acceptsTarget: touchTrialTargetMatches
  } : undefined, [appliedContext, applyContext, routeEnabled]);
}

function qualificationProfileEnabled(): boolean {
  return typeof __WALLTOUCH_BUILD_PROFILE__ === "string"
    ? __WALLTOUCH_BUILD_PROFILE__ === "qualification"
    : buildProfile === "qualification";
}

function touchTrialModule(workflow: TouchTrialWorkflow): ModuleId {
  if (workflow === "recipe") return "recipes";
  if (workflow === "photo") return "photos";
  if (workflow === "news") return "news";
  return "today";
}

function sameHomeLayout(left: HomeLayoutV1, right: HomeLayoutV1): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function touchTrialTargetMatches(target: Element, context: TouchTrialRuntimeContext): boolean {
  const control = target.closest("[data-wt-contact-owner]");
  if (!control) return false;
  if (context.workflow === "privacy" || context.workflow === "provider-launch") {
    return control.matches(`[data-touch-trial-workflow="${context.workflow}"]`);
  }
  if (context.workflow === "recipe") return control.closest(".recipes-page") !== null;
  if (context.workflow === "photo") return control.closest(".photos-page") !== null;
  if (context.workflow === "news") return control.closest(".news-list") !== null;
  if (context.workflow === "arrange-home") return control.closest(".arrange-home-dialog") !== null;
  if (context.workflow === "home") return control.closest("[data-home-layout]") !== null;
  return control.closest("[data-theme-stage]") !== null;
}
