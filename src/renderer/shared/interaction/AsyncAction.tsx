import { useEffect, useRef, useState } from "react";
import { interactionDefinition } from "./definition";
import { Pressable } from "./Pressable";
import "./interaction.css";

export interface AsyncActionProps {
  run: () => Promise<void> | void;
  idleLabel: string;
  pendingLabel: string;
  successLabel: string;
  failureLabel: string;
}

type AsyncState = "idle" | "pending" | "success" | "failure";

export function AsyncAction({ run, idleLabel, pendingLabel, successLabel, failureLabel }: AsyncActionProps) {
  const [state, setState] = useState<AsyncState>("idle");
  const [announcement, setAnnouncement] = useState("");
  const stateRef = useRef<AsyncState>("idle");
  const successTimerRef = useRef<number | null>(null);
  const lastFailureAnnouncementRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => () => {
    mountedRef.current = false;
    if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
  }, []);

  const start = (): void => {
    if (stateRef.current === "pending" || stateRef.current === "success") return;
    const now = Date.now();
    if (stateRef.current === "failure"
      && lastFailureAnnouncementRef.current !== null
      && now - lastFailureAnnouncementRef.current >= interactionDefinition.failureAnnouncementDebounceMs) {
      setAnnouncement("");
    }
    stateRef.current = "pending";
    setState("pending");

    let operation: Promise<void>;
    try {
      operation = Promise.resolve(run());
    } catch (error) {
      operation = Promise.reject(error);
    }
    void operation.then(() => {
      if (!mountedRef.current) return;
      stateRef.current = "success";
      setState("success");
      setAnnouncement(successLabel);
      successTimerRef.current = window.setTimeout(() => {
        successTimerRef.current = null;
        if (!mountedRef.current) return;
        stateRef.current = "idle";
        setState("idle");
        setAnnouncement("");
      }, interactionDefinition.asyncSuccessHoldMs);
    }, () => {
      if (!mountedRef.current) return;
      stateRef.current = "failure";
      setState("failure");
      const failureTime = Date.now();
      if (lastFailureAnnouncementRef.current === null
        || failureTime - lastFailureAnnouncementRef.current >= interactionDefinition.failureAnnouncementDebounceMs) {
        lastFailureAnnouncementRef.current = failureTime;
        setAnnouncement(failureLabel);
      }
    });
  };

  const buttonLabel = state === "idle"
    ? idleLabel
    : state === "pending"
      ? pendingLabel
      : state === "success"
        ? successLabel
        : "Retry";

  return (
    <span className="wt-async-action-wrap">
      <Pressable
        className="wt-async-action"
        disabled={state === "pending" || state === "success"}
        aria-busy={state === "pending" ? "true" : undefined}
        feedback={state === "failure" ? "failure" : "commit"}
        onClick={start}
      >
        {buttonLabel}
      </Pressable>
      {state === "failure" && <span className="wt-async-failure">{failureLabel}</span>}
      <span className="wt-live-region" role="status" aria-live="polite" aria-atomic="true">{announcement}</span>
    </span>
  );
}
