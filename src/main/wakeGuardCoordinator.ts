import { wakeGenerationSchema, type WakeGeneration } from "../shared/wakeGuardContracts";

type DisplayStateSource = "session" | "console";
type DisplayStateValue = 0 | 1 | 2;

interface WakeGuardCoordinatorDependencies {
  cancelInteractions(): void;
  publish(state: WakeGeneration): void;
}

export class WakeGuardCoordinator {
  private state: WakeGeneration = wakeGenerationSchema.parse({ generation: 0, mode: "block" });
  private readonly displayStates: Partial<Record<DisplayStateSource, DisplayStateValue>> = {};
  private lowCycle = false;
  private disagreementPublished = false;
  private hasArmedGeneration = false;
  private recoveringFromHelperFailure = false;

  constructor(private readonly dependencies: WakeGuardCoordinatorDependencies) {}

  current(): WakeGeneration {
    return this.state;
  }

  handleState(source: DisplayStateSource, value: DisplayStateValue): boolean {
    this.displayStates[source] = value;
    const session = this.displayStates.session;
    const consoleState = this.displayStates.console;
    if (session === undefined || consoleState === undefined) return false;
    const isMixedOnAndLow = session !== consoleState && (session === 1 || consoleState === 1);
    if (this.recoveringFromHelperFailure) {
      if (isMixedOnAndLow) return false;
      this.recoveringFromHelperFailure = false;
      this.lowCycle = session !== 1 || consoleState !== 1;
      this.disagreementPublished = false;
      this.armNewGeneration();
      return true;
    }
    if (this.hasArmedGeneration && this.state.mode === "consume-next") {
      if (session === 1 && consoleState === 1) {
        this.lowCycle = false;
        this.disagreementPublished = false;
        return true;
      }
      if (isMixedOnAndLow) {
        if (!this.lowCycle) {
          this.lowCycle = true;
          this.armNewGeneration();
        }
        return false;
      }
    }
    if (isMixedOnAndLow) {
      if (!this.disagreementPublished) {
        this.disagreementPublished = true;
        this.publishBlockingGeneration();
      }
      return false;
    }

    this.disagreementPublished = false;
    if (session === 1 && consoleState === 1) {
      this.lowCycle = false;
      if (!this.hasArmedGeneration && this.state.mode !== "clear") this.publishSameGeneration("clear");
      return true;
    }
    if (this.lowCycle) return true;
    this.lowCycle = true;
    this.armNewGeneration();
    return true;
  }

  helperFailed(): void {
    this.displayStates.session = undefined;
    this.displayStates.console = undefined;
    this.lowCycle = true;
    this.disagreementPublished = true;
    this.recoveringFromHelperFailure = true;
    this.publishBlockingGeneration();
  }

  armForAppOwnedOff(conceal: () => void, sendOff: () => void): void {
    if (!this.lowCycle || this.state.mode !== "consume-next") {
      this.lowCycle = true;
      this.armNewGeneration();
    }
    conceal();
    sendOff();
  }

  private armNewGeneration(): void {
    this.hasArmedGeneration = true;
    this.publishNewGeneration("consume-next");
  }

  private publishBlockingGeneration(): void {
    if (this.state.mode === "block") return;
    this.publishNewGeneration("block");
  }

  private publishNewGeneration(mode: WakeGeneration["mode"]): void {
    this.dependencies.cancelInteractions();
    this.state = wakeGenerationSchema.parse({ generation: this.state.generation + 1, mode });
    this.dependencies.publish(this.state);
  }

  private publishSameGeneration(mode: WakeGeneration["mode"]): void {
    this.state = wakeGenerationSchema.parse({ generation: this.state.generation, mode });
    this.dependencies.publish(this.state);
  }
}
