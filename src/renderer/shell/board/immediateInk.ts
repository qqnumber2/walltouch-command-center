import { listenForImmediatePointerMove } from "../../shared/interaction/immediatePointerMove";

interface InkStyle { enabled: boolean; color: string; width: number; opacity: number }
/** A transient live tip only. Excalidraw remains the sole owner of the document,
 * pressure curve, undo and persistence. Never intercept or synthesize its input. */
export function attachImmediateInk(host: HTMLElement, canvas: HTMLCanvasElement, readStyle: (event: PointerEvent) => InkStyle): () => void {
  const ctx = canvas.getContext("2d", { desynchronized: true });
  if (!ctx) return () => undefined;
  let contact: { id: number; x: number; y: number; bounds: DOMRect; style: InkStyle } | null = null;
  const pointers = new Set<number>();
  let dirty: { x: number; y: number; width: number; height: number } | null = null;
  let frame = 0;
  let spaceHeld = false;
  const erase = (): void => {
    if (dirty) ctx.clearRect(dirty.x, dirty.y, dirty.width, dirty.height);
    dirty = null;
  };
  const clear = (): void => {
    contact = null;
    cancelAnimationFrame(frame); frame = 0;
    erase();
  };
  const reset = (): void => { pointers.clear(); spaceHeld = false; clear(); };
  const down = (event: PointerEvent): void => {
    pointers.add(event.pointerId);
    if (pointers.size > 1) { clear(); return; }
    if (!(event.target instanceof HTMLCanvasElement) || !event.target.matches(".excalidraw__canvas.interactive")
      || !host.contains(event.target) || event.button !== 0 || spaceHeld || host.closest("[inert]")) return;
    const style = readStyle(event);
    if (!style.enabled || style.opacity <= 0) return;
    clear();
    canvas.style.filter = getComputedStyle(event.target).filter;
    const bounds = host.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(bounds.width * scale), height = Math.round(bounds.height * scale);
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.strokeStyle = style.color; ctx.fillStyle = style.color;
    ctx.lineWidth = style.width; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.globalAlpha = style.opacity;
    const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
    contact = { id: event.pointerId, x, y, bounds, style };
    const pad = style.width + 2;
    dirty = { x: x - pad, y: y - pad, width: pad * 2, height: pad * 2 };
    ctx.beginPath(); ctx.arc(x, y, style.width / 2, 0, Math.PI * 2); ctx.fill();
  };
  const move = (event: PointerEvent): void => {
    if (!contact || contact.id !== event.pointerId) return;
    if (!readStyle(event).enabled || spaceHeld || host.closest("[inert]")) { clear(); return; }
    erase();
    const samples = event.getCoalescedEvents?.() ?? [];
    const points = (samples.length ? samples : [event]).map(sample => ({ x: sample.clientX - contact!.bounds.left, y: sample.clientY - contact!.bounds.top }));
    const xs = [contact.x, ...points.map(p => p.x)], ys = [contact.y, ...points.map(p => p.y)];
    const pad = contact.style.width + 2;
    dirty = { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, width: Math.max(...xs) - Math.min(...xs) + pad * 2, height: Math.max(...ys) - Math.min(...ys) + pad * 2 };
    ctx.beginPath(); ctx.moveTo(contact.x, contact.y);
    for (const point of points) ctx.lineTo(point.x, point.y);
    ctx.stroke();
    const last = points[points.length - 1]; contact.x = last.x; contact.y = last.y;
  };
  const up = (event: PointerEvent): void => {
    pointers.delete(event.pointerId);
    if (contact?.id !== event.pointerId) return;
    contact = null;
    // The editor drains its queued input on release; retain the tip until that
    // paint has had an opportunity to reach the compositor.
    frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => { erase(); frame = 0; }); });
  };
  const cancel = (event: PointerEvent): void => { pointers.delete(event.pointerId); if (contact?.id === event.pointerId) clear(); };
  const hidden = (): void => { if (document.hidden) reset(); };
  const keyDown = (event: KeyboardEvent): void => { if (event.code === "Space") { spaceHeld = true; clear(); } };
  const keyUp = (event: KeyboardEvent): void => { if (event.code === "Space") spaceHeld = false; };
  window.addEventListener("pointerdown", down);
  const offMove = listenForImmediatePointerMove(window, move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("lostpointercapture", cancel);
  window.addEventListener("blur", reset);
  window.addEventListener("resize", reset);
  window.addEventListener("scroll", reset, true);
  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  document.addEventListener("visibilitychange", hidden);
  const offCancellation = window.wallTouch?.onInteractionCancellation(reset);
  return () => {
    reset(); offMove();
    window.removeEventListener("pointerdown", down);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("lostpointercapture", cancel);
    window.removeEventListener("blur", reset);
    window.removeEventListener("resize", reset);
    window.removeEventListener("scroll", reset, true);
    window.removeEventListener("keydown", keyDown);
    window.removeEventListener("keyup", keyUp);
    document.removeEventListener("visibilitychange", hidden);
    offCancellation?.();
  };
}
