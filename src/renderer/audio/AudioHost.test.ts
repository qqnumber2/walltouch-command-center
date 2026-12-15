import { AudioHost } from "./AudioHost";

describe("AudioHost", () => {
  it("uses one global rolling deque with exact 999 and 1000 millisecond boundaries", () => {
    let now = 0;
    const start = vi.fn();
    const host = new AudioHost({ now: () => now, contextState: () => "running", start, clearNodes: vi.fn(), resume: vi.fn() });
    expect(host.handle({ type: "play", event: "commit" })).toBe(true);
    now = 1;
    expect(host.handle({ type: "play", event: "failure" })).toBe(true);
    now = 999;
    expect(host.handle({ type: "play", event: "swipe" })).toBe(true);
    expect(host.handle({ type: "play", event: "commit" })).toBe(false);
    now = 1000;
    expect(host.handle({ type: "play", event: "commit" })).toBe(true);
    expect(start.mock.calls.map(([event]) => event)).toEqual(["commit", "failure", "swipe", "commit"]);
  });

  it("drops a fourth event without queue or delayed replay", () => {
    let now = 20;
    const start = vi.fn();
    const host = new AudioHost({ now: () => now, contextState: () => "running", start, clearNodes: vi.fn(), resume: vi.fn() });
    for (const event of ["commit", "failure", "swipe"] as const) expect(host.handle({ type: "play", event })).toBe(true);
    expect(host.handle({ type: "play", event: "commit" })).toBe(false);
    now = 2_000;
    expect(start).toHaveBeenCalledTimes(3);
  });

  it.each(["lock", "suspend", "blur", "shield", "audio-context-resume", "host-reset"] as const)(
    "clears timestamps and live nodes for %s",
    (reason) => {
      const clearNodes = vi.fn();
      const host = new AudioHost({ now: () => 0, contextState: () => "running", start: vi.fn(), clearNodes, resume: vi.fn() });
      host.handle({ type: "play", event: "commit" });
      expect(host.handle({ type: "clear", reason })).toBe(false);
      expect(clearNodes).toHaveBeenCalledTimes(1);
      expect(host.activeStartCount()).toBe(0);
    }
  );

  it("drops while suspended, resumes silently, and never replays the dropped event", async () => {
    let state: AudioContextState = "suspended";
    const start = vi.fn();
    const clearNodes = vi.fn();
    const resume = vi.fn(async () => { state = "running"; });
    const host = new AudioHost({ now: () => 0, contextState: () => state, start, clearNodes, resume });
    expect(host.handle({ type: "play", event: "commit" })).toBe(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(resume).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
    expect(clearNodes).toHaveBeenCalled();
    expect(host.handle({ type: "play", event: "failure" })).toBe(true);
  });

  it("cleans every ended source node", () => {
    let ended: (() => void) | undefined;
    const disconnect = vi.fn();
    const host = new AudioHost({
      now: () => 0,
      contextState: () => "running",
      start: (_event, onEnded) => { ended = onEnded; return disconnect; },
      clearNodes: vi.fn(),
      resume: vi.fn()
    });
    host.handle({ type: "play", event: "commit" });
    expect(host.liveNodeCount()).toBe(1);
    ended?.();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(host.liveNodeCount()).toBe(0);
  });
});
