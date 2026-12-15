import { tvShareRequestSchema, type TvShareRequest, type TvShareSource, type TvShareStatus } from "../shared/tvSharing";

export interface ShareDisplay { id: number; label: string; bounds: { x: number; y: number; width: number; height: number } }
export interface CaptureSource { id: string; name: string; displayId: string; width?: number; height?: number; rotation?: number }
export interface ShareOutput { close(): void }
export interface TvSharingPorts {
  displays(): ShareDisplay[];
  primaryId(): number;
  sources(): Promise<CaptureSource[]>;
  settle?(signal: AbortSignal): Promise<void>;
  connect(signal: AbortSignal): Promise<void>;
  open(source: CaptureSource, target: ShareDisplay, fit: TvShareRequest["fit"], ended: (message?: string) => void, signal: AbortSignal): Promise<ShareOutput>;
}
export function selectSamsungDisplay(displays: ShareDisplay[], primaryId: number): ShareDisplay | undefined {
  const matches = displays.filter(d => d.id !== primaryId && d.label.trim() === "[TV] Samsung Q90 Series (85)");
  return matches.length === 1 ? matches[0] : undefined;
}

// Only call with geometry returned by the native helper after it verifies the
// Q90's Wi-Fi Direct adapter identity. EDID labels such as SAMSUNG are not unique.
export function matchVerifiedTvBounds(displays: ShareDisplay[], primaryId: number, bounds: ShareDisplay["bounds"]): ShareDisplay | undefined {
  const primary = displays.find(display => display.id === primaryId);
  if (!primary) return undefined;
  const a = primary.bounds, b = bounds;
  if (a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y) return undefined;
  const matches = displays.filter(display => display.id !== primaryId &&
    display.bounds.x === b.x && display.bounds.y === b.y && display.bounds.width === b.width && display.bounds.height === b.height);
  return matches.length === 1 ? matches[0] : undefined;
}

export class TvSharingController {
  private offered = new Map<string, CaptureSource>();
  private current: TvShareStatus = { state: "idle" };
  private output: ShareOutput | null = null;
  private target: ShareDisplay | null = null;
  private cancellation: AbortController | null = null;
  private generation = 0;
  private pending: Promise<TvShareStatus> | null = null;
  constructor(private readonly ports: TvSharingPorts) {}
  status(): TvShareStatus { return { ...this.current }; }
  async listSources(): Promise<TvShareSource[]> {
    const primary = this.ports.primaryId();
    const sources = (await this.ports.sources()).filter(s => s.id.startsWith("window:") || s.displayId === String(primary));
    this.offered = new Map(sources.map(s => [s.id, { ...s }]));
    return sources.map(s => ({ id: s.id, name: s.displayId === String(primary) ? "Wall screen" : s.name, kind: s.id.startsWith("window:") ? "window" : "screen" }));
  }
  start(input: TvShareRequest): Promise<TvShareStatus> {
    const request = tvShareRequestSchema.parse(input);
    if (this.pending) return this.pending;
    if (this.current.state === "sharing") return Promise.resolve(this.status());
    if (!this.offered.has(request.sourceId)) return Promise.reject(new Error("Choose a screen or window to share first."));
    const generation = ++this.generation;
    const cancellation = new AbortController();
    this.cancellation = cancellation;
    this.current = { state: "connecting", message: "Connecting to Samsung Q90… Allow this PC on the TV if asked." };
    const operation = this.begin(request, generation, cancellation.signal);
    this.pending = operation;
    void operation.finally(() => { if (this.pending === operation) this.pending = null; }).catch(() => {});
    return operation;
  }
  private async begin(request: TvShareRequest, generation: number, signal: AbortSignal): Promise<TvShareStatus> {
    try {
      if (this.ports.settle) await this.ports.settle(signal);
      if (generation !== this.generation) return this.status();
      let target = selectSamsungDisplay(this.ports.displays(), this.ports.primaryId());
      if (!target) {
        await this.ports.connect(signal);
        if (generation !== this.generation) return this.status();
        target = selectSamsungDisplay(this.ports.displays(), this.ports.primaryId());
      }
      if (!target) throw new Error("The Samsung TV is not available as a separate display. Open Windows Cast and connect it using Extend.");
      const source = (await this.ports.sources()).find(s => s.id === request.sourceId);
      const offered = this.offered.get(request.sourceId);
      if (generation !== this.generation) return this.status();
      if (!source || !offered || source.displayId !== offered.displayId || (!source.displayId && source.name !== offered.name) || (source.displayId && source.displayId !== String(this.ports.primaryId()))) throw new Error("That screen or window is no longer available. Choose it again.");
      const targetId = target.id;
      this.target = { ...target, bounds: { ...target.bounds } };
      const output = await this.ports.open(source, target, request.fit, message => {
        if (generation !== this.generation) return;
        this.stop();
        if (message) this.current = { state: "error", message };
      }, signal);
      if (generation !== this.generation || !this.ports.displays().some(d => d.id === targetId)) {
        output.close();
        if (generation === this.generation) this.stop();
        return this.status();
      }
      this.output = output;
      this.current = { state: "sharing", sourceName: source.displayId ? "Wall screen" : source.name };
      return this.status();
    } catch (error) {
      if (generation !== this.generation) return this.status();
      this.current = { state: "error", message: error instanceof Error ? error.message : "TV sharing could not start." };
      this.target = null;
      this.cancellation?.abort();
      this.cancellation = null;
      throw error;
    }
  }
  stop(): TvShareStatus {
    ++this.generation;
    this.pending = null;
    const cancellation = this.cancellation;
    this.cancellation = null;
    const output = this.output;
    this.output = null;
    this.target = null;
    this.current = { state: "idle" };
    cancellation?.abort();
    output?.close();
    return this.status();
  }
  displaysChanged(): void {
    if (!this.target) return;
    const current = selectSamsungDisplay(this.ports.displays(), this.ports.primaryId());
    if (!current || current.id !== this.target.id || JSON.stringify(current.bounds) !== JSON.stringify(this.target.bounds)) this.stop();
  }
}
