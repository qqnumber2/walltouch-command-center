import { describe, expect, it } from "vitest";
import type { SpotifyCommand } from "../shared/spotify";
import { SpotifyCommandQueue } from "./spotifyCommandQueue";

describe("SpotifyCommandQueue", () => {
  it("serializes transport commands in issue order", async () => {
    const first = deferred();
    const sent: SpotifyCommand[] = [];
    let active = 0;
    let maximumActive = 0;
    const queue = new SpotifyCommandQueue({
      send: async (command) => {
        sent.push(command);
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        if (sent.length === 1) await first.promise;
        active -= 1;
      }
    });

    const play = queue.enqueue({ kind: "play" });
    const next = queue.enqueue({ kind: "next" });
    await nextTurn();
    expect(sent).toEqual([{ kind: "play" }]);
    first.resolve();
    await Promise.all([play, next]);

    expect(sent).toEqual([{ kind: "play" }, { kind: "next" }]);
    expect(maximumActive).toBe(1);
  });

  it("coalesces pending seeks with the latest value winning for every waiter", async () => {
    const first = deferred();
    const sent: SpotifyCommand[] = [];
    const queue = new SpotifyCommandQueue({
      send: async (command) => {
        sent.push(command);
        if (sent.length === 1) await first.promise;
      }
    });

    const play = queue.enqueue({ kind: "play" });
    await nextTurn();
    const earlySeek = queue.enqueue({ kind: "seek", positionMs: 1_000 });
    const latestSeek = queue.enqueue({ kind: "seek", positionMs: 8_000 });
    expect(queue.pendingCount).toBe(1);

    first.resolve();
    await Promise.all([play, earlySeek, latestSeek]);
    expect(sent).toEqual([{ kind: "play" }, { kind: "seek", positionMs: 8_000 }]);
  });

  it("coalesces only matching pending volume commands and preserves other commands", async () => {
    const first = deferred();
    const sent: SpotifyCommand[] = [];
    const queue = new SpotifyCommandQueue({
      send: async (command) => {
        sent.push(command);
        if (sent.length === 1) await first.promise;
      }
    });

    const play = queue.enqueue({ kind: "play" });
    await nextTurn();
    const volume20 = queue.enqueue({ kind: "volume", volumePercent: 20 });
    const pause = queue.enqueue({ kind: "pause" });
    const volume70 = queue.enqueue({ kind: "volume", volumePercent: 70 });

    first.resolve();
    await Promise.all([play, volume20, pause, volume70]);
    expect(sent).toEqual([
      { kind: "play" },
      { kind: "volume", volumePercent: 70 },
      { kind: "pause" }
    ]);
  });

  it("aborts executing work and rejects pending work when disposed", async () => {
    const queue = new SpotifyCommandQueue({
      send: (_command, signal) => new Promise<void>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      })
    });
    const executing = queue.enqueue({ kind: "play" });
    const pending = queue.enqueue({ kind: "next" });
    await nextTurn();

    queue.dispose();

    await expect(executing).rejects.toMatchObject({ name: "AbortError" });
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await expect(queue.enqueue({ kind: "pause" })).rejects.toMatchObject({ name: "AbortError" });
  });
});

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
