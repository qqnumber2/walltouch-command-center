import { useRef, type RefObject } from "react";
import { minimumTargetCssPx } from "./definition";
import { usePointerSession } from "./usePointerSession";
import "./interaction.css";

export interface ArrangeHandleProps {
  enabled: boolean;
  onMove: (deltaPhysicalPx: Readonly<{ x: number; y: number }>) => void;
  label: string;
  dragTargetRef?: RefObject<HTMLElement | null>;
}

export function ArrangeHandle({ enabled, onMove, label, dragTargetRef }: ArrangeHandleProps) {
  const handleRef = useRef<HTMLButtonElement | null>(null);
  const clearDragTransform = (): void => clearTransform(dragTargetRef?.current ?? handleRef.current);
  const session = usePointerSession({
    kind: "arrange",
    disabled: !enabled,
    onCommit: (effect) => {
      clearDragTransform();
      if (effect.deltaPhysicalPx) onMove(effect.deltaPhysicalPx);
    },
    onDragFrame: (delta, element) => {
      const target = dragTargetRef?.current ?? element;
      setTransform(target, `translate3d(${delta.x / window.devicePixelRatio}px, ${delta.y / window.devicePixelRatio}px, 0)`);
    },
    onCancel: clearDragTransform
  });
  return (
    <button
      {...session.bind}
      ref={handleRef}
      className="wt-arrange-handle"
      type="button"
      disabled={!enabled}
      aria-label={label}
      style={{
        minHeight: minimumTargetCssPx,
        minWidth: minimumTargetCssPx,
        touchAction: enabled ? "none" : "manipulation"
      }}
    >
      {label}
    </button>
  );
}

function clearTransform(element: HTMLElement | null): void {
  if (element) element.style.transform = "";
}

function setTransform(element: HTMLElement, transform: string): void {
  element.style.transform = transform;
}
