import { randomUUID } from "node:crypto";
import type { ShellCloseCancellation, ShellCloseRequest, ShellCloseResult } from "../shared/shellCloseContracts";

interface CloseSaveDependencies {
  currentShellId(): number | undefined;
  requestSave(shellId: number, request: ShellCloseRequest): void;
  cancelSave(shellId: number, cancellation: ShellCloseCancellation): void;
  closeShell(shellId: number): void;
  quit(): void;
  timeoutMs?: number;
}

/** Only actual window close/app quit events enter this barrier, never renderer reloads. */
export class CloseSaveCoordinator {
  private pending?: { shellId: number; requestId: string; quit: boolean; timer: ReturnType<typeof setTimeout> };
  private approvedShellId?: number;
  private approvedQuit = false;

  constructor(private readonly dependencies: CloseSaveDependencies) {}

  /** True means the caller must preventDefault before any service teardown. */
  intercept(kind: "close" | "quit"): boolean {
    const shellId = this.dependencies.currentShellId();
    if (this.approvedQuit || shellId === undefined) return false;
    if (kind === "close" && this.approvedShellId === shellId) {
      this.approvedShellId = undefined;
      return false;
    }
    if (this.pending?.shellId === shellId) {
      this.pending.quit ||= kind === "quit";
      return true;
    }
    if (this.pending) this.cancel("renderer-unavailable");
    const requestId = randomUUID();
    this.pending = {
      shellId, requestId, quit: kind === "quit",
      timer: setTimeout(() => this.cancel("timeout"), this.dependencies.timeoutMs ?? 10_000)
    };
    try {
      this.dependencies.requestSave(shellId, { requestId });
    } catch {
      this.cancel("renderer-unavailable");
    }
    return true;
  }

  respond(shellId: number, result: ShellCloseResult): void {
    const pending = this.pending;
    if (!pending || pending.shellId !== shellId || pending.requestId !== result.requestId) return;
    if (this.dependencies.currentShellId() !== shellId) {
      this.cancel("renderer-unavailable");
      return;
    }
    if (!result.saved) {
      this.cancel("save-failed");
      return;
    }
    clearTimeout(pending.timer);
    this.pending = undefined;
    if (pending.quit) {
      this.approvedQuit = true;
      this.dependencies.quit();
    } else {
      this.approvedShellId = shellId;
      this.dependencies.closeShell(shellId);
    }
  }

  private cancel(reason: ShellCloseCancellation["reason"]): void {
    const pending = this.pending;
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending = undefined;
    try {
      this.dependencies.cancelSave(pending.shellId, { requestId: pending.requestId, reason });
    } catch {
      // The old renderer may have disappeared between the liveness check and send.
    }
  }
}
