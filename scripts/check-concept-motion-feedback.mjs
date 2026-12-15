import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

// Real App/scene/editor, existing isolated API fixture, ephemeral browser profile.
// No Electron, owner files, connected provider calls, or fixture source changes.
const root = resolve(import.meta.dirname, '..');
const arg = (name, fallback) => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const run = arg('run', 'source');
assert(/^[a-z0-9-]+$/i.test(run), 'Output run name must be a single safe segment');
const output = resolve(root, 'artifacts/motion-feedback-20260915', run);
const mode = arg('mode', 'all');
const themes = arg('themes', 'solstice,orbital,studio,deep-sea').split(',');
assert(themes.every(theme => ['solstice', 'orbital', 'studio', 'deep-sea'].includes(theme)));
const viewports = arg('widths', '948,1440').split(',').map(Number).map(width => {
  assert([948, 1440].includes(width)); return { width, height: width === 948 ? 1659 : 2560 };
});
const result = { verdict: 'FAIL', fixtureData: true, mode, viewportCases: viewports, cases: [], captures: [], motion: [], touch: [], performance: [], errors: [], failedResponses: [], blockedRequests: [] };
const server = await createServer({ root, cacheDir: resolve(output, '.vite'), configFile: false, plugins: [react()], optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'zod', '@excalidraw/excalidraw'] }, define: { __WALLTOUCH_BUILD_PROFILE__: JSON.stringify('release') }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (request, response, next) => {
  if (request.url?.startsWith('/excalidraw/')) {
    const assetRoot = resolve(root, 'node_modules/@excalidraw/excalidraw/dist/prod');
    const path = resolve(assetRoot, decodeURIComponent(new URL(request.url, 'http://fixture').pathname.slice('/excalidraw/'.length)));
    if (!path.startsWith(assetRoot + sep)) { response.statusCode = 403; response.end(); return; }
    try { response.setHeader('Content-Type', path.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream'); response.end(await readFile(path)); } catch { response.statusCode = 404; response.end(); }
    return;
  }
  if (!request.url?.startsWith('/__motion')) return next();
  response.setHeader('Content-Type', 'text/html');
  response.end(await server.transformIndexHtml(request.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="/scripts/fixtures/concept-themes.tsx"></script></body></html>'));
});

async function difference(first, second) {
  const a = await sharp(first).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const b = await sharp(second).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual(a.info, b.info);
  let changed = 0, total = 0, maximum = 0;
  for (let index = 0; index < a.data.length; index += a.info.channels) {
    let delta = 0;
    for (let channel = 0; channel < a.info.channels; channel++) delta += Math.abs(a.data[index + channel] - b.data[index + channel]);
    if (delta > 12) changed++;
    total += delta; maximum = Math.max(maximum, delta);
  }
  return { changedPixels: changed, pixels: a.info.width * a.info.height, meanChannelDelta: total / a.data.length, maximumPixelDelta: maximum };
}

let browser, context, page, cdp, origin;
await mkdir(output, { recursive: true });
try {
  await server.listen(); origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  context = await browser.newContext({ hasTouch: true, viewport: viewports[0], deviceScaleFactor: 1, timezoneId: 'America/New_York', serviceWorkers: 'block' });
  context.setDefaultTimeout(30000);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    result.blockedRequests.push(url.origin + url.pathname); return route.abort();
  });
  // Seed only the already-isolated fixture API; the actual App consumes and
  // applies these settings normally. No production hooks/probes are introduced.
  await context.addInitScript(() => {
    let fixtureApi;
    Object.defineProperty(window, 'wallTouch', { configurable: true, get: () => fixtureApi, set: value => {
      if (!window.conceptThemeProbe?.sampleOnly) throw new Error('Motion checker refuses a non-fixture desktop API');
      fixtureApi = value;
      const query = new URLSearchParams(location.search);
      const patch = { motionLevel: query.get('motion') ?? 'still', touchEffects: query.get('effects') ?? 'off' };
      const seeded = value.updateSettings(patch);
      const getSnapshot = value.getSnapshot;
      value.getSnapshot = async () => { await seeded; return getSnapshot(); };
    } });
  });
  page = await context.newPage();
  await page.clock.setFixedTime(new Date('2026-09-15T21:20:00.000Z'));
  page.on('pageerror', error => result.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) result.failedResponses.push({ status: response.status(), url: response.url().replace(origin, '') }); });
  cdp = await context.newCDPSession(page); await cdp.send('Performance.enable');

  const frames = async (count = 2) => page.evaluate(count => new Promise(resolve => { let left = count; const tick = () => --left <= 0 ? resolve() : requestAnimationFrame(tick); requestAnimationFrame(tick); }), count);
  const capture = async name => { const path = resolve(output, `${name}.png`); const bytes = await page.screenshot({ path }); result.captures.push({ name, path }); return bytes; };
  async function ready(theme) {
    await page.locator(`.portrait-shell[data-active-module="today"][data-visual-theme="${theme}"]`).waitFor();
    await page.getByRole('button', { name: 'Edit Home', exact: true }).waitFor();
    if (theme !== 'deep-sea') await page.locator(`[data-concept-theme="${theme}"]`).waitFor();
    if (theme === 'studio') await page.waitForFunction(() => { const pen = document.querySelector('[aria-label="Draw with pen"]'); return pen && !pen.disabled && document.querySelector('[data-studio-board] canvas'); });
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(image => image.decode().catch(() => {}))); });
    await frames();
  }
  async function visit(theme, motion = 'still', effects = 'off', reduced = false) {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await page.goto(`${origin}/__motion?theme=${theme}&motion=${motion}&effects=${effects}`, { waitUntil: 'networkidle', timeout: 120000 });
    await ready(theme);
  }
  async function anchors() {
    return page.evaluate(() => [...document.querySelectorAll('.portrait-dock-shell,.concept-clock-slot,.concept-calendar,.concept-task-slot,.concept-media,.today-hero-clock,.today-task-list')].map(node => ({ selector: node.className, box: node.getBoundingClientRect().toJSON() })));
  }
  function stable(before, after, label) {
    assert.equal(after.length, before.length, `${label}: same controls remain mounted`);
    before.forEach((item, index) => { for (const key of ['x', 'y', 'width', 'height']) assert(Math.abs(item.box[key] - after[index].box[key]) < .75, `${label}: ${item.selector} ${key} must not move with scenery`); });
  }
  async function metrics(label) {
    const before = await cdp.send('Performance.getMetrics');
    const raf = await page.evaluate(() => new Promise(resolve => {
      const started = performance.now(), intervals = []; let prior = started;
      const frame = now => { intervals.push(now - prior); prior = now; if (now - started < 700) requestAnimationFrame(frame); else { const sorted = intervals.slice(1).sort((a, b) => a - b); resolve({ elapsedMs: now - started, callbacks: intervals.length, medianMs: sorted[Math.floor(sorted.length / 2)], p95Ms: sorted[Math.floor(sorted.length * .95)], maxMs: Math.max(...sorted) }); } };
      requestAnimationFrame(frame);
    }));
    const after = await cdp.send('Performance.getMetrics');
    const values = Object.fromEntries(after.metrics.map(item => [item.name, item.value]));
    const costs = Object.fromEntries(before.metrics.filter(item => ['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration'].includes(item.name)).map(item => [item.name + 'Ms', (values[item.name] - item.value) * 1000]));
    result.performance.push({ label, ...raf, ...costs, caveat: 'Short headless source sample on development host; not a hardware FPS/latency certification.' });
  }
  const selector = theme => `[data-cinematic-background="${theme}"] video`;
  async function videoState(theme) {
    return page.locator(selector(theme)).evaluate(video => {
      let visible = true, opacity = 1; const ancestry = [];
      for (let node = video; node; node = node.parentElement) { const css = getComputedStyle(node); opacity *= Number(css.opacity); if (css.display === 'none' || css.visibility === 'hidden') visible = false; ancestry.push({ tag: node.tagName, className: typeof node.className === 'string' ? node.className : '', opacity: css.opacity, zIndex: css.zIndex }); }
      const quality = video.getVideoPlaybackQuality();
      return { paused: video.paused, currentTime: video.currentTime, width: video.videoWidth, height: video.videoHeight, readyState: video.readyState, duration: video.duration, src: video.currentSrc, state: video.parentElement.dataset.cinematicState, visible: visible && opacity > .9 && video.getBoundingClientRect().width > 100, opacity, box: video.getBoundingClientRect().toJSON(), quality: { totalVideoFrames: quality.totalVideoFrames, droppedVideoFrames: quality.droppedVideoFrames }, ancestry };
    });
  }
  async function decodedFrame(theme) {
    return Buffer.from(await page.locator(selector(theme)).evaluate(video => { const canvas = document.createElement('canvas'); canvas.width = 240; canvas.height = 420; canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height); return canvas.toDataURL('image/png').split(',')[1]; }), 'base64');
  }
  async function advance(theme, seconds = .8) {
    const start = await videoState(theme);
    await page.waitForFunction(({ theme, time, total, seconds }) => { const video = document.querySelector(`[data-cinematic-background="${theme}"] video`); return video && !video.paused && video.getVideoPlaybackQuality().totalVideoFrames >= total + 3 && (video.currentTime >= time + seconds || video.currentTime < time); }, { theme, time: start.currentTime, total: start.quality.totalVideoFrames, seconds });
  }
  async function motionCase(theme, viewport) {
    const key = `${viewport.width}-${theme}`;
    await visit(theme, 'still');
    assert(await page.evaluate(() => [...document.querySelectorAll('video')].every(video => video.paused)), 'Still must have no active video');
    const stillA = await capture(`${key}-still`); await frames(5); const stillB = await page.screenshot();
    const stillDelta = await difference(stillA, stillB);
    assert(stillDelta.changedPixels < 30, `${theme}: Still should preserve its static frame, changed ${stillDelta.changedPixels} pixels`);
    await visit(theme, 'cinematic');
    assert.equal(await page.locator(selector(theme)).count(), 1, `${theme}: one Home cinematic owner, not duplicate stage/content players`);
    await page.waitForFunction(theme => { const video = document.querySelector(`[data-cinematic-background="${theme}"] video`); return video && video.readyState >= 2 && !video.paused && video.videoWidth > 0 && video.parentElement.dataset.cinematicState === 'playing'; }, theme);
    await advance(theme, .4);
    const controlBefore = await anchors(), firstState = await videoState(theme);
    assert(firstState.visible, `${theme}: video and its ancestors must be visibly painted`);
    const videoA = await decodedFrame(theme), screenA = await capture(`${key}-cinematic-a`);
    await advance(theme, 1);
    const videoB = await decodedFrame(theme), screenB = await capture(`${key}-cinematic-b`), lastState = await videoState(theme);
    stable(controlBefore, await anchors(), `${key} cinematic`);
    const decodedDelta = await difference(videoA, videoB), screenDelta = await difference(screenA, screenB);
    assert(decodedDelta.changedPixels > 25, `${theme}: decoded local video pixels must change, not only currentTime`);
    assert(screenDelta.changedPixels > 50, `${theme}: actual Home pixels must change with motion`);
    // A paused-video visibility intervention proves that another opaque Home
    // plate does not cover the video. Restore immediately after the diagnostic.
    await page.locator(selector(theme)).evaluate(video => video.pause()); await frames();
    const painted = await page.screenshot();
    await page.locator(selector(theme)).evaluate(video => { video.style.visibility = 'hidden'; }); await frames();
    const hidden = await page.screenshot();
    await page.locator(selector(theme)).evaluate(async video => { video.style.visibility = ''; await video.play(); });
    const contribution = await difference(painted, hidden);
    assert(contribution.changedPixels > 50, `${theme}: video must contribute visible pixels instead of being covered by static Home art`);
    result.motion.push({ theme, viewport, firstState, lastState, stillDelta, decodedDelta, screenDelta, contribution });
    result.cases.push(`${key}: decoded cinematic motion visibly contributes to Home; static Still and stable control anchors`);
    if (theme === 'solstice' && viewport.width === 948) await metrics('cinematic-idle-948');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => [...document.querySelectorAll('video')].every(video => video.paused));
    assert.equal((await videoState(theme)).state, 'poster', 'Reduced motion must retain poster instead of active video');
    result.cases.push(`${key}: reduced motion pauses video and preserves its poster`);
    if (viewport.width === 948 && theme !== 'deep-sea') {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.getByRole('button', { name: 'Open quick settings', exact: true }).tap();
      await page.getByRole('dialog', { name: 'Quick settings', exact: true }).getByRole('button', { name: 'All settings', exact: true }).tap();
      const preview = page.locator(`.theme-preview [data-cinematic-background="${theme}"] video`);
      await preview.scrollIntoViewIfNeeded();
      await page.waitForFunction(theme => { const video = document.querySelector(`.theme-preview [data-cinematic-background="${theme}"] video`); return video && !video.paused && video.readyState >= 2 && getComputedStyle(video).opacity === '1'; }, theme);
      await capture(`${key}-cinematic-settings-preview`);
      result.cases.push(`${key}: Settings preview owns a decoded visible cinematic video`);
    }
  }

  async function customizedHome() {
    await visit('solstice', 'cinematic');
    await page.evaluate(async () => { const layout = window.conceptThemeProbe.layout(); await window.wallTouch.saveHomeWidgets({ ...layout, themeLayouts: { ...layout.themeLayouts, solstice: { customized: true, widgets: layout.widgets } } }); });
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('region', { name: 'Custom Home widgets', exact: true }).waitFor();
    await page.waitForFunction(() => { const video = document.querySelector('.concept-custom-cinematic-scene video'); return video && !video.paused && video.readyState >= 2 && getComputedStyle(video).opacity === '1'; });
    assert.equal(await page.locator(selector('solstice')).count(), 1, 'Customized Home retains one cinematic owner');
    const before = await anchors(), first = await capture('948-solstice-custom-cinematic-a');
    await advance('solstice'); const second = await capture('948-solstice-custom-cinematic-b');
    stable(before, await anchors(), 'custom Home');
    const delta = await difference(first, second);
    assert(delta.changedPixels > 50, 'Customized Home must not cover the cinematic scene');
    result.cases.push('948: customized Solstice Home retains visible motion and stable widget anchors');
    await page.evaluate(async () => { const layout = window.conceptThemeProbe.layout(); await window.wallTouch.saveHomeWidgets({ ...layout, themeLayouts: { ...layout.themeLayouts, solstice: { ...layout.themeLayouts.solstice, customized: false } } }); });
  }
  async function contact(type, x, y) {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: ['touchEnd', 'touchCancel'].includes(type) ? [] : [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: .7 }] });
    await frames(1);
  }
  const layer = '[data-touch-effects-layer="home"]';
  async function inkPixels(target = layer) {
    return page.evaluate(target => { let count = 0; const canvas = document.querySelector(`${target} canvas[data-touch-effects-canvas]`); if (!canvas) return 0; const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data; for (let i = 3; i < data.length; i += 4) if (data[i] > 12) count++; return count; }, target);
  }
  async function expired(target = layer) {
    await page.waitForFunction(target => { const canvas = document.querySelector(`${target} canvas[data-touch-effects-canvas]`); if (!canvas) return true; const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data; for (let i = 3; i < data.length; i += 4) if (data[i] > 12) return false; return true; }, target, { timeout: 5000 });
  }
  async function trail(mode, viewport) {
    await visit(mode === 'lightning' ? 'orbital' : 'solstice', 'ambient', mode);
    await page.locator(`${layer}[data-touch-effects-mode="${mode}"]`).waitFor({ state: 'attached' });
    const x = viewport.width * .87, y = viewport.height * .18;
    await contact('touchStart', x, y);
    if (mode !== 'subtle') for (let i = 1; i <= 6; i++) await contact('touchMove', x - i * viewport.width * .022, y + i * viewport.height * .002);
    else await frames(2);
    const pixels = await inkPixels();
    if (mode === 'off') assert.equal(pixels, 0, 'Off must paint no touch feedback');
    else { assert(pixels > 25, `${mode}: real CDP touch must paint visible canvas pixels`); await capture(`${viewport.width}-${mode}-touch-trail`); }
    if (mode === 'lightning' && viewport.width === 948) {
      const activeSample = metrics('lightning-active-contact-948');
      for (let i = 0; i < 16; i++) await contact('touchMove', x - viewport.width * .06 + Math.sin(i / 3) * 20, y + 15);
      await activeSample;
    }
    await contact('touchEnd', x, y); await expired();
    result.touch.push({ mode, viewport, pixels, expired: true });
    result.cases.push(`${viewport.width}: ${mode} real touch ${mode === 'off' ? 'paints nothing' : 'paints and expires'}`);
  }
  async function touchExclusions(viewport) {
    await visit('solstice', 'still', 'lightning');
    let x = viewport.width * .86, y = viewport.height * .18;
    await contact('touchStart', x, y); await contact('touchMove', x - 50, y + 10);
    assert.equal(await inkPixels(), 0, 'Still suppresses lightning'); await contact('touchEnd', x, y);
    await visit('solstice', 'ambient', 'lightning', true);
    await contact('touchStart', x, y); await contact('touchMove', x - 50, y + 10);
    assert.equal(await inkPixels(), 0, 'Reduced motion suppresses lightning'); await contact('touchEnd', x, y);
    await visit('studio', 'ambient', 'lightning');
    const canvas = page.locator('[data-studio-board] .excalidraw canvas.interactive');
    const drawing = await canvas.count() ? canvas : page.locator('[data-studio-board] .excalidraw canvas').last();
    const box = await drawing.boundingBox(); x = box.x + box.width * .25; y = box.y + box.height * .3;
    await contact('touchStart', x, y);
    for (let i = 1; i <= 10; i++) await contact('touchMove', x + i * 9, y + Math.sin(i / 2) * 25);
    assert.equal(await inkPixels(), 0, 'Drawing owner must exclude cosmetic lightning');
    await contact('touchEnd', x + 90, y);
    await page.waitForFunction(() => window.conceptThemeProbe.board().scenes['scene-studio-home-v1']?.elements.some(element => element.type === 'freedraw' && element.points.length >= 5 && !element.isDeleted));
    assert.equal(await page.locator('.portrait-shell').getAttribute('data-active-module'), 'today');
    await capture(`${viewport.width}-studio-ink-no-touch-overlay`);
    await page.getByRole('button', { name: 'Add note', exact: true }).tap();
    await page.getByLabel('Note text', { exact: true }).tap();
    const keyboard = page.getByRole('region', { name: 'On-screen keyboard', exact: true }); await keyboard.waitFor();
    await keyboard.getByRole('button', { name: 'Type a', exact: true }).tap();
    assert.equal(await page.getByLabel('Note text', { exact: true }).inputValue(), 'a');
    assert.equal(await inkPixels(), 0, 'Keyboard contact must not create Home feedback');
    await keyboard.getByRole('button', { name: 'Hide keyboard', exact: true }).tap();
    await page.getByRole('form', { name: 'Add a board note', exact: true }).getByRole('button', { name: 'Cancel', exact: true }).tap();
    result.cases.push(`${viewport.width}: Still/reduced motion suppress feedback; real Studio ink and keyboard work without cosmetic trails`);
  }
  async function settingsPreview() {
    await visit('solstice', 'ambient', 'off');
    await page.getByRole('button', { name: 'Open quick settings', exact: true }).tap();
    await page.getByRole('dialog', { name: 'Quick settings', exact: true }).getByRole('button', { name: 'All settings', exact: true }).tap();
    const settings = page.locator('[data-touch-effects-settings]'); await settings.waitFor();
    for (const name of ['Subtle', 'Lightning', 'Off']) {
      await settings.getByRole('radio', { name, exact: true }).tap();
      await page.waitForFunction(value => window.conceptThemeProbe.state().settings.touchEffects === value, name.toLowerCase());
      assert(await settings.getByRole('radio', { name, exact: true }).isChecked());
    }
    await settings.getByRole('radio', { name: 'Lightning', exact: true }).tap();
    await page.waitForFunction(() => window.conceptThemeProbe.state().settings.touchEffects === 'lightning');
    const preview = page.getByRole('region', { name: 'Touch effects preview', exact: true }); await preview.scrollIntoViewIfNeeded();
    const box = await preview.boundingBox(), x = box.x + box.width * .35, y = box.y + box.height * .5;
    await contact('touchStart', x, y); await contact('touchMove', x + 70, y + 15);
    assert(await inkPixels('[data-touch-effects-layer="preview"]') > 25, 'Preview pad must paint the selected saved effect');
    assert.equal(await inkPixels(), 0, 'Settings preview must not activate Home feedback');
    await capture('948-settings-lightning-preview');
    await contact('touchEnd', x + 70, y + 15); await expired('[data-touch-effects-layer="preview"]');
    result.cases.push('Settings Off/Subtle/Lightning save through the real control; isolated preview paints and expires');
  }

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    if (mode !== 'touch') for (const theme of themes) await motionCase(theme, viewport);
    if (mode !== 'touch' && viewport.width === 948 && themes.includes('solstice')) await customizedHome();
    if (mode !== 'motion') {
      for (const effect of viewport.width === 948 ? ['off', 'subtle', 'lightning'] : ['lightning']) await trail(effect, viewport);
      if (viewport.width === 948) { await touchExclusions(viewport); await visit('solstice', 'ambient', 'off'); await metrics('touch-off-idle-948'); await settingsPreview(); }
    }
  }
  result.probe = await page.evaluate(() => ({ sampleOnly: window.conceptThemeProbe.sampleOnly, externalWrites: window.conceptThemeProbe.externalWrites, unexpectedCalls: window.conceptThemeProbe.unexpectedCalls }));
  assert.equal(result.probe.sampleOnly, true); assert.deepEqual(result.probe.externalWrites, []);
  assert.deepEqual(result.errors, []); assert.deepEqual(result.blockedRequests, []); assert.deepEqual(result.failedResponses, []);
  result.verdict = 'PASS';
} catch (error) {
  result.failure = String(error.stack ?? error); process.exitCode = 1;
  result.diagnostics = await page?.evaluate(() => ({ url: location.href, text: document.body.innerText.slice(0, 6000), touchLayers: [...document.querySelectorAll('[data-touch-effects-layer]')].map(layer => ({ ...layer.dataset, style: getComputedStyle(layer).cssText, rect: layer.getBoundingClientRect().toJSON() })), videos: [...document.querySelectorAll('video')].map(video => ({ src: video.currentSrc, paused: video.paused, readyState: video.readyState, time: video.currentTime, error: video.error?.message, state: video.parentElement.dataset.cinematicState })) })).catch(() => null);
  await page?.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {});
} finally {
  await browser?.close(); await server.close();
  await writeFile(resolve(output, 'result.json'), JSON.stringify(result, null, 2));
}
console.log(JSON.stringify({ verdict: result.verdict, cases: result.cases, output, failure: result.failure, errors: result.errors, failedResponses: result.failedResponses }, null, 2));
