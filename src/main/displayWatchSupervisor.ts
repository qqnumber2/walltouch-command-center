import { isAbsolute } from "node:path";
import { displayWatchCommandSchema, DisplayWatchProtocol, type DisplayWatchCommand, type DisplayWatchRecord } from "./displayWatchProtocol";

interface WatcherChild {
  stdout: NodeJS.ReadableStream;
  stdin: NodeJS.WritableStream;
  once(event: "error" | "exit", listener: (...args: unknown[]) => void): this;
  removeListener(event: "error" | "exit", listener: (...args: unknown[]) => void): this;
  kill(): boolean;
}

interface ManagedWatcherChild {
  child: WatcherChild;
  onData(chunk: unknown): void;
  onError(...args: unknown[]): void;
  onExit(...args: unknown[]): void;
  terminated: boolean;
}

interface DisplayWatchSupervisorDependencies {
  executablePath: string;
  spawnChild(path: string, args: readonly string[], options: Readonly<{ shell: false; windowsHide: true; stdio: ["pipe", "pipe", "ignore"] }>): WatcherChild;
  onRecord(record: DisplayWatchRecord): void;
  onGap(reason: "protocol" | "exit" | "error" | "heartbeat-timeout" | "restart-exhausted"): void;
  setTimer(callback: () => void, delayMs: number): unknown;
  clearTimer(handle: unknown): void;
  maximumRestarts?: number;
  heartbeatTimeoutMs?: number;
}

export class DisplayWatchSupervisor {
  private managedChild: ManagedWatcherChild | null = null;
  private restarts = 0;
  private intentionalStop = false;
  private watchdog: unknown = null;
  private restartTimer: unknown = null;

  constructor(private readonly dependencies: DisplayWatchSupervisorDependencies) {
    if (!isAbsolute(dependencies.executablePath) || !dependencies.executablePath.toLowerCase().endsWith(".exe")) {
      throw new Error("Display watcher path must be an absolute executable path");
    }
  }

  start(): void {
    if (this.managedChild) return;
    this.intentionalStop = false;
    this.spawn();
  }

  send(rawCommand: DisplayWatchCommand): boolean {
    const command = displayWatchCommandSchema.parse(rawCommand);
    if (!this.managedChild || this.managedChild.terminated) return false;
    this.managedChild.child.stdin.write(`${command}\n`);
    return true;
  }

  stop(): void {
    if (this.intentionalStop) return;
    this.intentionalStop = true;
    this.clearWatchdog();
    this.clearRestartTimer();
    if (this.managedChild) this.terminate(this.managedChild);
  }

  private spawn(): void {
    const child = this.dependencies.spawnChild(this.dependencies.executablePath, [], {
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"]
    });
    const protocol = new DisplayWatchProtocol((record) => {
      if (this.managedChild !== managed || managed.terminated) return;
      this.dependencies.onRecord(record);
      this.armWatchdog(managed);
    });
    const onData = (chunk: unknown) => {
      if (this.managedChild !== managed || managed.terminated) return;
      try {
        protocol.push(String(chunk));
      } catch {
        this.failChild(managed, "protocol");
      }
    };
    const onError = () => this.failChild(managed, "error");
    const onExit = () => this.failChild(managed, "exit", true);
    const managed: ManagedWatcherChild = { child, onData, onError, onExit, terminated: false };
    this.managedChild = managed;
    child.stdout.setEncoding?.("utf8");
    child.stdout.on("data", onData);
    child.once("error", onError);
    child.once("exit", onExit);
    this.armWatchdog(managed);
  }

  private armWatchdog(managed: ManagedWatcherChild): void {
    this.clearWatchdog();
    this.watchdog = this.dependencies.setTimer(() => {
      if (this.managedChild === managed) this.failChild(managed, "heartbeat-timeout");
    }, this.dependencies.heartbeatTimeoutMs ?? 15_000);
  }

  private clearWatchdog(): void {
    if (this.watchdog !== null) this.dependencies.clearTimer(this.watchdog);
    this.watchdog = null;
  }

  private clearRestartTimer(): void {
    if (this.restartTimer !== null) this.dependencies.clearTimer(this.restartTimer);
    this.restartTimer = null;
  }

  private terminate(managed: ManagedWatcherChild, alreadyExited = false): void {
    if (managed.terminated) return;
    managed.terminated = true;
    managed.child.stdout.removeListener("data", managed.onData);
    managed.child.removeListener("error", managed.onError);
    managed.child.removeListener("exit", managed.onExit);
    if (this.managedChild === managed) this.managedChild = null;
    if (alreadyExited) return;
    try {
      managed.child.stdin.write("STOP\n");
    } catch {
      // The process may have closed stdin immediately before termination.
    }
    try {
      managed.child.stdin.end();
    } catch {
      // A closed pipe is already terminal.
    }
    try {
      managed.child.kill();
    } catch {
      // A concurrently exited child needs no further termination.
    }
  }

  private failChild(managed: ManagedWatcherChild, reason: "protocol" | "exit" | "error" | "heartbeat-timeout", alreadyExited = false): void {
    if (this.managedChild !== managed || managed.terminated) return;
    this.clearWatchdog();
    this.terminate(managed, alreadyExited);
    if (this.intentionalStop) return;
    this.dependencies.onGap(reason);
    const maximumRestarts = this.dependencies.maximumRestarts ?? 3;
    if (this.restarts >= maximumRestarts) {
      this.dependencies.onGap("restart-exhausted");
      return;
    }
    const delay = [250, 1_000, 4_000][Math.min(this.restarts, 2)];
    this.restarts += 1;
    this.clearRestartTimer();
    this.restartTimer = this.dependencies.setTimer(() => {
      this.restartTimer = null;
      if (!this.intentionalStop && !this.managedChild) this.spawn();
    }, delay);
  }
}
