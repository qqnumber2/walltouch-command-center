import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { X } from "lucide-react";
import { createPortal } from "react-dom";
import { Pressable } from "../shared/interaction/Pressable";
import "./recipe-action-dialog.css";

export function RecipeActionDialog({ id, title, recipeTitle, closeLabel, host, trigger, onClose, children }: {
  id: string; title: string; recipeTitle: string; closeLabel: string;
  host: HTMLElement;
  trigger: RefObject<HTMLButtonElement | null>; onClose: () => void; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const panel = dialog.current;
    const returnTo = trigger.current;
    if (panel) {
      if (typeof panel.showModal === "function") panel.showModal();
      else panel.open = true;
      closeButton.current?.focus({ preventScroll: true });
    }
    return () => {
      if (panel?.open && typeof panel.close === "function") panel.close();
      if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
    };
  }, [trigger]);
  // Keep theme variables while avoiding recipe/cooking layout styles on the
  // dialog and the touch keyboard that portals into it.
  return createPortal(<dialog ref={dialog} id={id} className="recipe-action-dialog" aria-modal="true" aria-labelledby={`${id}-title`}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="recipe-action-dialog-header"><div><p>{recipeTitle}</p><h2 id={`${id}-title`}>{title}</h2></div>
      <Pressable ref={closeButton} type="button" className="secondary-button" aria-label={closeLabel} onClick={onClose}><X aria-hidden="true" /></Pressable>
    </header>
    <div className="recipe-action-dialog-content">{children}</div>
  </dialog>, host);
}
