import { mkdir, readFile, rm } from "node:fs/promises";
import { dirname } from "node:path";
import writeFileAtomic from "write-file-atomic";
import { z } from "zod";

const secretSchema = z.string().min(1).max(16_384);
const timestampSchema = z.string().max(35).datetime({ offset: true });
const uriSchema = z.string().url().max(2_048);

const robinhoodClientInformationSchema = z.strictObject({
  client_id: secretSchema,
  client_secret: secretSchema.optional(),
  client_id_issued_at: z.number().int().nonnegative().optional(),
  client_secret_expires_at: z.number().int().nonnegative().optional(),
  redirect_uris: z.array(uriSchema).max(8).optional(),
  token_endpoint_auth_method: z.string().trim().min(1).max(80).optional(),
  grant_types: z.array(z.string().trim().min(1).max(80)).max(8).optional(),
  response_types: z.array(z.string().trim().min(1).max(80)).max(8).optional(),
  client_name: z.string().trim().min(1).max(160).optional(),
  client_uri: uriSchema.optional(),
  logo_uri: uriSchema.optional(),
  scope: z.string().trim().min(1).max(4_096).optional(),
  contacts: z.array(z.string().trim().min(1).max(320)).max(8).optional(),
  tos_uri: uriSchema.optional(),
  policy_uri: uriSchema.optional(),
  jwks_uri: uriSchema.optional(),
  jwks: z.unknown().optional(),
  software_id: z.string().trim().min(1).max(160).optional(),
  software_version: z.string().trim().min(1).max(80).optional(),
  software_statement: z.string().trim().min(1).max(16_384).optional()
});

const robinhoodTokensSchema = z.strictObject({
  access_token: secretSchema,
  id_token: secretSchema.optional(),
  token_type: z.string().trim().min(1).max(40),
  expires_in: z.number().int().positive().max(31_536_000).optional(),
  refresh_token: secretSchema.optional(),
  scope: z.string().trim().min(1).max(4_096).optional()
});

const robinhoodCredentialDocumentSchema = z.strictObject({
  version: z.literal(1),
  issuer: uriSchema,
  clientInformation: robinhoodClientInformationSchema,
  tokens: robinhoodTokensSchema.nullable(),
  authorizedAt: timestampSchema.nullable()
});

const encryptedEnvelopeSchema = z.strictObject({
  version: z.literal(1),
  ciphertext: z.string().min(1).max(262_144)
});

export type RobinhoodCredentialDocument = z.infer<typeof robinhoodCredentialDocumentSchema>;
export type RobinhoodTokenStoreSnapshot = { readonly state: "empty" | "available" | "corrupt" };

export interface RobinhoodTokenEncryption {
  isAvailable(): boolean | Promise<boolean>;
  encrypt(plaintext: string): Promise<Buffer>;
  decrypt(ciphertext: Buffer): Promise<string>;
}

export interface RobinhoodTokenStorePort {
  initialize(): Promise<RobinhoodTokenStoreSnapshot>;
  snapshot(): RobinhoodTokenStoreSnapshot;
  read(): Promise<RobinhoodCredentialDocument | null>;
  write(document: RobinhoodCredentialDocument): Promise<void>;
  delete(): Promise<void>;
}

export interface RobinhoodTokenStoreOptions {
  readonly filePath: string;
  readonly encryption: RobinhoodTokenEncryption;
}

type Candidate = { readonly envelope: string; readonly document: RobinhoodCredentialDocument };

export class RobinhoodTokenStore implements RobinhoodTokenStorePort {
  private state: RobinhoodTokenStoreSnapshot = Object.freeze({ state: "empty" });
  private document: RobinhoodCredentialDocument | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly options: RobinhoodTokenStoreOptions) {}

  async initialize(): Promise<RobinhoodTokenStoreSnapshot> {
    return this.serialize(async () => {
      const primary = await this.readCandidate(this.options.filePath);
      if (primary.kind === "valid") {
        this.commit(primary.value.document);
        return this.snapshot();
      }
      const backup = await this.readCandidate(`${this.options.filePath}.bak`);
      if (primary.kind === "missing" && backup.kind === "valid") {
        await this.writeEnvelope(this.options.filePath, backup.value.envelope);
        this.commit(backup.value.document);
        return this.snapshot();
      }
      this.document = null;
      this.state = Object.freeze({ state: primary.kind === "corrupt" || backup.kind === "corrupt" ? "corrupt" : "empty" });
      return this.snapshot();
    });
  }

  snapshot(): RobinhoodTokenStoreSnapshot {
    return Object.freeze(structuredClone(this.state));
  }

  async read(): Promise<RobinhoodCredentialDocument | null> {
    await this.queue;
    return this.document ? structuredClone(this.document) : null;
  }

  async write(rawDocument: RobinhoodCredentialDocument): Promise<void> {
    return this.serialize(async () => {
      const document = robinhoodCredentialDocumentSchema.parse(rawDocument);
      if (!await this.options.encryption.isAvailable()) throw new Error("Robinhood credential encryption is unavailable");
      const ciphertext = await this.options.encryption.encrypt(JSON.stringify(document));
      const envelope = `${JSON.stringify(encryptedEnvelopeSchema.parse({ version: 1, ciphertext: ciphertext.toString("base64") }))}\n`;
      const current = await this.readRaw(this.options.filePath);
      if (current !== null) await this.writeEnvelope(`${this.options.filePath}.bak`, current);
      await this.writeEnvelope(this.options.filePath, envelope);
      const confirmed = await this.readCandidate(this.options.filePath);
      if (confirmed.kind !== "valid") throw new Error("Encrypted Robinhood credential write verification failed");
      this.commit(confirmed.value.document);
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

  private commit(document: RobinhoodCredentialDocument): void {
    this.document = structuredClone(document);
    this.state = Object.freeze({ state: "available" });
  }

  private async readCandidate(path: string): Promise<
    | { readonly kind: "missing" }
    | { readonly kind: "corrupt" }
    | { readonly kind: "valid"; readonly value: Candidate }
  > {
    const envelope = await this.readRaw(path);
    if (envelope === null) return { kind: "missing" };
    try {
      if (!await this.options.encryption.isAvailable()) return { kind: "corrupt" };
      const parsed = encryptedEnvelopeSchema.parse(JSON.parse(envelope));
      const plaintext = await this.options.encryption.decrypt(Buffer.from(parsed.ciphertext, "base64"));
      return { kind: "valid", value: { envelope, document: robinhoodCredentialDocumentSchema.parse(JSON.parse(plaintext)) } };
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
