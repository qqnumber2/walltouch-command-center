import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileDisplayWatch, cscPath, sha256File, sourcePath } from "./display-watch-build.mjs";

const requiredSourceTokens = [
  "GUID_SESSION_DISPLAY_STATUS",
  "GUID_CONSOLE_DISPLAY_STATE",
  "RegisterPowerSettingNotification",
  'line == "OFF"',
  'line == "STOP"',
  "SendMessageTimeout"
];
const forbiddenSource = /System\.Net|Microsoft\.Win32|\bRegistry\b|Process\.Start|\brunas\b|powercfg|SetSuspendState|LockWorkStation|ExitWindowsEx/i;
const fabricatedSourceState = /QueryCurrentDisplayState|CallNtPowerInformation|GetDevicePowerState|EmitState\("session",\s*currentState\)|EmitState\("console",\s*currentState\)/;

const source = await readFile(sourcePath, "utf8");
for (const token of requiredSourceTokens) {
  if (!source.includes(token)) throw new Error(`Display watcher source is missing reviewed token: ${token}`);
}
if (forbiddenSource.test(source)) throw new Error("Display watcher source contains a forbidden capability");
if (fabricatedSourceState.test(source)) throw new Error("Display watcher source fabricates GUID-specific state from a generic query");

const packageDirectory = resolve("resources/display-watch");
const manifest = JSON.parse(await readFile(resolve(packageDirectory, "manifest.json"), "utf8"));
const executablePath = resolve(packageDirectory, manifest.executable);
if (manifest.schemaVersion !== 1 || manifest.protocolVersion !== 1) throw new Error("Display watcher manifest version is invalid");
if (manifest.compiler !== cscPath) throw new Error("Display watcher compiler provenance is invalid");
if (manifest.sourceSha256 !== await sha256File(sourcePath)) throw new Error("Display watcher source hash mismatch");
if (manifest.executableSha256 !== await sha256File(executablePath)) throw new Error("Display watcher executable hash mismatch");

const temporaryDirectory = await mkdtemp(join(tmpdir(), "walltouch-display-watch-"));
try {
  const first = join(temporaryDirectory, "first", "WallTouch.DisplayWatch.exe");
  const second = join(temporaryDirectory, "second", "WallTouch.DisplayWatch.exe");
  await compileDisplayWatch(first);
  await compileDisplayWatch(second);
  const firstHash = await sha256File(first);
  const secondHash = await sha256File(second);
  if (firstHash !== secondHash || firstHash !== manifest.executableSha256) throw new Error("Display watcher build is not deterministic");
  await validateRuntime(first);
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}

console.log(`Display watcher package validated: ${manifest.executableSha256}`);

async function validateRuntime(path) {
  const child = spawn(path, [], { shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  const lines = [];
  let remainder = "";
  const complete = new Promise((resolveComplete, reject) => {
    const timeout = setTimeout(() => reject(new Error("Display watcher runtime validation timed out")), 5_000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      remainder += chunk;
      for (;;) {
        const newline = remainder.indexOf("\n");
        if (newline < 0) break;
        const line = remainder.slice(0, newline).replace(/\r$/, "");
        remainder = remainder.slice(newline + 1);
        if (Buffer.byteLength(line, "utf8") > 512) return reject(new Error("Display watcher runtime emitted an oversized record"));
        const record = JSON.parse(line);
        lines.push(record);
        if (record.type === "ready") child.stdin.write("STOP\n");
      }
    });
    child.once("error", reject);
    child.once("exit", (code) => {
      clearTimeout(timeout);
      if (code !== 0) reject(new Error(`Display watcher runtime exited with ${code}`));
      else resolveComplete();
    });
  });
  await complete;
  if (!lines.some((record) => record.version === 1 && record.type === "ready")) throw new Error("Display watcher runtime omitted ready");
  if (!lines.some((record) => record.version === 1 && record.type === "ack" && record.command === "STOP")) throw new Error("Display watcher runtime omitted STOP acknowledgement");
  let previous = -1;
  for (const record of lines) {
    if (!Number.isSafeInteger(record.sequence) || record.sequence <= previous) throw new Error("Display watcher runtime sequence is invalid");
    previous = record.sequence;
  }
}
