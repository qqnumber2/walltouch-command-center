import type { ConnectionStatus } from "./providerCoordinator";

const MINUTE = 60_000;
const UPDATE_INTERVAL = 15 * MINUTE;

/** Main-process updates continue across pages, renderer reloads and blackout. */
export class WeatherRefresh {
  private timer: ReturnType<typeof setInterval> | undefined;
  private inFlight: Promise<void> | null = null;
  private nextAttempt = 0;
  private lastAttempt = -Infinity;
  private offline = false;
  private stopped = false;

  constructor(private readonly options: { refresh(): Promise<ConnectionStatus>; isOnline(): boolean }) {}

  start(): void {
    if (this.timer || this.stopped) return;
    this.timer = setInterval(() => this.tick(), MINUTE);
    this.timer.unref?.();
    this.tick();
  }

  notifyResume(): void {
    if (this.stopped || Date.now() - this.lastAttempt < MINUTE) return;
    this.nextAttempt = 0;
    this.tick();
  }

  refreshNow(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (this.stopped) return Promise.resolve();
    this.lastAttempt = Date.now();
    const operation = (async () => {
      try {
        const status = await this.options.refresh();
        this.nextAttempt = this.lastAttempt + (["live", "needs-action"].includes(status.state) ? UPDATE_INTERVAL : MINUTE);
      } catch {
        this.nextAttempt = this.lastAttempt + MINUTE;
      }
    })();
    this.inFlight = operation;
    void operation.finally(() => { if (this.inFlight === operation) this.inFlight = null; });
    return operation;
  }

  stop(): void {
    this.stopped = true;
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private tick(): void {
    if (this.stopped) return;
    if (!this.options.isOnline()) { this.offline = true; return; }
    if (this.offline) { this.offline = false; this.nextAttempt = 0; }
    if (Date.now() >= this.nextAttempt) void this.refreshNow();
  }
}
