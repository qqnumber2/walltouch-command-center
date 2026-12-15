import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { _electron as electron } from 'playwright-core';
import { waitForAppState } from './wait-for-app-state.mjs';

// Same packaged EXE and untouched ASAR, in a safety-wrapped disposable copy.
// Guards execute before importing the real bundle, including under a regression.
const root = resolve(import.meta.dirname, '..');
const installed = process.argv.includes('--installed');
const sourceExecutable = installed
  ? join(process.env.LOCALAPPDATA, 'Programs/walltouch-command-center/WallTouch Command Center.exe')
  : join(root, 'release/win-unpacked/WallTouch Command Center.exe');
const output = join(root, 'artifacts/display-idle', installed ? 'installed' : 'candidate');
const profile = await mkdtemp(join(tmpdir(), 'wt-display-idle-'));
const stagingRoot = await mkdtemp(join(tmpdir(), 'wt-display-stage-'));
const staging = join(stagingRoot, 'application');
await cp(dirname(sourceExecutable), staging, { recursive: true, errorOnExist: true, force: false });
const executablePath = join(staging, 'WallTouch Command Center.exe');
const originalAsar = join(staging, 'resources/original-app.asar');
await rename(join(staging, 'resources/app.asar'), originalAsar);
const sha256 = async path => createHash('sha256').update(await readFile(path)).digest('hex');
assert.equal(await sha256(executablePath), await sha256(sourceExecutable));
assert.equal(await sha256(originalAsar), await sha256(join(dirname(sourceExecutable), 'resources/app.asar')));
const archiveBytes = await readFile(originalAsar);
const archiveHeader = JSON.parse(archiveBytes.subarray(16, 16 + archiveBytes.readUInt32LE(12)).toString());
const packageEntry = archiveHeader.files['package.json'];
const packageOffset = 8 + archiveBytes.readUInt32LE(4) + Number(packageEntry.offset);
const sourcePackage = JSON.parse(archiveBytes.subarray(packageOffset, packageOffset + packageEntry.size).toString());
assert.equal(sourcePackage.version, JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version, 'Original source ASAR version must match the intended update');
const wrapper = join(staging, 'resources/app');
await mkdir(wrapper);
await writeFile(join(wrapper, 'package.json'), JSON.stringify({ ...sourcePackage, main: 'bootstrap.cjs' }));
await cp(join(root, 'scripts/check-display-idle-bootstrap.cjs'), join(wrapper, 'bootstrap.cjs'));
await mkdir(output, { recursive: true });
// Start safely even if the owner's real desktop has already been idle for hours.
await writeFile(join(profile, 'settings.json'), JSON.stringify({
  version: 4, visualTheme: 'open-house', colorScheme: 'auto', soundFeedback: 'off',
  motionLevel: 'ambient', startAtLogin: false, newsFeedUrl: 'https://feeds.bbci.co.uk/news/rss.xml',
  photoFolder: null, pokemonUrl: 'http://localhost:3000/', calendarProvider: 'outlook',
  taskProvider: 'microsoft', photoProvider: 'local', displayOffMinutes: 0,
  ambientPhotoSeconds: 45, googleOAuthClientId: null
}));
const env = { ...process.env, WALLTOUCH_DISPLAY_IDLE_PROFILE: profile };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_RENDERER_URL;
let application;
const result = { verdict: 'FAIL', sourceVersion: sourcePackage.version, installedSource: installed, safetyWrappedCopy: true, isolatedProfile: false, originalAsarSha256: await sha256(originalAsar), rendererErrors: [] };

async function launch() {
  application = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`], env, timeout: 60000 });
  const identity = await application.evaluate(({ app }) => ({ packaged: app.isPackaged, profile: app.getPath('userData'), version: app.getVersion() }));
  assert.equal(resolve(identity.profile).toLowerCase(), resolve(profile).toLowerCase(), 'Never test the live profile');
  result.isolatedProfile = true;
  assert(identity.packaged);
  assert.equal(await application.evaluate(() => globalThis.__displayIdleProbe?.startupGuard), true, 'Safety bootstrap must run before the real main entry');
  assert.equal(identity.version, JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version);
  result.version = identity.version;
  let page;
  const deadline = Date.now() + 60000;
  while (!page && Date.now() < deadline) {
    for (const candidate of application.windows()) {
      if (await candidate.evaluate(() => typeof window.wallTouch?.updateSettings === 'function').catch(() => false)) { page = candidate; break; }
    }
    if (!page) await new Promise(done => setTimeout(done, 100));
  }
  assert(page, 'Shell preload must load');
  page.setDefaultTimeout(30000);
  page.on('pageerror', error => result.rendererErrors.push(error.message));
  await application.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) { window.hide(); window.webContents.setBackgroundThrottling(false); }
    BrowserWindow.prototype.show = function () {};
    BrowserWindow.prototype.showInactive = function () {};
  });
  await application.evaluate(() => {
    const helper = process._getActiveHandles().find(handle => /WallTouch\.DisplayWatch\.exe$/i.test(handle.spawnfile ?? ''));
    if (!helper?.stdin) throw new Error('Display helper must be available for safe native OFF interception');
    if (!helper.stdin.write.__displayIdleSafe) throw new Error('Native helper stdin must inherit the startup OFF guard');
    if (!globalThis.__displayIdleProbe.startupGuard) throw new Error('Startup guards are missing');
  });
  return page;
}

async function simulateIdle(seconds, expectOff) {
  const readsBefore = await application.evaluate(() => globalThis.__displayIdleProbe.idleReads);
  await application.evaluate((_electron, value) => { globalThis.__displayIdleProbe.idle = value; }, seconds);
  await new Promise(done => setTimeout(done, 11000));
  const commands = await application.evaluate(() => globalThis.__displayIdleProbe.commands);
  const readsAfter = await application.evaluate(() => globalThis.__displayIdleProbe.idleReads);
  assert(readsAfter > readsBefore, 'The actual packaged idle monitor must sample the simulated idle time');
  assert.deepEqual(commands, expectOff ? ['OFF'] : [], `Unexpected OFF commands at ${seconds} seconds`);
}

try {
  let page = await launch();
  // Cold-start display state may consume the first contact. Wake on the
  // non-interactive clock before selecting a command, as in installed smoke.
  await page.locator('.today-hero-clock time').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const control = page.getByRole('combobox', { name: 'Turn off display after inactivity' });
  await control.selectOption('15');
  await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).settings.displayOffMinutes === 15);
  await control.selectOption('0');
  await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).settings.displayOffMinutes === 0);
  assert.equal(JSON.parse(await readFile(join(profile, 'settings.json'), 'utf8')).displayOffMinutes, 0);
  await simulateIdle(86400, false);
  result.neverAfterOneDayIdle = true;
  await control.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(output, 'device-never.png') });
  await application.close();
  application = undefined;
  page = await launch();
  assert.equal(await page.evaluate(async () => (await window.wallTouch.getSnapshot()).settings.displayOffMinutes), 0);
  await simulateIdle(86400, false);
  result.neverAfterRestart = true;
  await application.evaluate(() => { globalThis.__displayIdleProbe.idle = 0; });
  await page.evaluate(() => window.wallTouch.updateSettings({ displayOffMinutes: 15 }));
  await simulateIdle(899, false);
  await simulateIdle(900, true);
  result.timedBoundaryAndNativeCommand = true;
  assert(await application.evaluate(() => globalThis.__displayIdleProbe.loginItemCalls.length > 0), 'Startup registration must have been intercepted');
  result.nativeOffTrappedBeforeStartup = true;
  result.autostartWritesIntercepted = true;
  assert.deepEqual(result.rendererErrors, []);
  result.verdict = 'PASS';
} catch (error) {
  result.error = error.message;
  if (application) result.probe = await application.evaluate(() => globalThis.__displayIdleProbe).catch(() => undefined);
  throw error;
} finally {
  if (application) await application.close();
  await writeFile(join(output, 'result.json'), JSON.stringify(result, null, 2));
}
console.log(JSON.stringify(result));
