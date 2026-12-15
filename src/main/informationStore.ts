import { isDeepStrictEqual } from "node:util";
import {
  defaultLocalInformationState,
  emptyGoogleInformationCache,
  informationDocumentV1Schema,
  storedInformationEnvelopeV1Schema,
  type InformationDocumentV1,
  type StoredInformationEnvelopeV1
} from "../shared/information";
import type { AtomicJsonInspection, AtomicJsonStore } from "./storage";

export type InformationRecovery =
  | "none"
  | "backup"
  | "provider-cache-rebuilt"
  | "safe-empty"
  | "newer-version";

export interface InformationStoreState {
  readonly document: InformationDocumentV1;
  readonly readOnly: boolean;
  readonly recovery: InformationRecovery;
}

export interface InformationStoreOptions {
  readonly storage: Pick<
    AtomicJsonStore<StoredInformationEnvelopeV1>,
    "inspect" | "readWithSource" | "write"
  >;
}

export class InformationStore {
  private readonly storage: InformationStoreOptions["storage"];
  private queue: Promise<void> = Promise.resolve();
  private initialized = false;
  private state = freezeState({
    document: emptyInformationDocument(),
    readOnly: true,
    recovery: "safe-empty"
  });

  constructor(options: InformationStoreOptions) {
    this.storage = options.storage;
  }

  load(): Promise<InformationStoreState> {
    return this.serialize(async () => {
      this.state = freezeState(await this.recover());
      this.initialized = true;
      return this.snapshot();
    });
  }

  snapshot(): InformationStoreState {
    return freezeState(this.state);
  }

  transact(mutate: (current: InformationDocumentV1) => InformationDocumentV1): Promise<InformationStoreState> {
    return this.serialize(async () => {
      if (!this.initialized) {
        this.state = freezeState(await this.recover());
        this.initialized = true;
      }
      if (this.state.readOnly) throw new Error("Information store is read-only during recovery");

      const prior = informationDocumentV1Schema.parse(structuredClone(this.state.document));
      const candidate = informationDocumentV1Schema.parse(mutate(structuredClone(prior)));
      await this.storage.write(candidate, { backup: prior });

      const readback = informationDocumentV1Schema.parse((await this.storage.readWithSource()).value);
      if (!isDeepStrictEqual(readback, candidate)) throw new Error("Information transaction readback did not match the candidate");

      this.state = freezeState({ document: readback, readOnly: false, recovery: "none" });
      return this.snapshot();
    });
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async recover(): Promise<InformationStoreState> {
    let inspection: AtomicJsonInspection<StoredInformationEnvelopeV1>;
    try {
      inspection = await this.storage.inspect();
    } catch {
      return safeEmptyState();
    }

    if (hasIoFailure(inspection)) return safeEmptyState();
    if (isNewerVersion(inspection.primary)
      || (inspection.primary.status !== "valid" && isNewerVersion(inspection.backup))) {
      return { document: emptyInformationDocument(), readOnly: true, recovery: "newer-version" };
    }

    let stored: Awaited<ReturnType<InformationStoreOptions["storage"]["readWithSource"]>>;
    try {
      stored = await this.storage.readWithSource();
    } catch {
      return safeEmptyState();
    }

    const envelope = storedInformationEnvelopeV1Schema.safeParse(stored.value);
    if (!envelope.success) return safeEmptyState();

    const complete = informationDocumentV1Schema.safeParse(envelope.data);
    if (complete.success) {
      if (stored.source === "backup") {
        return { document: complete.data, readOnly: false, recovery: "backup" };
      }
      if (stored.source === "default" && !isCleanStart(inspection)) return safeEmptyState();
      return { document: complete.data, readOnly: false, recovery: "none" };
    }

    const rebuilt = informationDocumentV1Schema.parse({
      version: 1,
      local: envelope.data.local,
      google: emptyGoogleInformationCache
    });
    try {
      await this.storage.write(rebuilt, { backup: envelope.data });
      const readback = informationDocumentV1Schema.parse((await this.storage.readWithSource()).value);
      if (!isDeepStrictEqual(readback, rebuilt)) throw new Error("Provider-cache rebuild readback did not match");
      return { document: readback, readOnly: false, recovery: "provider-cache-rebuilt" };
    } catch {
      return { document: rebuilt, readOnly: true, recovery: "provider-cache-rebuilt" };
    }
  }
}

function emptyInformationDocument(): InformationDocumentV1 {
  return informationDocumentV1Schema.parse({
    version: 1,
    local: defaultLocalInformationState,
    google: emptyGoogleInformationCache
  });
}

function safeEmptyState(): InformationStoreState {
  return { document: emptyInformationDocument(), readOnly: true, recovery: "safe-empty" };
}

function isCleanStart(inspection: AtomicJsonInspection<StoredInformationEnvelopeV1>): boolean {
  return inspection.primary.status === "missing" && inspection.backup.status === "missing";
}

function hasIoFailure(inspection: AtomicJsonInspection<StoredInformationEnvelopeV1>): boolean {
  return inspection.primary.status === "io-error" || inspection.backup.status === "io-error";
}

function isNewerVersion(document: AtomicJsonInspection<StoredInformationEnvelopeV1>["primary"]): boolean {
  return document.status === "schema-invalid"
    && document.detectedVersion !== null
    && document.detectedVersion > 1;
}

function freezeState(state: InformationStoreState): InformationStoreState {
  return deepFreeze(structuredClone(state));
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
