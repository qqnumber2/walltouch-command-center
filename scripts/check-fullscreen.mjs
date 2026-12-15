import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron } from 'playwright-core';

// Exercise the actual packaged main process. Never force fullscreen from the test.
// A fresh profile and startup guards prevent changes to the owner's accounts or OS.
const root = resolve(import.meta.dirname, '..');
const source = resolve(process.argv[2] ?? join(root, 'release/win-unpacked'));
const output = resolve(process.argv[3] ?? join(root, 'artifacts/fullscreen-20260918/candidate'));
const result = { verdict: 'FAIL', checks: [] };
let application;
await mkdir(output, { recursive: true });
try {
  const asar = await readFile(join(source, 'resources/app.asar'));
  result.asarSha256 = createHash('sha256').update(asar).digest('hex');
  const header = JSON.parse(asar.subarray(16, 16 + asar.readUInt32LE(12)).toString());
  const entry = header.files['package.json'];
  const offset = 8 + asar.readUInt32LE(4) + Number(entry.offset);
  const pkg = JSON.parse(asar.subarray(offset, offset + entry.size).toString());
  result.version = pkg.version;
  const profile = await mkdtemp(join(tmpdir(), 'wt-display-idle-'));
  const staging = join(await mkdtemp(join(tmpdir(), 'wt-fullscreen-')), 'application');
  await cp(source, staging, { recursive: true, force: false, errorOnExist: true });
  await rename(join(staging, 'resources/app.asar'), join(staging, 'resources/original-app.asar'));
  const wrapper = join(staging, 'resources/app');
  await mkdir(wrapper);
  await writeFile(join(wrapper, 'package.json'), JSON.stringify({ ...pkg, main: 'bootstrap.cjs' }));
  const bootstrap = await readFile(join(root, 'scripts/check-display-idle-bootstrap.cjs'), 'utf8');
  const guard = `globalThis.fetch = async () => { throw Error('No remote fetches in fullscreen check'); };
app.once('ready', () => require('electron').session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
  callback({ cancel: /^https?:/.test(details.url) });
}));
`;
  assert(bootstrap.includes('const archive ='));
  await writeFile(join(wrapper, 'bootstrap.cjs'), bootstrap.replace('const archive =', guard + 'const archive ='));
  await writeFile(join(profile, 'settings.json'), JSON.stringify({
    version: 4, visualTheme: 'voltage', colorScheme: 'day', motionLevel: 'still',
    soundFeedback: 'off', touchEffects: 'off', startAtLogin: false,
    newsFeedUrl: 'https://example.invalid/isolated', photoFolder: null,
    pokemonUrl: 'http://localhost:3000/', calendarProvider: 'outlook',
    taskProvider: 'microsoft', photoProvider: 'local', displayOffMinutes: 0,
    ambientPhotoSeconds: 45, googleOAuthClientId: null
  }));
  const env = { ...process.env, WALLTOUCH_DISPLAY_IDLE_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  application = await electron.launch({ executablePath: join(staging, 'WallTouch Command Center.exe'), args: [`--user-data-dir=${profile}`], env, timeout: 60000 });
  const deadline = Date.now() + 30000;
  let page;
  while (!page && Date.now() < deadline) {
    page = application.windows().find(candidate => candidate.url().includes('/renderer/shell.html'));
    if (!page) await new Promise(done => setTimeout(done, 100));
  }
  assert(page, 'Packaged shell loads');
  await page.locator('.portrait-shell').waitFor({ timeout: 30000 });
  const shell = await application.browserWindow(page);
  const read = () => application.evaluate(({ BrowserWindow, screen, app }) => {
    const window = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/renderer/shell.html'));
    const dock = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/renderer/dock.html'));
    return {
      version: app.getVersion(), fullscreen: window.isFullScreen(), bounds: window.getBounds(),
      contentBounds: window.getContentBounds(), visible: window.isVisible(), minimized: window.isMinimized(),
      alwaysOnTop: window.isAlwaysOnTop(), kiosk: window.isKiosk(),
      display: screen.getPrimaryDisplay().bounds, workArea: screen.getPrimaryDisplay().workArea,
      dockBounds: dock.getBounds(), dockVisible: dock.isVisible(),
      guarded: globalThis.__displayIdleProbe?.startupGuard
    };
  });
  result.startup = await read();
  assert.equal(result.startup.guarded, true);
  assert.equal(result.startup.fullscreen, true, 'WallTouch must start in true fullscreen, not leave a taskbar-sized work-area gap');
  assert.deepEqual(result.startup.bounds, result.startup.display);
  assert.equal(result.startup.alwaysOnTop, false, 'Other applications must remain accessible');
  // On Windows Electron's IsKiosk() simply returns IsFullscreen(); it is not
  // evidence of a lock. Verify the ability to minimize/return instead.
  // https://github.com/electron/electron/blob/v44.1.0/shell/browser/native_window_views.cc
  assert.equal(result.startup.dockVisible, false, 'External dock stays hidden in WallTouch');
  result.checks.push('Startup fullscreen covers the entire display without always-on-top');
  await shell.evaluate(window => new Promise(done => {
    window.once('minimize', done);
    window.minimize();
  }));
  assert.equal((await read()).minimized, true, 'Windows can minimize WallTouch');
  await shell.evaluate(window => { window.show(); window.focus(); });
  await page.waitForFunction(() => document.visibilityState === 'visible');
  assert.equal((await read()).minimized, false, 'Show/return restores a minimized WallTouch');
  assert.equal((await read()).fullscreen, true);
  result.checks.push('Minimize and return work without losing fullscreen');
  await shell.evaluate(window => window.hide());
  assert.equal((await read()).visible, false);
  await shell.evaluate(window => { window.show(); window.focus(); });
  await page.waitForFunction(() => document.visibilityState === 'visible');
  result.returned = await read();
  assert.equal(result.returned.fullscreen, true);
  assert.deepEqual(result.returned.bounds, result.returned.display);
  result.checks.push('Hiding and returning retains fullscreen');
  await application.evaluate(({ screen }) => screen.emit('display-metrics-changed', {}, screen.getPrimaryDisplay(), ['workArea']));
  result.repositioned = await read();
  assert.equal(result.repositioned.fullscreen, true);
  assert.deepEqual(result.repositioned.bounds, result.repositioned.display);
  const { dockBounds, workArea } = result.repositioned;
  assert.equal(dockBounds.y + dockBounds.height, workArea.y + workArea.height);
  result.checks.push('Display changes preserve full shell bounds and work-area-sized external dock');
  await page.screenshot({ path: join(output, 'fullscreen.png') });
  result.verdict = 'PASS';
} catch (error) {
  result.error = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  if (application) {
    try { await application.close(); result.normalClose = true; }
    catch (error) { result.verdict = 'FAIL'; result.closeError = String(error); process.exitCode = 1; }
  }
  await writeFile(join(output, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}
