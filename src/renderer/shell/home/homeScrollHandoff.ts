interface HomeTouchSession {
  identifier: number;
  startX: number;
  startY: number;
  lastY: number;
  target: Element;
  widget: HTMLElement;
  owner: HTMLElement | null;
}

const protectedTouchTarget = "input, select, textarea, [contenteditable]:not([contenteditable='false']), [role='slider'], [role='spinbutton'], [role='combobox'], canvas, [data-board-scroll-owner], .excalidraw, .home-widget-manipulation-handle, .wt-arrange-handle, [data-route-swipe-handle], dialog, [role='dialog'], [role='alertdialog'], [data-modal-sheet]";

/** Native widget panning owns ordinary gestures. Only a gesture that starts at
 * an existing widget boundary is handed to a scrollable ancestor explicitly. */
export function installHomeScrollHandoff(host: HTMLElement): () => void {
  let session: HomeTouchSession | null = null;
  let admittedPointer = false;
  const reset = (): void => { session = null; admittedPointer = false; };
  const onPointerDown = (event: PointerEvent): void => {
    // The window wake guard stops rejected pointerdowns before this listener.
    // A subsequent TouchEvent must not bypass that existing admission boundary.
    admittedPointer = event.pointerType === "touch" && event.isPrimary !== false && !event.defaultPrevented;
  };
  const onTouchStart = (event: TouchEvent): void => {
    const admitted = admittedPointer;
    reset();
    if (!admitted || event.touches.length !== 1 || isBlocked(host)) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest(protectedTouchTarget)) return;
    const widget = target.closest<HTMLElement>(".home-widget-card") ?? target.closest<HTMLElement>(".today-module");
    if (!widget || !host.contains(widget)) return;
    const contact = event.touches[0];
    session = { identifier: contact.identifier, startX: contact.clientX, startY: contact.clientY, lastY: contact.clientY, target, widget, owner: null };
  };
  const onTouchMove = (event: TouchEvent): void => {
    const current = session;
    if (!current) return;
    if (event.touches.length !== 1 || event.touches[0].identifier !== current.identifier
      || !event.cancelable || isBlocked(host) || !host.contains(current.target)) {
      reset();
      return;
    }
    const contact = event.touches[0];
    if (!current.owner) {
      const dx = contact.clientX - current.startX;
      const dy = contact.clientY - current.startY;
      if (Math.max(Math.abs(dx), Math.abs(dy)) <= 8) return;
      // Make one decision before native panning begins. Never take over an
      // ongoing native scroll, diagonal gesture, or horizontal page swipe.
      if (Math.abs(dy) <= Math.abs(dx) * 1.35) { reset(); return; }
      const inner = findWidgetScroller(current.target, current.widget);
      const delta = -dy;
      if (!inner || canScroll(inner, delta)) { reset(); return; }
      current.owner = findScrollableAncestor(inner, delta);
      if (!current.owner) { reset(); return; }
    }
    event.preventDefault();
    const delta = current.lastY - contact.clientY;
    current.lastY = contact.clientY;
    const maximum = current.owner.scrollHeight - current.owner.clientHeight;
    current.owner.scrollTop = Math.max(0, Math.min(maximum, current.owner.scrollTop + delta));
  };

  host.addEventListener("pointerdown", onPointerDown, true);
  host.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
  host.addEventListener("touchmove", onTouchMove, { capture: true, passive: false });
  host.addEventListener("touchend", reset, true);
  host.addEventListener("touchcancel", reset, true);
  window.addEventListener("blur", reset);
  return () => {
    reset();
    host.removeEventListener("pointerdown", onPointerDown, true);
    host.removeEventListener("touchstart", onTouchStart, true);
    host.removeEventListener("touchmove", onTouchMove, true);
    host.removeEventListener("touchend", reset, true);
    host.removeEventListener("touchcancel", reset, true);
    window.removeEventListener("blur", reset);
  };
}

function isScrollable(element: HTMLElement): boolean {
  return element.scrollHeight > element.clientHeight + 1
    && /^(auto|scroll)$/.test(getComputedStyle(element).overflowY);
}

function canScroll(element: HTMLElement, delta: number): boolean {
  return delta > 0 ? element.scrollTop < element.scrollHeight - element.clientHeight - 1 : element.scrollTop > 1;
}

function findWidgetScroller(target: Element, widget: HTMLElement): HTMLElement | null {
  for (let element: Element | null = target; element; element = element.parentElement) {
    if (element instanceof HTMLElement && isScrollable(element)) return element;
    if (element === widget) break;
  }
  return null;
}

function findScrollableAncestor(inner: HTMLElement, delta: number): HTMLElement | null {
  for (let element = inner.parentElement; element; element = element.parentElement) {
    if (isScrollable(element) && canScroll(element, delta)) return element;
  }
  return null;
}

function isBlocked(host: HTMLElement): boolean {
  if (host.closest('[data-home-editing="true"], [inert], [hidden], [aria-hidden="true"]')
    || document.documentElement.hasAttribute("data-touch-keyboard-open")) return true;
  return Array.from(document.querySelectorAll("dialog[open], [role='dialog'][aria-modal='true'], [role='alertdialog'], .sheet-backdrop, [data-modal-sheet]")).some(modal => {
    if (modal.closest('[inert], [hidden], [aria-hidden="true"], [data-route-page-active="false"]')) return false;
    const style = getComputedStyle(modal);
    return style.display !== "none" && style.visibility !== "hidden" && style.visibility !== "collapse";
  });
}
