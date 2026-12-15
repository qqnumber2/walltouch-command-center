import { createRef } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ShellApi } from "../../../shared/contracts";
import { ArrangeHandle } from "./ArrangeHandle";
import { teardownPhysicalContactCoordinator } from "./physicalContactCoordinator";

describe("ArrangeHandle", () => {
  let cancelInteraction: ((cancellation: { reason: "lock" }) => void) | undefined;

  beforeEach(() => {
    cancelInteraction = undefined;
    window.wallTouch = {
      getDisplayMetrics: () => Promise.resolve({ displayId: 1, scaleFactor: 1.5, workArea: { x: 0, y: 0, width: 1440, height: 2520 }, layoutVersion: 0 }),
      onDisplayMetrics: () => () => undefined,
      onInteractionCancellation: (callback: (cancellation: { reason: "lock" }) => void) => {
        cancelInteraction = callback;
        return () => undefined;
      }
    } as unknown as ShellApi;
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1.5 });
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
  });
  afterEach(() => { cleanup(); teardownPhysicalContactCoordinator(); delete window.wallTouch; });

  it("catches touch-action none while disabled or delayed capture while Arrange Home is active", async () => {
    const onMove = vi.fn();
    const { rerender, getByRole } = render(<ArrangeHandle enabled={false} onMove={onMove} label="Move Calendar" />);
    await act(async () => Promise.resolve());
    let handle = getByRole("button", { name: "Move Calendar" });
    expect(handle).toBeDisabled();
    expect(handle).toHaveStyle({ touchAction: "manipulation" });
    rerender(<ArrangeHandle enabled onMove={onMove} label="Move Calendar" />);
    await act(async () => Promise.resolve());
    handle = getByRole("button", { name: "Move Calendar" });
    expect(handle).toHaveStyle({ touchAction: "none" });
    fireEvent.pointerDown(handle, { pointerId: 3, pointerType: "mouse", isPrimary: true, button: 0, clientX: 20, clientY: 20 });
    expect(HTMLElement.prototype.setPointerCapture).toHaveBeenCalledWith(3);
    fireEvent.pointerMove(handle, { pointerId: 3, pointerType: "mouse", clientX: 40, clientY: 10 });
    fireEvent.pointerUp(handle, { pointerId: 3, pointerType: "mouse", clientX: 40, clientY: 10 });
    expect(onMove).toHaveBeenCalledWith({ x: 30, y: -15 });
    expect(Number.parseFloat(handle.style.minHeight) * 1.5).toBeGreaterThanOrEqual(72);
  });

  it("catches a lock cancellation that leaves the ArrangeHandle compositor transform applied", async () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 1;
    });
    const handle = render(<ArrangeHandle enabled onMove={vi.fn()} label="Move Weather" />)
      .getByRole("button", { name: "Move Weather" });
    await act(async () => Promise.resolve());
    fireEvent.pointerDown(handle, { pointerId: 4, pointerType: "touch", isPrimary: true, button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(handle, { pointerId: 4, pointerType: "touch", clientX: 30, clientY: 20 });
    expect(handle.style.transform).not.toBe("");

    act(() => cancelInteraction?.({ reason: "lock" }));

    expect(handle.style.transform).toBe("");
  });

  it("moves and clears the selected card instead of transforming only the handle", async () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 1;
    });
    const targetRef = createRef<HTMLElement>();
    const view = render(
      <article ref={targetRef} data-testid="selected-card">
        <ArrangeHandle enabled dragTargetRef={targetRef} onMove={vi.fn()} label="Move Recipes" />
      </article>
    );
    await act(async () => Promise.resolve());
    const handle = view.getByRole("button", { name: "Move Recipes" });
    const card = view.getByTestId("selected-card");

    fireEvent.pointerDown(handle, { pointerId: 7, pointerType: "touch", isPrimary: true, button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(handle, { pointerId: 7, pointerType: "touch", clientX: 30, clientY: 20 });

    expect(card.style.transform).toBe("translate3d(20px, 10px, 0)");
    expect(handle.style.transform).toBe("");

    act(() => cancelInteraction?.({ reason: "lock" }));
    expect(card.style.transform).toBe("");
  });

  it("catches a queued drag frame repainting ArrangeHandle after pointer-up commits", async () => {
    let queuedFrame: FrameRequestCallback | undefined;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      queuedFrame = callback;
      return 23;
    });
    const onMove = vi.fn();
    const handle = render(<ArrangeHandle enabled onMove={onMove} label="Move Photos" />)
      .getByRole("button", { name: "Move Photos" });
    await act(async () => Promise.resolve());
    fireEvent.pointerDown(handle, { pointerId: 5, pointerType: "touch", isPrimary: true, button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(handle, { pointerId: 5, pointerType: "touch", clientX: 30, clientY: 20 });
    fireEvent.pointerUp(handle, { pointerId: 5, pointerType: "touch", clientX: 30, clientY: 20 });
    expect(onMove).toHaveBeenCalledTimes(1);

    act(() => queuedFrame?.(16));

    expect(handle.style.transform).toBe("");
  });

  it("catches a queued drag frame repainting ArrangeHandle after lock cancellation", async () => {
    let queuedFrame: FrameRequestCallback | undefined;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      queuedFrame = callback;
      return 29;
    });
    const handle = render(<ArrangeHandle enabled onMove={vi.fn()} label="Move News" />)
      .getByRole("button", { name: "Move News" });
    await act(async () => Promise.resolve());
    fireEvent.pointerDown(handle, { pointerId: 6, pointerType: "touch", isPrimary: true, button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(handle, { pointerId: 6, pointerType: "touch", clientX: 30, clientY: 20 });
    act(() => cancelInteraction?.({ reason: "lock" }));

    act(() => queuedFrame?.(16));

    expect(handle.style.transform).toBe("");
  });
});
