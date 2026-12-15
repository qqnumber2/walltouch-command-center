export interface DockAccessSnapshot {
  actionsEnabled: boolean;
}

export class DockAccessController {
  constructor(private safeRecoveryActive: boolean) {}

  setSafeRecoveryActive(active: boolean): void {
    this.safeRecoveryActive = active;
  }

  snapshot(): DockAccessSnapshot {
    return { actionsEnabled: !this.safeRecoveryActive };
  }
}
