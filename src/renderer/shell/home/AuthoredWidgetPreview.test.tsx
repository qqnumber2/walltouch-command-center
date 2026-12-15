import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthoredWidgetPreview, findHomeWidgetId } from "./AuthoredWidgetPreview";

afterEach(cleanup);

it("recognizes concept media from a native control child and exposes its editing overlay", () => {
  const view = render(<AuthoredWidgetPreview selected="spotify" busy={false} onSelect={vi.fn()} onMove={vi.fn()} onResize={vi.fn()}>
    <section className="concept-media"><button type="button"><span>Play Spotify</span></button></section>
  </AuthoredWidgetPreview>);
  expect(findHomeWidgetId(view.getByText("Play Spotify"))).toBe("spotify");
  expect(view.getByRole("button", { name: "Move Spotify widget" })).toBeInTheDocument();
});

it("keeps authored slot geometry frozen when children refresh during a live drag", () => {
  Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
  const view = render(<AuthoredWidgetPreview selected="tasks" busy={false} onSelect={vi.fn()} onMove={vi.fn()} onResize={vi.fn()}>
    <button className="today-task-list">Tasks version 1</button>
  </AuthoredWidgetPreview>);
  const artwork = view.getByRole("button", { name: "Tasks version 1" });
  Object.defineProperty(artwork, "getBoundingClientRect", { configurable: true, value: () => {
    const translated = Number.parseFloat(artwork.style.translate || "0");
    return { left: translated, top: 0, width: 100, height: 100, right: translated + 100, bottom: 100, x: translated, y: 0, toJSON: () => ({}) };
  } });
  view.rerender(<AuthoredWidgetPreview selected="tasks" busy={false} onSelect={vi.fn()} onMove={vi.fn()} onResize={vi.fn()}>
    <button className="today-task-list">Tasks version 1</button>
  </AuthoredWidgetPreview>);
  const overlay = view.container.querySelector<HTMLElement>('[data-authored-widget="tasks"]')!;
  const move = view.getByRole("button", { name: "Move Tasks widget" });

  fireEvent.pointerDown(move, { pointerId: 41, pointerType: "touch", isPrimary: true, button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(move, { pointerId: 41, pointerType: "touch", clientX: 20, clientY: 0 });
  expect(artwork.style.translate).toBe("20px 0px");

  view.rerender(<AuthoredWidgetPreview selected="tasks" busy={false} onSelect={vi.fn()} onMove={vi.fn()} onResize={vi.fn()}>
    <button className="today-task-list">Tasks version 2</button>
  </AuthoredWidgetPreview>);

  expect(overlay.style.left).toBe("0px");
  fireEvent.pointerCancel(move, { pointerId: 41, pointerType: "touch" });
  expect(artwork.style.translate).toBe("");
});
