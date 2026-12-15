import { spawn } from "node:child_process";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve, sep } from "node:path";

const projectRoot = resolve(import.meta.dirname, "..");
const electronExecutable = process.env.WALLTOUCH_ELECTRON_EXECUTABLE?.trim()
  ? resolve(process.env.WALLTOUCH_ELECTRON_EXECUTABLE)
  : join(projectRoot, "node_modules", "electron", "dist", "electron.exe");
const smokePrefix = "walltouch-release-startup-";
const userDataPath = await mkdtemp(join(tmpdir(), smokePrefix));
const markerPrefix = "WALLTOUCH_STARTUP_SMOKE_OK ";
const timeoutMilliseconds = 45_000;
let child;

try {
  const result = await runReleaseSmoke();
  if (result.code !== 0) {
    throw new Error(`Release startup smoke exited with code ${String(result.code)}.\n${result.stderr}`);
  }

  const markerLine = result.stdout.split(/\r?\n/u).find((line) => line.startsWith(markerPrefix));
  if (!markerLine) throw new Error(`Release startup smoke did not reach a loaded shell renderer.\n${result.stderr}`);
  const marker = JSON.parse(markerLine.slice(markerPrefix.length));
  if (marker?.profile !== "release" || marker?.rendererLoaded !== true || marker?.preloadReady !== true) {
    throw new Error("Release startup smoke returned an invalid readiness marker.");
  }

  const provisioning = JSON.parse(await readFile(join(userDataPath, "provisioning.json"), "utf8"));
  if (provisioning?.appVersion !== marker.appVersion || typeof provisioning?.createdAt !== "string") {
    throw new Error("Release startup smoke did not persist a valid provisioning document.");
  }

  process.stdout.write(`${JSON.stringify({ verdict: "PASS", profile: marker.profile, appVersion: marker.appVersion })}\n`);
} finally {
  if (child && child.exitCode === null) await terminateChildTree(child);
  await removeOwnedTemporaryDirectory(userDataPath);
}

function runReleaseSmoke() {
  return new Promise((resolveResult, rejectResult) => {
    child = spawn(electronExecutable, [projectRoot, `--user-data-dir=${userDataPath}`, "--walltouch-startup-smoke"], {
      cwd: projectRoot,
      env: { ...process.env, ELECTRON_ENABLE_LOGGING: "1" },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    let stdout = "";
    let stderr = "";
    const append = (current, chunk) => {
      const next = current + chunk.toString("utf8");
      return next.length > 1_000_000 ? next.slice(-1_000_000) : next;
    };
    child.stdout.on("data", (chunk) => { stdout = append(stdout, chunk); });
    child.stderr.on("data", (chunk) => { stderr = append(stderr, chunk); });
    child.once("error", rejectResult);
    child.once("exit", (code) => {
      clearTimeout(timeout);
      resolveResult({ code, stdout, stderr });
    });
    const timeout = setTimeout(() => {
      void terminateChildTree(child).finally(() => rejectResult(new Error(`Release startup smoke timed out.\n${stderr}`)));
    }, timeoutMilliseconds);
  });
}

async function terminateChildTree(processHandle) {
  if (!processHandle?.pid || processHandle.exitCode !== null) return;
  await new Promise((resolveTermination) => {
    const terminator = spawn("taskkill.exe", ["/PID", String(processHandle.pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true
    });
    terminator.once("exit", resolveTermination);
    terminator.once("error", resolveTermination);
  });
}

async function removeOwnedTemporaryDirectory(path) {
  const root = await realpath(tmpdir());
  const target = await realpath(path);
  const childPath = relative(root, target);
  if (!basename(target).startsWith(smokePrefix) || childPath === "" || childPath === ".." || childPath.startsWith(`..${sep}`)) {
    throw new Error("Refusing to remove an unowned startup-smoke directory.");
  }
  await rm(target, { recursive: true, force: true });
}
