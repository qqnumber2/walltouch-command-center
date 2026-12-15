import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { verifyDisplayWatchPackage } from "./displayWatchPackage";

describe("display watcher package verification", () => {
  it("returns only the verified absolute executable and rejects hash or manifest drift", async () => {
    const baseDirectory = resolve("C:/WallTouch/resources/display-watch");
    const source = Buffer.from("reviewed source");
    const executable = Buffer.from("MZ reviewed helper");
    const hash = (value: Buffer) => createHash("sha256").update(value).digest("hex");
    const manifest = {
      schemaVersion: 1,
      source: "native/display-watch/WallTouch.DisplayWatch.cs",
      sourceSha256: hash(source),
      executable: "WallTouch.DisplayWatch.exe",
      executableSha256: hash(executable),
      compiler: "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe",
      compilerArguments: ["/target:winexe", "/optimize+", "/platform:x64"],
      deterministicNormalization: "coff-timestamp-zero-and-mvid-source-sha256-v1",
      protocolVersion: 1
    };
    const readFile = vi.fn(async (path: string) => path.endsWith("manifest.json") ? Buffer.from(JSON.stringify(manifest)) : executable);
    await expect(verifyDisplayWatchPackage(baseDirectory, readFile)).resolves.toBe(join(baseDirectory, "WallTouch.DisplayWatch.exe"));

    readFile.mockImplementation(async (path: string) => path.endsWith("manifest.json") ? Buffer.from(JSON.stringify(manifest)) : Buffer.from("changed"));
    await expect(verifyDisplayWatchPackage(baseDirectory, readFile)).rejects.toThrow("hash");
  });
});
