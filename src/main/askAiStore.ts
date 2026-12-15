import { mkdir, readFile, rm } from "node:fs/promises";
import { dirname } from "node:path";
import writeFileAtomic from "write-file-atomic";
import { z } from "zod";
import { askAiDocumentSchema, askAiKeySchema, type AskAiDocument } from "../shared/askAi";
import { AtomicJsonStore } from "./storage";

export class AskAiStore {
  private readonly storage: AtomicJsonStore<AskAiDocument>;
  constructor(filePath: string) { this.storage = new AtomicJsonStore(filePath, askAiDocumentSchema, { version: 1, conversations: [] }); }
  async read(): Promise<AskAiDocument> {
    const { primary, backup } = await this.storage.inspect();
    if (primary.status === "valid") return primary.value;
    if (primary.status === "missing" && backup.status === "missing") return { version: 1, conversations: [] };
    if (primary.status !== "io-error" && primary.status !== "schema-invalid" && backup.status === "valid") return backup.value;
    throw new Error("Chat history unavailable");
  }
  write(document: AskAiDocument): Promise<void> { return this.storage.write(document); }
}

interface KeyStoreOptions {
  filePath: string;
  encryption: {
    isAvailable(): boolean | Promise<boolean>;
    encrypt(plaintext: string): Promise<Uint8Array>;
    decrypt(ciphertext: Uint8Array): Promise<string>;
  };
}
const keyEnvelope = z.strictObject({ version: z.literal(1), ciphertext: z.string().min(1).max(32_768) });
export class AskAiKeyStore {
  private queue: Promise<void> = Promise.resolve();
  constructor(private readonly options: KeyStoreOptions) {}
  async read(): Promise<string | null> {
    await this.queue;
    try {
      if (!await this.options.encryption.isAvailable()) return null;
      const envelope = keyEnvelope.parse(JSON.parse(await readFile(this.options.filePath, "utf8")));
      return askAiKeySchema.parse(await this.options.encryption.decrypt(Buffer.from(envelope.ciphertext, "base64")));
    } catch { return null; }
  }
  configure(rawKey: string | null): Promise<void> {
    const key = askAiKeySchema.nullable().parse(rawKey);
    const operation = this.queue.then(async () => {
      try {
        if (key === null) { await rm(this.options.filePath, { force: true }); return; }
        if (!await this.options.encryption.isAvailable()) throw new Error("Encryption unavailable");
        const ciphertext = await this.options.encryption.encrypt(key);
        await mkdir(dirname(this.options.filePath), { recursive: true });
        await writeFileAtomic(this.options.filePath, JSON.stringify({ version: 1, ciphertext: Buffer.from(ciphertext).toString("base64") }), { encoding: "utf8", mode: 0o600, fsync: true });
      } catch { throw new Error(key === null ? "API key could not be removed." : "API key could not be saved securely."); }
    });
    this.queue = operation.catch(() => undefined);
    return operation;
  }
}
