export const blackoutEvent = "walltouch:blackout";

export function startBlackout(): void {
  if (document.documentElement.dataset.walltouchBlackout === "true" || document.documentElement.dataset.walltouchWakeInput === "true") return;
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const dialog = document.createElement("dialog");
  dialog.className = "screen-blackout";
  dialog.setAttribute("aria-label", "Screen blacked out. Touch anywhere or press Escape to wake.");
  document.body.append(dialog);
  let waking = false;
  let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
  const pointers = new Set<number>();
  const keys = new Set<string>();
  let touches = 0;
  let mouseHeld = false;
  const events = ["pointerdown", "pointermove", "pointerup", "pointercancel", "touchstart", "touchmove", "touchend", "touchcancel", "mousedown", "mouseup", "click", "dblclick", "contextmenu", "keydown", "keyup", "wheel"];
  const signal = (active: boolean) => {
    document.documentElement.dataset.walltouchBlackout = String(active);
    window.dispatchEvent(new CustomEvent(blackoutEvent, { detail: { active } }));
  };
  const dispose = () => {
    events.forEach(name => window.removeEventListener(name, consume, true));
    window.removeEventListener("blur", blur);
    window.removeEventListener("walltouch:guarded-pointer", guardedPointer);
    dialog.remove();
    document.documentElement.dataset.walltouchWakeInput = "false";
    window.dispatchEvent(new Event("walltouch:wake-input"));
  };
  const release = () => {
    if (cleanupTimer !== undefined) return;
    cleanupTimer = setTimeout(dispose, 500);
  };
  const hold = () => { clearTimeout(cleanupTimer); cleanupTimer = undefined; };
  const blur = () => {
    pointers.clear(); keys.clear(); touches = 0; mouseHeld = false;
    if (waking) release();
  };
  const wake = () => {
    if (waking) return;
    waking = true;
    dialog.close?.();
    dialog.remove();
    signal(false);
    const focusTarget = previous?.isConnected ? previous : document.querySelector<HTMLElement>(".quick-settings-trigger__button");
    focusTarget?.focus({ preventScroll: true });
  };
  function consume(event: Event): void {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "keydown") {
      if ((event as KeyboardEvent).key === "Escape") { pointers.clear(); touches = 0; mouseHeld = false; }
      keys.add((event as KeyboardEvent).code || (event as KeyboardEvent).key);
      hold();
    }
    if (event.type === "keyup") keys.delete((event as KeyboardEvent).code || (event as KeyboardEvent).key);
    if (event.type === "pointerdown") {
      // A new primary contact also recovers an orphaned pointer after a device
      // disconnect or a lost release outside this window.
      if (waking && (event as PointerEvent).isPrimary) pointers.clear();
      hold(); pointers.add((event as PointerEvent).pointerId);
    }
    if (["pointerup", "pointercancel"].includes(event.type)) pointers.delete((event as PointerEvent).pointerId);
    if (event.type.startsWith("touch")) {
      touches = (event as TouchEvent).touches.length;
      if (touches) hold();
    }
    if (event.type === "mousedown") { mouseHeld = true; hold(); }
    if (event.type === "mouseup") mouseHeld = false;
    // Touch activation commits on pointerup, before Chromium emits its
    // compatibility mousedown. Only a new contact should wake the blackout;
    // real mouse contacts already arrive as pointerdown in Electron.
    if (["pointerdown", "touchstart", "keydown"].includes(event.type)) wake();
    if (waking && pointers.size === 0 && keys.size === 0 && touches === 0 && !mouseHeld) release();
  }
  const guardedPointer = (event: Event) => {
    const pointer = (event as CustomEvent<PointerEvent>).detail;
    if (pointer instanceof Event) consume(pointer);
  };
  events.forEach(name => window.addEventListener(name, consume, { capture: true, passive: false }));
  window.addEventListener("blur", blur);
  window.addEventListener("walltouch:guarded-pointer", guardedPointer);
  dialog.addEventListener("cancel", event => { event.preventDefault(); wake(); release(); });
  document.documentElement.dataset.walltouchWakeInput = "true";
  window.dispatchEvent(new Event("walltouch:wake-input"));
  signal(true);
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.open = true;
}

export function applySoftwareBrightness(percent: number): void {
  document.documentElement.style.setProperty("--screen-dim-opacity", String(1 - percent / 100));
}
