import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ShellApi } from "../../../shared/contracts";
import type { QualificationInputApi, InputWorkloadState } from "../../../shared/inputWorkloadContracts";
import { teardownPhysicalContactCoordinator } from "../../shared/interaction/physicalContactCoordinator";
import { InputWorkloadTarget } from "./InputWorkloadTarget";

describe("InputWorkloadTarget", () => {
  let stateListener: ((state: InputWorkloadState) => void) | undefined;
  let api: QualificationInputApi;
  const leaseId = "123e4567-e89b-42d3-a456-426614174000";

  beforeEach(() => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1.25 });
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1000 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
    window.wallTouch = {
      getDisplayMetrics: () => Promise.resolve({ displayId: 9, scaleFactor: 1.25, workArea: { x: 0, y: 0, width: 1440, height: 2520 }, layoutVersion: 3 }),
      onDisplayMetrics: () => () => undefined,
      onInteractionCancellation: () => () => undefined
    } as unknown as ShellApi;
    api = {
      registerTarget: vi.fn().mockResolvedValue({ leaseId, expiresAtMs: 5000 }),
      acknowledge: vi.fn().mockResolvedValue(undefined),
      onWorkloadState: vi.fn((callback) => { stateListener = callback; return vi.fn(); })
    };
  });

  afterEach(() => { cleanup(); teardownPhysicalContactCoordinator(); vi.restoreAllMocks(); delete window.wallTouch; });

  it("registers only CSS geometry and renders native press and swipe semantics", async () => {
    const view = render(<InputWorkloadTarget api={api} />);
    const target = view.getByTestId("input-workload-target");
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({ x: 10, y: 20, left: 10, top: 20, right: 610, bottom: 420, width: 600, height: 400, toJSON: () => ({}) });
    fireEvent(window, new Event("resize"));
    await waitFor(() => expect(api.registerTarget).toHaveBeenLastCalledWith({
      cssRect: { x: 10, y: 20, width: 600, height: 400 }, viewportCssSize: { width: 1000, height: 800 },
      displayId: 9, scaleFactor: 1.25, devicePixelRatio: 1.25, layoutVersion: 3
    }));
    expect(JSON.stringify((api.registerTarget as ReturnType<typeof vi.fn>).mock.calls)).not.toMatch(/screenX|screenY|physical/i);
    expect(view.getByRole("button", { name: "Qualification press target" })).toBeVisible();
    expect(view.getByTestId("input-workload-swipe-surface")).toHaveAttribute("role", "group");
    expect(view.getByRole("button", { name: "Swipe left" })).toBeVisible();
    expect(view.getByRole("button", { name: "Swipe right" })).toBeVisible();
  });

  it("commits visible tap and swipe acknowledgements against the current lease only", async () => {
    const view = render(<InputWorkloadTarget api={api} />);
    await act(async () => Promise.resolve());
    act(() => stateListener?.({ status: "ready", leaseId, expiresAtMs: 5000 }));
    act(() => stateListener?.({ status: "action", leaseId, sequenceId: 1, action: "tap" }));
    fireEvent.click(view.getByRole("button", { name: "Qualification press target" }), { detail: 0 });
    expect(view.getByTestId("input-workload-visual-version")).toHaveTextContent("1");
    expect(api.acknowledge).toHaveBeenCalledWith(expect.objectContaining({ leaseId, sequenceId: 1, visualStateVersion: 1 }));

    act(() => stateListener?.({ status: "action", leaseId, sequenceId: 2, action: "swipe-right" }));
    fireEvent.click(view.getByRole("button", { name: "Swipe right" }), { detail: 0 });
    expect(view.getByTestId("input-workload-visual-version")).toHaveTextContent("2");
    expect(api.acknowledge).toHaveBeenLastCalledWith(expect.objectContaining({ leaseId, sequenceId: 2, visualStateVersion: 2 }));
  });

  it("drives an injected horizontal swipe through the production pointer kernel on the registered native target", async () => {
    const view = render(<InputWorkloadTarget api={api} />);
    await act(async () => Promise.resolve());
    const target = view.getByRole("button", { name: "Qualification press target" });
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 600, bottom: 400, width: 600, height: 400, toJSON: () => ({})
    });
    act(() => stateListener?.({ status: "ready", leaseId, expiresAtMs: 5000 }));
    fireEvent.pointerDown(target, { pointerId: 6, pointerType: "touch", isPrimary: true, button: 0, clientX: 400, clientY: 200 });
    fireEvent.pointerMove(target, { pointerId: 6, pointerType: "touch", clientX: 380, clientY: 200 });
    fireEvent.pointerUp(target, { pointerId: 6, pointerType: "touch", clientX: 150, clientY: 200 });
    expect(api.acknowledge).not.toHaveBeenCalled();

    act(() => {
      stateListener?.({ status: "action", leaseId, sequenceId: 1, action: "swipe-left" });
      expect(target).toHaveAttribute("data-expected-action", "swipe-left");
    });
    fireEvent.pointerDown(target, { pointerId: 7, pointerType: "touch", isPrimary: true, button: 0, clientX: 400, clientY: 200 });
    fireEvent.pointerMove(target, { pointerId: 7, pointerType: "touch", clientX: 380, clientY: 200 });
    fireEvent.pointerUp(target, { pointerId: 7, pointerType: "touch", clientX: 150, clientY: 200 });
    expect(api.acknowledge).toHaveBeenCalledWith(expect.objectContaining({ leaseId, sequenceId: 1, visualStateVersion: 1 }));
  });

  it("unsubscribes and ignores stale leases, wrong actions, and invalidation", async () => {
    const unsubscribe = vi.fn();
    api.onWorkloadState = vi.fn((callback) => { stateListener = callback; return unsubscribe; });
    const view = render(<InputWorkloadTarget api={api} />);
    await act(async () => Promise.resolve());
    act(() => stateListener?.({ status: "ready", leaseId, expiresAtMs: 5000 }));
    act(() => stateListener?.({ status: "action", leaseId: "123e4567-e89b-42d3-a456-426614174999", sequenceId: 1, action: "tap" }));
    fireEvent.click(view.getByRole("button", { name: "Qualification press target" }), { detail: 0 });
    act(() => stateListener?.({ status: "action", leaseId, sequenceId: 2, action: "swipe-left" }));
    fireEvent.click(view.getByRole("button", { name: "Qualification press target" }), { detail: 0 });
    act(() => stateListener?.({ status: "invalidated", reason: "lock" }));
    fireEvent.click(view.getByRole("button", { name: "Swipe left" }), { detail: 0 });
    expect(api.acknowledge).not.toHaveBeenCalled();
    view.unmount();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("does not resurrect a lease when invalidation wins the registration promise race", async () => {
    const pending = deferred<{ leaseId: string; expiresAtMs: number }>();
    api.registerTarget = vi.fn(() => pending.promise);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 10, y: 20, left: 10, top: 20, right: 610, bottom: 420, width: 600, height: 400, toJSON: () => ({})
    });
    const view = render(<InputWorkloadTarget api={api} />);
    await waitFor(() => expect(api.registerTarget).toHaveBeenCalledOnce());
    act(() => stateListener?.({ status: "invalidated", reason: "lock" }));
    await act(async () => pending.resolve({ leaseId, expiresAtMs: 5000 }));
    expect(view.getByTestId("input-workload-target")).toHaveAttribute("data-registration-status", "invalidated");
    expect(view.getByRole("button", { name: "Qualification press target" })).toBeDisabled();
  });

  it("re-registers once after completed, renews every expired lease, and never renews unsafe invalidations", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 10, y: 20, left: 10, top: 20, right: 610, bottom: 420, width: 600, height: 400, toJSON: () => ({})
    });
    render(<InputWorkloadTarget api={api} />);
    await waitFor(() => expect(api.registerTarget).toHaveBeenCalledTimes(1));
    act(() => stateListener?.({ status: "ready", leaseId, expiresAtMs: 5000 }));
    act(() => stateListener?.({ status: "invalidated", reason: "completed" }));
    await waitFor(() => expect(api.registerTarget).toHaveBeenCalledTimes(2));
    act(() => stateListener?.({ status: "ready", leaseId, expiresAtMs: 5000 }));
    act(() => stateListener?.({ status: "invalidated", reason: "completed" }));
    await act(async () => Promise.resolve());
    expect(api.registerTarget).toHaveBeenCalledTimes(2);
    act(() => stateListener?.({ status: "ready", leaseId, expiresAtMs: 5000 }));
    act(() => stateListener?.({ status: "invalidated", reason: "expired" }));
    await waitFor(() => expect(api.registerTarget).toHaveBeenCalledTimes(3));
    act(() => stateListener?.({ status: "ready", leaseId, expiresAtMs: 5000 }));
    act(() => stateListener?.({ status: "invalidated", reason: "expired" }));
    await waitFor(() => expect(api.registerTarget).toHaveBeenCalledTimes(4));
    act(() => stateListener?.({ status: "ready", leaseId, expiresAtMs: 5000 }));
    act(() => stateListener?.({ status: "invalidated", reason: "lock" }));
    await act(async () => Promise.resolve());
    expect(api.registerTarget).toHaveBeenCalledTimes(4);
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
