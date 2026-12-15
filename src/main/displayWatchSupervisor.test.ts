import { resolve } from "node:path";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { DisplayWatchSupervisor } from "./displayWatchSupervisor";

class FakeChild extends EventEmitter {
  stdout = new PassThrough();
  stdin = new PassThrough();
  kill = vi.fn(() => true);
}

describe("display watcher supervisor", () => {
  it("spawns a verified absolute helper with no arguments and never queues commands", () => {
    const child = new FakeChild();
    const spawnChild = vi.fn(() => child);
    const supervisor = new DisplayWatchSupervisor({
      executablePath: resolve("resources/display-watch/WallTouch.DisplayWatch.exe"),
      spawnChild,
      onRecord: vi.fn(),
      onGap: vi.fn(),
      setTimer: () => 1,
      clearTimer: () => undefined
    });
    expect(supervisor.send("OFF")).toBe(false);
    supervisor.start();
    expect(spawnChild).toHaveBeenCalledWith(expect.stringMatching(/WallTouch\.DisplayWatch\.exe$/), [], {
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"]
    });
    const writes: Buffer[] = [];
    child.stdin.on("data", (value) => writes.push(value));
    expect(supervisor.send("OFF")).toBe(true);
    expect(Buffer.concat(writes).toString("utf8")).toBe("OFF\n");
  });

  it("fails closed on malformed output and bounds restarts", () => {
    const children: FakeChild[] = [];
    const gaps: string[] = [];
    const timers: Array<() => void> = [];
    const supervisor = new DisplayWatchSupervisor({
      executablePath: resolve("resources/display-watch/WallTouch.DisplayWatch.exe"),
      spawnChild: () => { const child = new FakeChild(); children.push(child); return child; },
      onRecord: vi.fn(),
      onGap: (reason) => gaps.push(reason),
      setTimer: (callback) => { timers.push(callback); return callback; },
      clearTimer: (handle) => {
        const index = timers.indexOf(handle as () => void);
        if (index >= 0) timers.splice(index, 1);
      },
      maximumRestarts: 2
    });
    supervisor.start();
    children[0].stdout.write('{"version":1,"type":"bad","sequence":1}\n');
    expect(gaps).toContain("protocol");
    timers.shift()?.();
    children[1].emit("exit", 1);
    timers.shift()?.();
    children[2].emit("exit", 1);
    expect(children).toHaveLength(3);
    expect(gaps.at(-1)).toBe("restart-exhausted");
  });

  it("starts the heartbeat watchdog before the helper emits its first record", () => {
    const child = new FakeChild();
    const gaps: string[] = [];
    const timers: Array<{ callback: () => void; delay: number }> = [];
    const supervisor = new DisplayWatchSupervisor({
      executablePath: resolve("resources/display-watch/WallTouch.DisplayWatch.exe"),
      spawnChild: () => child,
      onRecord: vi.fn(),
      onGap: (reason) => gaps.push(reason),
      setTimer: (callback, delay) => { timers.push({ callback, delay }); return timers.length; },
      clearTimer: () => undefined,
      maximumRestarts: 0,
      heartbeatTimeoutMs: 321
    });
    supervisor.start();
    expect(timers.map(({ delay }) => delay)).toContain(321);
    timers.find(({ delay }) => delay === 321)?.callback();
    expect(gaps).toEqual(["heartbeat-timeout", "restart-exhausted"]);
  });

  it("terminates and detaches a protocol-failed child before spawning its replacement", () => {
    const children: FakeChild[] = [];
    const timers: Array<() => void> = [];
    const supervisor = new DisplayWatchSupervisor({
      executablePath: resolve("resources/display-watch/WallTouch.DisplayWatch.exe"),
      spawnChild: () => { const child = new FakeChild(); children.push(child); return child; },
      onRecord: vi.fn(),
      onGap: vi.fn(),
      setTimer: (callback) => { timers.push(callback); return callback; },
      clearTimer: (handle) => {
        const index = timers.indexOf(handle as () => void);
        if (index >= 0) timers.splice(index, 1);
      }
    });
    supervisor.start();
    const failed = children[0];
    const writes: Buffer[] = [];
    failed.stdin.on("data", (value) => writes.push(value));

    failed.stdout.write('{"version":1,"type":"bad","sequence":1}\n');

    expect(failed.stdout.listenerCount("data")).toBe(0);
    expect(failed.listenerCount("error")).toBe(0);
    expect(failed.listenerCount("exit")).toBe(0);
    expect(Buffer.concat(writes).toString("utf8")).toBe("STOP\n");
    expect(failed.stdin.writableEnded).toBe(true);
    expect(failed.kill).toHaveBeenCalledTimes(1);
    expect(children).toHaveLength(1);
    timers.shift()?.();
    expect(children).toHaveLength(2);
  });

  it("terminates a live child exactly once and cancels every pending restart after stop", () => {
    const children: FakeChild[] = [];
    const timers: Array<() => void> = [];
    const supervisor = new DisplayWatchSupervisor({
      executablePath: resolve("resources/display-watch/WallTouch.DisplayWatch.exe"),
      spawnChild: () => { const child = new FakeChild(); children.push(child); return child; },
      onRecord: vi.fn(),
      onGap: vi.fn(),
      setTimer: (callback) => { timers.push(callback); return callback; },
      clearTimer: (handle) => {
        const index = timers.indexOf(handle as () => void);
        if (index >= 0) timers.splice(index, 1);
      }
    });
    supervisor.start();
    const child = children[0];
    const writes: Buffer[] = [];
    child.stdin.on("data", (value) => writes.push(value));

    supervisor.stop();
    supervisor.stop();
    for (const timer of [...timers]) timer();

    expect(Buffer.concat(writes).toString("utf8")).toBe("STOP\n");
    expect(child.stdin.writableEnded).toBe(true);
    expect(child.kill).toHaveBeenCalledTimes(1);
    expect(children).toHaveLength(1);
  });
});
