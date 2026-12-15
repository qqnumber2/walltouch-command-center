import type { DisplayWatchRecord } from "./displayWatchProtocol";
import type { WakeGuardCoordinator } from "./wakeGuardCoordinator";

export class DisplayWatchRecordRouter {
  constructor(
    private readonly wakeGuard: WakeGuardCoordinator,
    private readonly markHealthy: () => void
  ) {}

  handle(record: DisplayWatchRecord): void {
    if (record.type !== "state") return;
    if (!this.wakeGuard.handleState(record.source, record.value)) return;
    this.markHealthy();
  }
}
