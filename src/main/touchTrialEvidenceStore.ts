import type { IpcMain } from "electron";
import type { InterfaceBuildProfile } from "../shared/buildProfile";
import {
  touchTrialEvidenceSchema,
  touchTrialIpcChannels,
  touchTrialPublishRequestSchema,
  touchTrialPublishResultSchema,
  type TouchTrialEvidence
} from "../shared/touchTrialContracts";

export const maximumTouchTrialCanonicalBytes = 1_048_576;

interface TouchTrialEvidenceStoreOptions {
  readonly profile: InterfaceBuildProfile;
  readonly trustedShellId: () => number | undefined;
  readonly maximumCanonicalBytes?: number;
}

function sortCanonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortCanonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0).map(([key, child]) => [key, sortCanonical(child)]));
  }
  return value;
}

export function canonicalTouchTrialJson(rawEvidence: TouchTrialEvidence): string {
  const evidence = touchTrialEvidenceSchema.parse(rawEvidence);
  return JSON.stringify(sortCanonical(evidence));
}

export class TouchTrialEvidenceStore {
  readonly #options: Required<Pick<TouchTrialEvidenceStoreOptions, "profile" | "trustedShellId">> & { maximumCanonicalBytes: number };
  #canonicalJson: string | null = null;
  #publisherId: number | null = null;

  constructor(options: TouchTrialEvidenceStoreOptions) {
    const maximumCanonicalBytes = options.maximumCanonicalBytes ?? maximumTouchTrialCanonicalBytes;
    if (!Number.isSafeInteger(maximumCanonicalBytes) || maximumCanonicalBytes < 1 || maximumCanonicalBytes > maximumTouchTrialCanonicalBytes) {
      throw new Error("Invalid touch trial canonical size limit");
    }
    this.#options = { profile: options.profile, trustedShellId: options.trustedShellId, maximumCanonicalBytes };
  }

  assertQualificationAvailable(): void {
    if (this.#options.profile !== "qualification") throw new Error("Touch trial evidence requires the qualification profile");
  }

  publish(senderId: number, rawRequest: unknown): Record<string, never> {
    this.assertQualificationAvailable();
    this.#assertTrustedShell(senderId);
    const { evidence } = touchTrialPublishRequestSchema.parse(rawRequest);
    const canonicalJson = canonicalTouchTrialJson(evidence);
    if (Buffer.byteLength(canonicalJson, "utf8") > this.#options.maximumCanonicalBytes) {
      throw new Error("Touch trial canonical evidence exceeds the size limit");
    }
    this.#canonicalJson = canonicalJson;
    this.#publisherId = senderId;
    return touchTrialPublishResultSchema.parse({});
  }

  hasEvidence(): boolean {
    return this.#canonicalJson !== null;
  }

  getEvidence(): TouchTrialEvidence {
    return touchTrialEvidenceSchema.parse(JSON.parse(this.getCanonicalJson()));
  }

  getCanonicalJson(): string {
    this.assertQualificationAvailable();
    if (this.#canonicalJson === null || this.#publisherId === null) throw new Error("No touch trial evidence is available");
    const trustedShellId = this.#options.trustedShellId();
    if (trustedShellId === undefined || trustedShellId !== this.#publisherId) {
      this.clear();
      throw new Error("Touch trial evidence is outside the trusted shell lifecycle");
    }
    return this.#canonicalJson;
  }

  clear(): void {
    this.#canonicalJson = null;
    this.#publisherId = null;
  }

  #assertTrustedShell(senderId: number): void {
    const trustedShellId = this.#options.trustedShellId();
    if (trustedShellId === undefined || senderId !== trustedShellId) throw new Error("Touch trial IPC requires the trusted shell sender");
  }
}

export function registerTouchTrialIpcHandler(
  ipc: Pick<IpcMain, "handle" | "removeHandler">,
  store: TouchTrialEvidenceStore
): () => void {
  store.assertQualificationAvailable();
  ipc.handle(touchTrialIpcChannels.publish, async (event, ...rawArguments) => {
    if (rawArguments.length !== 1) throw new Error("Touch trial IPC requires exactly one payload envelope");
    return store.publish(event.sender.id, rawArguments[0]);
  });
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    ipc.removeHandler(touchTrialIpcChannels.publish);
    store.clear();
  };
}
