import { fireEvent, render, screen } from "@testing-library/react";
import { LightColorWheel } from "./LightColorWheel";

const white = { x: .3127, y: .329 };
function pointer(element: HTMLElement, type: string, pointerId: number, x = 120, y = 0) {
  fireEvent(element, new PointerEvent(type, { bubbles: true, pointerId, pointerType: "touch", isPrimary: pointerId === 1, clientX: x, clientY: y }));
}
function wheel() {
  const element = screen.getByRole("group", { name: "Color wheel" });
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 240, bottom: 240, width: 240, height: 240, toJSON: () => ({}) });
  return element;
}
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
  Object.defineProperty(HTMLElement.prototype, "hasPointerCapture", { configurable: true, value: () => true });
  Object.defineProperty(HTMLElement.prototype, "releasePointerCapture", { configurable: true, value: vi.fn() });
});

it("initializes from xy without issuing a change and offers accessible adjustments", () => {
  const changed = vi.fn();
  render(<LightColorWheel color={{ x: .64, y: .33 }} onChange={changed} />);
  expect(screen.getByRole("slider", { name: "Color intensity" })).toHaveValue("100");
  expect(changed).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("slider", { name: "Color hue" }), { target: { value: "120" } });
  expect(changed.mock.lastCall?.[0].x).toBeCloseTo(.3, 5);
  expect(changed.mock.lastCall?.[0].y).toBeCloseTo(.6, 5);
});

it("uses one captured pointer and stops draft edits after cancellation", () => {
  const changed = vi.fn();
  render(<LightColorWheel color={white} onChange={changed} />);
  const target = wheel();
  pointer(target, "pointerdown", 1);
  expect(changed.mock.lastCall?.[0].x).toBeCloseTo(.64, 5);
  pointer(target, "pointerdown", 2, 240, 120);
  pointer(target, "pointermove", 2, 240, 120);
  expect(changed).toHaveBeenCalledTimes(1);
  pointer(target, "pointercancel", 1);
  pointer(target, "pointermove", 1, 240, 120);
  pointer(target, "pointerup", 1, 240, 120);
  expect(changed).toHaveBeenCalledTimes(1);
});

it("does not change a disabled draft, including when disabled during a drag", () => {
  const changed = vi.fn();
  const view = render(<LightColorWheel color={white} disabled onChange={changed} />);
  const target = wheel();
  pointer(target, "pointerdown", 1);
  fireEvent.keyDown(target, { key: "ArrowUp" });
  fireEvent.change(screen.getByRole("slider", { name: "Color hue" }), { target: { value: "120" } });
  expect(changed).not.toHaveBeenCalled();
  view.rerender(<LightColorWheel color={white} onChange={changed} />);
  pointer(target, "pointerdown", 1);
  view.rerender(<LightColorWheel color={white} disabled onChange={changed} />);
  pointer(target, "pointermove", 1, 240, 120);
  pointer(target, "pointerup", 1, 240, 120);
  expect(changed).toHaveBeenCalledTimes(1);
});

it("allows keyboard intensity changes and follows external draft replacement", () => {
  const changed = vi.fn();
  const view = render(<LightColorWheel color={white} onChange={changed} />);
  fireEvent.keyDown(wheel(), { key: "ArrowUp" });
  expect(changed).toHaveBeenCalledTimes(1);
  view.rerender(<LightColorWheel color={{ x: .3, y: .6 }} onChange={changed} />);
  expect(screen.getByRole("slider", { name: "Color hue" })).toHaveValue("120");
});
