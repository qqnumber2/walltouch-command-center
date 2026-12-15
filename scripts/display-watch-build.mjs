import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
export const cscPath = "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe";
export const sourcePath = resolve("native/display-watch/WallTouch.DisplayWatch.cs");

export async function compileDisplayWatch(outputPath) {
  const absoluteOutput = resolve(outputPath);
  await mkdir(dirname(absoluteOutput), { recursive: true });
  await execFileAsync(cscPath, [
    "/nologo", "/target:winexe", "/optimize+", "/platform:x64",
    `/out:${absoluteOutput}`,
    sourcePath
  ], { windowsHide: true });
  await normalizeManagedExecutable(absoluteOutput, await readFile(sourcePath));
  return absoluteOutput;
}

export async function sha256File(path) {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

export async function buildDisplayWatchPackage(outputDirectory = "resources/display-watch") {
  const directory = resolve(outputDirectory);
  const executablePath = resolve(directory, "WallTouch.DisplayWatch.exe");
  await compileDisplayWatch(executablePath);
  const manifest = {
    schemaVersion: 1,
    source: "native/display-watch/WallTouch.DisplayWatch.cs",
    sourceSha256: await sha256File(sourcePath),
    executable: "WallTouch.DisplayWatch.exe",
    executableSha256: await sha256File(executablePath),
    compiler: cscPath,
    compilerArguments: ["/target:winexe", "/optimize+", "/platform:x64"],
    deterministicNormalization: "coff-timestamp-zero-and-mvid-source-sha256-v1",
    protocolVersion: 1
  };
  await writeFile(resolve(directory, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return manifest;
}

async function normalizeManagedExecutable(executablePath, sourceBytes) {
  const image = Buffer.from(await readFile(executablePath));
  const peOffset = image.readUInt32LE(0x3c);
  if (image.toString("ascii", peOffset, peOffset + 4) !== "PE\0\0") throw new Error("Display watcher compiler did not emit PE");
  image.writeUInt32LE(0, peOffset + 8);

  const sectionCount = image.readUInt16LE(peOffset + 6);
  const optionalHeaderSize = image.readUInt16LE(peOffset + 20);
  const optionalHeader = peOffset + 24;
  const magic = image.readUInt16LE(optionalHeader);
  const dataDirectory = optionalHeader + (magic === 0x20b ? 112 : magic === 0x10b ? 96 : -1);
  if (dataDirectory < optionalHeader) throw new Error("Display watcher PE optional header is unsupported");
  const cliRva = image.readUInt32LE(dataDirectory + 14 * 8);
  const sections = optionalHeader + optionalHeaderSize;
  const rvaToOffset = (rva) => {
    for (let index = 0; index < sectionCount; index += 1) {
      const section = sections + index * 40;
      const virtualSize = image.readUInt32LE(section + 8);
      const virtualAddress = image.readUInt32LE(section + 12);
      const rawSize = image.readUInt32LE(section + 16);
      const rawPointer = image.readUInt32LE(section + 20);
      if (rva >= virtualAddress && rva < virtualAddress + Math.max(virtualSize, rawSize)) return rawPointer + rva - virtualAddress;
    }
    throw new Error("Display watcher PE RVA is outside its sections");
  };
  const cliOffset = rvaToOffset(cliRva);
  const metadataOffset = rvaToOffset(image.readUInt32LE(cliOffset + 8));
  if (image.toString("ascii", metadataOffset, metadataOffset + 4) !== "BSJB") throw new Error("Display watcher managed metadata is missing");
  const versionLength = image.readUInt32LE(metadataOffset + 12);
  let cursor = align4(metadataOffset + 16 + versionLength);
  cursor += 2;
  const streamCount = image.readUInt16LE(cursor);
  cursor += 2;
  let guidHeapOffset = -1;
  for (let index = 0; index < streamCount; index += 1) {
    const streamOffset = image.readUInt32LE(cursor);
    const streamSize = image.readUInt32LE(cursor + 4);
    cursor += 8;
    const nameEnd = image.indexOf(0, cursor);
    if (nameEnd < 0) throw new Error("Display watcher metadata stream name is invalid");
    const name = image.toString("ascii", cursor, nameEnd);
    cursor = align4(nameEnd + 1);
    if (name === "#GUID") {
      if (streamSize < 16) throw new Error("Display watcher GUID heap is invalid");
      guidHeapOffset = metadataOffset + streamOffset;
    }
  }
  if (guidHeapOffset < 0) throw new Error("Display watcher GUID heap is missing");
  createHash("sha256").update("walltouch-display-watch-mvid-v1\n").update(sourceBytes).digest().copy(image, guidHeapOffset, 0, 16);
  await writeFile(executablePath, image);
}

function align4(value) {
  return (value + 3) & ~3;
}
