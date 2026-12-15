import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ShellApi } from "../../../shared/contracts";
import { Toggle } from "./Toggle";

const metrics = { displayId: 7, scaleFactor: 1, workArea: { x: 0, y: 0, width: 1440, height: 2520 }, layoutVersion: 0 };

describe("Toggle", () => {
  beforeEach(() => {
    window.wallTouch = {
      getDisplayMetrics: () => Promise.resolve(metrics),
      onDisplayMetrics: () => () => undefined,
      onInteractionCancellation: () => () => undefined
    } as unknown as ShellApi;
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1 });
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
  });
  afterEach(() => { cleanup(); delete window.wallTouch; });

  it("catches a toggle that loses native state semantics, visible state text, or one semantic commit", async () => {
    const onCheckedChange = vi.fn();
    const view = render(<Toggle checked={false} onCheckedChange={onCheckedChange} label="Sound feedback" />);
    await act(async () => Promise.resolve());
    const checkbox = view.getByRole("checkbox", { name: "Sound feedback" });
    expect(checkbox).not.toBeChecked();
    expect(view.getByText("Off")).toBeVisible();
    vi.spyOn(checkbox, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
    });
    fireEvent.pointerDown(checkbox, { pointerId: 1, pointerType: "touch", isPrimary: true, button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerUp(checkbox, { pointerId: 1, pointerType: "touch", clientX: 50, clientY: 50 });
    fireEvent.click(checkbox, { detail: 1, clientX: 50, clientY: 50 });
    expect(onCheckedChange).toHaveBeenCalledTimes(1);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it("catches a toggle target below 72 physical pixels", () => {
    const checkbox = render(<Toggle checked onCheckedChange={vi.fn()} label="Motion" />).getByRole("checkbox");
    expect(Number.parseFloat(checkbox.style.minHeight)).toBeGreaterThanOrEqual(72);
    expect(Number.parseFloat(checkbox.style.minWidth)).toBeGreaterThanOrEqual(72);
  });

  it("exposes the checked state on the full touch label", () => {
    const view = render(<Toggle checked onCheckedChange={vi.fn()} label="Motion" />);
    expect(view.getByText("Motion").closest("label")).toHaveAttribute("data-checked", "true");
  });
});
