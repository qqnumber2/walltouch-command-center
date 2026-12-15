import { audioHostCommandSchema, type AudioEvent, type AudioHostCommand } from "../../shared/audioContracts";

interface AudioHostDependencies {
  now(): number;
  contextState(): AudioContextState;
  start(event: AudioEvent, onEnded: () => void): void | (() => void);
  clearNodes(): void;
  resume(): Promise<void>;
}

export class AudioHost {
  private starts: number[] = [];
  private readonly liveDisconnects = new Set<() => void>();
  private resumePending = false;

  constructor(private readonly dependencies: AudioHostDependencies) {}

  handle(raw: AudioHostCommand): boolean {
    const command = audioHostCommandSchema.parse(raw);
    if (command.type === "clear") {
      this.clear();
      return false;
    }
    if (this.dependencies.contextState() !== "running") {
      this.clear();
      this.resumeSilently();
      return false;
    }
    const now = this.dependencies.now();
    this.starts = this.starts.filter((startedAt) => startedAt > now - 1_000 && startedAt <= now);
    if (this.starts.length >= 3) return false;
    this.starts.push(now);
    const node = { disconnect: undefined as (() => void) | undefined };
    const onEnded = (): void => {
      if (!node.disconnect) return;
      this.liveDisconnects.delete(node.disconnect);
      node.disconnect();
    };
    node.disconnect = this.dependencies.start(command.event, onEnded) ?? undefined;
    if (node.disconnect) this.liveDisconnects.add(node.disconnect);
    return true;
  }

  activeStartCount(): number {
    return this.starts.length;
  }

  liveNodeCount(): number {
    return this.liveDisconnects.size;
  }

  private clear(): void {
    this.starts = [];
    for (const disconnect of this.liveDisconnects) disconnect();
    this.liveDisconnects.clear();
    this.dependencies.clearNodes();
  }

  private resumeSilently(): void {
    if (this.resumePending) return;
    this.resumePending = true;
    void this.dependencies.resume().catch(() => undefined).finally(() => {
      this.resumePending = false;
      this.clear();
    });
  }
}
