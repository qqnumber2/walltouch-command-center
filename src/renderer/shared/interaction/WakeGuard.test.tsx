import { act, cleanup, createEvent, fireEvent, render } from "@testing-library/react";
import type { ShellApi } from "../../../shared/contracts";
import { Pressable } from "./Pressable";
import { WakeGuard, installWindowWakeGuard } from "./WakeGuard";
import { teardownPhysicalContactCoordinator } from "./physicalContactCoordinator";

describe("renderer WakeGuard", () => {
  afterEach(() => {
    cleanup();
    teardownPhysicalContactCoordinator();
    delete window.wallTouch;
  });

  it("defaults to block, consumes one full cluster, and rearms for a new generation", () => {
    const guard = new WakeGuard();
    expect(guard.pointerDown(1, 10, 10)).toBe(false);
    guard.pointerEnd(1, 10, 10);
    guard.update({ generation: 1, mode: "consume-next" });
    expect(guard.pointerDown(2, 10, 10)).toBe(false);
    expect(guard.pointerDown(3, 12, 12)).toBe(false);
    guard.pointerEnd(2, 10, 10);
    guard.pointerEnd(3, 12, 12);
    expect(guard.pointerDown(4, 20, 20)).toBe(true);
    guard.pointerEnd(4, 20, 20);
    guard.update({ generation: 2, mode: "consume-next" });
    expect(guard.pointerDown(5, 20, 20)).toBe(false);
  });

  it("runs 100 generated wake cycles with zero commands and preserves keyboard activation", async () => {
    let onWake: ((value: unknown) => void) | undefined;
    window.wallTouch = {
      getDisplayMetrics: () => Promise.resolve({ displayId: 7, scaleFactor: 1, workArea: { x: 0, y: 0, width: 100, height: 100 }, layoutVersion: 0 }),
      onDisplayMetrics: () => () => undefined,
      onInteractionCancellation: () => () => undefined,
      onWakeGeneration: (callback: (value: unknown) => void) => { onWake = callback; return () => undefined; }
    } as unknown as ShellApi;
    const uninstall = installWindowWakeGuard(window.wallTouch);
    const onClick = vi.fn();
    const button = render(<Pressable onClick={onClick}>Guarded</Pressable>).getByRole("button");
    await act(async () => Promise.resolve());
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({}) });

    for (let generation = 1; generation <= 100; generation += 1) {
      onWake?.({ generation, mode: "consume-next" });
      fireEvent.pointerDown(button, { pointerId: generation, pointerType: "touch", isPrimary: true, button: 0, clientX: 50, clientY: 50 });
      fireEvent.pointerUp(button, { pointerId: generation, pointerType: "touch", isPrimary: true, button: 0, clientX: 50, clientY: 50 });
      const click = createEvent.click(button, { detail: 1, clientX: 50, clientY: 50 });
      Object.defineProperty(click, "pointerId", { value: generation });
      fireEvent(button, click);
    }
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.click(button, { detail: 0 });
    expect(onClick).toHaveBeenCalledTimes(1);
    uninstall();
  });

  it("retains a blocked cluster and compatibility-click suppression across a newer generation", () => {
    const guard = new WakeGuard();
    guard.update({ generation: 1, mode: "consume-next" });
    expect(guard.pointerDown(21, 40, 50)).toBe(false);
    guard.update({ generation: 2, mode: "clear" });
    expect(guard.pointerEnd(21, 40, 50)).toBe(true);
    expect(guard.suppressClick({ detail: 1, pointerId: 21, clientX: 40, clientY: 50 })).toBe(true);
    expect(guard.pointerDown(22, 60, 70)).toBe(true);
  });

  it("suppresses a dock raw-button compatibility click when generation updates during contact", () => {
    let onWake: ((value: unknown) => void) | undefined;
    const api = { onWakeGeneration: (callback: (value: unknown) => void) => { onWake = callback; return () => undefined; } };
    const uninstall = installWindowWakeGuard(api as never);
    const click = vi.fn();
    const button = document.createElement("button");
    button.addEventListener("click", click);
    document.body.append(button);
    onWake?.({ generation: 1, mode: "consume-next" });
    fireEvent.pointerDown(button, { pointerId: 31, pointerType: "touch", clientX: 5, clientY: 6 });
    onWake?.({ generation: 2, mode: "clear" });
    fireEvent.pointerUp(button, { pointerId: 31, pointerType: "touch", clientX: 5, clientY: 6 });
    const compatibilityClick = createEvent.click(button, { detail: 1, clientX: 5, clientY: 6 });
    Object.defineProperty(compatibilityClick, "pointerId", { value: 31 });
    fireEvent(button, compatibilityClick);
    expect(click).not.toHaveBeenCalled();
    uninstall();
  });
});
