import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { teardownPhysicalContactCoordinator } from "../../shared/interaction/physicalContactCoordinator";
import { QuickSettingsTrigger } from "./QuickSettingsTrigger";

describe("QuickSettingsTrigger", () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
    Object.defineProperty(HTMLElement.prototype, "releasePointerCapture", { configurable: true, value: vi.fn() });
  });

  afterEach(() => {
    cleanup();
    teardownPhysicalContactCoordinator();
    vi.restoreAllMocks();
  });

  it("opens from a normal tap on the labelled control", () => {
    const onOpen = vi.fn();
    render(<QuickSettingsTrigger onOpen={onOpen} />);
    const button = screen.getByRole("button", { name: "Open quick settings" });
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(bounds(120, 36, 190, 108));

    fireEvent.pointerDown(button, touch(1, 155, 72));
    fireEvent.pointerUp(button, touch(1, 155, 72));
    fireEvent.click(button, { detail: 1, clientX: 155, clientY: 72 });

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(button).toHaveTextContent("Quick settings");
    expect(button).toHaveAttribute("aria-haspopup", "dialog");
    expect(screen.getByTestId("quick-settings-trigger")).toBeVisible();
  });

  it("opens on release after a 60 CSS-pixel downward pull that starts on the control", () => {
    const onOpen = vi.fn();
    render(<QuickSettingsTrigger onOpen={onOpen} />);
    const root = screen.getByTestId("quick-settings-trigger");
    const button = screen.getByRole("button", { name: "Open quick settings" });
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(bounds(120, 36, 190, 108));

    fireEvent.pointerDown(button, touch(2, 155, 72));
    fireEvent.pointerMove(button, touch(2, 160, 131));
    fireEvent.pointerUp(button, touch(2, 160, 131));
    expect(onOpen).not.toHaveBeenCalled();

    fireEvent.pointerDown(button, touch(3, 155, 72));
    fireEvent.pointerMove(button, touch(3, 160, 132));
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.pointerUp(button, touch(3, 160, 132));
    expect(onOpen).toHaveBeenCalledTimes(1);

    const compatibilityClick = createEvent.click(button, { detail: 1, clientX: 160, clientY: 132 });
    Object.defineProperty(compatibilityClick, "pointerId", { value: 3 });
    fireEvent(button, compatibilityClick);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(root).toHaveClass("quick-settings-trigger");
  });

  it.each([
    ["upward", { x: 155, y: 72 }, { x: 155, y: 2 }],
    ["horizontal", { x: 155, y: 72 }, { x: 230, y: 134 }]
  ])("does not open for a %s drag", (_direction, start, end) => {
    const onOpen = vi.fn();
    render(<QuickSettingsTrigger onOpen={onOpen} />);
    const button = screen.getByRole("button", { name: "Open quick settings" });
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(bounds(120, 36, 190, 108));

    fireEvent.pointerDown(button, touch(4, start.x, start.y));
    fireEvent.pointerMove(button, touch(4, end.x, end.y));
    fireEvent.pointerUp(button, touch(4, end.x, end.y));

    expect(onOpen).not.toHaveBeenCalled();
  });

  it("does not open after pointer cancellation", () => {
    const onOpen = vi.fn();
    render(<QuickSettingsTrigger onOpen={onOpen} />);
    const button = screen.getByRole("button", { name: "Open quick settings" });

    fireEvent.pointerDown(button, touch(5, 155, 72));
    fireEvent.pointerMove(button, touch(5, 155, 140));
    fireEvent.pointerCancel(button, touch(5, 155, 140));
    fireEvent.pointerUp(button, touch(5, 155, 140));

    expect(onOpen).not.toHaveBeenCalled();
  });

  it("does not start a pull outside the button", () => {
    const onOpen = vi.fn();
    render(<QuickSettingsTrigger onOpen={onOpen} />);
    const root = screen.getByTestId("quick-settings-trigger");

    fireEvent.pointerDown(root, touch(9, 155, 110));
    fireEvent.pointerMove(root, touch(9, 155, 180));
    fireEvent.pointerUp(root, touch(9, 155, 180));

    expect(onOpen).not.toHaveBeenCalled();
  });

  it("does not open a pull after a second contact joins", () => {
    const onOpen = vi.fn();
    render(<QuickSettingsTrigger onOpen={onOpen} />);
    const button = screen.getByRole("button", { name: "Open quick settings" });

    fireEvent.pointerDown(button, touch(6, 145, 72));
    fireEvent.pointerDown(button, { ...touch(7, 165, 76), isPrimary: false });
    fireEvent.pointerMove(button, touch(6, 145, 145));
    fireEvent.pointerUp(button, touch(6, 145, 145));
    fireEvent.pointerCancel(button, { ...touch(7, 165, 76), isPrimary: false });

    expect(onOpen).not.toHaveBeenCalled();
  });

  it("disables tap and pull activation", () => {
    const onOpen = vi.fn();
    render(<QuickSettingsTrigger onOpen={onOpen} disabled />);
    const button = screen.getByRole("button", { name: "Open quick settings" });

    expect(button).toBeDisabled();
    fireEvent.click(button);
    fireEvent.pointerDown(button, touch(8, 155, 72));
    fireEvent.pointerMove(button, touch(8, 155, 145));
    fireEvent.pointerUp(button, touch(8, 155, 145));
    expect(onOpen).not.toHaveBeenCalled();
  });
});

function touch(pointerId: number, clientX: number, clientY: number) {
  return { pointerId, pointerType: "touch", isPrimary: true, button: 0, clientX, clientY };
}

function bounds(left: number, top: number, right: number, bottom: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
    toJSON: () => ({})
  } as DOMRect;
}
