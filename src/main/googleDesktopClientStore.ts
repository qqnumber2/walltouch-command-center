import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import writeFileAtomic from "write-file-atomic";
import { z } from "zod";
import { googleOAuthClientIdSchema } from "../shared/contracts";
import type { GoogleTokenEncryption } from "./googleTokenStore";

const credentialsSchema = z.strictObject({
  clientId: googleOAuthClientIdSchema.refine((value) => value !== null),
  clientSecret: z.string().trim().min(1).max(4096)
});
const envelopeSchema = z.strictObject({ version: z.literal(1), ciphertext: z.string().min(1).max(32768) });

/** Desktop client credentials stay in the main process, separate from account tokens. */
export class GoogleDesktopClientStore {
  constructor(private readonly filePath: string, private readonly encryption: GoogleTokenEncryption) {}

  async getSecret(clientId: string): Promise<string | null> {
    try {
      if (!await this.encryption.isAvailable()) return null;
      const envelope = envelopeSchema.parse(JSON.parse(await readFile(this.filePath, "utf8")));
      const credentials = credentialsSchema.parse(JSON.parse(
        await this.encryption.decrypt(Buffer.from(envelope.ciphertext, "base64"))
      ));
      return credentials.clientId === clientId ? credentials.clientSecret : null;
    } catch {
      return null;
    }
  }

  async write(clientId: string, clientSecret: string): Promise<void> {
    const credentials = credentialsSchema.parse({ clientId, clientSecret });
    if (!await this.encryption.isAvailable()) throw new Error("Google credential storage is unavailable.");
    const ciphertext = await this.encryption.encrypt(JSON.stringify(credentials));
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFileAtomic(this.filePath, JSON.stringify({ version: 1, ciphertext: ciphertext.toString("base64") }), { encoding: "utf8", mode: 0o600 });
    if (await this.getSecret(clientId) !== clientSecret) throw new Error("Google credential storage could not be verified.");
  }
}
