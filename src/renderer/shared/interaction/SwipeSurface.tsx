import { useRef, type ReactNode } from "react";
import { Pressable } from "./Pressable";
import { usePointerSession } from "./usePointerSession";
import { applyEdgeResistance } from "./pointerSession";
import { interactionDefinition } from "./definition";
import "./interaction.css";
import { commitSwipeIfChanged } from "./semanticAudio";

export interface SwipeSurfaceProps {
  itemCount: number;
  index: number;
  onCommit: (index: number) => void;
  children: ReactNode;
  previousButton: ReactNode;
  nextButton: ReactNode;
}

export function SwipeSurface({ itemCount, index, onCommit, children, previousButton, nextButton }: SwipeSurfaceProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const commitIndex = (nextIndex: number): void => {
    commitSwipeIfChanged(window.wallTouch ?? window.wallTouchDock, index, nextIndex, onCommit);
  };
  const session = usePointerSession({
    kind: "swipe",
    disabled: itemCount <= 1,
    onCommit: (effect) => {
      if (effect.direction === undefined) return;
      resetSurface(surfaceRef.current);
      const nextIndex = Math.max(0, Math.min(itemCount - 1, index + effect.direction));
      commitIndex(nextIndex);
    },
    onDragFrame: (delta, element) => {
      const atStart = index <= 0 && delta.x > 0;
      const atEnd = index >= itemCount - 1 && delta.x < 0;
      const physicalX = atStart || atEnd ? applyEdgeResistance(delta.x) : delta.x;
      element.style.transition = "none";
      element.style.transform = `translate3d(${physicalX / window.devicePixelRatio}px, 0, 0)`;
    },
    onCancel: () => resetSurface(surfaceRef.current)
  });
  return (
    <div className="wt-swipe">
      <div
        {...session.bind}
        ref={surfaceRef}
        className="wt-swipe-surface"
        data-testid="swipe-surface"
        style={{ touchAction: "pan-y" }}
      >
        {children}
      </div>
      <nav className="wt-swipe-alternatives" aria-label="Page controls">
        <Pressable
          className="wt-swipe-alternative"
          disabled={index <= 0}
          onClick={() => commitIndex(index - 1)}
        >{previousButton}</Pressable>
        <Pressable
          className="wt-swipe-alternative"
          disabled={index >= itemCount - 1}
          onClick={() => commitIndex(index + 1)}
        >{nextButton}</Pressable>
      </nav>
    </div>
  );
}

function resetSurface(element: HTMLElement | null): void {
  if (!element) return;
  element.style.transition = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ? "none"
    : `transform ${interactionDefinition.routeTransitionMs}ms ease`;
  element.style.transform = "translate3d(0, 0, 0)";
}
