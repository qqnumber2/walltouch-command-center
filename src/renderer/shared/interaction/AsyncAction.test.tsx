import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { AsyncAction } from "./AsyncAction";

describe("AsyncAction", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("catches duplicate commits while pending and a success hold shorter or longer than exactly 650 ms", async () => {
    let resolveRun!: () => void;
    const run = vi.fn(() => new Promise<void>((resolve) => { resolveRun = resolve; }));
    const view = render(<AsyncAction run={run} idleLabel="Save" pendingLabel="Saving" successLabel="Saved" failureLabel="Save failed" />);
    const button = view.getByRole("button", { name: "Save" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(run).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveTextContent("Saving");
    await act(async () => { resolveRun(); await Promise.resolve(); });
    expect(button).toHaveTextContent("Saved");
    act(() => vi.advanceTimersByTime(649));
    expect(button).toHaveTextContent("Saved");
    act(() => vi.advanceTimersByTime(1));
    expect(button).toHaveTextContent("Save");
  });

  it("catches failure that auto-clears without Retry or repeats a live announcement inside 500 ms", async () => {
    const run = vi.fn().mockRejectedValue(new Error("offline"));
    const view = render(<AsyncAction run={run} idleLabel="Sync" pendingLabel="Syncing" successLabel="Synced" failureLabel="Sync failed" />);
    const button = view.getByRole("button", { name: "Sync" });
    fireEvent.click(button);
    await act(async () => Promise.resolve());
    expect(view.getAllByText("Sync failed")).toHaveLength(2);
    expect(button).toHaveTextContent("Retry");
    const liveRegion = view.getByRole("status");
    expect(liveRegion).toHaveTextContent("Sync failed");
    fireEvent.click(button);
    await act(async () => Promise.resolve());
    expect(liveRegion).toHaveTextContent("Sync failed");
    act(() => vi.advanceTimersByTime(10_000));
    expect(button).toHaveTextContent("Retry");
    fireEvent.click(button);
    expect(liveRegion).toBeEmptyDOMElement();
    await act(async () => Promise.resolve());
    expect(liveRegion).toHaveTextContent("Sync failed");
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("catches an async target below 72 physical pixels", () => {
    const button = render(<AsyncAction run={vi.fn()} idleLabel="Run" pendingLabel="Running" successLabel="Done" failureLabel="Failed" />).getByRole("button");
    expect(Number.parseFloat(button.style.minHeight)).toBeGreaterThanOrEqual(72);
  });

  it("catches success-hold reentry that lets its stale timer reset a newer operation", async () => {
    const second = new Promise<void>(() => undefined);
    const run = vi.fn()
      .mockResolvedValueOnce(undefined)
      .mockReturnValueOnce(second);
    const view = render(<AsyncAction run={run} idleLabel="Send" pendingLabel="Sending" successLabel="Sent" failureLabel="Send failed" />);
    const button = view.getByRole("button", { name: "Send" });
    fireEvent.click(button);
    await act(async () => Promise.resolve());
    expect(button).toHaveTextContent("Sent");
    expect(button).toBeDisabled();

    act(() => vi.advanceTimersByTime(649));
    fireEvent.click(button);
    expect(run).toHaveBeenCalledTimes(1);
    expect(button).toHaveTextContent("Sent");

    act(() => vi.advanceTimersByTime(1));
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(run).toHaveBeenCalledTimes(2);
    expect(button).toHaveTextContent("Sending");
    act(() => vi.advanceTimersByTime(650));
    expect(button).toHaveTextContent("Sending");
  });
});
