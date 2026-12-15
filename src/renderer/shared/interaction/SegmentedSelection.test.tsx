import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ShellApi } from "../../../shared/contracts";
import { SegmentedSelection } from "./SegmentedSelection";

describe("SegmentedSelection", () => {
  beforeEach(() => {
    window.wallTouch = {
      getDisplayMetrics: () => Promise.resolve({ displayId: 1, scaleFactor: 1, workArea: { x: 0, y: 0, width: 1440, height: 2520 }, layoutVersion: 0 }),
      onDisplayMetrics: () => () => undefined,
      onInteractionCancellation: () => () => undefined
    } as unknown as ShellApi;
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1 });
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
  });
  afterEach(() => { cleanup(); delete window.wallTouch; });

  it("catches a selection primitive without a labeled radio group, one checked option, or one commit", async () => {
    const onChange = vi.fn();
    const view = render(<SegmentedSelection
      value="day"
      options={[{ value: "day", label: "Day" }, { value: "night", label: "Night" }]}
      onChange={onChange}
      label="Color scheme"
    />);
    await act(async () => Promise.resolve());
    expect(view.getByRole("radiogroup", { name: "Color scheme" })).toBeVisible();
    expect(view.getByRole("radio", { name: "Day" })).toBeChecked();
    const night = view.getByRole("radio", { name: "Night" });
    expect(night).not.toBeChecked();
    vi.spyOn(night, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
    });
    fireEvent.pointerDown(night, { pointerId: 2, pointerType: "touch", isPrimary: true, button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerUp(night, { pointerId: 2, pointerType: "touch", clientX: 50, clientY: 50 });
    fireEvent.click(night, { detail: 1, clientX: 50, clientY: 50 });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("night");
    expect(Number.parseFloat(night.style.minHeight)).toBeGreaterThanOrEqual(72);
  });

  it("prevents pointer, keyboard, and synthetic commits while disabled", async () => {
    const onChange = vi.fn();
    const view = render(<SegmentedSelection
      disabled
      value="day"
      options={[{ value: "day", label: "Day" }, { value: "night", label: "Night" }]}
      onChange={onChange}
      label="Color scheme"
    />);
    await act(async () => Promise.resolve());
    const night = view.getByRole("radio", { name: "Night" });

    expect(night).toBeDisabled();
    fireEvent.pointerDown(night, { pointerId: 3, pointerType: "touch", isPrimary: true, button: 0, clientX: 20, clientY: 20 });
    fireEvent.pointerUp(night, { pointerId: 3, pointerType: "touch", clientX: 20, clientY: 20 });
    fireEvent.keyDown(night, { key: "Enter" });
    fireEvent.click(night, { detail: 0 });

    expect(onChange).not.toHaveBeenCalled();
  });

  it("exposes the selected segment on its full touch label instead of only the native radio", () => {
    const view = render(<SegmentedSelection
      value="day"
      options={[{ value: "day", label: "Day" }, { value: "night", label: "Night" }]}
      onChange={() => undefined}
      label="Color scheme"
    />);

    expect(view.getByRole("radio", { name: "Day" }).closest("label")).toHaveAttribute("data-selected", "true");
    expect(view.getByRole("radio", { name: "Night" }).closest("label")).toHaveAttribute("data-selected", "false");
  });
});
