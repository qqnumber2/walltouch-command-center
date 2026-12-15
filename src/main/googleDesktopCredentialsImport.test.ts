import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GoogleConnectionSnapshot } from "../shared/information";
import {
  GoogleDesktopCredentialsImportService,
  MAX_GOOGLE_DESKTOP_CREDENTIAL_BYTES
} from "./googleDesktopCredentialsImport";

const connection: GoogleConnectionSnapshot = {
  account: { state: "disconnected", accountLabel: null, updatedAt: null },
  calendar: { state: "needs-action", updatedAt: null, reason: "oauth-client-required" },
  tasks: { state: "needs-action", updatedAt: null, reason: "oauth-client-required" },
  selectedCalendarIds: [],
  selectedTaskListIds: []
};

describe("Google Desktop credential import", () => {
  it("preserves desktop credentials only in the main-process configuration callback", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-google-credentials-"));
    try {
      const path = join(root, "client_secret_desktop.json");
      await writeFile(path, JSON.stringify({
        installed: {
          client_id: "123-desktop.apps.googleusercontent.com",
          project_id: "walltouch-owner",
          client_secret: "must-not-cross-the-boundary",
          redirect_uris: ["http://localhost"]
        }
      }));
      const configureClientId = vi.fn(async () => connection);
      const service = new GoogleDesktopCredentialsImportService({
        dialog: { showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: [path] })) },
        configureClientId
      });

      await expect(service.importCredentials()).resolves.toEqual({ status: "configured", connection });
      expect(configureClientId).toHaveBeenCalledExactlyOnceWith("123-desktop.apps.googleusercontent.com", "must-not-cross-the-boundary");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("treats a canceled picker as a no-op", async () => {
    const configureClientId = vi.fn(async () => connection);
    const showOpenDialog = vi.fn(async () => ({ canceled: true, filePaths: [] as string[] }));
    const service = new GoogleDesktopCredentialsImportService({ dialog: { showOpenDialog }, configureClientId });

    await expect(service.importCredentials()).resolves.toEqual({ status: "canceled" });
    expect(showOpenDialog).toHaveBeenCalledWith({
      title: "Import Google Desktop OAuth credentials",
      properties: ["openFile"],
      filters: [{ name: "Google OAuth credential files", extensions: ["json"] }]
    });
    expect(configureClientId).not.toHaveBeenCalled();
  });

  it.each([
    ["missing desktop secret", JSON.stringify({ installed: { client_id: "123-desktop.apps.googleusercontent.com" } })],
    ["web-client JSON", JSON.stringify({ web: { client_id: "123-web.apps.googleusercontent.com" } })],
    ["malformed JSON", "{ definitely-not-json"],
    ["oversized JSON", " ".repeat(MAX_GOOGLE_DESKTOP_CREDENTIAL_BYTES + 1)]
  ])("rejects %s before configuration", async (_label, bytes) => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-google-credentials-"));
    try {
      const path = join(root, "credentials.json");
      await writeFile(path, bytes);
      const configureClientId = vi.fn(async () => connection);
      const service = new GoogleDesktopCredentialsImportService({
        dialog: { showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: [path] })) },
        configureClientId
      });

      await expect(service.importCredentials()).rejects.toThrow("Google Desktop credential");
      expect(configureClientId).not.toHaveBeenCalled();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
