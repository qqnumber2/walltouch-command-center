import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { _electron as electron } from 'playwright-core';
import { waitForAppState } from './wait-for-app-state.mjs';

// Bounded release verification only. The original ASAR is copied byte-for-byte
// to a new guarded staging directory and only a fresh temporary profile is used.
// No owner profile, connected account, installer, provider mutation or force-kill.
const root = resolve(import.meta.dirname, '..');
const output = join(root, 'artifacts/purpose-themes-20260915/candidate');
const expectedVersion = '0.4.134';
assert.equal(JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version, expectedVersion);
const sourceDirectory = join(root, 'release/win-unpacked');
const sha256 = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const themes = ['voltage', 'stillwater', 'playhouse'];
const labels = { 'living-canopy': 'Living Canopy', voltage: 'Voltage', stillwater: 'Stillwater', playhouse: 'Playhouse' };
const result = { verdict: 'FAIL', purposeThemesVerdict: 'FAIL', version: expectedVersion, cases: [], scenes: [], cinematicPlayback: [], rendererErrors: [] };
let application, page, touch, profile, staging;
await mkdir(output, { recursive: true });
async function point(type, x, y) {
  await touch.send('Input.dispatchTouchEvent', { type, touchPoints: ['touchEnd', 'touchCancel'].includes(type) ? [] : [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
  await page.evaluate(() => new Promise(done => requestAnimationFrame(done)));
}
async function tap(locator) {
  await locator.scrollIntoViewIfNeeded();
  const bounds = await locator.boundingBox(); assert(bounds);
  await point('touchStart', bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await point('touchEnd', bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
}
async function applyTheme(theme, motionLevel = 'still') {
  if (await page.locator('.portrait-shell').getAttribute('data-active-module') !== 'settings') {
    await tap(page.getByRole('button', { name: 'Open quick settings', exact: true }));
    const quick = page.getByRole('dialog', { name: 'Quick settings', exact: true });
    await quick.waitFor(); await tap(quick.getByRole('button', { name: 'All settings', exact: true })); await quick.waitFor({ state: 'hidden' });
  }
  await page.locator('.portrait-shell[data-active-module="settings"]').waitFor();
  await tap(page.getByRole('navigation', { name: 'Settings sections', exact: true }).getByRole('button', { name: 'Themes', exact: true }));
  const picker = page.getByRole('region', { name: 'Theme selection', exact: true });
  const collection = picker.locator('[aria-controls="theme-collection-illustrated"]');
  if (await collection.getAttribute('aria-expanded') !== 'true') await tap(collection);
  const choice = picker.locator('#theme-collection-illustrated').getByRole('button', { name: labels[theme], exact: true });
  await choice.locator('xpath=self::*[not(@disabled)]').waitFor(); await tap(choice);
  await picker.locator(`.theme-preview[data-preview-theme="${theme}"][data-preview-status="ready"]`).waitFor({ timeout: 30000 });
  const motion = picker.getByRole('radiogroup', { name: 'Motion level', exact: true }).getByRole('radio', { name: motionLevel === 'cinematic' ? 'Cinematic' : 'Still', exact: true });
  if (!await motion.isChecked()) await tap(motion);
  const apply = picker.getByRole('button', { name: 'Apply theme', exact: true });
  await apply.locator('xpath=self::*[not(@disabled)]').waitFor(); await tap(apply);
  await waitForAppState(page, async expected => { const settings = (await window.wallTouch.getSnapshot()).settings; return settings.visualTheme === expected.theme && settings.motionLevel === expected.motionLevel; }, { theme, motionLevel }, { timeout: 30000, label: `${theme} ${motionLevel} appearance transaction` });
  await page.locator(`.portrait-shell[data-visual-theme="${theme}"][data-active-module="settings"]`).waitFor();
  await tap(page.locator('[data-portrait-dock]').getByRole('button', { name: 'Home', exact: true }));
  await page.locator(`.portrait-shell[data-visual-theme="${theme}"][data-active-module="today"]`).waitFor();
}
try {
  // Validate the real candidate before staging or launching anything.
  const sourceAsar = join(sourceDirectory, 'resources/app.asar');
  const bytes = await readFile(sourceAsar);
  const header = JSON.parse(bytes.subarray(16, 16 + bytes.readUInt32LE(12)).toString());
  const packageEntry = header.files['package.json'];
  const offset = 8 + bytes.readUInt32LE(4) + Number(packageEntry.offset);
  const sourcePackage = JSON.parse(bytes.subarray(offset, offset + packageEntry.size).toString());
  assert.equal(sourcePackage.version, expectedVersion, 'Refuse an old or mismatched candidate');
  result.originalAsarSha256 = await sha256(sourceAsar);
  profile = await mkdtemp(join(tmpdir(), 'wt-display-idle-'));
  staging = join(await mkdtemp(join(tmpdir(), 'wt-purpose-theme-stage-')), 'application');
  result.profile = profile; result.staging = staging;
  await cp(sourceDirectory, staging, { recursive: true, force: false, errorOnExist: true });
  const executablePath = join(staging, 'WallTouch Command Center.exe');
  assert.equal(await sha256(executablePath), await sha256(join(sourceDirectory, 'WallTouch Command Center.exe')));
  await rename(join(staging, 'resources/app.asar'), join(staging, 'resources/original-app.asar'));
  assert.equal(await sha256(join(staging, 'resources/original-app.asar')), result.originalAsarSha256);
  const wrapper = join(staging, 'resources/app'); await mkdir(wrapper);
  await writeFile(join(wrapper, 'package.json'), JSON.stringify({ ...sourcePackage, main: 'bootstrap.cjs' }));
  // Existing guard blocks OS display-off, startup registration and external
  // launches before loading the untouched ASAR. This test also refuses remote
  // fetches; the empty profile has no account credentials or media folders.
  const bootstrap = await readFile(join(root, 'scripts/check-display-idle-bootstrap.cjs'), 'utf8');
  const networkGuard = `
globalThis.__displayIdleProbe.blockedFetches = [];
globalThis.fetch = async input => {
  const value = typeof input === 'string' ? input : input?.url ?? String(input);
  let host = 'unknown'; try { host = new URL(value).hostname; } catch {}
  globalThis.__displayIdleProbe.blockedFetches.push(host);
  throw new Error('Remote fetches disabled in isolated purpose-theme check');
};
app.once('ready', () => require('electron').session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
  const protocol = new URL(details.url).protocol;
  callback({ cancel: protocol === 'http:' || protocol === 'https:' });
}));
`;
  assert(bootstrap.includes('const archive ='));
  await writeFile(join(wrapper, 'bootstrap.cjs'), bootstrap.replace('const archive =', networkGuard + '\nconst archive ='));
  await writeFile(join(profile, 'settings.json'), JSON.stringify({ version: 4, visualTheme: 'living-canopy', colorScheme: 'day', motionLevel: 'still', soundFeedback: 'off', touchEffects: 'off', startAtLogin: false, newsFeedUrl: 'https://example.invalid/isolated-purpose-feed', photoFolder: null, pokemonUrl: 'http://localhost:3000/', calendarProvider: 'outlook', taskProvider: 'microsoft', photoProvider: 'local', displayOffMinutes: 0, ambientPhotoSeconds: 45, googleOAuthClientId: null }));
  const env = { ...process.env, WALLTOUCH_DISPLAY_IDLE_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL;
  application = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`], env, timeout: 60000 });
  result.identity = await application.evaluate(({ app }) => ({ profile: app.getPath('userData'), packaged: app.isPackaged, version: app.getVersion(), guarded: globalThis.__displayIdleProbe?.startupGuard }));
  assert.equal(resolve(result.identity.profile).toLowerCase(), resolve(profile).toLowerCase());
  assert(result.identity.packaged && result.identity.guarded); assert.equal(result.identity.version, expectedVersion);
  const deadline = Date.now() + 60000;
  while (!page && Date.now() < deadline) {
    page = application.windows().find(candidate => candidate.url().startsWith('file:') && new URL(candidate.url()).pathname.endsWith('/dist-release/renderer/shell.html'));
    if (!page) await new Promise(done => setTimeout(done, 100));
  }
  assert(page, 'Packaged release shell must load'); page.setDefaultTimeout(20000);
  page.on('pageerror', error => result.rendererErrors.push(error.message));
  const windowHandle = await application.browserWindow(page);
  await windowHandle.evaluate(window => { window.setOpacity(1); window.setFocusable(true); window.setIgnoreMouseEvents(false); window.webContents.setBackgroundThrottling(false); window.setFullScreen(true); window.show(); window.focus(); });
  await page.waitForFunction(() => document.visibilityState === 'visible' && document.hasFocus() && typeof window.wallTouch?.getSnapshot === 'function');
  await application.evaluate(() => { const helper = process._getActiveHandles().find(handle => /WallTouch\.DisplayWatch\.exe$/i.test(handle.spawnfile ?? '')); if (!helper?.stdin?.write.__displayIdleSafe) throw Error('Display OFF interception missing'); });
  await waitForAppState(page, async () => { const s = (await window.wallTouch.getSnapshot()).settings; return s.displayOffMinutes === 0 && s.startAtLogin === false && s.googleOAuthClientId === null && s.photoFolder === null; }, undefined, { label: 'isolated safe profile' });
  touch = await page.context().newCDPSession(page); await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const initialLayout = await page.evaluate(() => window.wallTouch.getHomeWidgets());
  for (const theme of themes) {
    await applyTheme(theme);
    const scene = page.locator(`[data-purpose-theme="${theme}"]`);
    await scene.locator(`[data-purpose-clock="${theme}"] [role="timer"]`).waitFor();
    await scene.locator('img.purpose-scene').evaluate(async image => { await image.decode(); if (!image.naturalWidth || !image.naturalHeight) throw Error('Scene decode failed'); });
    if (theme === 'playhouse') await page.waitForFunction(() => { const pen = document.querySelector('[aria-label="Draw with pen"]'); return pen && !pen.disabled && document.querySelector('[data-studio-board] canvas.interactive'); });
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(image => image.decode())); });
    const proof = await scene.evaluate(node => {
      const rect = el => el.getBoundingClientRect().toJSON();
      return { theme: node.dataset.purposeTheme, ambientMotion: node.dataset.ambientMotion, shell: rect(node.closest('.portrait-shell')), composition: rect(node), scene: rect(node.querySelector('img.purpose-scene')), dock: rect(document.querySelector('[data-portrait-dock]')), clock: node.querySelector('[role="timer"]').getAttribute('aria-label'), images: [...node.querySelectorAll('img')].map(image => ({ src: image.currentSrc, width: image.naturalWidth, height: image.naturalHeight })), activeVideos: [...document.querySelectorAll('video')].filter(video => !video.paused && !video.ended).length };
    });
    const screenshot = `still-${theme}.png`; await page.screenshot({ path: join(output, screenshot) });
    result.scenes.push({ ...proof, screenshot });
    assert.equal(proof.ambientMotion, 'static'); assert.equal(proof.activeVideos, 0);
    assert(proof.scene.width >= proof.shell.width * .95 && proof.composition.width >= proof.shell.width * .95);
    const dockCenter = proof.dock.top + proof.dock.height / 2;
    assert(dockCenter >= proof.composition.top + proof.composition.height * .88 - 1 && dockCenter <= proof.composition.bottom + 1);
    assert(proof.images.every(image => image.width > 0 && image.height > 0));
    result.cases.push(`${theme}: decoded packaged scene and clock, still mode, full portrait width and dock alignment`);
    await applyTheme(theme, 'cinematic');
    const video = page.locator(`[data-purpose-theme="${theme}"] [data-cinematic-background="${theme}"][data-cinematic-state="playing"] video`); await video.waitFor();
    const beforeScreenshot = `cinematic-${theme}-start.png`, afterScreenshot = `cinematic-${theme}-end.png`;
    await page.screenshot({ path: join(output, beforeScreenshot) });
    const cadence = await video.evaluate(async video => {
      const start = video.currentTime, frames = video.getVideoPlaybackQuality().totalVideoFrames, observedAt = performance.now();
      let previous = start, advancedSeconds = 0;
      await new Promise((resolve, reject) => {
        const next = () => {
          const current = video.currentTime, delta = current - previous;
          advancedSeconds += delta >= 0 ? delta : video.loop && Number.isFinite(video.duration) ? video.duration + delta : 0;
          previous = current;
          if (advancedSeconds >= 4.2 && performance.now() - observedAt >= 4200 && video.getVideoPlaybackQuality().totalVideoFrames > frames + 4) return resolve();
          if (performance.now() - observedAt > 12000) return reject(Error('Cinematic frames did not advance'));
          requestAnimationFrame(next);
        }; requestAnimationFrame(next);
      });
      let opacity = 1, visible = true;
      for (let node = video; node; node = node.parentElement) { const css = getComputedStyle(node); opacity *= Number(css.opacity); visible &&= css.display !== 'none' && css.visibility !== 'hidden'; }
      return { start, end: video.currentTime, advancedSeconds, observedMs: performance.now() - observedAt, frames: video.getVideoPlaybackQuality().totalVideoFrames - frames, width: video.videoWidth, height: video.videoHeight, muted: video.muted, loop: video.loop, opacity, visible };
    });
    assert(cadence.width > 0 && cadence.height > 0 && cadence.frames > 4 && cadence.muted && cadence.loop && cadence.visible && cadence.opacity > .9);
    await page.screenshot({ path: join(output, afterScreenshot) });
    result.cinematicPlayback.push({ theme, ...cadence, beforeScreenshot, afterScreenshot });
    result.cases.push(`${theme}: visible muted looping packaged video advances for at least4.2seconds`);
  }
  await applyTheme('living-canopy', 'still');
  assert.deepEqual(await page.evaluate(() => window.wallTouch.getHomeWidgets()), initialLayout, 'Checking themes must not mutate widget layout');
  result.originalAppearanceRestored = true;
  result.guards = await application.evaluate(() => globalThis.__displayIdleProbe);
  assert(result.guards.startupGuard); assert.deepEqual(result.guards.commands, []); assert.deepEqual(result.rendererErrors, []);
  assert.equal(await sha256(join(staging, 'resources/original-app.asar')), result.originalAsarSha256);
  result.purposeThemesVerdict = 'PASS'; result.verdict = 'PASS';
} catch (error) {
  result.error = String(error.stack ?? error); process.exitCode = 1;
  if (page && !page.isClosed()) { await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {}); await writeFile(join(output, 'failure.html'), await page.content().catch(() => '')); }
} finally {
  if (application) await application.close();
  await writeFile(join(output, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}
