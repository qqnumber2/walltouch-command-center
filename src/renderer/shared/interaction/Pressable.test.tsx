import { act, cleanup, createEvent, fireEvent, render } from "@testing-library/react";
import type { ShellApi } from "../../../shared/contracts";
import { teardownPhysicalContactCoordinator } from "./physicalContactCoordinator";
import { Pressable } from "./Pressable";

const metrics = {
  displayId: 7,
  scaleFactor: 1.25,
  workArea: { x: 0, y: 0, width: 1440, height: 2520 },
  layoutVersion: 0
};

describe("Pressable", () => {
  beforeEach(() => {
    window.wallTouch = {
      getDisplayMetrics: () => Promise.resolve(metrics),
      onDisplayMetrics: () => () => undefined,
      onInteractionCancellation: () => () => undefined
    } as unknown as ShellApi;
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1.25 });
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
  });

  afterEach(() => {
    cleanup();
    teardownPhysicalContactCoordinator();
    delete window.wallTouch;
  });

  it.each(["mouse", "touch", "pen"])("commits a %s press when focus moves from another control during the contact", async (pointerType) => {
    const secondAction = vi.fn();
    const view = render(<><Pressable>First</Pressable><Pressable onClick={secondAction}>Second</Pressable></>);
    await act(async () => Promise.resolve());
    const first = view.getByRole("button", { name: "First" });
    const second = view.getByRole("button", { name: "Second" });
    vi.spyOn(second, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({}) });
    act(() => first.focus());
    fireEvent.pointerDown(second, { pointerId: 1, pointerType, isPrimary: true, button: 0, clientX: 50, clientY: 50 });
    act(() => second.focus());
    fireEvent.pointerUp(second, { pointerId: 1, pointerType, clientX: 50, clientY: 50 });
    fireEvent.click(second, { detail: 1, pointerId: 1, clientX: 50, clientY: 50 });
    expect(secondAction).toHaveBeenCalledTimes(1);
  });

  it.each(["window blur", "hidden document"])("still cancels an unfinished press on %s", async (reason) => {
    const action = vi.fn();
    const button = render(<Pressable onClick={action}>Window focus</Pressable>).getByRole("button");
    await act(async () => Promise.resolve());
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({}) });
    fireEvent.pointerDown(button, { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, clientX: 50, clientY: 50 });
    if (reason === "window blur") fireEvent(window, new Event("blur"));
    else {
      const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      fireEvent(document, new Event("visibilitychange"));
      visibility.mockRestore();
    }
    fireEvent.pointerUp(button, { pointerId: 1, pointerType: "mouse", clientX: 50, clientY: 50 });
    fireEvent.click(button, { detail: 1, pointerId: 1, clientX: 50, clientY: 50 });
    expect(action).not.toHaveBeenCalled();
  });

  it("catches replacing the native button or committing a valid pointer release more than once", async () => {
    const onClick = vi.fn();
    const view = render(<Pressable onClick={onClick}>Launch</Pressable>);
    await act(async () => Promise.resolve());
    const button = view.getByRole("button", { name: "Launch" });
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
    });

    fireEvent.pointerDown(button, { pointerId: 1, pointerType: "touch", isPrimary: true, button: 0, clientX: 99, clientY: 50 });
    fireEvent.pointerUp(button, { pointerId: 1, pointerType: "touch", clientX: 104, clientY: 50 });
    fireEvent.click(button, { detail: 1, clientX: 104, clientY: 50 });
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(button.tagName).toBe("BUTTON");
  });

  it("commits the first touch when display metrics resolve after its pointer session begins", async () => {
    let resolveDisplayMetrics!: (value: typeof metrics) => void;
    const displayMetricsDeferred = new Promise<typeof metrics>((resolve) => { resolveDisplayMetrics = resolve; });
    window.wallTouch = {
      getDisplayMetrics: () => displayMetricsDeferred,
      onDisplayMetrics: () => () => undefined,
      onInteractionCancellation: () => () => undefined
    } as unknown as ShellApi;
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1 });
    const onClick = vi.fn();
    const button = render(<Pressable onClick={onClick}>First touch</Pressable>).getByRole("button", { name: "First touch" });
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
    });

    resolveDisplayMetrics({ ...metrics, scaleFactor: 1 });
    fireEvent.pointerDown(button, { pointerId: 1, pointerType: "touch", isPrimary: true, button: 0, clientX: 20, clientY: 20 });
    fireEvent.pointerUp(button, { pointerId: 1, pointerType: "touch", clientX: 20, clientY: 20 });

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("catches a native click that is not suppressed exactly once after an invalid pointer session", async () => {
    const onClick = vi.fn();
    const view = render(<Pressable onClick={onClick}>Open</Pressable>);
    await act(async () => Promise.resolve());
    const button = view.getByRole("button", { name: "Open" });
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
    });
    fireEvent.pointerDown(button, { pointerId: 1, pointerType: "touch", isPrimary: true, button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerUp(button, { pointerId: 1, pointerType: "touch", clientX: 120, clientY: 50 });
    fireEvent.click(button, { detail: 1, clientX: 120, clientY: 50 });
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.click(button, { detail: 0 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("catches a target smaller than 72 physical pixels at any supported DPR", () => {
    const button = render(<Pressable>Target</Pressable>).getByRole("button");
    for (const dpr of [1, 1.25, 1.5]) {
      expect(Number.parseFloat(button.style.minHeight) * dpr).toBeGreaterThanOrEqual(72);
      expect(Number.parseFloat(button.style.minWidth) * dpr).toBeGreaterThanOrEqual(72);
    }
  });

  it("catches press depth expressed as three DIP instead of three physical pixels", async () => {
    const button = render(<Pressable>Physical depth</Pressable>).getByRole("button");
    await act(async () => Promise.resolve());
    fireEvent.pointerDown(button, { pointerId: 14, pointerType: "touch", isPrimary: true, button: 0, clientX: 10, clientY: 10 });
    expect(button.style.getPropertyValue("--wt-press-depth")).toBe("2.4px");
  });

  it("catches an inbound display change that resets reducer state but leaves stale pressed feedback", async () => {
    let publishMetrics!: (snapshot: typeof metrics) => void;
    window.wallTouch = {
      getDisplayMetrics: () => Promise.resolve(metrics),
      onDisplayMetrics: (callback: (snapshot: typeof metrics) => void) => { publishMetrics = callback; return () => undefined; },
      onInteractionCancellation: () => () => undefined
    } as unknown as ShellApi;
    const onClick = vi.fn();
    const button = render(<Pressable onClick={onClick}>Display-sensitive</Pressable>).getByRole("button");
    await act(async () => Promise.resolve());
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
    });
    fireEvent.pointerDown(button, { pointerId: 8, pointerType: "touch", isPrimary: true, button: 0, clientX: 50, clientY: 50 });
    expect(button).toHaveAttribute("data-pointer-state", "pressed");
    act(() => publishMetrics({ ...metrics, workArea: { ...metrics.workArea, height: 2500 } }));
    expect(button).toHaveAttribute("data-pointer-state", "idle");
    fireEvent.pointerUp(button, { pointerId: 8, pointerType: "touch", clientX: 50, clientY: 50 });
    fireEvent.click(button, { detail: 1, clientX: 50, clientY: 50 });
    expect(onClick).not.toHaveBeenCalled();
  });

  it("catches commit authority assigned after a throwing consumer callback leaves a second click path", async () => {
    const errors: ErrorEvent[] = [];
    const captureError = (event: ErrorEvent): void => { errors.push(event); event.preventDefault(); };
    window.addEventListener("error", captureError);
    const onClick = vi.fn(() => { throw new Error("consumer failed"); });
    const button = render(<Pressable onClick={onClick}>Throwing action</Pressable>).getByRole("button");
    await act(async () => Promise.resolve());
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
    });
    fireEvent.pointerDown(button, { pointerId: 9, pointerType: "touch", isPrimary: true, button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerUp(button, { pointerId: 9, pointerType: "touch", clientX: 50, clientY: 50 });
    expect(() => fireEvent.click(button, { detail: 1, clientX: 50, clientY: 50 })).not.toThrow();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(errors[0]?.error).toEqual(new Error("consumer failed"));
    window.removeEventListener("error", captureError);
  });

  it("catches stale pointer suppression that consumes a later keyboard or assistive click", async () => {
    const onClick = vi.fn();
    const button = render(<Pressable onClick={onClick}>Keyboard fallback</Pressable>).getByRole("button");
    await act(async () => Promise.resolve());
    fireEvent.pointerDown(button, { pointerId: 12, pointerType: "touch", isPrimary: true, button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerCancel(button, { pointerId: 12, pointerType: "touch" });
    fireEvent.click(button, { detail: 0 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("catches pointer activation replacing the real click event and preventing one native form submit", async () => {
    const clickEvents: React.MouseEvent<HTMLButtonElement>[] = [];
    const onSubmit = vi.fn((event: React.FormEvent<HTMLFormElement>) => event.preventDefault());
    const view = render(
      <form onSubmit={onSubmit}>
        <Pressable type="submit" onClick={(event) => clickEvents.push(event)}>Submit command</Pressable>
      </form>
    );
    await act(async () => Promise.resolve());
    const button = view.getByRole("button", { name: "Submit command" });
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
    });
    fireEvent.pointerDown(button, { pointerId: 15, pointerType: "touch", isPrimary: true, button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerUp(button, { pointerId: 15, pointerType: "touch", clientX: 50, clientY: 50 });
    fireEvent.click(button, { detail: 1, pointerId: 15, pointerType: "touch", clientX: 50, clientY: 50 });

    expect(clickEvents).toHaveLength(1);
    expect(clickEvents[0].type).toBe("click");
    expect(clickEvents[0].nativeEvent.type).toBe("click");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("catches detail-zero keyboard or assistive native clicks losing their real click identity", () => {
    const clickEvents: React.MouseEvent<HTMLButtonElement>[] = [];
    const button = render(<Pressable onClick={(event) => clickEvents.push(event)}>Activate</Pressable>)
      .getByRole("button", { name: "Activate" });
    fireEvent.click(button, { detail: 0 });
    fireEvent.click(button, { detail: 0 });
    expect(clickEvents).toHaveLength(2);
    expect(clickEvents.map((event) => event.nativeEvent.type)).toEqual(["click", "click"]);
  });

  it.each([
    [1.25, "3.2px"],
    [1.5, "2.6666666666666665px"]
  ])("catches a 4 CSS-pixel focus ring at DPR %s instead of 4 physical pixels", (devicePixelRatio, expectedCssWidth) => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: devicePixelRatio });
    const button = render(<Pressable>Focus target</Pressable>).getByRole("button", { name: "Focus target" });
    fireEvent.focus(button);
    expect(button.style.getPropertyValue("--wt-focus-ring-width")).toBe(expectedCssWidth);
  });

  it("catches a second pointer overwriting the first contact correlation and allowing its click to commit", async () => {
    const onClick = vi.fn();
    const button = render(<Pressable onClick={onClick}>Cluster target</Pressable>)
      .getByRole("button", { name: "Cluster target" });
    await act(async () => Promise.resolve());
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
    });

    fireEvent.pointerDown(button, { pointerId: 21, pointerType: "touch", isPrimary: true, button: 0, clientX: 40, clientY: 50 });
    fireEvent.pointerDown(button, { pointerId: 22, pointerType: "touch", isPrimary: false, button: 0, clientX: 60, clientY: 50 });
    const firstClick = createEvent.click(button, { detail: 1, clientX: 40, clientY: 50 });
    Object.defineProperty(firstClick, "pointerId", { value: 21 });
    const secondClick = createEvent.click(button, { detail: 1, clientX: 60, clientY: 50 });
    Object.defineProperty(secondClick, "pointerId", { value: 22 });
    fireEvent(button, firstClick);
    fireEvent(button, secondClick);
    expect(onClick).not.toHaveBeenCalled();

    fireEvent.pointerUp(button, { pointerId: 21, pointerType: "touch", clientX: 40, clientY: 50 });
    fireEvent.pointerCancel(button, { pointerId: 22, pointerType: "touch", clientX: 60, clientY: 50 });
    fireEvent.click(button, { detail: 0 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("catches reducer idle starting a new click cluster while earlier physical contacts remain down", async () => {
    const clickEvents: React.MouseEvent<HTMLButtonElement>[] = [];
    const onSubmit = vi.fn((event: React.FormEvent<HTMLFormElement>) => event.preventDefault());
    const view = render(
      <form onSubmit={onSubmit}>
        <Pressable type="submit" onClick={(event) => clickEvents.push(event)}>Cluster form</Pressable>
      </form>
    );
    await act(async () => Promise.resolve());
    const button = view.getByRole("button", { name: "Cluster form" });
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
    });
    const compatibilityClick = (pointerId: number, clientX: number): void => {
      const event = createEvent.click(button, { detail: 1, clientX, clientY: 50 });
      Object.defineProperty(event, "pointerId", { value: pointerId });
      fireEvent(button, event);
    };

    fireEvent.pointerDown(button, { pointerId: 31, pointerType: "touch", isPrimary: true, button: 0, clientX: 30, clientY: 50 });
    fireEvent.pointerDown(button, { pointerId: 32, pointerType: "touch", isPrimary: false, button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerDown(button, { pointerId: 33, pointerType: "touch", isPrimary: false, button: 0, clientX: 70, clientY: 50 });
    fireEvent.pointerUp(button, { pointerId: 31, pointerType: "touch", clientX: 30, clientY: 50 });
    fireEvent.pointerCancel(button, { pointerId: 32, pointerType: "touch", clientX: 50, clientY: 50 });
    fireEvent.lostPointerCapture(button, { pointerId: 33, pointerType: "touch", clientX: 70, clientY: 50 });
    compatibilityClick(31, 30);
    compatibilityClick(32, 50);
    compatibilityClick(33, 70);
    expect(clickEvents).toHaveLength(0);
    expect(onSubmit).toHaveBeenCalledTimes(0);

    fireEvent.pointerCancel(button, { pointerId: 33, pointerType: "touch", clientX: 70, clientY: 50 });
    fireEvent.click(button, { detail: 0 });
    expect(clickEvents).toHaveLength(1);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    clickEvents.length = 0;
    onSubmit.mockClear();

    fireEvent.pointerDown(button, { pointerId: 31, pointerType: "touch", isPrimary: true, button: 0, clientX: 40, clientY: 50 });
    fireEvent.pointerUp(button, { pointerId: 31, pointerType: "touch", clientX: 40, clientY: 50 });
    compatibilityClick(31, 40);
    expect(clickEvents).toHaveLength(1);
    expect(clickEvents[0].nativeEvent.type).toBe("click");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("catches admitting a primary mouse after touch cancellation while the touch cluster remains physically active", async () => {
    const onClick = vi.fn();
    const button = render(<Pressable onClick={onClick}>Mixed contact</Pressable>)
      .getByRole("button", { name: "Mixed contact" });
    await act(async () => Promise.resolve());
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
    });

    fireEvent.pointerDown(button, { pointerId: 41, pointerType: "touch", isPrimary: true, button: 0, clientX: 30, clientY: 50 });
    fireEvent.pointerDown(button, { pointerId: 42, pointerType: "touch", isPrimary: false, button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerDown(button, { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, clientX: 70, clientY: 50 });
    fireEvent.pointerUp(button, { pointerId: 1, pointerType: "mouse", clientX: 70, clientY: 50 });
    const mouseClick = createEvent.click(button, { detail: 1, clientX: 70, clientY: 50 });
    Object.defineProperty(mouseClick, "pointerId", { value: 1 });
    fireEvent(button, mouseClick);

    expect(onClick).not.toHaveBeenCalled();
    fireEvent.pointerUp(button, { pointerId: 41, pointerType: "touch", clientX: 30, clientY: 50 });
    fireEvent.pointerCancel(button, { pointerId: 42, pointerType: "touch", clientX: 50, clientY: 50 });
    fireEvent.click(button, { detail: 0 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
