import { act, cleanup, createEvent, fireEvent, render } from "@testing-library/react";
import type { ShellApi } from "../../../shared/contracts";
import { teardownPhysicalContactCoordinator } from "./physicalContactCoordinator";
import { SwipeSurface } from "./SwipeSurface";

describe("SwipeSurface", () => {
  beforeEach(() => {
    window.wallTouch = {
      getDisplayMetrics: () => Promise.resolve({ displayId: 1, scaleFactor: 1, workArea: { x: 0, y: 0, width: 1440, height: 2520 }, layoutVersion: 0 }),
      onDisplayMetrics: () => () => undefined,
      onInteractionCancellation: () => () => undefined
    } as unknown as ShellApi;
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1 });
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
  });
  afterEach(() => { cleanup(); teardownPhysicalContactCoordinator(); delete window.wallTouch; });

  it("catches capture on down, missing pan-y policy, or a distance swipe that does not commit once", async () => {
    const onCommit = vi.fn();
    const view = render(<SwipeSurface
      itemCount={3}
      index={1}
      onCommit={onCommit}
      previousButton="Previous photo"
      nextButton="Next photo"
    ><div>Photo 2</div></SwipeSurface>);
    await act(async () => Promise.resolve());
    const surface = view.getByTestId("swipe-surface");
    vi.spyOn(surface, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, toJSON: () => ({})
    });
    fireEvent.pointerDown(surface, { pointerId: 1, pointerType: "touch", isPrimary: true, button: 0, clientX: 200, clientY: 100 });
    expect(HTMLElement.prototype.setPointerCapture).not.toHaveBeenCalled();
    fireEvent.pointerMove(surface, { pointerId: 1, pointerType: "touch", clientX: 185, clientY: 100 });
    expect(HTMLElement.prototype.setPointerCapture).toHaveBeenCalledWith(1);
    fireEvent.pointerUp(surface, { pointerId: 1, pointerType: "touch", clientX: 100, clientY: 100 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(2);
    expect(surface).toHaveStyle({ touchAction: "pan-y" });
  });

  it("catches mouse swipe capture or missing visible button alternatives", async () => {
    const onCommit = vi.fn();
    const view = render(<SwipeSurface
      itemCount={2}
      index={0}
      onCommit={onCommit}
      previousButton="Previous"
      nextButton="Next"
    >Item</SwipeSurface>);
    await act(async () => Promise.resolve());
    const surface = view.getByTestId("swipe-surface");
    fireEvent.pointerDown(surface, { pointerId: 4, pointerType: "mouse", isPrimary: true, button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(surface, { pointerId: 4, pointerType: "mouse", clientX: 20, clientY: 100 });
    fireEvent.pointerUp(surface, { pointerId: 4, pointerType: "mouse", clientX: 20, clientY: 100 });
    expect(HTMLElement.prototype.setPointerCapture).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
    expect(view.getByRole("button", { name: "Previous" })).toBeDisabled();
    const next = view.getByRole("button", { name: "Next" });
    expect(next).toBeEnabled();
    expect(Number.parseFloat(next.style.minHeight)).toBeGreaterThanOrEqual(72);
    fireEvent.click(next, { detail: 0 });
    expect(onCommit).toHaveBeenCalledWith(1);
  });

  it("catches an adapter that does not connect sampled release velocity to swipe commit", async () => {
    const onCommit = vi.fn();
    const view = render(<SwipeSurface itemCount={3} index={1} onCommit={onCommit} previousButton="Previous" nextButton="Next">Item</SwipeSurface>);
    await act(async () => Promise.resolve());
    const surface = view.getByTestId("swipe-surface");
    vi.spyOn(surface, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, toJSON: () => ({})
    });
    const down = createEvent.pointerDown(surface, { pointerId: 7, pointerType: "touch", isPrimary: true, button: 0, clientX: 200, clientY: 100 });
    Object.defineProperty(down, "timeStamp", { value: 0 });
    fireEvent(surface, down);
    const move = createEvent.pointerMove(surface, { pointerId: 7, pointerType: "touch", clientX: 184, clientY: 100 });
    Object.defineProperty(move, "timeStamp", { value: 20 });
    fireEvent(surface, move);
    const up = createEvent.pointerUp(surface, { pointerId: 7, pointerType: "touch", clientX: 160, clientY: 100 });
    Object.defineProperty(up, "timeStamp", { value: 40 });
    fireEvent(surface, up);
    expect(onCommit).toHaveBeenCalledWith(2);
  });

  it("catches a pre-axis release that prevents the next contact from starting a swipe", async () => {
    const onCommit = vi.fn();
    const view = render(<SwipeSurface itemCount={3} index={1} onCommit={onCommit} previousButton="Previous" nextButton="Next">Item</SwipeSurface>);
    await act(async () => Promise.resolve());
    const surface = view.getByTestId("swipe-surface");
    vi.spyOn(surface, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, toJSON: () => ({})
    });
    fireEvent.pointerDown(surface, { pointerId: 8, pointerType: "touch", isPrimary: true, button: 0, clientX: 200, clientY: 100 });
    fireEvent.pointerUp(surface, { pointerId: 8, pointerType: "touch", clientX: 206, clientY: 103 });
    expect(onCommit).not.toHaveBeenCalled();

    fireEvent.pointerDown(surface, { pointerId: 9, pointerType: "touch", isPrimary: true, button: 0, clientX: 200, clientY: 100 });
    fireEvent.pointerMove(surface, { pointerId: 9, pointerType: "touch", clientX: 180, clientY: 100 });
    fireEvent.pointerUp(surface, { pointerId: 9, pointerType: "touch", clientX: 100, clientY: 100 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(2);
  });

  it("catches a committed reduced-motion swipe animating its translated release", async () => {
    mockReducedMotion(true);
    let queuedFrame: FrameRequestCallback | undefined;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      queuedFrame = callback;
      return 41;
    });
    const onCommit = vi.fn();
    const view = render(<SwipeSurface
      itemCount={3}
      index={1}
      onCommit={onCommit}
      previousButton="Previous"
      nextButton="Next"
    >Reduced commit</SwipeSurface>);
    await act(async () => Promise.resolve());
    const surface = view.getByTestId("swipe-surface");
    setSwipeBounds(surface);

    fireEvent.pointerDown(surface, swipePointer(21, 200));
    fireEvent.pointerMove(surface, swipePointer(21, 180));
    fireEvent.pointerMove(surface, swipePointer(21, 160));
    act(() => queuedFrame?.(0));
    expect(surface.style.transform).toBe("translate3d(-40px, 0, 0)");
    fireEvent.pointerUp(surface, swipePointer(21, 60));

    expect(onCommit).toHaveBeenCalledWith(2);
    expect(surface.style.transform).toBe("translate3d(0, 0, 0)");
    expect(surface.style.transition).toBe("none");
  });

  it("catches an insufficient reduced-motion swipe animating its return", async () => {
    mockReducedMotion(true);
    let queuedFrame: FrameRequestCallback | undefined;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      queuedFrame = callback;
      return 43;
    });
    const onCommit = vi.fn();
    const view = render(<SwipeSurface
      itemCount={3}
      index={1}
      onCommit={onCommit}
      previousButton="Previous"
      nextButton="Next"
    >Reduced return</SwipeSurface>);
    await act(async () => Promise.resolve());
    const surface = view.getByTestId("swipe-surface");
    setSwipeBounds(surface);

    fireEvent.pointerDown(surface, swipePointer(22, 200));
    fireEvent.pointerMove(surface, swipePointer(22, 180));
    fireEvent.pointerMove(surface, swipePointer(22, 160));
    act(() => queuedFrame?.(0));
    expect(surface.style.transform).toBe("translate3d(-40px, 0, 0)");
    fireEvent.pointerUp(surface, swipePointer(22, 160));

    expect(onCommit).not.toHaveBeenCalled();
    expect(surface.style.transform).toBe("translate3d(0, 0, 0)");
    expect(surface.style.transition).toBe("none");
  });

  it("catches reduced-motion cancellation animating a translated reset", async () => {
    mockReducedMotion(true);
    let cancelInteraction: ((cancellation: { reason: "lock" }) => void) | undefined;
    window.wallTouch = {
      getDisplayMetrics: () => Promise.resolve({ displayId: 1, scaleFactor: 1, workArea: { x: 0, y: 0, width: 1440, height: 2520 }, layoutVersion: 0 }),
      onDisplayMetrics: () => () => undefined,
      onInteractionCancellation: (callback: (cancellation: { reason: "lock" }) => void) => {
        cancelInteraction = callback;
        return () => undefined;
      }
    } as unknown as ShellApi;
    let queuedFrame: FrameRequestCallback | undefined;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      queuedFrame = callback;
      return 47;
    });
    const view = render(<SwipeSurface
      itemCount={3}
      index={1}
      onCommit={vi.fn()}
      previousButton="Previous"
      nextButton="Next"
    >Reduced cancellation</SwipeSurface>);
    await act(async () => Promise.resolve());
    const surface = view.getByTestId("swipe-surface");
    setSwipeBounds(surface);

    fireEvent.pointerDown(surface, swipePointer(23, 200));
    fireEvent.pointerMove(surface, swipePointer(23, 180));
    fireEvent.pointerMove(surface, swipePointer(23, 160));
    act(() => queuedFrame?.(0));
    expect(surface.style.transform).toBe("translate3d(-40px, 0, 0)");
    act(() => cancelInteraction?.({ reason: "lock" }));

    expect(surface.style.transform).toBe("translate3d(0, 0, 0)");
    expect(surface.style.transition).toBe("none");
  });

  it("catches no-preference swipe release losing its 180ms transform return", async () => {
    mockReducedMotion(false);
    let queuedFrame: FrameRequestCallback | undefined;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      queuedFrame = callback;
      return 49;
    });
    const view = render(<SwipeSurface
      itemCount={3}
      index={1}
      onCommit={vi.fn()}
      previousButton="Previous"
      nextButton="Next"
    >Normal release</SwipeSurface>);
    await act(async () => Promise.resolve());
    const surface = view.getByTestId("swipe-surface");
    setSwipeBounds(surface);

    fireEvent.pointerDown(surface, swipePointer(24, 200));
    fireEvent.pointerMove(surface, swipePointer(24, 180));
    fireEvent.pointerMove(surface, swipePointer(24, 160));
    act(() => queuedFrame?.(0));
    fireEvent.pointerUp(surface, swipePointer(24, 160));

    expect(surface.style.transform).toBe("translate3d(0, 0, 0)");
    expect(surface.style.transition).toBe("transform 180ms ease");
  });
});

function mockReducedMotion(matches: boolean): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn((query: string): MediaQueryList => ({
      matches,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => true)
    }))
  });
}

function swipePointer(pointerId: number, clientX: number) {
  return { pointerId, pointerType: "touch", isPrimary: true, button: 0, clientX, clientY: 100 };
}

function setSwipeBounds(element: Element): void {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, toJSON: () => ({})
  });
}
