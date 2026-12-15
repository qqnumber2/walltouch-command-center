import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

// All browser traffic is denied unless it targets this temporary local server.
// This runner never starts Electron or opens the owner's data/profile directory.
const root = resolve(import.meta.dirname, '..');
const displaySize = process.argv.includes('--display-size');
const output = resolve(root, `artifacts/concept-themes-20260915/${displaySize ? 'browser-display' : 'browser'}`);
const visualOnly = process.argv.includes('--visual-only');
const editOnly = process.argv.includes('--edit-only');
const themes = ['solstice', 'orbital', 'studio'];
const fixedNow = '2026-09-15T21:20:00.000Z';
const result = { verdict: 'FAIL', fixtureData: true, mode: visualOnly ? 'visual-only' : 'full', fixedNow, timeZone: 'America/New_York', viewport: displaySize ? { width: 1440, height: 2560 } : { width: 948, height: 1659 }, cases: [], captures: [], probes: [], errors: [], blockedRequests: [], failedResponses: [] };
const server = await createServer({ root, cacheDir: resolve(output, '.vite'), configFile: false, plugins: [react()], optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'zod', '@excalidraw/excalidraw'] }, define: { __WALLTOUCH_BUILD_PROFILE__: JSON.stringify('release') }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (request, response, next) => {
  if (request.url?.startsWith('/excalidraw/')) {
    const assetRoot = resolve(root, 'node_modules/@excalidraw/excalidraw/dist/prod');
    const path = resolve(assetRoot, decodeURIComponent(new URL(request.url, 'http://fixture').pathname.slice('/excalidraw/'.length)));
    if (!path.startsWith(assetRoot + sep)) { response.statusCode = 403; response.end(); return; }
    try { const bytes = await readFile(path); response.setHeader('Content-Type', path.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream'); response.end(bytes); } catch { response.statusCode = 404; response.end(); }
    return;
  }
  if (!request.url?.startsWith('/__concepts')) return next();
  response.setHeader('Content-Type', 'text/html');
  response.end(await server.transformIndexHtml(request.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="/scripts/fixtures/concept-themes.tsx"></script></body></html>'));
});
let browser, page, context;
await mkdir(output, { recursive: true });
try {
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  context = await browser.newContext({ hasTouch: true, viewport: result.viewport, deviceScaleFactor: 1, timezoneId: result.timeZone, serviceWorkers: 'block' });
  context.setDefaultTimeout(30000);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
    result.blockedRequests.push(url.origin + url.pathname); return route.abort();
  });
  page = await context.newPage();
  await page.clock.setFixedTime(new Date(fixedNow));
  page.on('pageerror', error => result.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) result.failedResponses.push({ status: response.status(), url: response.url().replace(origin, '') }); });
  const touch = await context.newCDPSession(page);
  async function touchPoint(type, x, y) {
    await touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 3, radiusY: 3, force: .7 }] });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(done)));
  }
  async function ready(theme) {
    await page.locator(`[data-concept-theme="${theme}"]`).waitFor();
    await page.getByRole('button', { name: 'Edit Home', exact: true }).waitFor();
    await page.waitForFunction(() => { const add = document.querySelector('[aria-label="Add task on Home"]'); return Boolean(add && !add.disabled); });
    if (theme === 'studio') await page.waitForFunction(() => { const draw = document.querySelector('[aria-label="Draw with pen"]'); return Boolean(draw && !draw.disabled && document.querySelector('[data-studio-board] .excalidraw canvas')); });
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(img => img.decode().catch(() => {}))); await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); });
  }
  async function visit(theme) { await page.goto(`${origin}/__concepts?theme=${theme}`, { waitUntil: 'networkidle', timeout: 120000 }); await ready(theme); }
  async function recordProbe(phase) {
    const probe = await page.evaluate(() => { const value = window.conceptThemeProbe; return { sampleOnly: value.sampleOnly, externalWrites: value.externalWrites, information: value.fixtureMutations, hue: value.hueCommands, spotify: value.spotifyCommands, boardMutations: value.boardMutations, boardSaves: value.boardSaves.length, boardLoads: value.boardLoads, navigation: value.navigation }; });
    assert.equal(probe.sampleOnly, true); assert.deepEqual(probe.externalWrites, []); result.probes.push({ phase, ...probe });
  }
  async function active(route) { await page.waitForFunction(route => document.querySelector('.portrait-shell')?.getAttribute('data-active-module') === route, route); }
  async function home(theme) { await page.getByRole('button', { name: 'Home', exact: true }).tap(); await active('today'); await ready(theme); }
  async function keyboardType(input, text) {
    await input.tap(); const keyboard = page.getByRole('region', { name: 'On-screen keyboard', exact: true }); await keyboard.waitFor();
    for (const character of text) await keyboard.getByRole('button', { name: character === ' ' ? 'Space' : 'Type ' + character, exact: true }).tap();
    assert.equal(await input.inputValue(), text);
    await keyboard.getByRole('button', { name: 'Hide keyboard', exact: true }).tap(); await keyboard.waitFor({ state: 'hidden' });
  }
  for (const theme of themes) {
    await visit(theme);
    const geometry = await page.evaluate(() => {
      const shell = document.querySelector('.portrait-shell'), composition = document.querySelector('[data-concept-theme]');
      const selectors = ['.concept-calendar', '.concept-calendar-events', '.concept-event', '.concept-weather', '.concept-weather-current', '.concept-temperature', '.concept-forecast', '.concept-task-slot', '.home-tasks-toolbar', '.home-tasks-rows', '.home-task-row', '.home-tasks-footer', '.concept-portfolio', '.concept-play', '.portrait-dock-shell', '.dock-bar', '.dock-button.selected'];
      const styles = Object.fromEntries(selectors.map(selector => [selector, [...document.querySelectorAll(selector)].map(element => { const css = getComputedStyle(element); return { bounds: element.getBoundingClientRect().toJSON(), className: element.className, display: css.display, position: css.position, height: css.height, maxHeight: css.maxHeight, minHeight: css.minHeight, width: css.width, minWidth: css.minWidth, gridTemplateColumns: css.gridTemplateColumns, gridTemplateRows: css.gridTemplateRows, flex: css.flex, overflow: css.overflow, padding: css.padding, color: css.color, background: css.background, font: css.font, bottom: css.bottom, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }; })]));
      return { shell: shell.getBoundingClientRect().toJSON(), composition: composition.getBoundingClientRect().toJSON(), viewport: { width: innerWidth, height: innerHeight }, taskRows: document.querySelectorAll('.home-task-check').length, canvas: document.querySelector('[data-studio-board] canvas')?.getBoundingClientRect().toJSON(), styles, text: composition.innerText };
    });
    assert(geometry.text.includes('Garden delivery') && geometry.text.includes('Dinner with friends') && geometry.text.includes('Pick up groceries'), theme + ' should show the three reference events');
    assert(geometry.shell.width <= result.viewport.width + 1 && geometry.shell.height <= result.viewport.height + 1, theme + ' full shell must fit viewport');
    const path = resolve(output, `${theme}-home.png`);
    await page.screenshot({ path }); result.captures.push({ theme, path, geometry });
    assert(geometry.composition.width >= geometry.shell.width * .95, theme + ' artwork must fill portrait display width');
    const dock = geometry.styles['.portrait-dock-shell'][0].bounds;
    const dockCenter = dock.top + dock.height / 2;
    assert(dockCenter >= geometry.composition.top + geometry.composition.height * .88 && dockCenter <= geometry.composition.bottom, theme + ' dock must sit on the scene navigation surface');
    const taskViewport = geometry.styles['.home-tasks-rows'][0].bounds;
    assert(geometry.styles['.home-task-row'].every(row => row.bounds.top >= taskViewport.top - 1 && row.bounds.bottom <= taskViewport.bottom + 1), theme + ' initial three tasks must not be clipped by a fixed-height list');
    const taskHeading = await page.locator('[data-concept-theme] .today-task-mode-picker').evaluate(node => ({ height: node.getBoundingClientRect().height, fontSize: parseFloat(getComputedStyle(node).fontSize), maxHeight: getComputedStyle(node).maxHeight }));
    geometry.taskHeading = taskHeading;
    assert(taskHeading.height >= taskHeading.fontSize * 1.1, theme + ' task heading must have room for its scaled font');
    result.cases.push(`${theme}: real App and full portrait shell render with isolated reference samples`);
  }
  if (!visualOnly && !editOnly) {
    await visit('solstice');
    await page.getByRole('button', { name: 'Mark Water the herbs complete', exact: true }).tap();
    await page.getByRole('button', { name: 'Mark Water the herbs incomplete', exact: true }).waitFor(); await active('today');
    await page.getByRole('button', { name: 'Add task on Home', exact: true }).tap();
    const taskDialog = page.getByRole('dialog', { name: 'New task', exact: true }); await taskDialog.waitFor();
    await keyboardType(taskDialog.getByLabel('Task title', { exact: true }), 'basil');
    await taskDialog.getByRole('button', { name: 'Add task', exact: true }).tap(); await taskDialog.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Mark basil complete', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.conceptThemeProbe.fixtureMutations.find(item => item.kind === 'task.create').taskListId), 'sample-google');
    result.cases.push('Solstice: touch completion and on-screen keyboard task creation stay on Home and use sample APIs only');

    await page.getByRole('button', { name: 'Add to today', exact: true }).tap(); await active('calendar');
    const eventForm = page.getByRole('form', { name: 'Add calendar event', exact: true }); await eventForm.waitFor();
    await keyboardType(eventForm.getByLabel('Event title', { exact: true }), 'tea');
    await eventForm.getByRole('button', { name: 'Add event', exact: true }).tap();
    await page.waitForFunction(() => window.conceptThemeProbe.fixtureMutations.some(item => item.kind === 'calendar-event.create' && item.title === 'tea'));
    await eventForm.waitFor({ state: 'hidden' }); await home('solstice');
    result.cases.push('Solstice: Add to today opens real Calendar creator and commits a sample event');
    await recordProbe('solstice-information');

    await visit('orbital');
    await page.evaluate(() => { window.conceptThemeProbe.holdHue = true; window.conceptThemeProbe.holdSpotify = true; });
    await page.getByRole('button', { name: 'Activate Evening', exact: true }).tap();
    await page.getByText('Waiting for Hue…', { exact: true }).waitFor();
    assert(await page.getByRole('button', { name: 'All lights off', exact: true }).isDisabled());
    await page.evaluate(() => window.conceptThemeProbe.finishHue(false));
    await page.getByText('Hue did not confirm. Try again.', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.conceptThemeProbe.state().smartHome.lights[0].brightnessPercent), 65);
    await page.getByRole('button', { name: 'Activate Focus', exact: true }).tap();
    await page.getByText('Waiting for Hue…', { exact: true }).waitFor();
    await page.evaluate(() => window.conceptThemeProbe.finishHue(true));
    await page.waitForFunction(() => !document.querySelector('[aria-label="Activate Focus"]').disabled && document.querySelector('[aria-label="Room brightness"]').value === '90');
    await page.getByRole('button', { name: 'Play Spotify', exact: true }).tap();
    await page.getByText('Waiting for Spotify…', { exact: true }).waitFor(); assert(await page.getByRole('button', { name: 'Next Spotify track', exact: true }).isDisabled());
    await page.evaluate(() => window.conceptThemeProbe.finishSpotify(false));
    await page.getByText('Spotify did not confirm. Try again.', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.conceptThemeProbe.state().media.playbackState), 'paused');
    await page.getByRole('button', { name: 'Play Spotify', exact: true }).tap();
    await page.getByText('Waiting for Spotify…', { exact: true }).waitFor(); await page.evaluate(() => window.conceptThemeProbe.finishSpotify(true));
    await page.getByRole('button', { name: 'Pause Spotify', exact: true }).waitFor();
    result.cases.push('Orbital: Hue and Spotify show pending locks, retain confirmed state on failure, and update only after sample confirmation');
    await recordProbe('orbital-confirmations');

    await visit('studio');
    assert.equal(await page.evaluate(() => window.conceptThemeProbe.boardMutations.length), 0, 'Opening an empty Studio must not create Board records');
    const canvas = page.locator('[data-studio-board] .excalidraw canvas.interactive');
    const drawingCanvas = await canvas.count() ? canvas : page.locator('[data-studio-board] .excalidraw canvas').last();
    const bounds = await drawingCanvas.boundingBox();
    const x = bounds.x + bounds.width * .25, y = bounds.y + bounds.height * .36;
    await touchPoint('touchStart', x, y);
    for (let step = 1; step <= 16; step++) await touchPoint('touchMove', x + step * 8, y + Math.sin(step / 3) * 30);
    await touchPoint('touchEnd', x + 128, y);
    await page.waitForFunction(() => window.conceptThemeProbe.board().scenes['scene-studio-home-v1']?.elements.some(element => element.type === 'freedraw' && !element.isDeleted));
    const ink = await page.evaluate(() => window.conceptThemeProbe.board().scenes['scene-studio-home-v1'].elements.filter(element => !element.isDeleted));
    assert(ink[0].points.length >= 8, 'Real touch must produce multiple ink samples'); await active('today');
    await recordProbe('studio-real-touch');
    await page.screenshot({ path: resolve(output, 'studio-touch-ink.png') });
    await page.getByRole('button', { name: 'Media', exact: true }).tap(); await active('media'); await home('studio');
    assert.deepEqual(await page.evaluate(() => window.conceptThemeProbe.board().scenes['scene-studio-home-v1'].elements.filter(element => !element.isDeleted)), ink);
    await page.reload({ waitUntil: 'networkidle' }); await ready('studio');
    assert.deepEqual(await page.evaluate(() => window.conceptThemeProbe.board().scenes['scene-studio-home-v1'].elements.filter(element => !element.isDeleted)), ink);
    await page.getByRole('button', { name: 'Add note', exact: true }).tap();
    await keyboardType(page.getByLabel('Note text', { exact: true }), 'herbs');
    await page.getByRole('button', { name: 'Save note', exact: true }).tap();
    await page.waitForFunction(() => window.conceptThemeProbe.board().scenes['scene-studio-home-v1'].elements.some(element => element.type === 'text' && element.text === 'herbs' && !element.isDeleted));
    await recordProbe('studio-note');
    await page.reload({ waitUntil: 'networkidle' }); await ready('studio');
    assert(await page.evaluate(() => window.conceptThemeProbe.board().scenes['scene-studio-home-v1'].elements.some(element => element.type === 'text' && element.text === 'herbs' && !element.isDeleted)));
    await page.getByRole('button', { name: 'Open full Board', exact: true }).tap(); await active('board'); await home('studio');
    result.cases.push('Studio: real touch ink and keyboard note persist through route departure and reload; Expand opens the real Board');

    await page.getByRole('button', { name: 'Open quick settings', exact: true }).tap();
    const quick = page.getByRole('dialog', { name: 'Quick settings', exact: true }); await quick.waitFor();
    await quick.getByRole('button', { name: 'Close quick settings', exact: true }).tap(); await quick.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Open quick settings', exact: true }).tap(); await quick.waitFor();
    await quick.getByRole('button', { name: 'All settings', exact: true }).tap(); await active('settings'); await home('studio');
    result.cases.push('Studio: quick settings and Settings navigation remain available');
  }
  if (!visualOnly) {
    await visit('solstice');
    const before = await page.evaluate(() => window.conceptThemeProbe.layout());
    await page.getByRole('button', { name: 'Edit Home', exact: true }).tap();
    const editor = page.getByRole('region', { name: 'Edit Home widgets', exact: true }); await editor.waitFor();
    await page.getByRole('button', { name: 'Select Weather widget', exact: true }).tap();
    const resize = page.getByRole('button', { name: 'Resize bottom right Weather widget', exact: true });
    await resize.scrollIntoViewIfNeeded(); const bounds = await resize.boundingBox();
    const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
    await touchPoint('touchStart', x, y);
    for (let step = 1; step <= 8; step++) await touchPoint('touchMove', x - 180 * step / 8, y + 130 * step / 8);
    await touchPoint('touchEnd', x - 180, y + 130);
    await page.getByRole('region', { name: 'Custom Home widgets', exact: true }).waitFor();
    await editor.getByRole('button', { name: 'Save layout', exact: true }).tap(); await editor.waitFor({ state: 'hidden' });
    const arranged = await page.evaluate(() => window.conceptThemeProbe.layout());
    assert(arranged.themeLayouts.solstice.customized);
    assert.deepEqual(arranged.widgets, before.widgets, 'Legacy/global arrangement must not be changed by new theme editing');
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('region', { name: 'Custom Home widgets', exact: true }).waitFor();
    assert.deepEqual((await page.evaluate(() => window.conceptThemeProbe.layout())).themeLayouts.solstice, arranged.themeLayouts.solstice);
    await visit('orbital'); await ready('orbital');
    await page.goto(`${origin}/__concepts?theme=solstice`, { waitUntil: 'networkidle' });
    await page.getByRole('region', { name: 'Custom Home widgets', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Edit Home', exact: true }).tap(); await editor.waitFor();
    await editor.getByRole('button', { name: 'Use theme layout', exact: true }).tap();
    await editor.getByRole('button', { name: 'Save layout', exact: true }).tap(); await editor.waitFor({ state: 'hidden' }); await ready('solstice');
    assert.equal((await page.evaluate(() => window.conceptThemeProbe.layout())).themeLayouts.solstice.customized, false);
    result.cases.push('Solstice: real touch resizing persists independently, survives reload/theme switch, and restores authored layout without changing legacy arrangements');
  }
  result.probe = await page.evaluate(() => { const probe = window.conceptThemeProbe; return { externalWrites: probe.externalWrites, boardMutations: probe.boardMutations, boardSaves: probe.boardSaves.length, navigation: probe.navigation, unexpectedCalls: probe.unexpectedCalls }; });
  assert.deepEqual(result.probe.externalWrites, []); assert.deepEqual(result.errors, []); assert.deepEqual(result.blockedRequests, []); assert.deepEqual(result.failedResponses, []);
  result.verdict = 'PASS';
} catch (error) {
  result.failure = String(error.stack ?? error); process.exitCode = 1;
  result.diagnostics = await page?.evaluate(() => ({ text: document.body.innerText, route: document.querySelector('.portrait-shell')?.getAttribute('data-active-module'), board: window.conceptThemeProbe?.board(), mutations: window.conceptThemeProbe?.fixtureMutations })).catch(() => null);
  await page?.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {});
} finally {
  await browser?.close(); await server.close();
  await writeFile(resolve(output, visualOnly ? 'visual-result.json' : 'result.json'), JSON.stringify(result, null, 2));
}
console.log(JSON.stringify({ ...result, captures: result.captures.map(({ theme, path }) => ({ theme, path })), probes: result.probes.map(({ phase }) => phase) }, null, 2));
