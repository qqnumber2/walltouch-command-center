import {
  providerTransitionAcknowledgementSchema,
  providerTransitionPrepareSchema,
  type ProviderTransitionAcknowledgement,
  type ProviderTransitionPrepare
} from "../shared/transitionContracts";

export type ProviderTransitionResult = Readonly<
  | { generation: number; status: "completed" }
  | { generation: number; status: "cancelled"; reason: "superseded" | "timeout" | "renderer-loss" | "execute-failed" }
>;

interface ProviderTransitionDependencies {
  sendPrepare(message: ProviderTransitionPrepare): void;
  setTimer(callback: () => void, delayMs: number): unknown;
  clearTimer(handle: unknown): void;
  onExecutingInvalidated?(message: ProviderTransitionPrepare): void;
  timeoutMs?: number;
}

interface PendingTransition {
  readonly message: ProviderTransitionPrepare;
  readonly execute: (signal: AbortSignal) => Promise<void> | void;
  readonly commit: () => void;
  readonly resolve: (result: ProviderTransitionResult) => void;
  readonly abortController: AbortController;
  timer: unknown;
  phase: "awaiting-ack" | "executing";
}

export class ProviderTransitionCoordinator {
  private generation = 0;
  private pending: PendingTransition | null = null;

  constructor(private readonly dependencies: ProviderTransitionDependencies) {}

  run(
    request: Omit<ProviderTransitionPrepare, "generation">,
    execute: (signal: AbortSignal) => Promise<void> | void,
    commit: () => void = () => undefined
  ): Promise<ProviderTransitionResult> {
    this.cancel("superseded");
    const message = providerTransitionPrepareSchema.parse({ ...request, generation: ++this.generation });
    return new Promise((resolve) => {
      const pending: PendingTransition = {
        message,
        execute,
        commit,
        resolve,
        abortController: new AbortController(),
        timer: undefined,
        phase: "awaiting-ack"
      };
      this.pending = pending;
      pending.timer = this.dependencies.setTimer(() => {
        if (this.pending === pending) this.cancel("timeout");
      }, this.dependencies.timeoutMs ?? 1_000);
      this.dependencies.sendPrepare(message);
    });
  }

  acknowledge(raw: ProviderTransitionAcknowledgement): boolean {
    const acknowledgement = providerTransitionAcknowledgementSchema.parse(raw);
    const pending = this.pending;
    if (!pending || acknowledgement.generation !== pending.message.generation) return false;
    this.dependencies.clearTimer(pending.timer);
    pending.phase = "executing";
    void Promise.resolve().then(() => {
      if (this.pending !== pending || pending.abortController.signal.aborted) return;
      return pending.execute(pending.abortController.signal);
    }).then(
      () => {
        if (this.pending !== pending || pending.abortController.signal.aborted) return;
        try {
          pending.commit();
        } catch {
          this.pending = null;
          pending.abortController.abort();
          this.dependencies.onExecutingInvalidated?.(pending.message);
          pending.resolve({ generation: pending.message.generation, status: "cancelled", reason: "execute-failed" });
          return;
        }
        this.pending = null;
        pending.resolve({ generation: pending.message.generation, status: "completed" });
      },
      () => {
        if (this.pending !== pending) return;
        this.pending = null;
        pending.abortController.abort();
        this.dependencies.onExecutingInvalidated?.(pending.message);
        pending.resolve({ generation: pending.message.generation, status: "cancelled", reason: "execute-failed" });
      }
    );
    return true;
  }

  rendererLost(): void {
    this.cancel("renderer-loss");
  }

  supersede(): void {
    this.cancel("superseded");
  }

  private cancel(reason: "superseded" | "timeout" | "renderer-loss"): void {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    pending.abortController.abort();
    if (pending.phase === "awaiting-ack") this.dependencies.clearTimer(pending.timer);
    else this.dependencies.onExecutingInvalidated?.(pending.message);
    pending.resolve({ generation: pending.message.generation, status: "cancelled", reason });
  }
}
