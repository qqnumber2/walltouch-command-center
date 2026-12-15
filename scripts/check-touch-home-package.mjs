import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { _electron as electron } from 'playwright-core';
import { waitForAppState } from './wait-for-app-state.mjs';

// Byte-identical release code, isolated profile, existing native side-effect
// guard. Touch input is dispatched through Chromium, not synthetic DOM events.
const root = resolve(import.meta.dirname, '..');
const verifyClockRestore = process.argv.includes('--clock-zone');
const verifyMotionFeedback = process.argv.includes('--motion-feedback');
const verifyConcepts = process.argv.includes('--concepts') || verifyMotionFeedback;
const currentTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const savedTimeZone = currentTimeZone === 'America/Los_Angeles' ? 'America/New_York' : 'America/Los_Angeles';
const output = resolve(root, process.env.WALLTOUCH_TOUCH_CHECK_OUTPUT ?? 'artifacts/mobile-ui-20260915/candidate');
const sourceExecutable = join(root, 'release/win-unpacked/WallTouch Command Center.exe');
const expectedVersion = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version;
const sha256 = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const result = { verdict: 'FAIL', rendererErrors: [], cases: [] };
let application, page, executablePath, profile, touch;
await mkdir(output, { recursive: true });
async function launch() {
  const env = { ...process.env, WALLTOUCH_DISPLAY_IDLE_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL;
  application = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`], env, timeout: 60000 });
  const identity = await application.evaluate(({ app }) => ({ profile: app.getPath('userData'), packaged: app.isPackaged, version: app.getVersion(), guarded: globalThis.__displayIdleProbe?.startupGuard }));
  assert.equal(resolve(identity.profile).toLowerCase(), resolve(profile).toLowerCase());
  assert(identity.packaged && identity.guarded); assert.equal(identity.version, expectedVersion);
  result.version = identity.version;
  page = undefined;
  const deadline = Date.now() + 60000;
  while (!page && Date.now() < deadline) {
    page = application.windows().find(candidate => candidate.url().startsWith('file:') && new URL(candidate.url()).pathname.endsWith('/dist-release/renderer/shell.html'));
    if (!page) await new Promise(done => setTimeout(done, 100));
  }
  assert(page, 'Release shell must load');
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => result.rendererErrors.push(error.message));
  const windowHandle = await application.browserWindow(page);
  await windowHandle.evaluate(window => { window.setOpacity(1); window.setFocusable(true); window.setIgnoreMouseEvents(false); window.webContents.setBackgroundThrottling(false); window.setFullScreen(true); window.show(); window.focus(); });
  await page.waitForFunction(() => document.visibilityState === 'visible' && document.hasFocus() && typeof window.wallTouch?.getSnapshot === 'function');
  await page.evaluate(() => {
    window.touchPackageTrace = [];
    const record = value => { window.touchPackageTrace.push(value); if (window.touchPackageTrace.length > 70) window.touchPackageTrace.shift(); };
    for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click', 'change']) window.addEventListener(type, event => record({ type, target: event.target?.tagName, label: event.target?.getAttribute?.('aria-label') ?? event.target?.textContent?.slice(0, 70), pointer: event.pointerId, kind: event.pointerType, x: event.clientX, y: event.clientY, trusted: event.isTrusted, prevented: event.defaultPrevented }), true);
    const prevent = Event.prototype.preventDefault;
    Event.prototype.preventDefault = function () { record({ prevented: this.type, target: this.target?.tagName, stack: new Error().stack?.slice(0, 1600) }); return prevent.call(this); };
  });
  await waitForAppState(page, async () => { const settings = (await window.wallTouch.getSnapshot()).settings; return settings.displayOffMinutes === 0 && settings.startAtLogin === false && settings.googleOAuthClientId === null; }, undefined, { label: 'isolated safe startup settings' });
  await application.evaluate(() => { const helper = process._getActiveHandles().find(handle => /WallTouch\.DisplayWatch\.exe$/i.test(handle.spawnfile ?? '')); if (!helper?.stdin?.write.__displayIdleSafe) throw Error('Display OFF interception not armed'); });
  touch = await page.context().newCDPSession(page);
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await page.locator('[data-portrait-dock]').waitFor();
}
async function point(type, x, y) {
  await touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => done())));
}
async function gesture(x, y, dx, dy) {
  await point('touchStart', x, y);
  for (let n = 1; n <= 8; n++) await point('touchMove', x + dx * n / 8, y + dy * n / 8);
  await point('touchEnd', x + dx, y + dy);
}
async function tap(locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox(); assert(box);
  await point('touchStart', box.x + box.width / 2, box.y + box.height / 2);
  await point('touchEnd', box.x + box.width / 2, box.y + box.height / 2);
}
async function applyPackagedTheme(theme, motionLevel = 'still') {
  // Appearance commits require the renderer's decoded preview transaction;
  // persisting settings directly does not apply a new rendered theme.
  const entries = {
    'living-canopy': { label: 'Living Canopy', collection: 'illustrated' },
    solstice: { label: 'Solstice', collection: 'illustrated' },
    orbital: { label: 'Orbital', collection: 'illustrated' },
    studio: { label: 'Studio', collection: 'illustrated' }
  };
  const entry = entries[theme]; assert(entry, `Unsupported packaged theme check: ${theme}`);
  if (await page.locator('.portrait-shell').getAttribute('data-active-module') !== 'settings') {
    await tap(page.getByRole('button', { name: 'Open quick settings', exact: true }));
    const quick = page.getByRole('dialog', { name: 'Quick settings', exact: true });
    await quick.waitFor();
    await tap(quick.getByRole('button', { name: 'All settings', exact: true }));
    await quick.waitFor({ state: 'hidden' });
  }
  await page.locator('.portrait-shell[data-active-module="settings"]').waitFor();
  await tap(page.getByRole('navigation', { name: 'Settings sections', exact: true }).getByRole('button', { name: 'Themes', exact: true }));
  const picker = page.getByRole('region', { name: 'Theme selection', exact: true });
  await picker.waitFor();
  const collection = picker.locator(`[aria-controls="theme-collection-${entry.collection}"]`);
  if (await collection.getAttribute('aria-expanded') !== 'true') await tap(collection);
  const choice = picker.locator(`#theme-collection-${entry.collection}`).getByRole('button', { name: entry.label, exact: true });
  await choice.locator('xpath=self::*[not(@disabled)]').waitFor();
  await tap(choice);
  await picker.locator(`.theme-preview[data-preview-theme="${theme}"][data-preview-status="ready"]`).waitFor({ timeout: 30000 });
  const motion = picker.getByRole('radiogroup', { name: 'Motion level', exact: true }).getByRole('radio', { name: motionLevel === 'cinematic' ? 'Cinematic' : 'Still', exact: true });
  if (!await motion.isChecked()) await tap(motion);
  const apply = picker.getByRole('button', { name: 'Apply theme', exact: true });
  await apply.locator('xpath=self::*[not(@disabled)]').waitFor();
  await tap(apply);
  await waitForAppState(page, async expected => { const settings = (await window.wallTouch.getSnapshot()).settings; return settings.visualTheme === expected.theme && settings.motionLevel === expected.motionLevel; }, { theme, motionLevel }, { timeout: 30000, label: `${theme} appearance transaction persisted` });
  await page.locator(`.portrait-shell[data-visual-theme="${theme}"][data-active-module="settings"]`).waitFor({ timeout: 30000 });
  await tap(page.locator('[data-portrait-dock]').getByRole('button', { name: 'Home', exact: true }));
  await page.locator(`.portrait-shell[data-visual-theme="${theme}"][data-active-module="today"]`).waitFor();
}
try {
  profile = await mkdtemp(join(tmpdir(), 'wt-display-idle-'));
  const staging = join(await mkdtemp(join(tmpdir(), 'wt-touch-home-stage-')), 'application');
  result.profile = profile; result.staging = staging;
  await cp(dirname(sourceExecutable), staging, { recursive: true, errorOnExist: true, force: false });
  executablePath = join(staging, 'WallTouch Command Center.exe');
  const archive = join(staging, 'resources/original-app.asar');
  await rename(join(staging, 'resources/app.asar'), archive);
  assert.equal(await sha256(executablePath), await sha256(sourceExecutable));
  result.originalAsarSha256 = await sha256(archive);
  assert.equal(result.originalAsarSha256, await sha256(join(dirname(sourceExecutable), 'resources/app.asar')));
  const bytes = await readFile(archive);
  const header = JSON.parse(bytes.subarray(16, 16 + bytes.readUInt32LE(12)).toString());
  const entry = header.files['package.json'];
  const offset = 8 + bytes.readUInt32LE(4) + Number(entry.offset);
  const sourcePackage = JSON.parse(bytes.subarray(offset, offset + entry.size).toString());
  assert.equal(sourcePackage.version, expectedVersion);
  const wrapper = join(staging, 'resources/app'); await mkdir(wrapper);
  await writeFile(join(wrapper, 'package.json'), JSON.stringify({ ...sourcePackage, main: 'bootstrap.cjs' }));
  await cp(join(root, 'scripts/check-display-idle-bootstrap.cjs'), join(wrapper, 'bootstrap.cjs'));
  await writeFile(join(profile, 'settings.json'), JSON.stringify({ version: 4, visualTheme: 'living-canopy', colorScheme: 'day', soundFeedback: 'off', motionLevel: 'still', startAtLogin: false, newsFeedUrl: 'https://feeds.bbci.co.uk/news/rss.xml', photoFolder: null, pokemonUrl: 'http://localhost:3000/', calendarProvider: 'outlook', taskProvider: 'microsoft', photoProvider: 'local', displayOffMinutes: 0, ambientPhotoSeconds: 45, googleOAuthClientId: null }));
  if (verifyClockRestore) {
    await mkdir(join(profile, 'cache'), { recursive: true });
    await writeFile(join(profile, 'cache/today-v1.json'), JSON.stringify({
      generatedAt: '2026-09-15T14:36:00Z', locale: 'en-US', timeZone: savedTimeZone,
      weather: null, calendar: [], tasks: [], reminders: [], headlines: [], portfolio: null, photo: null, recipe: null,
      household: { summary: 'No household activity', peopleHome: 0, lightsOn: 0 }
    }));
  }
  await launch();
  if (verifyClockRestore) {
    const zone = await page.evaluate(async () => (await window.wallTouch.getSnapshot()).today.timeZone);
    assert.equal(zone, currentTimeZone, 'Restoring an old cache must use the current Windows zone');
    result.clockZoneRestored = { saved: savedTimeZone, current: zone };
    result.cases.push('Historical cached time zone replaced with current Windows time zone');
  }
  await page.getByRole('button', { name: 'Edit Home', exact: true }).waitFor();
  for (const mode of ['week', 'agenda', 'month']) {
    await tap(page.locator(`[data-calendar-mode-option="${mode}"]`));
    await waitForAppState(page, async expected => (await window.wallTouch.getHomeWidgets()).calendarMode === expected, mode, { label: 'persist calendar mode' });
    assert.equal(await page.locator('.portrait-shell').getAttribute('data-active-module'), 'today');
    assert.equal(await page.locator(`[data-calendar-mode-option="${mode}"]`).getAttribute('aria-pressed'), 'true');
    if (mode === 'agenda') continue;
    await page.locator(`[data-calendar-mode="${mode}"] [role="grid"][aria-busy="false"]`).waitFor();
    const count = await page.getByRole('gridcell').count();
    assert(mode === 'week' ? count === 7 : count >= 28 && count <= 42);
    await page.screenshot({ path: join(output, `${mode}.png`) });
  }
  assert.equal((await page.evaluate(() => window.wallTouch.getHomeWidgets())).customized, false);
  result.cases.push('Packaged week/month views persist without replacing authored layout');
  const edge = await page.getByRole('button', { name: 'Open quick settings', exact: true }).boundingBox(); assert(edge && edge.y >= 32);
  await gesture(edge.x + edge.width / 2, edge.y + edge.height / 2, 0, 150);
  const quick = page.getByRole('dialog', { name: 'Quick settings', exact: true });
  await quick.waitFor();
  await tap(quick.getByRole('radio', { name: 'Subtle', exact: true }));
  await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).settings.soundFeedback === 'subtle', undefined, { label: 'saved quick sound' });
  await page.screenshot({ path: join(output, 'quick-settings.png') });
  await tap(quick.getByRole('button', { name: 'Close quick settings', exact: true }));
  await quick.waitFor({ state: 'hidden' });
  result.cases.push('Packaged real touch pull-down and sound setting');
  for (const [name, id] of [['All settings', 'settings'], ['Connections', 'settings'], ['Photos', 'photos'], ['Media', 'media'], ['Lights', 'home-control']]) {
    await tap(page.getByRole('button', { name: 'Open quick settings', exact: true }));
    await quick.waitFor();
    await tap(quick.getByRole('button', { name, exact: true }));
    await page.locator(`[data-active-module="${id}"]`).waitFor();
    await quick.waitFor({ state: 'hidden' });
    // Photo-frame mode intentionally hides shell chrome. Reset only this test's
    // local route through the public bridge before checking the next destination.
    await page.evaluate(() => window.wallTouch.navigate('today'));
    await page.locator('[data-active-module="today"]').waitFor();
  }
  result.cases.push('Packaged quick open/close and all five destinations respond to real touch');
  // Check the actual sliding page before committing the touch contact.
  const start = await page.locator('.route-swipe-region').evaluate(region => {
    const r = region.getBoundingClientRect();
    for (let y = Math.max(120, r.top + 120); y < Math.min(innerHeight - 160, r.bottom); y += 30) {
      for (const x of [r.right - 16, r.left + r.width * .8]) {
        const hit = document.elementFromPoint(x, y);
        if (hit && region.contains(hit) && !hit.closest('button,a,input,select,textarea,label,[role="button"],[data-wt-contact-owner]')) return { x, y, width: r.width };
      }
    }
    throw Error('No unclaimed page swipe starting point');
  });
  await point('touchStart', start.x, start.y);
  for (let step = 1; step <= 6; step++) await point('touchMove', start.x - start.width * .06 * step, start.y);
  const neighbor = await page.locator('[data-route-page="media"]').boundingBox();
  assert(neighbor && neighbor.x > 0 && neighbor.x < start.width - 60, 'Neighbor page appears during native touch drag');
  assert.equal(await page.locator('.portrait-shell').getAttribute('data-active-module'), 'today');
  await page.screenshot({ path: join(output, 'mid-swipe.png') });
  await point('touchEnd', start.x - start.width * .36, start.y);
  await page.locator('[data-active-module="media"]').waitFor();
  await page.locator('[data-route-pager-phase="idle"]').waitFor();
  await page.evaluate(() => window.wallTouch.navigate('today'));
  await page.locator('[data-active-module="today"]').waitFor();
  result.cases.push('Packaged real touch reveals neighboring page and snaps into place');
  if (verifyConcepts) {
    // Exercise authored compositions before the existing customization/restart
    // check. Only this isolated profile's appearance settings are changed; no
    // task, calendar, Hue, Spotify, account or Board mutations are invoked.
    const originalConceptState = await page.evaluate(async () => ({ settings: (await window.wallTouch.getSnapshot()).settings, homeWidgets: await window.wallTouch.getHomeWidgets() }));
    assert.equal(originalConceptState.settings.motionLevel, 'still');
    assert.equal(originalConceptState.homeWidgets.customized, false, 'Concept checks require the authored Home layout');
    result.conceptThemes = [];
    result.conceptThemesVerdict = 'FAIL';
    try {
      for (const theme of ['solstice', 'orbital', 'studio']) {
        await applyPackagedTheme(theme);
        await waitForAppState(page, async theme => { const current = await window.wallTouch.getSnapshot(); return current.settings.visualTheme === theme && current.settings.motionLevel === 'still' && current.activeRoute === 'today'; }, theme, { label: `${theme} packaged appearance settings` });
        const composition = page.locator(`[data-concept-theme="${theme}"]`);
        await composition.waitFor();
        await page.locator(`.portrait-shell[data-visual-theme="${theme}"][data-active-module="today"]`).waitFor();
        await composition.locator(`[data-concept-clock="${theme}"] [role="timer"]`).waitFor();
        const scene = composition.locator('img.concept-scene');
        await scene.waitFor();
        await scene.evaluate(async image => { await image.decode(); if (!image.complete || image.naturalWidth <= 0 || image.naturalHeight <= 0) throw Error('Packaged concept scene did not decode'); });
        if (theme === 'studio') {
          await composition.locator('[data-studio-board] canvas.interactive').waitFor();
          await page.waitForFunction(() => { const pen = document.querySelector('[data-studio-board] [aria-label="Draw with pen"]'); return Boolean(pen && !pen.disabled); });
        }
        await page.evaluate(async () => { await document.fonts.ready; await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); });
        await page.waitForFunction(theme => {
          const composition = document.querySelector(`[data-concept-theme="${theme}"]`);
          if (composition?.getAttribute('data-ambient-motion') !== 'static') return false;
          const scenery = [...document.querySelectorAll('.concept-scene, [data-theme-layer="base-plate"], [data-theme-layer="midground"], [data-theme-layer="foreground-ornament"]')];
          return scenery.every(node => node.getAnimations({ subtree: true }).every(animation => animation.playState !== 'running' && !animation.pending))
            && scenery.every(node => [...node.querySelectorAll('video')].every(video => video.paused || video.ended));
        }, theme);
        const proof = await composition.evaluate(node => {
          const shell = node.closest('.portrait-shell');
          const scene = node.querySelector('img.concept-scene');
          const bounds = element => element ? element.getBoundingClientRect().toJSON() : null;
          const geometry = {
            viewport: { width: innerWidth, height: innerHeight },
            shell: bounds(shell), composition: bounds(node), scene: bounds(scene),
            dock: bounds(shell?.querySelector('[data-portrait-dock]')),
            portraitDesktop: innerWidth >= 620 && innerHeight > innerWidth
          };
          geometry.compositionWidthRatio = geometry.composition.width / geometry.shell?.width;
          geometry.sceneWidthRatio = geometry.scene?.width / geometry.shell?.width;
          geometry.dockCenterInComposition = (geometry.dock?.y + geometry.dock?.height / 2 - geometry.composition.y) / geometry.composition.height;
          return { theme: node.getAttribute('data-concept-theme'), clock: node.querySelector('[role="timer"]')?.getAttribute('aria-label'), sceneWidth: scene?.naturalWidth, ambientMotion: node.getAttribute('data-ambient-motion'), nativeCanvas: Boolean(node.querySelector('[data-studio-board] canvas.interactive')), geometry };
        });
        // Record before asserting so a capped/short scene retains its measured
        // bounds and concept screenshot even after the finally block restores Home.
        const conceptResult = { ...proof, verdict: 'FAIL' };
        result.conceptThemes.push(conceptResult);
        await page.screenshot({ path: join(output, `concept-${theme}.png`) });
        assert(proof.clock?.startsWith('Current time, '));
        assert.equal(proof.ambientMotion, 'static');
        if (proof.geometry.portraitDesktop) {
          assert(proof.geometry.compositionWidthRatio > .95, `${theme}: composition must fill more than 95% of portrait shell width: ${JSON.stringify(proof.geometry)}`);
          assert(proof.geometry.sceneWidthRatio > .95, `${theme}: scene must fill more than 95% of portrait shell width: ${JSON.stringify(proof.geometry)}`);
          assert(proof.geometry.dock?.height > 0 && proof.geometry.dockCenterInComposition >= .88 && proof.geometry.dockCenterInComposition <= 1, `${theme}: dock center must sit inside the final 12% of the composition, not below a blank gap: ${JSON.stringify(proof.geometry)}`);
        }
        conceptResult.verdict = 'PASS';
      }
      if (verifyMotionFeedback) {
        result.motionFeedbackVerdict = 'FAIL';
        result.cinematicPlayback = [];
        const measureTrail = (canvas, origin) => {
          const bytes = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          const bounds = canvas.getBoundingClientRect();
          const scaleX = canvas.width / bounds.width, scaleY = canvas.height / bounds.height;
          let visiblePixels = 0, distantPixels = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
          for (let at = 3; at < bytes.length; at += 4) if (bytes[at] > 0) {
            const pixel = (at - 3) / 4;
            const x = bounds.left + (pixel % canvas.width + .5) / scaleX;
            const y = bounds.top + (Math.floor(pixel / canvas.width) + .5) / scaleY;
            visiblePixels++;
            // The initial pulse never reaches 40 CSS pixels from touch-down.
            if (Math.hypot(x - origin.x, y - origin.y) > 40) distantPixels++;
            minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
          }
          return { visiblePixels, distantPixels, span: { width: visiblePixels ? maxX - minX + 1 / scaleX : 0, height: visiblePixels ? maxY - minY + 1 / scaleY : 0 } };
        };
        for (const theme of ['solstice', 'orbital', 'studio']) {
          await applyPackagedTheme(theme, 'cinematic');
          const video = page.locator(`[data-concept-theme="${theme}"] [data-cinematic-background="${theme}"][data-cinematic-state="playing"] video`);
          await video.waitFor();
          const startScreenshot = `cinematic-${theme}-start.png`, endScreenshot = `cinematic-${theme}.png`;
          await page.screenshot({ path: join(output, startScreenshot) });
          const cadence = await video.evaluate(async video => {
            const start = video.currentTime;
            const frames = video.getVideoPlaybackQuality().totalVideoFrames;
            const observedAt = performance.now();
            let previous = start, advancedSeconds = 0;
            await new Promise((resolve, reject) => {
              const deadline = observedAt + 12000;
              function next() {
                const current = video.currentTime;
                const delta = current - previous;
                advancedSeconds += delta >= 0 ? delta : video.loop && Number.isFinite(video.duration) && video.duration > 0 ? video.duration + delta : 0;
                previous = current;
                if (advancedSeconds >= 4.2 && performance.now() - observedAt >= 4200 && video.getVideoPlaybackQuality().totalVideoFrames > frames + 4) return resolve();
                if (performance.now() > deadline) return reject(Error('Packaged cinematic frames did not advance'));
                requestAnimationFrame(next);
              }
              requestAnimationFrame(next);
            });
            return { start, end: video.currentTime, advancedSeconds, observedMs: performance.now() - observedAt, frames: video.getVideoPlaybackQuality().totalVideoFrames - frames, width: video.videoWidth, height: video.videoHeight, muted: video.muted, loop: video.loop, opacity: getComputedStyle(video).opacity };
          });
          assert(cadence.width > 0 && cadence.height > 0 && cadence.advancedSeconds >= 4.2 && cadence.observedMs >= 4200 && cadence.frames > 4 && cadence.muted && cadence.loop && Number(cadence.opacity) > .9, `${theme}: cinematic video must decode and advance for at least 4.2 seconds; compositor visibility is checked separately`);
          result.cinematicPlayback.push({ theme, ...cadence, startScreenshot, endScreenshot });
          await page.screenshot({ path: join(output, endScreenshot) });
        }
        await tap(page.getByRole('button', { name: 'Open quick settings', exact: true }));
        const quick = page.getByRole('dialog', { name: 'Quick settings', exact: true });
        await quick.waitFor();
        await tap(quick.getByRole('button', { name: 'All settings', exact: true }));
        await quick.waitFor({ state: 'hidden' });
        await tap(page.getByRole('navigation', { name: 'Settings sections', exact: true }).getByRole('button', { name: 'Touch effects', exact: true }));
        const effects = page.getByRole('radiogroup', { name: 'Touch effects', exact: true });
        await effects.waitFor();
        await tap(effects.getByRole('radio', { name: 'Lightning', exact: true }));
        await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).settings.touchEffects === 'lightning', undefined, { label: 'saved Lightning preference' });
        const pad = page.getByRole('region', { name: 'Touch effects preview', exact: true });
        await pad.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
        await page.waitForFunction(() => {
          const pad = document.querySelector('[data-touch-effects-preview]');
          if (!pad) return false;
          const bounds = pad.getBoundingClientRect();
          return [.25, .53].every(fraction => pad.contains(document.elementFromPoint(bounds.x + bounds.width * fraction, bounds.y + bounds.height * .55)));
        });
        const trail = pad.locator('[data-touch-effects-mode="lightning"][data-touch-effects-paused="false"] canvas');
        await trail.waitFor();
        const box = await pad.boundingBox(); assert(box);
        const touchStart = { x: box.x + box.width * .25, y: box.y + box.height * .55 };
        await point('touchStart', touchStart.x, touchStart.y);
        for (let step = 1; step <= 8; step++) await point('touchMove', box.x + box.width * (.25 + step * .035), box.y + box.height * (.55 + .12 * Math.sin(step)));
        const trailProof = await trail.evaluate(measureTrail, touchStart);
        result.lightning = { ...trailProof, expired: false };
        assert(trailProof.distantPixels > 30, 'Packaged Lightning must draw trail pixels beyond 40px from touch-down, not only a tap ring');
        await page.screenshot({ path: join(output, 'lightning-preview.png') });
        await point('touchEnd', 0, 0);
        await page.waitForFunction(() => { const canvas = document.querySelector('[data-touch-effects-layer="preview"] canvas'); const bytes = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data; for (let at = 3; at < bytes.length; at += 4) if (bytes[at]) return false; return true; });
        result.lightning = { ...trailProof, expired: true };
        await applyPackagedTheme('orbital', 'cinematic');
        await page.locator('[data-route-pager-phase="idle"]').waitFor();
        await page.locator('[data-concept-theme="orbital"] [data-cinematic-state="playing"] video').waitFor();
        const homeTrail = page.locator('[data-touch-effects-layer="home"][data-touch-effects-mode="lightning"][data-touch-effects-paused="false"] canvas');
        await homeTrail.waitFor();
        // Same unclaimed upper-scene contact as the real-App source checker.
        const homeStart = await page.evaluate(() => ({ x: innerWidth * .87, y: innerHeight * .18, width: innerWidth, height: innerHeight }));
        result.homeLightning = { theme: 'orbital', motionLevel: 'cinematic', expired: false, pagerUnaffected: false, verdict: 'FAIL' };
        await point('touchStart', homeStart.x, homeStart.y);
        for (let step = 1; step <= 6; step++) await point('touchMove', homeStart.x - step * homeStart.width * .022, homeStart.y + step * homeStart.height * .002);
        const homeTrailProof = await homeTrail.evaluate(measureTrail, homeStart);
        Object.assign(result.homeLightning, homeTrailProof);
        assert(homeTrailProof.distantPixels > 30, 'Orbital Cinematic Home must paint a Lightning trail beyond 40px from touch-down, not only a tap ring');
        const homeNeighbor = await page.locator('[data-route-page="media"]').boundingBox();
        assert(homeNeighbor && homeNeighbor.x > 0 && homeNeighbor.x < homeStart.width - 60, 'Home Lightning must not prevent the neighboring page from following a native touch drag');
        assert.equal(await page.locator('.portrait-shell').getAttribute('data-active-module'), 'today');
        assert.equal(await page.locator('[data-route-pager-phase]').getAttribute('data-route-pager-phase'), 'dragging');
        result.homeLightning.neighborDuringDrag = homeNeighbor;
        await page.screenshot({ path: join(output, 'lightning-orbital-home.png') });
        for (let step = 7; step <= 16; step++) await point('touchMove', homeStart.x - step * homeStart.width * .022, homeStart.y + 6 * homeStart.height * .002);
        await point('touchEnd', 0, 0);
        await page.locator('.portrait-shell[data-active-module="media"]').waitFor();
        await page.locator('[data-route-pager-phase="idle"]').waitFor();
        await page.waitForFunction(() => { const canvas = document.querySelector('[data-touch-effects-layer="home"] canvas'); if (!canvas) return false; const bytes = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data; for (let at = 3; at < bytes.length; at += 4) if (bytes[at]) return false; return true; }, undefined, { timeout: 5000 });
        Object.assign(result.homeLightning, { expired: true, pagerUnaffected: true, committedRoute: 'media', verdict: 'PASS' });
        await tap(page.locator('[data-portrait-dock]').getByRole('button', { name: 'Home', exact: true }));
        await page.locator('.portrait-shell[data-active-module="today"]').waitFor();
        result.motionFeedbackVerdict = 'PASS';
        result.cases.push('Packaged concept cinematic videos decode and advance for at least 4.2 seconds with start/end captures; Settings and Orbital Cinematic Home Lightning draw real trails beyond 40px, expire, and preserve native pager drag/commit');
      }
    } finally {
      await applyPackagedTheme(originalConceptState.settings.visualTheme);
      await waitForAppState(page, async expected => { const settings = (await window.wallTouch.getSnapshot()).settings; return settings.visualTheme === expected.visualTheme && settings.motionLevel === expected.motionLevel; }, originalConceptState.settings, { label: 'restore pre-concept appearance settings' });
      await page.locator(`.portrait-shell[data-visual-theme="${originalConceptState.settings.visualTheme}"][data-active-module="today"]`).waitFor();
      assert.deepEqual(await page.evaluate(() => window.wallTouch.getHomeWidgets()), originalConceptState.homeWidgets, 'Concept appearance checks must not alter the saved Home widget state');
    }
    result.conceptThemesVerdict = 'PASS';
    result.cases.push('Packaged Solstice, Orbital and Studio render decoded scenes, visible clocks and real Studio canvas in still mode, filling portrait desktop width with dock inside composition; original theme and Home widgets preserved');
  }
  // Select via explicit edit entry, then manipulate its actual pointer handle.
  await tap(page.getByRole('button', { name: 'Edit Home', exact: true }));
  await page.getByRole('region', { name: 'Edit Home widgets', exact: true }).waitFor();
  await page.locator('.home-widget-picker select').selectOption('calendar');
  await tap(page.getByRole('button', { name: 'Three columns', exact: true }));
  const card = page.locator('[data-home-widget="calendar"][data-widget-width="3"]');
  await card.waitFor();
  await page.getByRole('button', { name: 'Resize bottom Calendar widget', exact: true }).scrollIntoViewIfNeeded();
  const beforeHeight = Number(await card.getAttribute('data-widget-height'));
  const handleBox = await page.getByRole('button', { name: 'Resize bottom Calendar widget', exact: true }).boundingBox(); assert(handleBox);
  await gesture(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2, 0, 180);
  assert(Number(await card.getAttribute('data-widget-height')) > beforeHeight);
  await tap(page.getByRole('button', { name: 'Save layout', exact: true }));
  await page.getByText('Layout saved', { exact: true }).waitFor();
  const saved = await page.evaluate(() => window.wallTouch.getHomeWidgets());
  assert(saved.customized && saved.calendarMode === 'month');
  result.savedCalendar = saved.widgets.find(widget => widget.id === 'calendar');
  await application.close(); application = undefined;
  await launch();
  await waitForAppState(page, async expected => JSON.stringify(await window.wallTouch.getHomeWidgets()) === JSON.stringify(expected), saved, { label: 'widget layout after app restart' });
  await page.locator('[data-home-widget="calendar"][data-widget-width="3"]').waitFor();
  const settings = await page.evaluate(async () => (await window.wallTouch.getSnapshot()).settings);
  assert.equal(settings.visualTheme, 'living-canopy'); assert.equal(settings.motionLevel, 'still'); assert.equal(settings.soundFeedback, 'subtle');
  if (verifyMotionFeedback) { assert.equal(settings.touchEffects, 'lightning'); result.touchEffectsRestartPersistence = true; }
  if (verifyClockRestore) assert.equal(await page.evaluate(async () => (await window.wallTouch.getSnapshot()).today.timeZone), currentTimeZone);
  await page.screenshot({ path: join(output, 'restarted-layout.png') });
  result.restartPersistence = true;
  result.cases.push('Packaged touch resize, width3, saved layout and sound survive full restart; theme unchanged');
  const guards = await application.evaluate(() => globalThis.__displayIdleProbe);
  assert(guards.startupGuard && guards.loginItemCalls.length > 0); assert.deepEqual(guards.commands, []);
  assert.deepEqual(result.rendererErrors, []);
  result.verdict = 'PASS';
} catch (error) {
  result.error = error.stack;
  if (page && !page.isClosed()) {
    result.touchTrace = await page.evaluate(() => window.touchPackageTrace).catch(() => []);
    await page.screenshot({ path: join(output, 'failure.png'), timeout: 5000 }).catch(() => {});
    await writeFile(join(output, 'failure.html'), await page.content().catch(() => ''));
  }
  process.exitCode = 1;
} finally {
  await writeFile(join(output, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  if (application) await application.close();
}
