import { createHash } from "node:crypto";
import { readFile as readFileFromDisk } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { z } from "zod";

const expectedCompiler = "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe";

const displayWatchManifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  source: z.literal("native/display-watch/WallTouch.DisplayWatch.cs"),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  executable: z.literal("WallTouch.DisplayWatch.exe"),
  executableSha256: z.string().regex(/^[a-f0-9]{64}$/),
  compiler: z.literal(expectedCompiler),
  compilerArguments: z.tuple([
    z.literal("/target:winexe"),
    z.literal("/optimize+"),
    z.literal("/platform:x64")
  ]),
  deterministicNormalization: z.literal("coff-timestamp-zero-and-mvid-source-sha256-v1"),
  protocolVersion: z.literal(1)
});

type ReadFile = (path: string) => Promise<Buffer>;

export async function verifyDisplayWatchPackage(
  baseDirectory: string,
  readFile: ReadFile = (path) => readFileFromDisk(path)
): Promise<string> {
  if (!isAbsolute(baseDirectory)) throw new Error("Display watcher package directory must be absolute.");
  const normalizedBase = resolve(baseDirectory);
  const manifestPath = join(normalizedBase, "manifest.json");
  const manifestBytes = await readFile(manifestPath);
  const manifest = displayWatchManifestSchema.parse(JSON.parse(manifestBytes.toString("utf8")));
  const executablePath = join(normalizedBase, manifest.executable);
  if (resolve(executablePath) !== executablePath) throw new Error("Display watcher executable escaped its package directory.");
  const executableBytes = await readFile(executablePath);
  const actualHash = createHash("sha256").update(executableBytes).digest("hex");
  if (actualHash !== manifest.executableSha256) throw new Error("Display watcher executable hash mismatch.");
  return executablePath;
}
