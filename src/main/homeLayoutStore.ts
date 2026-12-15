import {
  homeLayoutCommitResultSchema,
  homeLayoutGetResultSchema,
  homeLayoutPreviewResultSchema,
  homeLayoutResetResultSchema,
  homeLayoutStateSchema,
  homeLayoutUndoResultSchema,
  type HomeLayoutCommitResult,
  type HomeLayoutGetResult,
  type HomeLayoutPreviewResult,
  type HomeLayoutRecovery,
  type HomeLayoutResetResult,
  type HomeLayoutState,
  type HomeLayoutUndoResult
} from "../shared/contracts";
import { canonicalHomeLayout, homeLayoutSchema, type HomeLayout } from "../shared/homeLayout";
import type { AtomicJsonInspection, AtomicJsonWriteOptions } from "./storage";

export class HomeLayoutFileLock {
  private queue: Promise<void> = Promise.resolve();

  run<T>(operation: () => Promise<T> | T): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }
}

export const homeLayoutFileLock = new HomeLayoutFileLock();

export interface HomeLayoutStorage {
  inspect(): Promise<AtomicJsonInspection<HomeLayout>>;
  write(value: HomeLayout, options?: AtomicJsonWriteOptions<HomeLayout>): Promise<void>;
}

type TimerHandle = unknown;

export interface HomeLayoutStoreOptions {
  readonly storage: HomeLayoutStorage;
  readonly lock?: HomeLayoutFileLock;
  readonly now?: () => number;
  readonly setTimer?: (callback: () => void, delayMs: number) => TimerHandle;
  readonly clearTimer?: (handle: TimerHandle) => void;
}

interface UndoLease {
  readonly prior: HomeLayout;
  readonly deadlineMs: number;
}

const undoLeaseDurationMs = 10_000;

export class HomeLayoutStore {
  private readonly storage: HomeLayoutStorage;
  private readonly lock: HomeLayoutFileLock;
  private readonly now: () => number;
  private readonly setTimer: (callback: () => void, delayMs: number) => TimerHandle;
  private readonly clearTimer: (handle: TimerHandle) => void;
  private initialized = false;
  private layout: HomeLayout = homeLayoutSchema.parse(canonicalHomeLayout);
  private layoutVersion = 0;
  private recovery: HomeLayoutRecovery = "canonical";
  private undoLease: UndoLease | null = null;
  private undoTimer: TimerHandle | null = null;

  constructor(options: HomeLayoutStoreOptions) {
    this.storage = options.storage;
    this.lock = options.lock ?? homeLayoutFileLock;
    this.now = options.now ?? Date.now;
    this.setTimer = options.setTimer ?? ((callback, delayMs) => {
      const timer = setTimeout(callback, delayMs);
      timer.unref?.();
      return timer;
    });
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as NodeJS.Timeout));
  }

  initialize(): Promise<HomeLayoutState> {
    return this.lock.run(async () => {
      await this.ensureInitialized();
      return this.currentState();
    });
  }

  get(): Promise<HomeLayoutGetResult> {
    return this.lock.run(async () => {
      await this.ensureInitialized();
      this.expireUndoLease();
      return homeLayoutGetResultSchema.parse({ status: "ok", state: this.currentState() });
    });
  }

  preview(proposal: unknown): Promise<HomeLayoutPreviewResult> {
    return this.lock.run(async () => {
      await this.ensureInitialized();
      this.expireUndoLease();
      const parsed = homeLayoutSchema.safeParse(proposal);
      if (!parsed.success) {
        return homeLayoutPreviewResultSchema.parse({
          status: "rejected",
          reason: "invalid-proposal",
          state: this.currentState()
        });
      }
      return homeLayoutPreviewResultSchema.parse({ status: "ok", state: this.currentState(parsed.data) });
    });
  }

  commit(proposal: unknown, expectedLayoutVersion: number): Promise<HomeLayoutCommitResult> {
    return this.lock.run(async () => {
      await this.ensureInitialized();
      this.expireUndoLease();
      const parsed = homeLayoutSchema.safeParse(proposal);
      if (!parsed.success) return this.rejectedCommit("invalid-proposal");
      if (this.isReadOnly()) return this.rejectedCommit("read-only");
      if (expectedLayoutVersion !== this.layoutVersion) return this.rejectedCommit("stale-version");

      const prior = homeLayoutSchema.parse(this.layout);
      try {
        await this.storage.write(parsed.data, { backup: prior });
      } catch {
        return this.rejectedCommit("write-failed");
      }

      this.layout = homeLayoutSchema.parse(parsed.data);
      this.layoutVersion += 1;
      this.recovery = "none";
      const deadlineMs = this.checkedNow() + undoLeaseDurationMs;
      if (!Number.isSafeInteger(deadlineMs)) throw new Error("Undo lease deadline exceeds the safe integer range");
      this.replaceUndoLease({ prior, deadlineMs });
      return homeLayoutCommitResultSchema.parse({ status: "ok", state: this.currentState() });
    });
  }

  undo(expectedLayoutVersion: number): Promise<HomeLayoutUndoResult> {
    return this.lock.run(async () => {
      await this.ensureInitialized();
      this.expireUndoLease();
      if (this.isReadOnly()) return this.rejectedUndo("read-only");
      if (expectedLayoutVersion !== this.layoutVersion) return this.rejectedUndo("stale-version");
      if (!this.undoLease) return this.rejectedUndo("undo-expired");

      const lease = this.undoLease;
      const current = homeLayoutSchema.parse(this.layout);
      try {
        await this.storage.write(lease.prior, { backup: current });
      } catch {
        return this.rejectedUndo("write-failed");
      }

      this.layout = homeLayoutSchema.parse(lease.prior);
      this.layoutVersion += 1;
      this.recovery = "none";
      this.clearUndoLease();
      return homeLayoutUndoResultSchema.parse({ status: "ok", state: this.currentState() });
    });
  }

  reset(): Promise<HomeLayoutResetResult> {
    return this.lock.run(async () => {
      await this.ensureInitialized();
      this.expireUndoLease();
      if (this.isReadOnly()) {
        return homeLayoutResetResultSchema.parse({
          status: "rejected",
          reason: "read-only",
          state: this.currentState()
        });
      }
      return homeLayoutResetResultSchema.parse({
        status: "ok",
        state: this.currentState(canonicalHomeLayout)
      });
    });
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    let selected: { readonly layout: HomeLayout; readonly recovery: HomeLayoutRecovery };
    try {
      selected = selectInitialLayout(await this.storage.inspect());
    } catch {
      selected = { layout: canonicalHomeLayout, recovery: "safe-home" };
    }
    this.layout = homeLayoutSchema.parse(selected.layout);
    this.recovery = selected.recovery;
    this.layoutVersion = 0;
    this.clearUndoLease();
    this.initialized = true;
  }

  private currentState(layout: HomeLayout = this.layout): HomeLayoutState {
    return homeLayoutStateSchema.parse({
      layout,
      layoutVersion: this.layoutVersion,
      undoAvailableUntilMs: this.undoLease?.deadlineMs ?? null,
      recovery: this.recovery
    });
  }

  private isReadOnly(): boolean {
    return this.recovery === "safe-home" || this.recovery === "newer-version";
  }

  private rejectedCommit(reason: "invalid-proposal" | "stale-version" | "write-failed" | "read-only"): HomeLayoutCommitResult {
    return homeLayoutCommitResultSchema.parse({ status: "rejected", reason, state: this.currentState() });
  }

  private rejectedUndo(reason: "stale-version" | "undo-expired" | "write-failed" | "read-only"): HomeLayoutUndoResult {
    return homeLayoutUndoResultSchema.parse({ status: "rejected", reason, state: this.currentState() });
  }

  private checkedNow(): number {
    const value = this.now();
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("Clock returned an invalid Unix timestamp");
    return value;
  }

  private expireUndoLease(): void {
    if (this.undoLease && this.checkedNow() >= this.undoLease.deadlineMs) this.clearUndoLease();
  }

  private replaceUndoLease(lease: UndoLease): void {
    this.clearUndoLease();
    this.undoLease = lease;
    this.scheduleUndoExpiry();
  }

  private scheduleUndoExpiry(): void {
    const lease = this.undoLease;
    if (!lease) return;
    const delayMs = Math.max(0, lease.deadlineMs - this.checkedNow());
    try {
      this.undoTimer = this.setTimer(() => {
        void this.lock.run(() => {
          if (this.undoLease !== lease) return;
          if (this.checkedNow() >= lease.deadlineMs) this.clearUndoLease();
          else this.scheduleUndoExpiry();
        }).catch(() => undefined);
      }, delayMs);
    } catch {
      this.undoTimer = null;
    }
  }

  private clearUndoLease(): void {
    const timer = this.undoTimer;
    this.undoTimer = null;
    this.undoLease = null;
    if (timer !== null) {
      try {
        this.clearTimer(timer);
      } catch {
        // The deadline is checked authoritatively by get and undo even if timer cleanup fails.
      }
    }
  }
}

function selectInitialLayout(inspection: AtomicJsonInspection<HomeLayout>): {
  readonly layout: HomeLayout;
  readonly recovery: HomeLayoutRecovery;
} {
  if (inspection.primary.status === "io-error" || inspection.backup.status === "io-error") {
    return { layout: canonicalHomeLayout, recovery: "safe-home" };
  }
  if (inspection.primary.status === "valid") {
    return { layout: inspection.primary.value, recovery: "none" };
  }
  if (isNewerVersion(inspection.primary)) {
    return { layout: canonicalHomeLayout, recovery: "newer-version" };
  }
  if (inspection.backup.status === "valid") {
    return { layout: inspection.backup.value, recovery: "backup" };
  }
  if (isNewerVersion(inspection.backup)) {
    return { layout: canonicalHomeLayout, recovery: "newer-version" };
  }
  return { layout: canonicalHomeLayout, recovery: "canonical" };
}

function isNewerVersion(document: AtomicJsonInspection<HomeLayout>["primary"]): boolean {
  return document.status === "schema-invalid"
    && document.detectedVersion !== null
    && document.detectedVersion > 1;
}
