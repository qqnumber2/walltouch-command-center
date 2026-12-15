import { useEffect, useRef, type JSX, type PointerEvent, type RefObject } from "react";

export interface WidgetManipulationDelta {
  readonly x: number;
  readonly y: number;
}

interface Props {
  label: string;
  disabled?: boolean;
  axis?: "both" | "horizontal" | "vertical";
  className?: string;
  targetRef?: RefObject<HTMLElement | null>;
  onStart?: () => void;
  onPreview(delta: WidgetManipulationDelta): void;
  onCommit(delta: WidgetManipulationDelta): void;
  onCancel(): void;
}

interface ActivePointer {
  pointerId: number;
  startX: number;
  startY: number;
  last: WidgetManipulationDelta;
  element: HTMLButtonElement;
}

/** A Home-only direct pointer handle. Deltas are always CSS pixels from PointerEvent.clientX/Y. */
export function WidgetManipulationHandle({ label, disabled = false, axis = "both", className, targetRef, onStart, onPreview, onCommit, onCancel }: Props): JSX.Element {
  const active = useRef<ActivePointer | null>(null);
  const callbacks = useRef({ onCancel });
  callbacks.current = { onCancel };

  useEffect(() => {
    const cancelForSecondContact = (event: globalThis.PointerEvent): void => {
      if (active.current && event.pointerId !== active.current.pointerId) cancel();
    };
    const cancelForBlur = (): void => cancel();
    const cancelForVisibility = (): void => { if (document.visibilityState === "hidden") cancel(); };
    window.addEventListener("pointerdown", cancelForSecondContact, true);
    window.addEventListener("blur", cancelForBlur);
    document.addEventListener("visibilitychange", cancelForVisibility);
    return () => {
      window.removeEventListener("pointerdown", cancelForSecondContact, true);
      window.removeEventListener("blur", cancelForBlur);
      document.removeEventListener("visibilitychange", cancelForVisibility);
      clearTarget();
      active.current = null;
    };
  }, []);

  const deltaFor = (event: PointerEvent<HTMLButtonElement>): WidgetManipulationDelta => ({
    x: axis === "vertical" ? 0 : event.clientX - (active.current?.startX ?? event.clientX),
    y: axis === "horizontal" ? 0 : event.clientY - (active.current?.startY ?? event.clientY)
  });

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>): void => {
    if (disabled || event.button !== 0 || !event.isPrimary) return;
    if (active.current && active.current.pointerId !== event.pointerId) {
      cancel();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    active.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, last: { x: 0, y: 0 }, element: event.currentTarget };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    onStart?.();
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>): void => {
    if (active.current?.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    const delta = deltaFor(event);
    active.current.last = delta;
    if (targetRef?.current) targetRef.current.style.transform = `translate3d(${delta.x}px, ${delta.y}px, 0)`;
    onPreview(delta);
  };
  const onPointerUp = (event: PointerEvent<HTMLButtonElement>): void => {
    if (active.current?.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    const delta = deltaFor(event);
    const element = active.current.element;
    active.current = null;
    clearTarget();
    element.releasePointerCapture?.(event.pointerId);
    onCommit(delta);
  };
  const onPointerCancel = (event: PointerEvent<HTMLButtonElement>): void => {
    if (active.current?.pointerId === event.pointerId) cancel();
  };

  return <button type="button" className={["home-widget-manipulation-handle", className].filter(Boolean).join(" ")} aria-label={label} title={`Drag to ${label.toLowerCase()}`} disabled={disabled}
    onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
    onLostPointerCapture={event => { if (active.current?.pointerId === event.pointerId) cancel(); }}
    style={{ minWidth: 48, minHeight: 48, touchAction: disabled ? "manipulation" : "none" }}><span aria-hidden="true">{label.split(" ", 1)[0]}</span></button>;

  function clearTarget(): void {
    if (targetRef?.current) targetRef.current.style.transform = "";
  }

  function cancel(): void {
    if (!active.current) return;
    active.current = null;
    clearTarget();
    callbacks.current.onCancel();
  }
}
