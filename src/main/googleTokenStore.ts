import { mkdir, readFile, rm } from "node:fs/promises";
import { dirname } from "node:path";
import writeFileAtomic from "write-file-atomic";
import { z } from "zod";

const timestampSchema = z.string().max(35).datetime({ offset: true });
const tokenSecretSchema = z.string().min(1).max(16_384);

const googleTokenDocumentSchema = z.strictObject({
  version: z.literal(1),
  accessToken: tokenSecretSchema,
  refreshToken: tokenSecretSchema,
  expiresAt: timestampSchema,
  refreshTokenExpiresAt: timestampSchema.nullable(),
  grantedScopes: z.array(z.string().trim().min(1).max(256)).max(16),
  accountLabel: z.string().trim().min(1).max(160),
  authorizedAt: timestampSchema
});

const encryptedEnvelopeSchema = z.strictObject({
  version: z.literal(1),
  ciphertext: z.string().min(1).max(131_072)
});

export type GoogleTokenDocument = z.infer<typeof googleTokenDocumentSchema>;

export type GoogleTokenStoreSnapshot =
  | { readonly state: "empty" }
  | { readonly state: "available" }
  | { readonly state: "corrupt" };

export interface GoogleTokenEncryption {
  isAvailable(): boolean | Promise<boolean>;
  encrypt(plaintext: string): Promise<Buffer>;
  decrypt(ciphertext: Buffer): Promise<string>;
}

export interface GoogleTokenStorePort {
  initialize(): Promise<GoogleTokenStoreSnapshot>;
  snapshot(): GoogleTokenStoreSnapshot;
  read(): Promise<GoogleTokenDocument | null>;
  write(document: GoogleTokenDocument): Promise<void>;
  delete(): Promise<void>;
}

export interface GoogleTokenStoreOptions {
  readonly filePath: string;
  readonly encryption: GoogleTokenEncryption;
}

interface StoredCandidate {
  readonly envelope: string;
  readonly document: GoogleTokenDocument;
}

export class GoogleTokenStore implements GoogleTokenStorePort {
  private state: GoogleTokenStoreSnapshot = Object.freeze({ state: "empty" });
  private document: GoogleTokenDocument | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly options: GoogleTokenStoreOptions) {}

  async initialize(): Promise<GoogleTokenStoreSnapshot> {
    return this.serialize(async () => {
      const primary = await this.readCandidate(this.options.filePath);
      if (primary.kind === "valid") {
        this.commitAvailable(primary.value.document);
        return this.snapshot();
      }

      const backup = await this.readCandidate(`${this.options.filePath}.bak`);
      if (backup.kind === "valid") {
        await this.writeEnvelope(this.options.filePath, backup.value.envelope);
        this.commitAvailable(backup.value.document);
        return this.snapshot();
      }

      this.document = null;
      this.state = Object.freeze({
        state: primary.kind === "corrupt" || backup.kind === "corrupt" ? "corrupt" : "empty"
      });
      return this.snapshot();
    });
  }

  snapshot(): GoogleTokenStoreSnapshot {
    return Object.freeze(structuredClone(this.state));
  }

  async read(): Promise<GoogleTokenDocument | null> {
    await this.queue;
    return this.document ? structuredClone(this.document) : null;
  }

  async write(rawDocument: GoogleTokenDocument): Promise<void> {
    return this.serialize(async () => {
      const document = googleTokenDocumentSchema.parse(rawDocument);
      if (!await this.options.encryption.isAvailable()) {
        throw new Error("Google token encryption is unavailable");
      }
      const encrypted = await this.options.encryption.encrypt(JSON.stringify(document));
      const envelope = `${JSON.stringify(encryptedEnvelopeSchema.parse({
        version: 1,
        ciphertext: Buffer.from(encrypted).toString("base64")
      }))}\n`;

      const current = await this.readRaw(this.options.filePath);
      if (current !== null) await this.writeEnvelope(`${this.options.filePath}.bak`, current);
      await this.writeEnvelope(this.options.filePath, envelope);

      const confirmed = await this.readCandidate(this.options.filePath);
      if (confirmed.kind !== "valid") throw new Error("Encrypted Google token write verification failed");
      this.commitAvailable(confirmed.value.document);
    });
  }

  async delete(): Promise<void> {
    return this.serialize(async () => {
      await Promise.all([
        rm(this.options.filePath, { force: true }),
        rm(`${this.options.filePath}.bak`, { force: true })
      ]);
      this.document = null;
      this.state = Object.freeze({ state: "empty" });
    });
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation, operation);
    this.queue = next.then(() => undefined, () => undefined);
    return next;
  }

  private commitAvailable(document: GoogleTokenDocument): void {
    this.document = structuredClone(document);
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
          document: googleTokenDocumentSchema.parse(JSON.parse(plaintext))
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
