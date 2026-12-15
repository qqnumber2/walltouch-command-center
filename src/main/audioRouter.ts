import {
  audioClearReasonSchema,
  audioHostCommandSchema,
  audioHostStatusSchema,
  audioRequestSchema,
  type AudioClearReason,
  type AudioHostCommand
} from "../shared/audioContracts";

interface RouteAudioEventDependencies {
  trustedSenderIds(): readonly number[];
  enabled(): boolean;
  safeMode(): boolean;
  hostReady(): boolean;
  send(command: AudioHostCommand): void;
}

export function routeAudioEvent(senderId: number, raw: unknown, dependencies: RouteAudioEventDependencies): boolean {
  if (!dependencies.trustedSenderIds().includes(senderId)) throw new Error("Untrusted audio sender");
  const request = audioRequestSchema.parse(raw);
  if (!dependencies.enabled() || dependencies.safeMode() || !dependencies.hostReady()) return false;
  dependencies.send(audioHostCommandSchema.parse({ type: "play", event: request.event }));
  return true;
}

interface AudioRouterDependencies {
  trustedSenderIds(): readonly number[];
  hostSenderId(): number | undefined;
  enabled(): boolean;
  safeMode(): boolean;
  send(command: AudioHostCommand): void;
}

export class AudioRouter {
  private ready = false;

  constructor(private readonly dependencies: AudioRouterDependencies) {}

  route(senderId: number, raw: unknown): boolean {
    return routeAudioEvent(senderId, raw, {
      trustedSenderIds: this.dependencies.trustedSenderIds,
      enabled: this.dependencies.enabled,
      safeMode: this.dependencies.safeMode,
      hostReady: () => this.ready,
      send: this.dependencies.send
    });
  }

  status(senderId: number, raw: unknown): void {
    if (senderId !== this.dependencies.hostSenderId()) throw new Error("Untrusted audio host sender");
    const status = audioHostStatusSchema.parse(raw);
    this.ready = status.status === "ready";
  }

  clear(rawReason: AudioClearReason): boolean {
    const reason = audioClearReasonSchema.parse(rawReason);
    if (!this.ready) return false;
    this.dependencies.send(audioHostCommandSchema.parse({ type: "clear", reason }));
    return true;
  }

  hostGone(): void {
    this.ready = false;
  }
}
