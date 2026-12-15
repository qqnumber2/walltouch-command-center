import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { _electron as electron } from 'playwright-core';

// Diagnostic only: reuse the existing guarded, account-free packaged test copy.
const root = resolve(import.meta.dirname, '..');
const report = JSON.parse(await readFile(join(root, 'artifacts/motion-feedback-20260915/candidate/result.json'), 'utf8'));
const monotonicFrames = process.argv.includes('--monotonic-frames');
const output = join(root, 'artifacts/motion-feedback-20260915/touch-diagnostic', monotonicFrames ? 'monotonic' : 'original');
const profile = resolve(report.profile), staging = resolve(report.staging);
const temporary = resolve(tmpdir()).toLowerCase();
assert.equal(dirname(profile).toLowerCase(), temporary);
assert(basename(profile).startsWith('wt-display-idle-'));
assert.equal(dirname(dirname(staging)).toLowerCase(), temporary);
assert(basename(dirname(staging)).startsWith('wt-touch-home-stage-'));
assert.equal(basename(staging), 'application');
const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex');
assert.equal(await hash(join(staging, 'resources/original-app.asar')), report.originalAsarSha256);
assert.equal(await hash(join(staging, 'resources/app/bootstrap.cjs')), await hash(join(root, 'scripts/check-display-idle-bootstrap.cjs')));
const settings = JSON.parse(await readFile(join(profile, 'settings.json'), 'utf8'));
assert.equal(settings.displayOffMinutes, 0); assert.equal(settings.startAtLogin, false); assert.equal(settings.googleOAuthClientId, null);
await mkdir(output, { recursive: true });
const result = { profile, staging, events: [], samples: [], errors: [] };
let application, page, touch;
async function point(type, x, y) {
  await touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => done())));
}
async function tap(locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox(); assert(box);
  await point('touchStart', box.x + box.width / 2, box.y + box.height / 2);
  await point('touchEnd', box.x + box.width / 2, box.y + box.height / 2);
}
try {
  const env = { ...process.env, WALLTOUCH_DISPLAY_IDLE_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL;
  application = await electron.launch({ executablePath: join(staging, 'WallTouch Command Center.exe'), args: [`--user-data-dir=${profile}`], env, timeout: 60000 });
  result.identity = await application.evaluate(({ app }) => ({ profile: app.getPath('userData'), version: app.getVersion(), packaged: app.isPackaged, guard: globalThis.__displayIdleProbe?.startupGuard }));
  assert.equal(resolve(result.identity.profile).toLowerCase(), profile.toLowerCase());
  assert(result.identity.packaged && result.identity.guard); assert.equal(result.identity.version, report.version);
  const deadline = Date.now() + 60000;
  while (!page && Date.now() < deadline) {
    page = application.windows().find(candidate => candidate.url().startsWith('file:') && new URL(candidate.url()).pathname.endsWith('/dist-release/renderer/shell.html'));
    if (!page) await new Promise(done => setTimeout(done, 100));
  }
  assert(page); page.setDefaultTimeout(20000);
  page.on('pageerror', error => result.errors.push(error.message));
  const native = await application.browserWindow(page);
  await native.evaluate(window => { window.setOpacity(1); window.setFocusable(true); window.setIgnoreMouseEvents(false); window.webContents.setBackgroundThrottling(false); window.setFullScreen(true); window.show(); window.focus(); });
  await page.waitForFunction(() => document.visibilityState === 'visible' && document.hasFocus() && typeof window.wallTouch?.getSnapshot === 'function');
  await application.evaluate(() => { const helper = process._getActiveHandles().find(handle => /WallTouch\.DisplayWatch\.exe$/i.test(handle.spawnfile ?? '')); if (!helper?.stdin?.write.__displayIdleSafe) throw Error('Display OFF interception missing'); });
  touch = await page.context().newCDPSession(page);
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await tap(page.getByRole('button', { name: 'Open quick settings', exact: true }));
  const quick = page.getByRole('dialog', { name: 'Quick settings', exact: true });
  await quick.waitFor(); await tap(quick.getByRole('button', { name: 'All settings', exact: true })); await quick.waitFor({ state: 'hidden' });
  await page.locator('.portrait-shell[data-active-module="settings"]').waitFor();
  const sections = page.getByRole('navigation', { name: 'Settings sections', exact: true });
  if (settings.motionLevel === 'still') {
  await tap(sections.getByRole('button', { name: 'Themes', exact: true }));
  const picker = page.getByRole('region', { name: 'Theme selection', exact: true });
  const collection = picker.locator('[aria-controls="theme-collection-illustrated"]');
  if (await collection.getAttribute('aria-expanded') !== 'true') await tap(collection);
  await tap(picker.locator('#theme-collection-illustrated').getByRole('button', { name: 'Orbital', exact: true }));
  await picker.locator('.theme-preview[data-preview-theme="orbital"][data-preview-status="ready"]').waitFor({ timeout: 30000 });
  await tap(picker.getByRole('radiogroup', { name: 'Motion level', exact: true }).getByRole('radio', { name: 'Cinematic', exact: true }));
  const apply = picker.getByRole('button', { name: 'Apply theme', exact: true });
  await apply.locator('xpath=self::*[not(@disabled)]').waitFor(); await tap(apply);
  await page.locator('.portrait-shell[data-visual-theme="orbital"]').waitFor({ timeout: 30000 });
  }
  await tap(sections.getByRole('button', { name: 'Touch effects', exact: true }));
  const lightning = page.getByRole('radiogroup', { name: 'Touch effects', exact: true }).getByRole('radio', { name: 'Lightning', exact: true });
  if (!await lightning.isChecked()) await tap(lightning);
  const pad = page.getByRole('region', { name: 'Touch effects preview', exact: true });
  await pad.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
  await page.waitForFunction(() => { const p = document.querySelector('[data-touch-effects-preview]'), r = p?.getBoundingClientRect(); return r && [.25,.53].every(f => p.contains(document.elementFromPoint(r.x + r.width * f, r.y + r.height * .55))); });
  await pad.locator('[data-touch-effects-mode="lightning"][data-touch-effects-paused="false"] canvas').waitFor({ state: 'visible' });
  await page.evaluate(monotonicFrames => {
    window.feedbackDiagnostic = [];
    const record = value => window.feedbackDiagnostic.push({ at: performance.now(), ...value });
    const originalFrame = window.requestAnimationFrame;
    window.requestAnimationFrame = callback => originalFrame.call(window, frameTime => {
      const executionTime = performance.now();
      record({type:'animation-frame',frameTime,executionTime,callbackName:callback.name,normalized:monotonicFrames});
      callback(monotonicFrames ? executionTime : frameTime);
    });
    const describe = el => el instanceof Element ? { tag: el.tagName, className: String(el.className), owner: el.closest('[data-wt-contact-owner]')?.getAttribute('data-wt-contact-owner'), touchAction: getComputedStyle(el).touchAction } : null;
    for (const type of ['pointerdown','pointermove','pointerup','pointercancel','gotpointercapture','lostpointercapture','touchstart','touchmove','touchend','touchcancel','scroll','blur']) {
      for (const capture of [true, false]) window.addEventListener(type, event => {
        record({ type, capture, pointerId: event.pointerId, pointerType: event.pointerType, primary: event.isPrimary, buttons: event.buttons, x: event.clientX, y: event.clientY, prevented: event.defaultPrevented, cancelable: event.cancelable, target: describe(event.target), hit: describe(document.elementFromPoint(event.clientX ?? 0, event.clientY ?? 0)), pad: document.querySelector('[data-touch-effects-preview]')?.getBoundingClientRect().toJSON(), layer: [...document.querySelectorAll('[data-touch-effects-layer]')].map(el => ({ scope: el.dataset.touchEffectsLayer, mode: el.dataset.touchEffectsMode, paused: el.dataset.touchEffectsPaused })), phase: document.querySelector('[data-route-pager-phase]')?.getAttribute('data-route-pager-phase') });
      }, { capture, passive: true });
    }
    for (const name of ['preventDefault', 'stopPropagation', 'stopImmediatePropagation']) {
      const original = Event.prototype[name];
      Event.prototype[name] = function (...args) { record({ action: name, type: this.type, target: describe(this.target), stack: new Error().stack?.slice(0, 1800) }); return original.apply(this, args); };
    }
    window.wallTouch.onInteractionCancellation?.(reason => record({ interactionCancellation: reason }));
  }, monotonicFrames);
  const box = await pad.boundingBox(); assert(box); result.pad = box;
  const sample = async label => {
    const value = await pad.locator('canvas').evaluate((canvas, origin) => {
      const bounds = canvas.getBoundingClientRect(), data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let pixels = 0, distant = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 8) { pixels++; const n = (i - 3) / 4, x = bounds.x + n % canvas.width * bounds.width / canvas.width, y = bounds.y + Math.floor(n / canvas.width) * bounds.height / canvas.height; if (Math.hypot(x-origin.x,y-origin.y)>40) distant++; }
      return { at: performance.now(), pixels, distant, bounds: bounds.toJSON(), backing: {width:canvas.width,height:canvas.height} };
    }, { x: box.x + box.width * .25, y: box.y + box.height * .55 });
    result.samples.push({label,...value});
  };
  await point('touchStart', box.x + box.width * .25, box.y + box.height * .55); await sample('down');
  for (let step = 1; step <= 8; step++) { await point('touchMove', box.x + box.width * (.25 + step * .035), box.y + box.height * (.55 + .12 * Math.sin(step))); await sample(`move-${step}`); }
  await page.screenshot({ path: join(output, 'mid-contact.png') });
  await point('touchEnd', 0, 0);
  await sample('up');
  result.events = await page.evaluate(() => window.feedbackDiagnostic);
  result.settings = await page.evaluate(async () => { const s = (await window.wallTouch.getSnapshot()).settings; return {visualTheme:s.visualTheme,motionLevel:s.motionLevel,touchEffects:s.touchEffects}; });
  result.verdict = 'DIAGNOSTIC COMPLETE';
} catch (error) {
  result.error = String(error.stack ?? error);
  if (page) { result.events = await page.evaluate(() => window.feedbackDiagnostic ?? []).catch(() => []); await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {}); }
} finally {
  if (application) await application.close();
  await writeFile(join(output, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ verdict: result.verdict, error: result.error, samples: result.samples, eventCount: result.events.length, output }));
}
