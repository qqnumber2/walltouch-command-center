import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installHomeScrollHandoff } from "./homeScrollHandoff";

function setScrollSize(element: HTMLElement, height: number, contentHeight: number): void {
  Object.defineProperties(element, {
    clientHeight: { configurable: true, value: height },
    scrollHeight: { configurable: true, value: contentHeight }
  });
  element.style.overflowY = "auto";
}

function touch(target: HTMLElement, type: string, x: number, y: number, options: { count?: number; cancelable?: boolean } = {}): Event {
  const event = new Event(type, { bubbles: true, cancelable: options.cancelable ?? true });
  const touches = Array.from({ length: options.count ?? (type === "touchend" ? 0 : 1) }, (_, identifier) => ({ identifier, clientX: x, clientY: y }));
  Object.defineProperties(event, { touches: { value: touches }, changedTouches: { value: touches } });
  target.dispatchEvent(event);
  return event;
}

function start(target: HTMLElement, x = 100, y = 200): void {
  target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch", pointerId: 1, isPrimary: true, clientX: x, clientY: y }));
  touch(target, "touchstart", x, y);
}

describe("Home widget boundary scroll handoff", () => {
  let host: HTMLElement;
  let page: HTMLElement;
  let rows: HTMLElement;
  let button: HTMLElement;
  let dispose: () => void;

  beforeEach(() => {
    document.body.innerHTML = `<section class="today-canvas"><div class="home-widgets-host" data-home-editing="false">
      <article class="home-widget-card"><div class="home-widget-content"><section class="today-module">
        <div class="home-tasks-rows"><button>Task</button></div>
      </section></div></article>
    </div></section>`;
    page = document.querySelector<HTMLElement>(".today-canvas")!;
    host = document.querySelector<HTMLElement>(".home-widgets-host")!;
    rows = document.querySelector<HTMLElement>(".home-tasks-rows")!;
    button = rows.querySelector("button")!;
    setScrollSize(page, 200, 900);
    setScrollSize(rows, 100, 400);
    setScrollSize(document.querySelector<HTMLElement>(".home-widget-content")!, 120, 120);
    page.scrollTop = 100;
    dispose = installHomeScrollHandoff(host);
  });

  afterEach(() => {
    dispose();
    document.body.replaceChildren();
    document.documentElement.removeAttribute("data-touch-keyboard-open");
  });

  it("moves the page from a widget's bottom boundary and keeps that owner for the gesture", () => {
    rows.scrollTop = 300;
    start(button);
    expect(touch(button, "touchmove", 101, 170).defaultPrevented).toBe(true);
    expect(page.scrollTop).toBe(130);
    expect(rows.scrollTop).toBe(300);
    touch(button, "touchmove", 100, 140);
    expect(page.scrollTop).toBe(160);
    touch(button, "touchmove", 100, 160);
    expect(page.scrollTop).toBe(140);
    touch(button, "touchmove", 100, -900);
    expect(page.scrollTop).toBe(700);
  });

  it("moves the page upward when a downward finger movement starts at the widget's top", () => {
    start(button);
    expect(touch(button, "touchmove", 100, 240).defaultPrevented).toBe(true);
    expect(page.scrollTop).toBe(60);
    expect(rows.scrollTop).toBe(0);
  });

  it("leaves a widget with room to native scrolling, including later movements at its boundary", () => {
    rows.scrollTop = 50;
    start(button);
    expect(touch(button, "touchmove", 100, 160).defaultPrevented).toBe(false);
    rows.scrollTop = 300;
    expect(touch(button, "touchmove", 100, 120).defaultPrevented).toBe(false);
    expect(page.scrollTop).toBe(100);
  });

  it("does not claim taps or horizontal route gestures even if they turn vertical later", () => {
    rows.scrollTop = 300;
    start(button);
    expect(touch(button, "touchmove", 102, 196).defaultPrevented).toBe(false);
    touch(button, "touchend", 102, 196);
    start(button);
    expect(touch(button, "touchmove", 145, 198).defaultPrevented).toBe(false);
    expect(touch(button, "touchmove", 145, 140).defaultPrevented).toBe(false);
    expect(page.scrollTop).toBe(100);
  });

  it.each(["editing", "modal", "keyboard"])("leaves %s gestures alone", blocker => {
    if (blocker === "editing") host.dataset.homeEditing = "true";
    if (blocker === "modal") document.body.insertAdjacentHTML("beforeend", "<dialog open>Modal</dialog>");
    if (blocker === "keyboard") document.documentElement.setAttribute("data-touch-keyboard-open", "true");
    start(button);
    expect(touch(button, "touchmove", 100, 240).defaultPrevented).toBe(false);
    expect(page.scrollTop).toBe(100);
  });

  it.each(["input", "select", "textarea", "canvas"])("does not claim gestures on %s", tag => {
    const control = document.createElement(tag);
    rows.append(control);
    start(control);
    expect(touch(control, "touchmove", 100, 240).defaultPrevented).toBe(false);
    expect(page.scrollTop).toBe(100);
  });

  it("does not claim page gaps or widgets without overflow", () => {
    start(host);
    expect(touch(host, "touchmove", 100, 160).defaultPrevented).toBe(false);
    setScrollSize(rows, 100, 100);
    start(button);
    expect(touch(button, "touchmove", 100, 240).defaultPrevented).toBe(false);
    expect(page.scrollTop).toBe(100);
  });

  it("does not prevent native input when no ancestor has room", () => {
    page.scrollTop = 0;
    start(button);
    expect(touch(button, "touchmove", 100, 240).defaultPrevented).toBe(false);
    expect(page.scrollTop).toBe(0);
  });

  it("abandons a gesture after multi-touch or a native non-cancelable move", () => {
    start(button);
    touch(button, "touchstart", 100, 200, { count: 2 });
    expect(touch(button, "touchmove", 100, 240).defaultPrevented).toBe(false);
    start(button);
    expect(touch(button, "touchmove", 100, 240, { cancelable: false }).defaultPrevented).toBe(false);
    expect(touch(button, "touchmove", 100, 280).defaultPrevented).toBe(false);
    expect(page.scrollTop).toBe(100);
  });

  it("does not bypass a pointerdown blocked before reaching Home", () => {
    touch(button, "touchstart", 100, 200);
    expect(touch(button, "touchmove", 100, 240).defaultPrevented).toBe(false);
    expect(page.scrollTop).toBe(100);
  });

  it("supports a scrollable authored module without a custom card", () => {
    const module = document.querySelector<HTMLElement>(".today-module")!;
    host.replaceChildren(module);
    start(button);
    expect(touch(button, "touchmove", 100, 240).defaultPrevented).toBe(true);
    expect(page.scrollTop).toBe(60);
  });

  it("cleans up listeners and pending gestures on disposal", () => {
    start(button);
    dispose();
    expect(touch(button, "touchmove", 100, 240).defaultPrevented).toBe(false);
    expect(page.scrollTop).toBe(100);
  });
});
