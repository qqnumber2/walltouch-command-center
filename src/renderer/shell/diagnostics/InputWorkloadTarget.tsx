import { flushSync } from "react-dom";
import { useLayoutEffect, useRef, useState } from "react";
import type {
  InputWorkloadAction,
  InputWorkloadActionState,
  QualificationInputApi
} from "../../../shared/inputWorkloadContracts";
import { Pressable } from "../../shared/interaction/Pressable";
import { minimumTargetCssPx } from "../../shared/interaction/definition";
import { usePointerSession } from "../../shared/interaction/usePointerSession";

export interface InputWorkloadTargetProps {
  readonly api?: QualificationInputApi;
}

export function InputWorkloadTarget({ api: injectedApi }: InputWorkloadTargetProps) {
  const api = injectedApi ?? qualificationApiFromWindow();
  const shellApi = window.wallTouch;
  const targetRef = useRef<HTMLButtonElement | null>(null);
  const activeLeaseIdRef = useRef<string | null>(null);
  const pendingActionRef = useRef<InputWorkloadActionState | null>(null);
  const latestSequenceRef = useRef(0);
  const registrationGenerationRef = useRef(0);
  const mountedRef = useRef(true);
  const visualStateVersionRef = useRef(0);
  const completedReregistrationUsedRef = useRef(false);
  const [visualStateVersion, setVisualStateVersion] = useState(0);
  const [registrationStatus, setRegistrationStatus] = useState<"unavailable" | "registering" | "ready" | "invalidated">(
    api && shellApi ? "registering" : "unavailable"
  );
  const [swipeOffset, setSwipeOffset] = useState(0);
  const [expectedAction, setExpectedAction] = useState<InputWorkloadAction | null>(null);
  const [registrationAttempt, setRegistrationAttempt] = useState(0);

  const commitAction = (action: InputWorkloadAction, rendererEventTimestampMs: number): void => {
    const pending = pendingActionRef.current;
    if (!api || !pending || pending.action !== action || pending.leaseId !== activeLeaseIdRef.current) return;
    pendingActionRef.current = null;
    setExpectedAction(null);
    const nextVisualStateVersion = visualStateVersionRef.current + 1;
    visualStateVersionRef.current = nextVisualStateVersion;
    flushSync(() => setVisualStateVersion(nextVisualStateVersion));
    void api.acknowledge({
      leaseId: pending.leaseId,
      sequenceId: pending.sequenceId,
      rendererEventTimestampMs,
      visualStateVersion: nextVisualStateVersion
    }).catch(() => {
      if (mountedRef.current) setRegistrationStatus("invalidated");
    });
  };

  const targetSession = usePointerSession({
    kind: expectedAction === "swipe-left" || expectedAction === "swipe-right" ? "swipe" : "press",
    disabled: !api || registrationStatus !== "ready",
    onCommit: (effect, event) => {
      setSwipeOffset(0);
      const action = effect.direction === 1 ? "swipe-left" : effect.direction === -1 ? "swipe-right" : "tap";
      commitAction(action, event.timeStamp);
    },
    onDragFrame: (delta) => setSwipeOffset(delta.x / window.devicePixelRatio),
    onCancel: () => setSwipeOffset(0)
  });

  useLayoutEffect(() => {
    mountedRef.current = true;
    if (!api) return () => { mountedRef.current = false; };
    const unsubscribe = api.onWorkloadState((state) => {
      if (state.status === "ready") {
        activeLeaseIdRef.current = state.leaseId;
        pendingActionRef.current = null;
        setExpectedAction(null);
        latestSequenceRef.current = 0;
        setRegistrationStatus("ready");
        return;
      }
      if (state.status === "invalidated") {
        const hadActiveLease = activeLeaseIdRef.current !== null;
        const shouldReregister = hadActiveLease && (
          state.reason === "expired"
          || (state.reason === "completed" && !completedReregistrationUsedRef.current)
        );
        if (shouldReregister && state.reason === "completed") completedReregistrationUsedRef.current = true;
        registrationGenerationRef.current += 1;
        activeLeaseIdRef.current = null;
        pendingActionRef.current = null;
        setExpectedAction(null);
        setRegistrationStatus("invalidated");
        if (shouldReregister) setRegistrationAttempt((value) => value + 1);
        return;
      }
      if (state.leaseId !== activeLeaseIdRef.current || state.sequenceId <= latestSequenceRef.current) return;
      latestSequenceRef.current = state.sequenceId;
      pendingActionRef.current = state;
      flushSync(() => setExpectedAction(state.action));
    });
    return () => {
      mountedRef.current = false;
      registrationGenerationRef.current += 1;
      activeLeaseIdRef.current = null;
      pendingActionRef.current = null;
      unsubscribe();
    };
  }, [api]);

  useLayoutEffect(() => {
    if (!api) return;
    let disposed = false;
    if (!shellApi) return;

    const register = async (): Promise<void> => {
      const target = targetRef.current;
      if (!target || disposed) return;
      const rect = target.getBoundingClientRect();
      if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) || rect.x < 0 || rect.y < 0 || rect.width <= 0 || rect.height <= 0) return;
      const generation = ++registrationGenerationRef.current;
      setRegistrationStatus("registering");
      try {
        const display = await shellApi.getDisplayMetrics();
        if (disposed || generation !== registrationGenerationRef.current) return;
        if (!isQualificationScale(display.scaleFactor)) throw new Error("Unsupported qualification display scale");
        const result = await api.registerTarget({
          cssRect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          viewportCssSize: { width: window.innerWidth, height: window.innerHeight },
          displayId: display.displayId,
          scaleFactor: display.scaleFactor,
          devicePixelRatio: window.devicePixelRatio,
          layoutVersion: display.layoutVersion
        });
        if (disposed || generation !== registrationGenerationRef.current) return;
        activeLeaseIdRef.current = result.leaseId;
        pendingActionRef.current = null;
        latestSequenceRef.current = 0;
        setRegistrationStatus("ready");
      } catch {
        if (!disposed && generation === registrationGenerationRef.current) {
          activeLeaseIdRef.current = null;
          pendingActionRef.current = null;
          setRegistrationStatus("invalidated");
        }
      }
    };

    const onResize = (): void => { void register(); };
    window.addEventListener("resize", onResize);
    const unsubscribeMetrics = shellApi.onDisplayMetrics(onResize);
    void register();
    return () => {
      disposed = true;
      registrationGenerationRef.current += 1;
      window.removeEventListener("resize", onResize);
      unsubscribeMetrics();
    };
  }, [api, registrationAttempt, shellApi]);

  return (
    <section aria-label="Qualification input workload">
      <button
        {...targetSession.bind}
        ref={targetRef}
        type="button"
        data-testid="input-workload-target"
        data-registration-status={registrationStatus}
        data-expected-action={expectedAction ?? "none"}
        aria-label="Qualification press target"
        disabled={!api || registrationStatus !== "ready"}
        style={{
          minHeight: minimumTargetCssPx,
          minWidth: minimumTargetCssPx,
          touchAction: "pan-y",
          transform: `translate3d(${swipeOffset}px, 0, 0)`
        }}
      >Press or swipe target</button>
      <div
        data-testid="input-workload-swipe-surface"
        role="group"
        aria-label="Qualification swipe surface"
      >
        <Pressable
          aria-label="Swipe left"
          disabled={!api || registrationStatus !== "ready"}
          onClick={(event) => commitAction("swipe-left", event.timeStamp)}
        >Left</Pressable>
        <Pressable
          aria-label="Swipe right"
          disabled={!api || registrationStatus !== "ready"}
          onClick={(event) => commitAction("swipe-right", event.timeStamp)}
        >Right</Pressable>
      </div>
      <output data-testid="input-workload-visual-version" aria-live="polite">{visualStateVersion}</output>
    </section>
  );
}

function qualificationApiFromWindow(): QualificationInputApi | undefined {
  return (window as unknown as { walltouchQualificationInput?: QualificationInputApi }).walltouchQualificationInput;
}

function isQualificationScale(value: number): value is 1 | 1.25 | 1.5 {
  return value === 1 || value === 1.25 || value === 1.5;
}
