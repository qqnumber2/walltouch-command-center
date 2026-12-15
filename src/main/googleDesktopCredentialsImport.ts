import { open } from "node:fs/promises";
import { extname, isAbsolute } from "node:path";
import {
  googleOAuthClientIdSchema,
  type GoogleDesktopCredentialsImportResult
} from "../shared/contracts";
import { googleConnectionSnapshotSchema } from "../shared/information";
import type { GoogleConnectionSnapshot } from "../shared/information";

export const MAX_GOOGLE_DESKTOP_CREDENTIAL_BYTES = 64 * 1024;

export interface GoogleDesktopCredentialsImportDialog {
  showOpenDialog(options: {
    readonly title: string;
    readonly properties: readonly ["openFile"];
    readonly filters: readonly [{ readonly name: string; readonly extensions: readonly ["json"] }];
  }): Promise<{ readonly canceled: boolean; readonly filePaths: readonly string[] }>;
}

export interface GoogleDesktopCredentialsImportDependencies {
  readonly dialog: GoogleDesktopCredentialsImportDialog;
  readonly configureClientId: (clientId: string, clientSecret: string) => Promise<GoogleConnectionSnapshot>;
}

export class GoogleDesktopCredentialsImportService {
  constructor(private readonly dependencies: GoogleDesktopCredentialsImportDependencies) {}

  async importCredentials(): Promise<GoogleDesktopCredentialsImportResult> {
    const selection = await this.dependencies.dialog.showOpenDialog({
      title: "Import Google Desktop OAuth credentials",
      properties: ["openFile"],
      filters: [{ name: "Google OAuth credential files", extensions: ["json"] }]
    });
    if (selection.canceled || selection.filePaths.length === 0) return { status: "canceled" };

    let credentials: { clientId: string; clientSecret: string };
    try {
      if (selection.filePaths.length !== 1) throw new Error("selection count");
      const path = selection.filePaths[0]!;
      if (!isAbsolute(path) || extname(path).toLowerCase() !== ".json") throw new Error("selection path");
      credentials = await readDesktopClientCredentials(path);
    } catch {
      throw new Error("The selected file is not a valid Google Desktop credential JSON.");
    }
    const connection = googleConnectionSnapshotSchema.parse(await this.dependencies.configureClientId(credentials.clientId, credentials.clientSecret));
    return { status: "configured", connection };
  }
}

async function readDesktopClientCredentials(path: string): Promise<{ clientId: string; clientSecret: string }> {
  const handle = await open(path, "r");
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size < 1 || before.size > MAX_GOOGLE_DESKTOP_CREDENTIAL_BYTES) {
      throw new Error("credential size");
    }
    const bytes = await handle.readFile();
    const after = await handle.stat();
    if (bytes.byteLength !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs) {
      throw new Error("credential changed");
    }
    const raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
    if (!isRecord(raw) || !isRecord(raw.installed) || typeof raw.installed.client_id !== "string") {
      throw new Error("desktop credential shape");
    }
    const clientId = googleOAuthClientIdSchema.parse(raw.installed.client_id);
    if (!clientId) throw new Error("desktop client id");
    const clientSecret = raw.installed.client_secret;
    if (typeof clientSecret !== "string" || !clientSecret.trim() || clientSecret.length > 4096) throw new Error("desktop client secret");
    return { clientId, clientSecret: clientSecret.trim() };
  } finally {
    await handle.close();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
