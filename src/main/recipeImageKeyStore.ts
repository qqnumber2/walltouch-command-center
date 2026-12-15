import { mkdir, readFile, rm } from "node:fs/promises";
import { dirname } from "node:path";
import writeFileAtomic from "write-file-atomic";
import { z } from "zod";
import { recipeImageKeySchema, type RecipeImageSettings } from "../shared/contracts";
import { assertFreshUserActivation } from "./applications/ipc";

interface RecipeImageKeyStoreOptions {
  readonly filePath: string;
  readonly encryption: {
    isAvailable(): boolean | Promise<boolean>;
    encrypt(plaintext: string): Promise<Uint8Array>;
    decrypt(ciphertext: Uint8Array): Promise<string>;
  };
  readonly getEnvironmentKey: () => string | null | undefined;
}

const envelopeSchema = z.strictObject({ version: z.literal(1), ciphertext: z.string().min(1).max(32768) });

/** Main-only key resolution. Public settings disclose presence/source, never the key. */
export class RecipeImageKeyStore {
  private queue: Promise<void> = Promise.resolve();
  constructor(private readonly options: RecipeImageKeyStoreOptions) {}

  async getApiKey(): Promise<string | null> {
    await this.queue;
    return (await this.resolveKey()).key;
  }

  async settings(): Promise<RecipeImageSettings> {
    await this.queue;
    return this.settingsFrom(await this.resolveKey());
  }

  configure(rawKey: string | null): Promise<RecipeImageSettings> {
    const operation = this.queue.then(async () => {
      const parsed = recipeImageKeySchema.nullable().safeParse(rawKey);
      if (!parsed.success) throw new Error("Enter a nonempty recipe image key.");
      try {
        if (parsed.data === null) {
          await rm(this.options.filePath, { force: true });
        } else {
          if (!await this.options.encryption.isAvailable()) throw new Error("Encryption unavailable");
          const ciphertext = await this.options.encryption.encrypt(parsed.data);
          await mkdir(dirname(this.options.filePath), { recursive: true });
          await writeFileAtomic(this.options.filePath, JSON.stringify({
            version: 1, ciphertext: Buffer.from(ciphertext).toString("base64")
          }), { encoding: "utf8", mode: 0o600, fsync: true });
          if (await this.readSaved() !== parsed.data) throw new Error("Verification failed");
        }
        return this.settingsFrom(await this.resolveKey());
      } catch {
        throw new Error(rawKey === null ? "Recipe image key could not be removed." : "Recipe image key could not be saved.");
      }
    });
    this.queue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  private async readSaved(): Promise<string | null> {
    try {
      if (!await this.options.encryption.isAvailable()) return null;
      const envelope = envelopeSchema.parse(JSON.parse(await readFile(this.options.filePath, "utf8")));
      return recipeImageKeySchema.parse(await this.options.encryption.decrypt(Buffer.from(envelope.ciphertext, "base64")));
    } catch {
      return null;
    }
  }

  private async resolveKey(): Promise<{ key: string | null; source: RecipeImageSettings["source"] }> {
    const saved = await this.readSaved();
    if (saved) return { key: saved, source: "saved" };
    const environment = recipeImageKeySchema.safeParse(this.options.getEnvironmentKey());
    return environment.success ? { key: environment.data, source: "environment" } : { key: null, source: "none" };
  }

  private settingsFrom(value: { key: string | null; source: RecipeImageSettings["source"] }): RecipeImageSettings {
    return { configured: value.key !== null, source: value.source };
  }
}

export async function openRecipeImageSetup(hasRecentGesture: () => boolean, openExternal: (url: string) => Promise<void>): Promise<void> {
  assertFreshUserActivation(hasRecentGesture);
  await openExternal("https://serpapi.com/manage-api-key");
}
