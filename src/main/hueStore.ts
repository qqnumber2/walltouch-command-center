import { rm } from "node:fs/promises";
import { z } from "zod";
import { smartHomeSnapshotSchema, type SmartHomeSnapshot } from "../shared/contracts";
import { hueBridgeCandidateSchema, hueResourceIdSchema } from "../shared/hue";
import { AtomicJsonStore } from "./storage";

const secretSchema = z.string().min(1).max(16_384);
const encryptedSecretSchema = z.string().min(4).max(131_072).regex(/^[A-Za-z0-9+/]+={0,2}$/);
const certificateFingerprintSchema = z.string().trim().regex(/^(?:[A-Fa-f0-9]{2}:){31}[A-Fa-f0-9]{2}$|^[A-Fa-f0-9]{64}$/);

const hueCredentialsSchema = z.strictObject({
  bridgeId: hueResourceIdSchema,
  bridgeName: hueBridgeCandidateSchema.shape.name,
  address: hueBridgeCandidateSchema.shape.address,
  port: hueBridgeCandidateSchema.shape.port,
  applicationKey: secretSchema,
  clientKey: secretSchema.optional(),
  certificateFingerprint256: certificateFingerprintSchema
});

const encryptedHueCredentialsSchema = z.strictObject({
  version: z.literal(1),
  bridgeId: hueResourceIdSchema,
  bridgeName: hueBridgeCandidateSchema.shape.name,
  address: hueBridgeCandidateSchema.shape.address,
  port: hueBridgeCandidateSchema.shape.port,
  applicationKey: encryptedSecretSchema,
  clientKey: encryptedSecretSchema.optional(),
  certificateFingerprint256: certificateFingerprintSchema
});

const cachedHueSnapshotSchema = z.strictObject({
  version: z.literal(1),
  snapshot: smartHomeSnapshotSchema
});

export type HueCredentials = z.infer<typeof hueCredentialsSchema>;

export interface EncryptionPort {
  isAvailable(): boolean;
  encrypt(value: string): string;
  decrypt(value: string): string;
}

export interface HueCredentialStoreOptions {
  readonly filePath: string;
  readonly encryption: EncryptionPort;
}

export interface HueCacheStoreOptions {
  readonly filePath: string;
}

/** Main-process-only encrypted persistence for one paired bridge. */
export class HueCredentialStore {
  private readonly storage: AtomicJsonStore<z.infer<typeof encryptedHueCredentialsSchema> | null>;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly options: HueCredentialStoreOptions) {
    this.storage = new AtomicJsonStore(options.filePath, z.union([encryptedHueCredentialsSchema, z.null()]), null);
  }

  async read(): Promise<HueCredentials | null> {
    await this.queue;
    if (!this.isEncryptionAvailable()) return null;
    try {
      const inspection = await this.storage.inspect();
      if (inspection.primary.status !== "valid" || inspection.primary.value === null) return null;
      const stored = inspection.primary.value;
      const applicationKey = secretSchema.parse(this.options.encryption.decrypt(stored.applicationKey));
      const clientKey = stored.clientKey === undefined ? undefined : secretSchema.parse(this.options.encryption.decrypt(stored.clientKey));
      return hueCredentialsSchema.parse({
        bridgeId: stored.bridgeId,
        bridgeName: stored.bridgeName,
        address: stored.address,
        port: stored.port,
        applicationKey,
        ...(clientKey === undefined ? {} : { clientKey }),
        certificateFingerprint256: stored.certificateFingerprint256
      });
    } catch {
      return null;
    }
  }

  write(rawCredentials: HueCredentials): Promise<void> {
    return this.serialize(async () => {
      const credentials = hueCredentialsSchema.parse(rawCredentials);
      if (!this.isEncryptionAvailable()) throw new Error("Hue credential encryption is unavailable");
      const stored = encryptedHueCredentialsSchema.parse({
        version: 1,
        bridgeId: credentials.bridgeId,
        bridgeName: credentials.bridgeName,
        address: credentials.address,
        port: credentials.port,
        applicationKey: this.encrypt(credentials.applicationKey),
        ...(credentials.clientKey === undefined ? {} : { clientKey: this.encrypt(credentials.clientKey) }),
        certificateFingerprint256: credentials.certificateFingerprint256
      });
      await this.storage.write(stored);
    });
  }

  remove(): Promise<void> {
    return this.serialize(async () => {
      await Promise.all([rm(this.options.filePath, { force: true }), rm(`${this.options.filePath}.bak`, { force: true })]);
    });
  }

  private isEncryptionAvailable(): boolean {
    try {
      return this.options.encryption.isAvailable();
    } catch {
      return false;
    }
  }

  private encrypt(value: string): string {
    return encryptedSecretSchema.parse(this.options.encryption.encrypt(value));
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation, operation);
    this.queue = next.then(() => undefined, () => undefined);
    return next;
  }
}

/** Main-process-only durable last-known-good Hue projection for offline rendering. */
export class HueCacheStore {
  private readonly storage: AtomicJsonStore<z.infer<typeof cachedHueSnapshotSchema> | null>;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly options: HueCacheStoreOptions) {
    this.storage = new AtomicJsonStore(options.filePath, z.union([cachedHueSnapshotSchema, z.null()]), null);
  }

  async read(): Promise<SmartHomeSnapshot | null> {
    await this.queue;
    try {
      const stored = await this.storage.read();
      return stored === null ? null : structuredClone(stored.snapshot);
    } catch {
      return null;
    }
  }

  write(rawSnapshot: SmartHomeSnapshot): Promise<void> {
    return this.serialize(async () => {
      const snapshot = smartHomeSnapshotSchema.parse(rawSnapshot);
      await this.storage.write({ version: 1, snapshot });
    });
  }

  remove(): Promise<void> {
    return this.serialize(async () => {
      await Promise.all([rm(this.options.filePath, { force: true }), rm(`${this.options.filePath}.bak`, { force: true })]);
    });
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation, operation);
    this.queue = next.then(() => undefined, () => undefined);
    return next;
  }
}
