export interface PowerSaveBlockerLike {
  start(type: "prevent-display-sleep"): number;
  stop(id: number): void;
  isStarted(id: number): boolean;
}

export class CookingWakeLock {
  private blockerId: number | null = null;

  constructor(private readonly blocker: PowerSaveBlockerLike) {}

  setActive(active: boolean): { active: boolean } {
    if (!active) {
      this.clear();
      return { active: false };
    }

    if (this.isActive()) return { active: true };
    this.blockerId = null;
    const candidate = this.blocker.start("prevent-display-sleep");
    if (!Number.isInteger(candidate) || candidate < 0 || !this.blocker.isStarted(candidate)) {
      if (Number.isInteger(candidate) && candidate >= 0) this.blocker.stop(candidate);
      return { active: false };
    }
    this.blockerId = candidate;
    return { active: true };
  }

  isActive(): boolean {
    return this.blockerId !== null && this.blocker.isStarted(this.blockerId);
  }

  clear(): void {
    const blockerId = this.blockerId;
    this.blockerId = null;
    if (blockerId === null) return;
    try {
      if (this.blocker.isStarted(blockerId)) this.blocker.stop(blockerId);
    } catch {
      // The process-owned blocker is already gone. Local state remains cleared.
    }
  }
}
