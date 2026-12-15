import { ChevronDown, Settings, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, type JSX, type PointerEvent as ReactPointerEvent } from "react";
import { Pressable } from "../../shared/interaction/Pressable";
import "./quick-settings-trigger.css";

const pullCommitCssPx = 60;
const verticalDominance = 1.35;

interface PullSession {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
}

export interface QuickSettingsTriggerProps {
  readonly onOpen: () => void;
  readonly disabled?: boolean;
  readonly icon?: "sliders" | "settings";
}

export function QuickSettingsTrigger({ onOpen, disabled = false, icon = "sliders" }: QuickSettingsTriggerProps): JSX.Element {
  const sessionRef = useRef<PullSession | null>(null);

  useEffect(() => {
    if (disabled) sessionRef.current = null;
  }, [disabled]);

  useEffect(() => {
    const cancelForeignContact = (event: PointerEvent): void => {
      const session = sessionRef.current;
      if (!session || event.pointerId === session.pointerId) return;
      if (event.pointerType === "touch" || event.pointerType === "pen") sessionRef.current = null;
    };
    const cancel = (): void => { sessionRef.current = null; };
    const cancelWhenHidden = (): void => {
      if (document.visibilityState === "hidden") cancel();
    };
    window.addEventListener("pointerdown", cancelForeignContact, true);
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", cancelWhenHidden);
    return () => {
      window.removeEventListener("pointerdown", cancelForeignContact, true);
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", cancelWhenHidden);
    };
  }, []);

  const startPull = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (disabled || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
    if (!(event.target instanceof Element) || !event.target.closest(".quick-settings-trigger__button")) return;
    if (event.isPrimary === false || sessionRef.current) {
      sessionRef.current = null;
      return;
    }
    sessionRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY
    };
  };

  const trackPull = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const session = sessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    const deltaX = Math.abs(event.clientX - session.startX);
    const deltaY = event.clientY - session.startY;
    if (deltaY > 0 && deltaY >= deltaX) event.preventDefault();
  };

  const finishPull = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const session = sessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    sessionRef.current = null;
    if (disabled) return;
    const deltaX = Math.abs(event.clientX - session.startX);
    const deltaY = event.clientY - session.startY;
    if (deltaY >= pullCommitCssPx && deltaY >= deltaX * verticalDominance) onOpen();
  };

  const cancelPull = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (sessionRef.current?.pointerId === event.pointerId) sessionRef.current = null;
  };

  return <div
    className="quick-settings-trigger"
    data-testid="quick-settings-trigger"
    onPointerDown={startPull}
    onPointerMove={trackPull}
    onPointerUp={finishPull}
    onPointerCancel={cancelPull}
    onLostPointerCapture={(event) => {
      if (event.target === event.currentTarget) cancelPull(event);
    }}
  >
    <Pressable
      type="button"
      className="quick-settings-trigger__button"
      aria-label="Open quick settings"
      aria-haspopup="dialog"
      disabled={disabled}
      onClick={onOpen}
    >
      {icon === "settings" ? <Settings className="quick-settings-trigger__settings-icon" aria-hidden="true" /> : <SlidersHorizontal className="quick-settings-trigger__settings-icon" aria-hidden="true" />}
      <span>Quick settings</span>
      <ChevronDown className="quick-settings-trigger__chevron" aria-hidden="true" />
    </Pressable>
  </div>;
}
