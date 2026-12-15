import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  applyTouchTrialEvent,
  createTouchTrialState,
  exportTouchTrialEvidence,
  touchTrialFailureCategories,
  touchTrialHands,
  touchTrialWorkflows,
  type TouchTrialEvidence,
  type TouchTrialEvent,
  type TouchTrialFailureCategory,
  type TouchTrialHand,
  type TouchTrialRuntimeBinding,
  type TouchTrialRuntimeContext,
  type TouchTrialState,
  type TouchTrialWorkflow,
  type QualificationTrialsApi
} from "../../../shared/touchTrialContracts";
import { qualificationLayoutFixtureIds, type QualificationLayoutFixtureId } from "../../../shared/homeLayout";

interface TouchTrialCollectorProps {
  profile: "qualification" | "release" | "legacy";
  now?: () => string;
  onEvidence?: (evidence: TouchTrialEvidence) => void;
  trialsApi?: QualificationTrialsApi;
  runtimeBinding?: TouchTrialRuntimeBinding;
}

interface CollectorState {
  trials: TouchTrialState;
}

type CollectorAction = { event: TouchTrialEvent };
type EventWithoutTimestamp = TouchTrialEvent extends infer Event
  ? Event extends { at: string } ? Omit<Event, "at"> : never
  : never;

function reduceCollector(state: CollectorState, action: CollectorAction): CollectorState {
  return { trials: applyTouchTrialEvent(state.trials, action.event) };
}

function sameContext(left: TouchTrialRuntimeContext | null, right: TouchTrialRuntimeContext): boolean {
  return left?.workflow === right.workflow && left.layoutFixture === right.layoutFixture;
}

export function TouchTrialCollector({ profile, now = () => new Date().toISOString(), onEvidence, trialsApi: injectedTrialsApi, runtimeBinding }: TouchTrialCollectorProps) {
  const [state, dispatch] = useReducer(reduceCollector, undefined, () => ({ trials: createTouchTrialState(now()) }));
  const [workflow, setWorkflow] = useState<TouchTrialWorkflow>(touchTrialWorkflows[0]);
  const [layoutFixture, setLayoutFixture] = useState<QualificationLayoutFixtureId>(qualificationLayoutFixtureIds[0]);
  const [failureCategory, setFailureCategory] = useState<TouchTrialFailureCategory>("missed-contact");
  const [hand, setHand] = useState<TouchTrialHand>("right");
  const [pendingTouch, setPendingTouch] = useState<{ half: "upper" | "lower"; context: TouchTrialRuntimeContext } | null>(null);
  const collectorRef = useRef<HTMLElement>(null);
  const evidence = useMemo(() => exportTouchTrialEvidence(state.trials), [state.trials]);
  const trialsApi = injectedTrialsApi ?? qualificationTrialsApiFromWindow();
  const publishQueue = useRef<Promise<void>>(Promise.resolve());
  const requestedContext = useMemo<TouchTrialRuntimeContext>(() => ({ workflow, layoutFixture }), [layoutFixture, workflow]);
  const appliedContext = runtimeBinding?.appliedContext ?? null;
  const applyContext = runtimeBinding?.applyContext;
  const acceptsTarget = runtimeBinding?.acceptsTarget;
  const contextApplied = sameContext(appliedContext, requestedContext);

  useEffect(() => {
    if (profile !== "qualification" || !applyContext) return;
    void Promise.resolve(applyContext(requestedContext)).catch(() => undefined);
  }, [applyContext, profile, requestedContext]);

  useEffect(() => {
    if (profile !== "qualification") return;
    const classifyPrimaryTouch = (event: PointerEvent) => {
      if (!event.isPrimary || event.pointerType !== "touch") return;
      if (event.target instanceof Node && collectorRef.current?.contains(event.target)) return;
      if (!sameContext(appliedContext, requestedContext)) return;
      if (!(event.target instanceof Element)) return;
      try {
        if (!acceptsTarget?.(event.target, requestedContext)) return;
      } catch {
        return;
      }
      const dpr = window.devicePixelRatio;
      const physicalY = event.clientY * dpr;
      const physicalHeight = window.innerHeight * dpr;
      if (!Number.isFinite(physicalY) || !Number.isFinite(physicalHeight) || physicalHeight <= 0 || physicalY < 0 || physicalY > physicalHeight) return;
      setPendingTouch({ half: physicalY < physicalHeight / 2 ? "upper" : "lower", context: requestedContext });
    };
    window.addEventListener("pointerdown", classifyPrimaryTouch, true);
    return () => window.removeEventListener("pointerdown", classifyPrimaryTouch, true);
  }, [acceptsTarget, appliedContext, profile, requestedContext]);

  useEffect(() => {
    if (profile !== "qualification") return;
    onEvidence?.(evidence);
    if (trialsApi) {
      publishQueue.current = publishQueue.current
        .then(() => trialsApi.publishAggregate(evidence))
        .catch(() => undefined);
    }
  }, [evidence, onEvidence, profile, trialsApi]);

  if (profile !== "qualification") return null;
  const emit = (event: EventWithoutTimestamp) => dispatch({ event: { ...event, at: now() } as TouchTrialEvent });
  const active = state.trials.activeTesterNumber !== null;
  const record = (outcome: "success" | "failure") => {
    if (!active || pendingTouch === null || !sameContext(pendingTouch.context, requestedContext)) return;
    const { context, half } = pendingTouch;
    setPendingTouch(null);
    if (outcome === "success") emit({ type: "record", ...context, outcome, half, hand });
    else emit({ type: "record", ...context, outcome, failureCategory: failureCategory as Exclude<TouchTrialFailureCategory, "palm-command-commit" | "wake-command-commit">, half, hand });
  };
  const canRecordContext = active && contextApplied;

  return <section ref={collectorRef} aria-label="Touch qualification collector" data-qualification-diagnostics="touch-trials">
    <p aria-live="polite">{active ? `Tester ${state.trials.activeTesterNumber}` : "No active tester"}</p>
    <button type="button" onClick={() => emit({ type: "start-tester" })} disabled={!contextApplied || state.trials.testers.length >= 5}>Start Tester</button>
    <button type="button" onClick={() => emit({ type: "reset-tester" })} disabled={!active}>Reset Tester</button>

    <label>Select Workflow
      <select value={workflow} onChange={(event) => { setWorkflow(event.currentTarget.value as TouchTrialWorkflow); setPendingTouch(null); }}>
        {touchTrialWorkflows.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
    </label>
    <label>Select Layout Fixture
      <select value={layoutFixture} onChange={(event) => { setLayoutFixture(event.currentTarget.value as QualificationLayoutFixtureId); setPendingTouch(null); }}>
        {qualificationLayoutFixtureIds.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
    </label>
    <button type="button" onClick={() => { if (appliedContext) emit({ type: "reset-workflow", ...appliedContext }); }} disabled={!canRecordContext}>Reset Workflow</button>

    <fieldset disabled={!canRecordContext}>
      <legend>Touching hand</legend>
      {touchTrialHands.map((item) => <label key={item}><input type="radio" name="touch-hand" checked={hand === item} onChange={() => setHand(item)} />{item === "left" ? "Left hand" : "Right hand"}</label>)}
    </fieldset>
    <p aria-live="polite">{!contextApplied ? "Selected trial context is not applied" : pendingTouch === null ? "Touch a trial target to classify the next result" : "Touch classified for the next result"}</p>
    <button type="button" onClick={() => record("success")} disabled={!active || pendingTouch === null}>Success</button>

    <label>Failure Category
      <select value={failureCategory} onChange={(event) => setFailureCategory(event.currentTarget.value as TouchTrialFailureCategory)}>
        {touchTrialFailureCategories.filter((item) => !item.endsWith("command-commit")).map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
    </label>
    <button type="button" onClick={() => record("failure")} disabled={!active || pendingTouch === null}>Record Failure</button>
    <button type="button" onClick={() => { if (appliedContext) emit({ type: "palm-contact", ...appliedContext, commandCommitted: false }); }} disabled={!canRecordContext}>Palm Contact</button>
    <button type="button" onClick={() => { if (appliedContext) emit({ type: "command-commit", ...appliedContext, kind: "palm" }); }} disabled={!canRecordContext}>Palm Command Commit</button>
    <button type="button" onClick={() => { if (appliedContext) emit({ type: "wake-contact", ...appliedContext, commandCommitted: false }); }} disabled={!canRecordContext}>Wake Contact</button>
    <button type="button" onClick={() => { if (appliedContext) emit({ type: "command-commit", ...appliedContext, kind: "wake" }); }} disabled={!canRecordContext}>Wake Command Commit</button>
  </section>;
}

function qualificationTrialsApiFromWindow(): QualificationTrialsApi | undefined {
  return (window as unknown as { walltouchQualificationTrials?: QualificationTrialsApi }).walltouchQualificationTrials;
}
