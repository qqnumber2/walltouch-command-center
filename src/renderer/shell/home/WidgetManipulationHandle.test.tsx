import { createRef } from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WidgetManipulationHandle } from "./WidgetManipulationHandle";

afterEach(cleanup);

it("previews CSS-pixel movement immediately and commits the same total delta", () => {
  Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 2 });
  Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
  const onPreview = vi.fn();
  const onCommit = vi.fn();
  const target = createRef<HTMLElement>();
  const view = render(<article ref={target}><WidgetManipulationHandle label="Move Calendar widget" targetRef={target} onPreview={onPreview} onCommit={onCommit} onCancel={vi.fn()} /></article>);
  const handle = view.getByRole("button", { name: "Move Calendar widget" });
  const card = handle.closest("article")!;

  fireEvent.pointerDown(handle, { pointerId: 4, pointerType: "touch", isPrimary: true, button: 0, clientX: 10, clientY: 20 });
  fireEvent.pointerMove(handle, { pointerId: 4, pointerType: "touch", clientX: 30, clientY: 35 });

  expect(onPreview).toHaveBeenLastCalledWith({ x: 20, y: 15 });
  expect(card).toHaveStyle({ transform: "translate3d(20px, 15px, 0)" });
  fireEvent.pointerUp(handle, { pointerId: 4, pointerType: "touch", clientX: 30, clientY: 35 });
  expect(onCommit).toHaveBeenCalledWith({ x: 20, y: 15 });
  expect(card.style.transform).toBe("");
});

it("cancels an interrupted manipulation and clears its preview", () => {
  const onCancel = vi.fn();
  const target = createRef<HTMLElement>();
  const view = render(<article ref={target}><WidgetManipulationHandle label="Move Tasks widget" targetRef={target} onPreview={vi.fn()} onCommit={vi.fn()} onCancel={onCancel} /></article>);
  const handle = view.getByRole("button", { name: "Move Tasks widget" });
  const card = handle.closest("article")!;

  fireEvent.pointerDown(handle, { pointerId: 7, pointerType: "touch", isPrimary: true, button: 0, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(handle, { pointerId: 7, pointerType: "touch", clientX: 40, clientY: 30 });
  fireEvent.pointerCancel(handle, { pointerId: 7, pointerType: "touch" });

  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(card.style.transform).toBe("");
});

it("offers a 48 CSS-pixel direct-touch target without borrowing the shared recognizer", () => {
  const handle = render(<WidgetManipulationHandle label="Resize Weather widget" onPreview={vi.fn()} onCommit={vi.fn()} onCancel={vi.fn()} />).getByRole("button", { name: "Resize Weather widget" });
  expect(handle).toHaveStyle({ minWidth: "48px", minHeight: "48px", touchAction: "none" });
  expect(handle).not.toHaveAttribute("data-wt-contact-owner");
});
