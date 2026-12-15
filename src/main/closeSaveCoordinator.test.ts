import { CloseSaveCoordinator } from "./closeSaveCoordinator";

describe("shell close save barrier", () => {
  function fixture(cancelThrows = false) {
    const requests: string[] = [];
    const cancellations: string[] = [];
    const exits: string[] = [];
    let current = 7;
    const coordinator = new CloseSaveCoordinator({
      currentShellId: () => current,
      requestSave: (_id, request) => requests.push(request.requestId),
      cancelSave: (_id, cancellation) => {
        cancellations.push(cancellation.reason);
        if (cancelThrows) throw new Error("old webContents destroyed");
      },
      closeShell: id => exits.push(`close:${id}`),
      quit: () => exits.push("quit"),
      timeoutMs: 100
    });
    return { coordinator, requests, cancellations, exits, replaceShell: () => { current = 8; } };
  }

  afterEach(() => vi.useRealTimers());

  it("blocks window close until the matching shell has saved", () => {
    const f = fixture();
    expect(f.coordinator.intercept("close")).toBe(true);
    expect(f.exits).toEqual([]);
    f.coordinator.respond(7, { requestId: f.requests[0], saved: true });
    expect(f.exits).toEqual(["close:7"]);
    expect(f.coordinator.intercept("close")).toBe(false);
  });

  it("coalesces repeated closes and upgrades a pending close to quit", () => {
    const f = fixture();
    f.coordinator.intercept("close");
    f.coordinator.intercept("close");
    f.coordinator.intercept("quit");
    expect(f.requests).toHaveLength(1);
    f.coordinator.respond(7, { requestId: f.requests[0], saved: true });
    expect(f.exits).toEqual(["quit"]);
    expect(f.coordinator.intercept("quit")).toBe(false);
  });

  it("keeps the shell open on failed saves and permits a fresh retry", () => {
    const f = fixture();
    f.coordinator.intercept("quit");
    f.coordinator.respond(7, { requestId: f.requests[0], saved: false });
    expect(f.exits).toEqual([]);
    expect(f.cancellations).toEqual(["save-failed"]);
    expect(f.coordinator.intercept("close")).toBe(true);
    expect(f.requests).toHaveLength(2);
    f.coordinator.respond(7, { requestId: f.requests[1], saved: true });
  });

  it("recovers from missing renderer replies and ignores late success", () => {
    vi.useFakeTimers();
    const f = fixture();
    f.coordinator.intercept("quit");
    vi.advanceTimersByTime(100);
    expect(f.cancellations).toEqual(["timeout"]);
    f.coordinator.respond(7, { requestId: f.requests[0], saved: true });
    expect(f.exits).toEqual([]);
    expect(f.coordinator.intercept("close")).toBe(true);
    vi.advanceTimersByTime(100);
  });

  it("never allows a stale response to close a replacement shell", () => {
    vi.useFakeTimers();
    const f = fixture();
    f.coordinator.intercept("quit");
    f.replaceShell();
    f.coordinator.respond(7, { requestId: f.requests[0], saved: true });
    expect(f.exits).toEqual([]);
    expect(f.coordinator.intercept("close")).toBe(true);
    vi.advanceTimersByTime(100);
  });

  it("does not throw when a vanished renderer cannot receive cancellation", () => {
    vi.useFakeTimers();
    const f = fixture(true);
    f.coordinator.intercept("quit");
    expect(() => vi.advanceTimersByTime(100)).not.toThrow();
    expect(f.exits).toEqual([]);
    expect(f.coordinator.intercept("close")).toBe(true);
    f.coordinator.respond(7, { requestId: f.requests[1], saved: true });
  });
});
