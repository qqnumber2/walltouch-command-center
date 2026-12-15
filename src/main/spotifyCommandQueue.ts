import type { SpotifyCommand } from "../shared/spotify";

export interface SpotifyCommandQueueOptions {
  readonly send: (command: SpotifyCommand, signal: AbortSignal) => Promise<void>;
}

interface QueueWaiter {
  resolve(): void;
  reject(error: unknown): void;
}

interface QueueEntry {
  command: SpotifyCommand;
  readonly waiters: QueueWaiter[];
}

type CoalescedKind = "seek" | "volume";

/** Serial Spotify mutation queue with latest-wins pending seek and volume values. */
export class SpotifyCommandQueue {
  private readonly controller = new AbortController();
  private readonly entries: QueueEntry[] = [];
  private readonly pendingByKind = new Map<CoalescedKind, QueueEntry>();
  private draining = false;
  private disposed = false;

  constructor(private readonly options: SpotifyCommandQueueOptions) {}

  get pendingCount(): number {
    return this.entries.length;
  }

  enqueue(command: SpotifyCommand): Promise<void> {
    if (this.disposed) return Promise.reject(abortError());
    return new Promise<void>((resolve, reject) => {
      const waiter = { resolve, reject };
      const coalescedKind = command.kind === "seek" || command.kind === "volume" ? command.kind : null;
      const pending = coalescedKind ? this.pendingByKind.get(coalescedKind) : undefined;
      if (pending) {
        pending.command = structuredClone(command);
        pending.waiters.push(waiter);
        return;
      }

      const entry = { command: structuredClone(command), waiters: [waiter] };
      this.entries.push(entry);
      if (coalescedKind) this.pendingByKind.set(coalescedKind, entry);
      this.scheduleDrain();
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const error = abortError();
    this.controller.abort(error);
    this.pendingByKind.clear();
    for (const entry of this.entries.splice(0)) rejectEntry(entry, error);
  }

  private scheduleDrain(): void {
    if (this.draining) return;
    this.draining = true;
    queueMicrotask(() => { void this.drain(); });
  }

  private async drain(): Promise<void> {
    try {
      while (!this.disposed) {
        const entry = this.entries.shift();
        if (!entry) return;
        if ((entry.command.kind === "seek" || entry.command.kind === "volume")
          && this.pendingByKind.get(entry.command.kind) === entry) {
          this.pendingByKind.delete(entry.command.kind);
        }
        try {
          await withAbort(this.options.send(entry.command, this.controller.signal), this.controller.signal);
          resolveEntry(entry);
        } catch (error) {
          rejectEntry(entry, error);
        }
      }
    } finally {
      this.draining = false;
      if (!this.disposed && this.entries.length > 0) this.scheduleDrain();
    }
  }
}

function resolveEntry(entry: QueueEntry): void {
  for (const waiter of entry.waiters) waiter.resolve();
}

function rejectEntry(entry: QueueEntry, error: unknown): void {
  for (const waiter of entry.waiters) waiter.reject(error);
}

function withAbort<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason ?? abortError());
  return new Promise<T>((resolve, reject) => {
    const finish = (settle: () => void): void => {
      signal.removeEventListener("abort", onAbort);
      settle();
    };
    const onAbort = (): void => finish(() => reject(signal.reason ?? abortError()));
    signal.addEventListener("abort", onAbort, { once: true });
    void operation.then(
      (value) => finish(() => resolve(value)),
      (error) => finish(() => reject(error))
    );
  });
}

function abortError(): DOMException {
  return new DOMException("The Spotify command queue was cancelled.", "AbortError");
}
