import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GoogleDesktopClientStore } from "./googleDesktopClientStore";

it("round-trips encrypted credentials without matching another client or exposing plaintext on disk", async () => {
  const directory = await mkdtemp(join(tmpdir(), "walltouch-desktop-client-"));
  try {
    const file = join(directory, "client.json");
    const encryption = {
      isAvailable: () => true,
      encrypt: async (text: string) => Buffer.from(Buffer.from(text).map((byte) => byte ^ 0x5a)),
      decrypt: async (bytes: Buffer) => Buffer.from(bytes.map((byte) => byte ^ 0x5a)).toString()
    };
    const store = new GoogleDesktopClientStore(file, encryption);
    expect(await store.getSecret("123-desktop.apps.googleusercontent.com")).toBeNull();
    await store.write("123-desktop.apps.googleusercontent.com", "test-client-secret");
    expect(await readFile(file, "utf8")).not.toContain("test-client-secret");
    const restarted = new GoogleDesktopClientStore(file, encryption);
    expect(await restarted.getSecret("123-desktop.apps.googleusercontent.com")).toBe("test-client-secret");
    expect(await restarted.getSecret("456-other.apps.googleusercontent.com")).toBeNull();
    await writeFile(file, "{broken");
    expect(await restarted.getSecret("123-desktop.apps.googleusercontent.com")).toBeNull();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
