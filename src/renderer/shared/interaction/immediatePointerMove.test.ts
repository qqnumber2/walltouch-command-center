import { describe, expect, it, vi } from "vitest";
import { listenForImmediatePointerMove } from "./immediatePointerMove";

function pointer(type: string, id = 1): Event {
  const event = new Event(type);
  Object.defineProperty(event, "pointerId", { value: id });
  return event;
}
describe("immediate pointer movement", () => {
  it("delivers raw input synchronously and suppresses its later frame-aligned duplicate", () => {
    const target = new EventTarget(), move = vi.fn();
    const off = listenForImmediatePointerMove(target, move);
    target.dispatchEvent(pointer("pointerdown"));
    const raw = pointer("pointerrawupdate"); target.dispatchEvent(raw);
    expect(move).toHaveBeenCalledExactlyOnceWith(raw);
    target.dispatchEvent(pointer("pointermove"));
    expect(move).toHaveBeenCalledTimes(1);
    target.dispatchEvent(pointer("pointerup"));
    target.dispatchEvent(pointer("pointerdown"));
    target.dispatchEvent(pointer("pointermove"));
    expect(move).toHaveBeenCalledTimes(2);
    off(); target.dispatchEvent(pointer("pointerrawupdate"));
    expect(move).toHaveBeenCalledTimes(2);
  });
  it("keeps fallback contacts independent and resets on cancellation", () => {
    const target = new EventTarget(), move = vi.fn();
    const off = listenForImmediatePointerMove(target, move);
    target.dispatchEvent(pointer("pointerrawupdate", 1));
    target.dispatchEvent(pointer("pointermove", 2));
    expect(move).toHaveBeenCalledTimes(2);
    target.dispatchEvent(pointer("pointercancel", 1));
    target.dispatchEvent(pointer("pointermove", 1));
    expect(move).toHaveBeenCalledTimes(3);
    off();
  });
});
