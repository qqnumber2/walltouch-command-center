import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { loadBundleTextFiles } from "./inspect-release-bundle.mjs";

const projectRoot = resolve(import.meta.dirname, "..");
const profilePrefix = "walltouch-board-trial-";
const args = parseArguments(process.argv.slice(2));
const executable = resolve(args["--executable"]);
const screenshotPath = resolve(args["--screenshot"]);
const recordPath = resolve(args["--record"]);
const asarPath = join(dirname(executable), "resources", "app.asar");
const userData = await mkdtemp(join(tmpdir(), profilePrefix));
let app;
let browser;
let capture;

try {
  await assertBoundedRegularFile(executable, 512 * 1024 * 1024);
  await assertBoundedRegularFile(asarPath, 2 * 1024 * 1024 * 1024);
  const endpoint = await launchForCdp();
  browser = await chromium.connectOverCDP(endpoint);
  const shell = await waitForPage(/shell\.html/u);
  const dock = await waitForPage(/dock\.html/u);
  await Promise.all([shell.waitForLoadState("domcontentloaded"), dock.waitForLoadState("domcontentloaded")]);
  const targetsBefore = countTargets();
  await shell.evaluate(() => {
    globalThis.__walltouchBoardTrialWindowOpenCount = 0;
    globalThis.open = () => { globalThis.__walltouchBoardTrialWindowOpenCount += 1; return null; };
  });

  await activate(dock.getByRole("button", { name: "Board", exact: true }));
  await shell.getByText("LOCAL HOUSEHOLD CANVAS", { exact: true }).waitFor({ timeout: 15_000 });
  const controls = ["Select", "Draw", "Pan"];
  for (const name of controls) await shell.getByRole("button", { name, exact: true }).waitFor({ state: "visible" });

  await activate(shell.getByRole("button", { name: "Add to Board", exact: true }));
  await activate(shell.getByRole("button", { name: "New note", exact: true }));
  const note = shell.locator('[data-board-kind="note"]').last();
  await note.waitFor({ state: "visible" });
  await note.getByLabel("Note title").fill("0.4.4 release note");
  await note.getByLabel("Note body").fill("Board runtime verified in the packaged graph.");
  await note.getByLabel("Note body").press("Tab");

  await activate(shell.getByRole("button", { name: "Add to Board", exact: true }));
  await activate(shell.getByRole("button", { name: "New checklist", exact: true }));
  const checklist = shell.locator('[data-board-kind="checklist"]').last();
  await checklist.waitFor({ state: "visible" });
  await checklist.getByLabel("Checklist title").fill("Target-PC Board trial");
  await checklist.getByLabel("Checklist item 1").fill("Try touch or pen on the target PC");
  await checklist.getByLabel("Checklist item 1").press("Tab");
  const checkbox = checklist.getByRole("checkbox");
  await checkbox.focus();
  await checkbox.press("Space");
  if (!await checkbox.isChecked()) throw new Error("Real checklist item did not become checked");

  await shell.waitForTimeout(750);
  const [noteBox, checklistBox, workspaceBox] = await Promise.all([
    note.boundingBox(), checklist.boundingBox(), shell.locator(".board-workspace").boundingBox()
  ]);
  if (!noteBox || !checklistBox || !workspaceBox || workspaceBox.width < 100 || workspaceBox.height < 100) {
    throw new Error("Board capture contains a blank or collapsed workspace/card");
  }
  const intersectionArea = rectangleIntersectionArea(noteBox, checklistBox);
  if (intersectionArea !== 0) throw new Error(`Board note/checklist overlap by ${intersectionArea} square pixels`);
  const windowOpenCount = await shell.evaluate(() => globalThis.__walltouchBoardTrialWindowOpenCount);
  const targetsAfter = countTargets();
  if (windowOpenCount !== 0 || targetsAfter !== targetsBefore) throw new Error("Board capture caused an observable external launch");

  await mkdir(dirname(screenshotPath), { recursive: true });
  await shell.screenshot({ path: screenshotPath, fullPage: true });
  const [screenshotBytes, asarBytes, metadata, screenshotInfo] = await Promise.all([
    readFile(screenshotPath), readFile(asarPath), sharp(screenshotPath).metadata(), stat(screenshotPath)
  ]);
  const packagedFiles = await loadBundleTextFiles(asarPath);
  const packageEntry = [...packagedFiles.entries()].find(([path]) => path === "package.json" || path.endsWith("/package.json"));
  const packagedVersion = packageEntry ? JSON.parse(packageEntry[1].toString("utf8")).version : null;
  if (typeof packagedVersion !== "string") throw new Error("Packaged app version is unavailable");
  if (!metadata.width || !metadata.height || screenshotInfo.size <= 0) throw new Error("Board screenshot is empty");
  capture = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    result: "PASS",
    version: packagedVersion,
    invocation: { executable: repoRelativeOrBasename(executable), screenshot: repoRelativeOrBasename(screenshotPath), record: repoRelativeOrBasename(recordPath) },
    executable: repoRelative(executable),
    releaseAsar: { path: repoRelative(asarPath), sha256: sha256(asarBytes) },
    screenshot: { path: repoRelativeOrBasename(screenshotPath), bytes: screenshotInfo.size, width: metadata.width, height: metadata.height, sha256: sha256(screenshotBytes) },
    isolatedProfile: { prefix: profilePrefix, removed: true },
    cdp: { targetsBefore, targetsAfter },
    observableExternalLaunches: { windowOpenCount },
    controlsVisible: controls,
    actions: ["open-board", "create-note", "edit-note", "create-checklist", "edit-checklist", "check-item"],
    overlap: { intersectionArea, note: roundedBox(noteBox), checklist: roundedBox(checklistBox) },
    workspace: roundedBox(workspaceBox)
  };
} finally {
  await browser?.close().catch(() => undefined);
  if (app?.pid && app.exitCode === null) await terminateTree(app.pid);
  await removeOwnedProfile(userData);
}

await mkdir(dirname(recordPath), { recursive: true });
const serialized = `${JSON.stringify(capture, null, 2)}\n`;
if (Buffer.byteLength(serialized) > 64 * 1024) throw new Error("Board capture record exceeds 64 KiB");
await writeFile(recordPath, serialized, "utf8");
process.stdout.write(`${JSON.stringify({ result: capture.result, screenshot: capture.screenshot, record: repoRelativeOrBasename(recordPath) })}\n`);

function parseArguments(argv) {
  const expected = ["--executable", "--screenshot", "--record"];
  if (argv.length !== expected.length * 2) throw new Error(`Usage: ${expected.map((flag) => `${flag} <path>`).join(" ")}`);
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!expected.includes(flag) || Object.hasOwn(values, flag) || !value) throw new Error(`Unknown, duplicate, or empty argument: ${String(flag)}`);
    values[flag] = value;
  }
  return values;
}

function launchForCdp() {
  return new Promise((resolveEndpoint, rejectEndpoint) => {
    app = spawn(executable, [`--user-data-dir=${userData}`, "--remote-debugging-port=0"], {
      cwd: projectRoot,
      env: { ...process.env, ELECTRON_ENABLE_LOGGING: "1" },
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true
    });
    let stderr = "";
    const reject = (error) => { clearTimeout(timeout); rejectEndpoint(error); };
    const timeout = setTimeout(() => reject(new Error(`Timed out waiting for CDP.\n${stderr}`)), 30_000);
    app.once("error", reject);
    app.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk.toString("utf8")).slice(-256 * 1024);
      const endpoint = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/u)?.[1];
      if (!endpoint) return;
      clearTimeout(timeout);
      resolveEndpoint(endpoint);
    });
  });
}

async function waitForPage(pattern) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const match = browser.contexts().flatMap((context) => context.pages()).find((page) => pattern.test(page.url()));
    if (match) return match;
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  throw new Error(`Could not find Electron page matching ${String(pattern)}`);
}

function countTargets() {
  return browser.contexts().flatMap((context) => context.pages()).length;
}

async function activate(locator) {
  await locator.waitFor({ state: "visible" });
  await locator.focus();
  await locator.press("Enter");
}

function rectangleIntersectionArea(left, right) {
  const width = Math.max(0, Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x));
  const height = Math.max(0, Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y));
  return Math.round(width * height);
}

function roundedBox(box) {
  return Object.fromEntries(Object.entries(box).map(([key, value]) => [key, Math.round(value)]));
}

async function assertBoundedRegularFile(path, maximumBytes) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size <= 0 || info.size > maximumBytes) throw new Error(`Expected a bounded regular file: ${path}`);
}

function terminateTree(pid) {
  return new Promise((resolveTermination) => {
    const child = spawn("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    child.once("error", resolveTermination);
    child.once("exit", resolveTermination);
  });
}

async function removeOwnedProfile(path) {
  const root = resolve(tmpdir());
  const child = relative(root, resolve(path));
  if (!basename(path).startsWith(profilePrefix) || child === "" || child === ".." || child.startsWith(`..${sep}`)) {
    throw new Error("Refusing to remove an unowned Board-trial profile");
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try { await rm(path, { recursive: true, force: true }); return; } catch (error) {
      if (attempt === 4) throw error;
      await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    }
  }
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function repoRelative(path) {
  const child = relative(projectRoot, path);
  if (child === "" || isAbsolute(child) || child === ".." || child.startsWith(`..${sep}`)) throw new Error(`Capture artifact must be inside the repository: ${path}`);
  return child.replaceAll("\\", "/");
}

function repoRelativeOrBasename(path) {
  try { return repoRelative(path); } catch { return basename(path); }
}
