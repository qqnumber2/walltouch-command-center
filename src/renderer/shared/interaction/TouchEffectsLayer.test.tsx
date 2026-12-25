import { act, fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import { TouchEffectsLayer } from "./TouchEffectsLayer";
import type { TouchEffectsMode } from "./touchEffectsEngine";
import { installWindowWakeGuard } from "./WakeGuard";

const callbacks = new Map<number, FrameRequestCallback>();
let nextFrame = 0;
const context = { clearRect: vi.fn(), setTransform: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), arc: vi.fn(),
  closePath: vi.fn(), save: vi.fn(), restore: vi.fn(), fill: vi.fn(), quadraticCurveTo: vi.fn() };

function Fixture({ mode = "lightning", disabled = false, scope = "preview" }: { mode?: TouchEffectsMode; disabled?: boolean; scope?: "home" | "preview" }) {
  const ref = useRef<HTMLDivElement>(null);
  return <div ref={ref} data-testid="surface" data-touch-effects-preview={scope === "preview" ? "" : undefined}>
    <div data-testid="background">Background</div><input aria-label="Secret" type="password" />
    <div data-studio-board><canvas data-testid="board" data-wt-contact-owner="studio-home-drawing" /></div>
    <button data-testid="button">A control</button>
    <div data-portrait-dock><button data-testid="dock">Home</button></div>
    <div data-route-swipe-handle data-testid="swipe-handle">Swipe</div>
    <div className="wt-touch-keyboard" hidden><button data-testid="key">A</button></div>
    <div data-touch-effects-exclude data-testid="excluded">Excluded</div>
    <dialog data-testid="dialog"><button data-testid="dialog-control">Done</button></dialog>
    <TouchEffectsLayer targetRef={ref} mode={mode} scope={scope} disabled={disabled} />
  </div>;
}
function pointer(target: Element, type: string, x = 20, id = 1, pointerType = "touch") {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { pointerId: id, pointerType, isPrimary: id === 1, clientX: x, clientY: 30, buttons: 1 });
  fireEvent(target, event);
  expect(event.defaultPrevented).toBe(false);
}
beforeEach(() => {
  callbacks.clear(); nextFrame = 0;
  vi.clearAllMocks();
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { callbacks.set(++nextFrame, callback); return nextFrame; });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(id => { callbacks.delete(id); });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, top: 0, left: 0, right: 500, bottom: 300, width: 500, height: 300, toJSON: () => ({}) });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.documentElement.removeAttribute("data-touch-keyboard-open"); });

it("has no idle RAF, paints a real stroke without canceling input, and stops after expiry", () => {
  let now = 100;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const view = render(<Fixture />);
  expect(callbacks.size).toBe(0);
  const surface = view.getByTestId("background");
  pointer(surface, "pointerdown"); pointer(surface, "pointermove", 60);
  expect(callbacks.size).toBe(1);
  const frame = [...callbacks.values()][0]; callbacks.clear(); frame(performance.now() + 10);
  expect(context.stroke).toHaveBeenCalled();
  now = 500;
  const last = [...callbacks.values()][0]; callbacks.clear(); last(now);
  expect(callbacks.size).toBe(0);
});

it.each(["ink", "silver"] as const)("paints %s taps and trails, leaves handwriting alone, and stops when faded", mode => {
  let now = 100;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const view = render(<Fixture mode={mode} scope="home" />);
  const board = view.getByTestId("board");
  pointer(board, "pointerdown");
  pointer(board, "pointermove", 60);
  pointer(board, "pointerup", 60);
  expect(callbacks.size).toBe(0);
  const button = view.getByTestId("button");
  pointer(button, "pointerdown", 20);
  paintFrame();
  expect(context.fill).toHaveBeenCalled();
  context.quadraticCurveTo.mockClear();
  now += 30;
  pointer(button, "pointermove", 95);
  pointer(button, "pointerup", 95);
  paintFrame();
  expect(context.quadraticCurveTo).toHaveBeenCalled();
  expect(context.closePath).toHaveBeenCalledOnce();
  now += 500;
  paintFrame();
  expect(callbacks.size).toBe(0);
});

it.each(["lightning", "ink", "silver"] as const)("clears active %s and admits no decoration while blacked out", mode => {
  const view = render(<Fixture mode={mode} />);
  pointer(view.getByTestId("background"), "pointerdown");
  expect(callbacks.size).toBe(1);
  act(() => { document.documentElement.dataset.walltouchBlackout = "true"; window.dispatchEvent(new Event("walltouch:blackout")); });
  expect(callbacks.size).toBe(0);
  pointer(view.getByTestId("background"), "pointerdown");
  expect(callbacks.size).toBe(0);
  act(() => { delete document.documentElement.dataset.walltouchBlackout; window.dispatchEvent(new Event("walltouch:blackout")); });
});

it("clears only the previous painted region instead of the entire display", () => {
  vi.spyOn(performance, "now").mockReturnValue(100);
  const view = render(<Fixture />);
  pointer(view.getByTestId("background"), "pointerdown", 80);
  pointer(view.getByTestId("background"), "pointermove", 100);
  let frame = [...callbacks.values()][0]; callbacks.clear(); frame(100);
  context.clearRect.mockClear();
  frame = [...callbacks.values()][0]; callbacks.clear(); frame(110);
  expect(context.clearRect).toHaveBeenCalled();
  const [, , width, height] = context.clearRect.mock.calls.at(-1)!;
  expect(width * height).toBeLessThan(500 * 300 / 2);
});

it("keeps native move points when the RAF frame timestamp precedes the pointer handler", () => {
  let now = 100;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const view = render(<Fixture />); const surface = view.getByTestId("background");
  pointer(surface, "pointerdown", 20);
  now = 112;
  pointer(surface, "pointermove", 80);
  // Chromium delivers native pointermove before RAF, whose timestamp refers
  // to the earlier frame start rather than callback execution time.
  const frame = [...callbacks.values()][0]; callbacks.clear(); frame(100);
  expect(context.lineTo).toHaveBeenCalledWith(80, 30);
  now = 128;
  pointer(surface, "pointermove", 140);
  const next = [...callbacks.values()][0]; callbacks.clear(); next(116);
  expect(context.lineTo).toHaveBeenCalledWith(140, 30);
  pointer(surface, "pointerup", 140);
  now = 429;
  const expired = [...callbacks.values()][0]; callbacks.clear(); expired(416);
  expect(callbacks.size).toBe(0);
});

it.each(["off", "disabled", "excluded", "mouse-home"])("does not animate excluded %s contact", reason => {
  const view = render(<Fixture mode={reason === "off" ? "off" : "lightning"} disabled={reason === "disabled"} scope={reason === "mouse-home" ? "home" : "preview"} />);
  const target = reason === "excluded" ? view.getByTestId("excluded") : view.getByTestId("background");
  pointer(target, "pointerdown", 20, 1, reason === "mouse-home" ? "mouse" : "touch"); pointer(target, "pointermove", 70);
  expect(callbacks.size).toBe(0);
});

it("clears immediately on second contact and preference disable", () => {
  const view = render(<Fixture />); const target = view.getByTestId("background");
  pointer(target, "pointerdown"); expect(callbacks.size).toBe(1);
  pointer(target, "pointerdown", 30, 2); expect(callbacks.size).toBe(0);
  pointer(target, "pointerup"); pointer(target, "pointerup", 30, 2);
  pointer(target, "pointerdown"); fireEvent.scroll(target); expect(callbacks.size).toBe(1);
  pointer(target, "pointerup"); pointer(target, "pointerdown");
  view.rerender(<Fixture disabled />); expect(callbacks.size).toBe(0);
});

it("does not join separate strokes with a lightning segment", () => {
  const view = render(<Fixture />); const target = view.getByTestId("background");
  pointer(target, "pointerdown", 20); pointer(target, "pointermove", 50); pointer(target, "pointerup", 50);
  pointer(target, "pointerdown", 110); pointer(target, "pointermove", 130);
  const frame = [...callbacks.values()][0]; callbacks.clear(); frame(performance.now() + 1);
  expect(context.moveTo.mock.calls.every(call => call[0] >= 110)).toBe(true);
});

it.each(["(prefers-reduced-motion: reduce)", "(forced-colors: active)"])("stops an active pen stroke on live %s changes", queryName => {
  let notify = (): void => undefined;
  const query = { matches: false, addEventListener: (_type: string, listener: () => void) => { notify = listener; }, removeEventListener: () => undefined };
  vi.stubGlobal("matchMedia", (name: string) => name === queryName ? query : { matches: false, addEventListener: () => undefined, removeEventListener: () => undefined });
  const view = render(<Fixture />);
  pointer(view.getByTestId("background"), "pointerdown", 20, 1, "pen"); expect(callbacks.size).toBe(1);
  act(() => { query.matches = true; notify(); });
  expect(callbacks.size).toBe(0);
  expect(view.container.querySelector("[data-touch-effects-layer]")).toHaveAttribute("data-touch-effects-paused", "true");
});

it("keeps a passive trail during pager dragging and settling", async () => {
  const view = render(<Fixture scope="home" />); const target = view.getByTestId("background");
  pointer(target, "pointerdown");
  await act(async () => { target.setAttribute("data-route-pager-phase", "dragging"); });
  expect(callbacks.size).toBe(1);
  const drag = new Event("pointermove", { bubbles: true, cancelable: true });
  Object.assign(drag, { pointerId: 1, pointerType: "touch", clientX: 120, clientY: 30 });
  drag.preventDefault(); fireEvent(target, drag);
  expect(callbacks.size).toBe(1);
  await act(async () => { target.setAttribute("data-route-pager-phase", "settling"); });
  expect(callbacks.size).toBe(1);
});

function touch(target: Element, type: string, x: number, identifier = 17, prevented = false) {
  const contact = { identifier, clientX: x, clientY: 30, target };
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { touches: type === "touchend" || type === "touchcancel" ? [] : [contact], changedTouches: [contact] });
  if (prevented) event.preventDefault();
  fireEvent(target, event);
  expect(event.defaultPrevented).toBe(prevented);
}

function paintFrame() {
  const callback = [...callbacks.values()][0];
  expect(callback).toBeDefined();
  callbacks.clear();
  callback(performance.now());
}

it("follows admitted native touch scrolling after pointercancel without canceling the scroll", () => {
  const view = render(<Fixture scope="home" />);
  const target = view.getByTestId("background");
  pointer(target, "pointerdown", 20);
  touch(target, "touchstart", 20);
  pointer(target, "pointercancel", 20);
  fireEvent.scroll(target);
  touch(target, "touchmove", 70);
  touch(target, "touchmove", 120, 17, true); // Widget-to-page handoff owns preventDefault.
  paintFrame();
  expect(context.lineTo).toHaveBeenCalledWith(120, 30);
  touch(target, "touchend", 120);
  context.lineTo.mockClear();
  touch(target, "touchmove", 160);
  paintFrame();
  expect(context.lineTo).not.toHaveBeenCalledWith(160, 30);
});

it.each(["button", "dock", "swipe-handle", "key", "board"])("decorates %s drags without stealing their input", name => {
  const view = render(<Fixture scope="home" />);
  const target = view.getByTestId(name);
  if (name === "key") target.parentElement!.hidden = false;
  pointer(target, "pointerdown", 20); pointer(target, "pointermove", 80);
  paintFrame();
  expect(context.lineTo).toHaveBeenCalledWith(80, 30);
});

it("keeps subtle feedback following a drag after the initial tap expires", () => {
  let now = 100;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const view = render(<Fixture mode="subtle" />);
  const target = view.getByTestId("background");
  pointer(target, "pointerdown", 20); touch(target, "touchstart", 20);
  pointer(target, "pointercancel", 20);
  now = 500;
  touch(target, "touchmove", 120);
  paintFrame();
  expect(context.arc.mock.calls.some(call => call[0] === 120 && call[1] === 30)).toBe(true);
});

it("does not restart after touchcancel or a rejected wake contact", () => {
  const removeGuard = installWindowWakeGuard({ onWakeGeneration: listener => {
    listener({ generation: 1, mode: "consume-next" });
    return () => undefined;
  } });
  try {
    const view = render(<Fixture />);
    const target = view.getByTestId("background");
    const down = new Event("pointerdown", { bubbles: true, cancelable: true });
    Object.assign(down, { pointerId: 1, pointerType: "touch", isPrimary: true, clientX: 20, clientY: 30 });
    fireEvent(target, down);
    expect(down.defaultPrevented).toBe(true);
    touch(target, "touchstart", 20); touch(target, "touchmove", 70);
    expect(callbacks.size).toBe(0);
    const end = new Event("pointerup", { bubbles: true, cancelable: true });
    Object.assign(end, { pointerId: 1, clientX: 70, clientY: 30 }); fireEvent(target, end);
    touch(target, "touchend", 70);
    pointer(target, "pointerdown"); touch(target, "touchstart", 20);
    expect(callbacks.size).toBe(1);
    touch(target, "touchcancel", 20); touch(target, "touchmove", 70);
    expect(callbacks.size).toBe(0);
  } finally { removeGuard(); }
});

it("places decoration in the touched dialog or keyboard top layer", () => {
  const view = render(<Fixture scope="home" />);
  const dialog = view.getByTestId("dialog");
  dialog.setAttribute("open", "");
  pointer(view.getByTestId("dialog-control"), "pointerdown");
  expect(dialog.querySelector("[data-touch-effects-canvas]")).not.toBeNull();
  pointer(view.getByTestId("dialog-control"), "pointerup");
  dialog.removeAttribute("open");
  view.getByTestId("key").parentElement!.hidden = false;
  pointer(view.getByTestId("key"), "pointerdown");
  expect(view.getByTestId("key").parentElement?.querySelector("[data-touch-effects-canvas]")).not.toBeNull();
});

it("keeps a live stroke through top-layer open, close and removal", () => {
  const view = render(<TouchEffectsLayer scope="app" mode="lightning" />);
  const dialog = document.createElement("dialog");
  const keyboard = document.createElement("section");
  keyboard.className = "wt-touch-keyboard";
  document.body.append(dialog);
  try {
    pointer(document.body, "pointerdown", 20);
    pointer(document.body, "pointermove", 50);
    dialog.setAttribute("open", "");
    act(paintFrame);
    expect(dialog.querySelector("[data-touch-effects-canvas]")).not.toBeNull();
    pointer(document.body, "pointermove", 80);
    dialog.append(keyboard);
    act(paintFrame);
    expect(keyboard.querySelector("[data-touch-effects-canvas]")).not.toBeNull();
    keyboard.remove();
    act(paintFrame);
    expect(dialog.querySelector("[data-touch-effects-canvas]")).not.toBeNull();
    dialog.removeAttribute("open");
    act(paintFrame);
    expect(document.body.querySelector(":scope > [data-touch-effects-layer='app']")).not.toBeNull();
    pointer(document.body, "pointermove", 120);
    act(paintFrame);
    expect(context.lineTo).toHaveBeenCalledWith(120, 30);
  } finally { view.unmount(); dialog.remove(); keyboard.remove(); }
});
