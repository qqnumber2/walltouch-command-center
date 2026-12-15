/** Prefer unaligned hardware samples without handling the same movement twice.
 * Fall back per contact, rather than merely testing for browser API support. */
export function listenForImmediatePointerMove(target: EventTarget, move: (event: PointerEvent) => void): () => void {
  const rawContacts = new Set<number>();
  const reset = (event: Event): void => { rawContacts.delete((event as PointerEvent).pointerId); };
  const raw = (event: Event): void => {
    rawContacts.add((event as PointerEvent).pointerId);
    move(event as PointerEvent);
  };
  const fallback = (event: Event): void => {
    if (!rawContacts.has((event as PointerEvent).pointerId)) move(event as PointerEvent);
  };
  const clear = (): void => rawContacts.clear();
  target.addEventListener("pointerrawupdate", raw);
  target.addEventListener("pointermove", fallback);
  for (const type of ["pointerdown", "pointerup", "pointercancel", "lostpointercapture"]) target.addEventListener(type, reset);
  target.addEventListener("blur", clear);
  return () => {
    target.removeEventListener("pointerrawupdate", raw);
    target.removeEventListener("pointermove", fallback);
    for (const type of ["pointerdown", "pointerup", "pointercancel", "lostpointercapture"]) target.removeEventListener(type, reset);
    target.removeEventListener("blur", clear);
    clear();
  };
}
