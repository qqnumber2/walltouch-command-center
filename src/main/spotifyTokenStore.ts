import { mkdir, readFile, rm } from "node:fs/promises";
import { dirname } from "node:path";
import writeFileAtomic from "write-file-atomic";
import { z } from "zod";

const timestampSchema = z.string().max(35).datetime({ offset: true });
const tokenSecretSchema = z.string().min(1).max(16_384);

const spotifyTokenRecordSchema = z.strictObject({
  version: z.literal(1),
  accessToken: tokenSecretSchema,
  refreshToken: tokenSecretSchema,
  expiresAt: timestampSchema,
  refreshTokenExpiresAt: timestampSchema,
  grantedScopes: z.array(z.string().trim().min(1).max(256)).min(1).max(16),
  authorizedAt: timestampSchema
});

const encryptedEnvelopeSchema = z.strictObject({
  version: z.literal(1),
  ciphertext: z.string().min(1).max(131_072)
});

export type SpotifyTokenRecord = z.infer<typeof spotifyTokenRecordSchema>;

export type SpotifyTokenStoreSnapshot =
  | { readonly state: "empty" }
  | { readonly state: "available" }
  | { readonly state: "corrupt" };

export interface SpotifyTokenEncryption {
  isAvailable(): boolean | Promise<boolean>;
  encrypt(plaintext: string): Promise<Buffer>;
  decrypt(ciphertext: Buffer): Promise<string>;
}

export interface SpotifyTokenStorePort {
  initialize(): Promise<SpotifyTokenStoreSnapshot>;
  snapshot(): SpotifyTokenStoreSnapshot;
  read(): Promise<SpotifyTokenRecord | null>;
  write(record: SpotifyTokenRecord): Promise<void>;
  delete(): Promise<void>;
}

export interface SpotifyTokenStoreOptions {
  readonly filePath: string;
  readonly encryption: SpotifyTokenEncryption;
}

interface StoredCandidate {
  readonly envelope: string;
  readonly record: SpotifyTokenRecord;
}

/** Main-process-only, encrypted and atomic Spotify OAuth token persistence. */
export class SpotifyTokenStore implements SpotifyTokenStorePort {
  private state: SpotifyTokenStoreSnapshot = Object.freeze({ state: "empty" });
  private record: SpotifyTokenRecord | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly options: SpotifyTokenStoreOptions) {}

  async initialize(): Promise<SpotifyTokenStoreSnapshot> {
    return this.serialize(async () => {
      const primary = await this.readCandidate(this.options.filePath);
      if (primary.kind === "valid") {
        this.commitAvailable(primary.value.record);
        return this.snapshot();
      }

      const backup = await this.readCandidate(`${this.options.filePath}.bak`);
      if (primary.kind === "missing" && backup.kind === "valid") {
        await this.writeEnvelope(this.options.filePath, backup.value.envelope);
        this.commitAvailable(backup.value.record);
        return this.snapshot();
      }

      this.record = null;
      this.state = Object.freeze({
        state: primary.kind === "corrupt" || backup.kind === "corrupt" ? "corrupt" : "empty"
      });
      return this.snapshot();
    });
  }

  snapshot(): SpotifyTokenStoreSnapshot {
    return Object.freeze(structuredClone(this.state));
  }

  async read(): Promise<SpotifyTokenRecord | null> {
    await this.queue;
    return this.record ? structuredClone(this.record) : null;
  }

  async write(rawRecord: SpotifyTokenRecord): Promise<void> {
    return this.serialize(async () => {
      const record = spotifyTokenRecordSchema.parse(rawRecord);
      if (!await this.options.encryption.isAvailable()) {
        throw new Error("Spotify token encryption is unavailable");
      }
      const encrypted = await this.options.encryption.encrypt(JSON.stringify(record));
      const envelope = `${JSON.stringify(encryptedEnvelopeSchema.parse({
        version: 1,
        ciphertext: Buffer.from(encrypted).toString("base64")
      }))}\n`;

      const current = await this.readRaw(this.options.filePath);
      if (current !== null) await this.writeEnvelope(`${this.options.filePath}.bak`, current);
      await this.writeEnvelope(this.options.filePath, envelope);

      const confirmed = await this.readCandidate(this.options.filePath);
      if (confirmed.kind !== "valid") {
        throw new Error("Encrypted Spotify token write verification failed");
      }
      this.commitAvailable(confirmed.value.record);
    });
  }

  async delete(): Promise<void> {
    return this.serialize(async () => {
      await Promise.all([
        rm(this.options.filePath, { force: true }),
        rm(`${this.options.filePath}.bak`, { force: true })
      ]);
      this.record = null;
      this.state = Object.freeze({ state: "empty" });
    });
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation, operation);
    this.queue = next.then(() => undefined, () => undefined);
    return next;
  }

  private commitAvailable(record: SpotifyTokenRecord): void {
    this.record = structuredClone(record);
    this.state = Object.freeze({ state: "available" });
  }

  private async readCandidate(path: string): Promise<
    | { readonly kind: "missing" }
    | { readonly kind: "corrupt" }
    | { readonly kind: "valid"; readonly value: StoredCandidate }
  > {
    const envelope = await this.readRaw(path);
    if (envelope === null) return { kind: "missing" };
    try {
      if (!await this.options.encryption.isAvailable()) return { kind: "corrupt" };
      const parsedEnvelope = encryptedEnvelopeSchema.parse(JSON.parse(envelope));
      const plaintext = await this.options.encryption.decrypt(Buffer.from(parsedEnvelope.ciphertext, "base64"));
      return {
        kind: "valid",
        value: {
          envelope,
          record: spotifyTokenRecordSchema.parse(JSON.parse(plaintext))
        }
      };
    } catch {
      return { kind: "corrupt" };
    }
  }

  private async readRaw(path: string): Promise<string | null> {
    try {
      return await readFile(path, "utf8");
    } catch (error) {
      if (error instanceof Error && (error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  private async writeEnvelope(path: string, envelope: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await writeFileAtomic(path, envelope, { encoding: "utf8", fsync: true });
  }
}
