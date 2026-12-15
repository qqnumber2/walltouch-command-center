import type { HueCommandRateClass, HuePreparedCommand } from "./hueClient";

export interface HueCommandQueueOptions {
  readonly send: (command: HuePreparedCommand, signal: AbortSignal) => Promise<void>;
  readonly now?: () => number;
  readonly wait?: (delayMs: number, signal: AbortSignal) => Promise<void>;
}

interface QueueWaiter {
  resolve(): void;
  reject(error: unknown): void;
}

interface QueueEntry {
  command: HuePreparedCommand;
  readonly waiters: QueueWaiter[];
}

/** Serial Hue command scheduler with per-rate-class pacing and latest-wins target coalescing. */
export class HueCommandQueue {
  private readonly controller = new AbortController();
  private readonly entries: QueueEntry[] = [];
  private readonly pendingByTarget = new Map<string, QueueEntry>();
  private readonly lastStartedAt = new Map<HueCommandRateClass, number>();
  private readonly now: () => number;
  private readonly wait: (delayMs: number, signal: AbortSignal) => Promise<void>;
  private draining = false;
  private disposed = false;

  constructor(private readonly options: HueCommandQueueOptions) {
    this.now = options.now ?? (() => Date.now());
    this.wait = options.wait ?? waitForDelay;
  }

  get pendingCount(): number {
    return this.entries.length;
  }

  enqueue(command: HuePreparedCommand): Promise<void> {
    if (this.disposed) return Promise.reject(abortError());
    return new Promise<void>((resolve, reject) => {
      const waiter = { resolve, reject };
      // Scene staging and recalls affect several lights. Do not coalesce across
      // that ordering barrier, or a newer palette can execute before an older
      // room-off command and leave the user's final intent reversed.
      if (command.rateClass === "scene" || command.rateClass === "mood") {
        const sameMood = command.rateClass === "mood" ? this.pendingByTarget.get(command.targetId) : undefined;
        this.pendingByTarget.clear();
        if (sameMood?.command.rateClass === "mood") this.pendingByTarget.set(command.targetId, sameMood);
      } else {
        for (const [target, entry] of this.pendingByTarget) {
          if (entry.command.rateClass === "mood") this.pendingByTarget.delete(target);
        }
      }
      if (command.rateClass !== "scene") {
        const pending = this.pendingByTarget.get(command.targetId);
        if (pending) {
          assertCompatible(pending.command, command);
          pending.command = {
            ...pending.command,
            body: mergeMutationBody(pending.command.body, command.body)
          };
          pending.waiters.push(waiter);
          return;
        }
      }

      const entry = { command: clonePreparedCommand(command), waiters: [waiter] };
      this.entries.push(entry);
      if (command.rateClass !== "scene") this.pendingByTarget.set(command.targetId, entry);
      this.scheduleDrain();
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const error = abortError();
    this.controller.abort(error);
    this.pendingByTarget.clear();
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
        try {
          try {
            // A paced write has not reached the bridge yet; keep accepting the
            // latest values throughout its cooldown instead of sending stale ones.
            await this.pace(entry.command);
          } finally {
            if (this.pendingByTarget.get(entry.command.targetId) === entry) {
              this.pendingByTarget.delete(entry.command.targetId);
            }
          }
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

  private async pace(command: HuePreparedCommand): Promise<void> {
    const previous = this.lastStartedAt.get(command.rateClass);
    if (previous !== undefined) {
      const remaining = previous + command.minimumIntervalMs - this.now();
      if (remaining > 0) await this.wait(remaining, this.controller.signal);
    }
    throwIfAborted(this.controller.signal);
    this.lastStartedAt.set(command.rateClass, this.now());
  }
}

function assertCompatible(current: HuePreparedCommand, next: HuePreparedCommand): void {
  if (
    current.rateClass !== next.rateClass
    || current.minimumIntervalMs !== next.minimumIntervalMs
    || current.path !== next.path
  ) throw new Error(`Incompatible Hue commands for target ${next.targetId}`);
}

function clonePreparedCommand(command: HuePreparedCommand): HuePreparedCommand {
  return { ...command, body: structuredClone(command.body) };
}

function mergeMutationBody(current: Readonly<Record<string, unknown>>, next: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const body = { ...current, ...structuredClone(next) };
  // xy and mirek select different color modes. Retaining a superseded mode
  // leaves the bridge to choose which one wins instead of honoring the user.
  if (next.color !== undefined && next.color_temperature === undefined) delete body.color_temperature;
  if (next.color_temperature !== undefined && next.color === undefined) delete body.color;
  return body;
}

function resolveEntry(entry: QueueEntry): void {
  for (const waiter of entry.waiters) waiter.resolve();
}

function rejectEntry(entry: QueueEntry, error: unknown): void {
  for (const waiter of entry.waiters) waiter.reject(error);
}

function waitForDelay(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(signal.reason ?? abortError());
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(finish, delayMs);
    const onAbort = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      reject(signal.reason ?? abortError());
    };
    function finish(): void {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function withAbort<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason ?? abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => finish(() => reject(signal.reason ?? abortError()));
    const finish = (settle: () => void): void => {
      signal.removeEventListener("abort", onAbort);
      settle();
    };
    signal.addEventListener("abort", onAbort, { once: true });
    void operation.then(
      (value) => finish(() => resolve(value)),
      (error) => finish(() => reject(error))
    );
  });
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason ?? abortError();
}

function abortError(): DOMException {
  return new DOMException("The Hue command queue was cancelled.", "AbortError");
}
