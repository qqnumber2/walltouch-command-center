import { describe, expect, it } from "vitest";
import type { HuePreparedCommand } from "./hueClient";
import { HueCommandQueue } from "./hueCommandQueue";

function prepared(
  targetId: string,
  rateClass: HuePreparedCommand["rateClass"],
  minimumIntervalMs: number,
  body: Readonly<Record<string, unknown>>
): HuePreparedCommand {
  const resourceType = rateClass === "group" ? "grouped_light" : rateClass;
  return {
    targetId,
    rateClass,
    minimumIntervalMs,
    path: `/clip/v2/resource/${resourceType}/${targetId}`,
    body
  };
}

function deferred(): { readonly promise: Promise<void>; resolve(): void; reject(error: unknown): void } {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function nextTurn(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("HueCommandQueue", () => {
  it("coalesces complete palettes but never moves a newer palette before an intervening group change", async () => {
    const sent: HuePreparedCommand[] = [];
    const queue = new HueCommandQueue({ now: () => 0, wait: async () => undefined, send: async command => { sent.push(command); } });
    const mood = (value: number) => prepared("room-1", "mood", 1000, { actions: [{ value }] });
    await Promise.all([
      queue.enqueue(mood(1)), queue.enqueue(mood(2)),
      queue.enqueue(prepared("grouped-1", "group", 1000, { on: { on: false } })), queue.enqueue(mood(3))
    ]);
    expect(sent.map(command => command.body)).toEqual([{ actions: [{ value: 2 }] }, { on: { on: false } }, { actions: [{ value: 3 }] }]);
  });

  it.each(["color", "color_temperature"])("keeps only the final %s mode when coalescing a group's changes", async (last) => {
    const sent: HuePreparedCommand[] = [];
    const queue = new HueCommandQueue({ send: async command => { sent.push(command); } });
    const firstBody = last === "color" ? { color_temperature: { mirek: 300 } } : { color: { xy: { x: .3, y: .3 } } };
    const lastBody = last === "color" ? { color: { xy: { x: .5, y: .4 } } } : { color_temperature: { mirek: 450 } };
    await Promise.all([
      queue.enqueue(prepared("group-1", "group", 1000, { on: { on: true }, ...firstBody })),
      queue.enqueue(prepared("group-1", "group", 1000, lastBody))
    ]);
    expect(sent.map(command => command.body)).toEqual([{ on: { on: true }, ...lastBody }]);
  });

  it("keeps one pending mutation per target and merges each property with latest value winning", async () => {
    const first = deferred();
    const sent: HuePreparedCommand[] = [];
    const queue = new HueCommandQueue({
      send: async (command) => {
        sent.push(command);
        if (sent.length === 1) await first.promise;
      }
    });

    const executing = queue.enqueue(prepared("light-1", "light", 100, { dimming: { brightness: 5 } }));
    await nextTurn();
    const pendingOn = queue.enqueue(prepared("light-1", "light", 100, {
      on: { on: true },
      dimming: { brightness: 20 }
    }));
    const pendingLatest = queue.enqueue(prepared("light-1", "light", 100, {
      dimming: { brightness: 80 },
      color_temperature: { mirek: 275 }
    }));

    expect(queue.pendingCount).toBe(1);
    first.resolve();
    await Promise.all([executing, pendingOn, pendingLatest]);

    expect(sent).toEqual([
      prepared("light-1", "light", 100, { dimming: { brightness: 5 } }),
      prepared("light-1", "light", 100, {
        on: { on: true },
        dimming: { brightness: 80 },
        color_temperature: { mirek: 275 }
      })
    ]);
  });

  it("honors prepared-command pacing metadata independently for light and group rate classes", async () => {
    let now = 0;
    const starts: Array<{ readonly rateClass: string; readonly at: number }> = [];
    const queue = new HueCommandQueue({
      now: () => now,
      wait: async (delayMs, signal) => {
        if (signal.aborted) throw signal.reason;
        now += delayMs;
      },
      send: async (command) => {
        starts.push({ rateClass: command.rateClass, at: now });
      }
    });

    await Promise.all([
      queue.enqueue(prepared("light-1", "light", 100, { on: { on: true } })),
      queue.enqueue(prepared("light-2", "light", 100, { on: { on: false } })),
      queue.enqueue(prepared("grouped-1", "group", 1_000, { on: { on: true } })),
      queue.enqueue(prepared("grouped-2", "group", 1_000, { on: { on: false } }))
    ]);

    const lightStarts = starts.filter((start) => start.rateClass === "light").map((start) => start.at);
    const groupStarts = starts.filter((start) => start.rateClass === "group").map((start) => start.at);
    expect(lightStarts[1] - lightStarts[0]).toBeGreaterThanOrEqual(100);
    expect(groupStarts[1] - groupStarts[0]).toBeGreaterThanOrEqual(1_000);
  });

  it("sends the latest group value when updates arrive during the bridge cooldown", async () => {
    let now = 0;
    const cooldownStarted = deferred();
    const cooldown = deferred();
    const sent: HuePreparedCommand[] = [];
    const queue = new HueCommandQueue({
      now: () => now,
      wait: async (delayMs) => {
        cooldownStarted.resolve();
        await cooldown.promise;
        now += delayMs;
      },
      send: async (command) => { sent.push(structuredClone(command)); }
    });

    await queue.enqueue(prepared("grouped-1", "group", 1_000, { dimming: { brightness: 10 } }));
    const intermediate = queue.enqueue(prepared("grouped-1", "group", 1_000, {
      on: { on: true }, dimming: { brightness: 20 }
    }));
    await cooldownStarted.promise;
    const latest = queue.enqueue(prepared("grouped-1", "group", 1_000, { dimming: { brightness: 80 } }));
    cooldown.resolve();
    await Promise.all([intermediate, latest]);

    expect(sent.map((command) => command.body)).toEqual([
      { dimming: { brightness: 10 } },
      { on: { on: true }, dimming: { brightness: 80 } }
    ]);
    expect(now).toBe(1_000);
  });

  it("serializes scene activations without merging repeated targets", async () => {
    const first = deferred();
    const sent: string[] = [];
    let active = 0;
    let maximumActive = 0;
    const queue = new HueCommandQueue({
      send: async (command) => {
        sent.push(command.targetId);
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        if (sent.length === 1) await first.promise;
        active -= 1;
      }
    });

    const firstScene = queue.enqueue(prepared("scene-1", "scene", 0, { recall: { action: "active" } }));
    const secondScene = queue.enqueue(prepared("scene-1", "scene", 0, { recall: { action: "active" } }));
    await nextTurn();
    expect(sent).toEqual(["scene-1"]);

    first.resolve();
    await Promise.all([firstScene, secondScene]);

    expect(sent).toEqual(["scene-1", "scene-1"]);
    expect(maximumActive).toBe(1);
  });

  it("cancels the executing operation and rejects pending work when disposed", async () => {
    const sent: string[] = [];
    const queue = new HueCommandQueue({
      send: (command, signal) => new Promise<void>((_resolve, reject) => {
        sent.push(command.targetId);
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      })
    });

    const executing = queue.enqueue(prepared("light-1", "light", 100, { on: { on: true } }));
    const pending = queue.enqueue(prepared("light-2", "light", 100, { on: { on: true } }));
    await nextTurn();
    queue.dispose();

    await expect(executing).rejects.toMatchObject({ name: "AbortError" });
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(sent).toEqual(["light-1"]);
  });

  it("propagates an executing failure while still sending a later command for that target", async () => {
    const first = deferred();
    const sent: HuePreparedCommand[] = [];
    const queue = new HueCommandQueue({
      send: async (command) => {
        sent.push(command);
        if (sent.length === 1) await first.promise;
      }
    });

    const failing = queue.enqueue(prepared("light-1", "light", 100, { dimming: { brightness: 10 } }));
    await nextTurn();
    const later = queue.enqueue(prepared("light-1", "light", 100, { dimming: { brightness: 70 } }));
    first.reject(new Error("bridge unavailable"));

    await expect(failing).rejects.toThrow("bridge unavailable");
    await expect(later).resolves.toBeUndefined();
    expect(sent.map((command) => command.body)).toEqual([
      { dimming: { brightness: 10 } },
      { dimming: { brightness: 70 } }
    ]);
  });
});
