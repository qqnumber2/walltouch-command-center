import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

// Real App, fake desktop boundary, no Electron/profile/account access. All
// network requests outside this temporary local Vite origin are denied.
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/purpose-themes-20260915/check');
const visualOnly = process.argv.includes('--visual-only');
const cinematic = process.argv.includes('--cinematic');
const selectedWidth = Number(process.argv.find(arg => arg.startsWith('--width='))?.split('=')[1] ?? 0);
const themes = ['voltage', 'stillwater', 'playhouse'];
const sizes = [{ width: 480, height: 840 }, { width: 948, height: 1659 }, { width: 1440, height: 2560 }].filter(size => selectedWidth ? size.width === selectedWidth : size.width >= 948);
assert(sizes.length, 'Supported --width values: 480, 948 or 1440');
const fixedNow = '2026-09-15T21:20:00.000Z';
const result = { verdict: 'FAIL', fixtureData: true, mode: visualOnly ? 'visual-only' : 'full', fixedNow, timeZone: 'America/New_York', viewports: sizes, cases: [], captures: [], probes: [], errors: [], consoleErrors: [], blockedRequests: [], failedResponses: [] };
const server = await createServer({ root, cacheDir: resolve(output, '.vite'), configFile: false, plugins: [react()], optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'zod', '@excalidraw/excalidraw'] }, define: { __WALLTOUCH_BUILD_PROFILE__: JSON.stringify('release') }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (request, response, next) => {
  if (request.url?.startsWith('/excalidraw/')) {
    const assetRoot = resolve(root, 'node_modules/@excalidraw/excalidraw/dist/prod');
    const path = resolve(assetRoot, decodeURIComponent(new URL(request.url, 'http://fixture').pathname.slice('/excalidraw/'.length)));
    if (!path.startsWith(assetRoot + sep)) { response.statusCode = 403; response.end(); return; }
    try { const bytes = await readFile(path); response.setHeader('Content-Type', path.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream'); response.end(bytes); } catch { response.statusCode = 404; response.end(); }
    return;
  }
  if (!request.url?.startsWith('/__purpose')) return next();
  response.setHeader('Content-Type', 'text/html');
  response.end(await server.transformIndexHtml(request.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="/scripts/fixtures/purpose-themes.tsx"></script></body></html>'));
});
let browser, page, context;
await mkdir(output, { recursive: true });
try {
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const viewport of sizes) {
    context = await browser.newContext({ hasTouch: true, viewport, deviceScaleFactor: 1, timezoneId: result.timeZone, serviceWorkers: 'block' });
    context.setDefaultTimeout(30000);
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
      result.blockedRequests.push(url.origin + url.pathname); return route.abort();
    });
    page = await context.newPage();
    await page.clock.setFixedTime(new Date(fixedNow));
    page.on('pageerror', error => result.errors.push({ width: viewport.width, message: error.message }));
    page.on('console', message => { if (message.type() === 'error') result.consoleErrors.push({ width: viewport.width, message: message.text() }); });
    page.on('response', response => { if (response.status() >= 400) result.failedResponses.push({ status: response.status(), url: response.url().replace(origin, '') }); });
    const touch = await context.newCDPSession(page);
    const composition = theme => page.locator(`[data-purpose-theme="${theme}"]`);
    async function touchPoint(type, x, y) {
      await touch.send('Input.dispatchTouchEvent', { type, touchPoints: ['touchEnd', 'touchCancel'].includes(type) ? [] : [{ x, y, id: 1, radiusX: 3, radiusY: 3, force: .7 }] });
      await page.evaluate(() => new Promise(done => requestAnimationFrame(done)));
    }
    async function active(route) {
      // Photos intentionally leaves the portrait shell for its immersive frame.
      if (route === 'photos') await page.getByRole('region', { name: 'Digital photo frame', exact: true }).waitFor();
      else await page.locator(`.portrait-shell[data-active-module="${route}"]`).waitFor();
    }
    async function ready(theme, motion = 'still') {
      await active('today'); await composition(theme).waitFor();
      await page.locator('[data-purpose-sample-label]').waitFor();
      await composition(theme).locator('[data-purpose-clock] [role="timer"]').waitFor();
      if (motion === 'still') {
        const scene = composition(theme).locator('img.purpose-scene'); await scene.waitFor();
        await scene.evaluate(async image => { await image.decode(); if (!image.naturalWidth || !image.naturalHeight) throw Error('Purpose scene failed to decode'); });
      }
      if (theme === 'playhouse') await page.waitForFunction(() => { const pen = document.querySelector('[aria-label="Draw with pen"]'); return Boolean(pen && !pen.disabled && document.querySelector('[data-studio-board] canvas.interactive')); });
      await page.getByRole('button', { name: 'Edit Home', exact: true }).waitFor();
      await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(image => image.decode())); await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); });
    }
    async function visit(theme, motion = 'still') { await page.goto(`${origin}/__purpose?theme=${theme}&motion=${motion}`, { waitUntil: 'networkidle', timeout: 120000 }); await ready(theme, motion); }
    async function home(theme) { await page.locator('[data-portrait-dock]').getByRole('button', { name: 'Home', exact: true }).tap(); await ready(theme); }
    async function recordProbe(phase) {
      const probe = await page.evaluate(() => { const p = window.purposeThemeProbe; return { sampleOnly: p.sampleOnly, externalWrites: p.externalWrites, unexpectedCalls: p.unexpectedCalls, information: p.fixtureMutations, hue: p.hueCommands, spotify: p.spotifyCommands, boardMutations: p.boardMutations, boardSaves: p.boardSaves.length, boardLoads: p.boardLoads, navigation: p.navigation }; });
      assert.equal(probe.sampleOnly, true); assert.deepEqual(probe.externalWrites, []); assert.deepEqual(probe.unexpectedCalls, []);
      result.probes.push({ width: viewport.width, phase, ...probe });
    }
    async function keyboardType(input, text) {
      await input.tap(); const keyboard = page.getByRole('region', { name: 'On-screen keyboard', exact: true }); await keyboard.waitFor();
      for (const character of text) await keyboard.getByRole('button', { name: character === ' ' ? 'Space' : 'Type ' + character, exact: true }).tap();
      assert.equal(await input.inputValue(), text);
      await keyboard.getByRole('button', { name: 'Hide keyboard', exact: true }).tap(); await keyboard.waitFor({ state: 'hidden' });
    }
    for (const theme of themes) {
      await visit(theme);
      const proof = await composition(theme).evaluate(node => {
        const bounds = el => el?.getBoundingClientRect().toJSON() ?? null;
        const visible = el => { const style = getComputedStyle(el), rect = el.getBoundingClientRect(); return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0; };
        const textOverflow = [...node.querySelectorAll('*')].filter(el => el instanceof HTMLElement && visible(el) && [...el.childNodes].some(child => child.nodeType === Node.TEXT_NODE && child.textContent.trim()) && el.scrollWidth > el.clientWidth + 3).map(el => ({ tag: el.tagName, className: el.className, text: el.textContent.slice(0, 100), bounds: bounds(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, overflow: getComputedStyle(el).overflowX, textOverflow: getComputedStyle(el).textOverflow }));
        const clockStyles = [...node.querySelectorAll('[data-purpose-clock], [data-purpose-clock] time, [data-purpose-clock] time > *')].map(el => {
          const style = getComputedStyle(el), matches = [];
          const scan = rules => { for (const rule of rules) { if (rule.selectorText && el.matches(rule.selectorText) && /font|display|grid|justify/.test(rule.style.cssText)) matches.push({ selector: rule.selectorText, css: rule.style.cssText }); if (rule.cssRules) scan(rule.cssRules); } };
          for (const sheet of document.styleSheets) { try { scan(sheet.cssRules); } catch {} }
          return { className: el.className, bounds: bounds(el), font: style.font, fontSize: style.fontSize, display: style.display, justifyContent: style.justifyContent, gridTemplateColumns: style.gridTemplateColumns, containerType: style.containerType, matches };
        });
        const date = node.querySelector('.purpose-clock-date');
        return { shell: bounds(node.closest('.portrait-shell')), composition: bounds(node), scene: bounds(node.querySelector('img.purpose-scene')), dock: bounds(document.querySelector('[data-portrait-dock]')), text: node.innerText, textOverflow, pageWidth: document.documentElement.scrollWidth, images: [...node.querySelectorAll('img')].map(image => ({ src: image.currentSrc, loaded: image.complete && image.naturalWidth > 0, width: image.naturalWidth, height: image.naturalHeight })), clock: node.querySelector('[role="timer"]')?.getAttribute('aria-label'), date: { bounds: bounds(date), text: date?.textContent, visible: date ? visible(date) : false, scrollWidth: date?.scrollWidth, clientWidth: date?.clientWidth }, clockStyles, nativeBoard: bounds(node.querySelector('[data-studio-board] canvas.interactive')) };
      });
      const path = resolve(output, `${viewport.width}-${theme}-home.png`);
      await page.screenshot({ path }); result.captures.push({ theme, viewport, path, proof });
      await writeFile(resolve(output, `${viewport.width}-${theme}-geometry.json`), JSON.stringify(proof, null, 2));
      assert(proof.images.length && proof.images.every(image => image.loaded), `${theme}: all rendered images must load`);
      assert(proof.shell.width <= viewport.width + 1 && proof.shell.height <= viewport.height + 1, `${theme}: shell must fit viewport`);
      if (viewport.width >= 620) {
        assert(proof.composition.width >= proof.shell.width * .95 && proof.scene.width >= proof.shell.width * .95, `${theme}: scene must fill actual portrait display width`);
        const dockCenter = proof.dock.top + proof.dock.height / 2;
        assert(dockCenter >= proof.composition.top + proof.composition.height * .88 - 1 && dockCenter <= proof.composition.bottom + 1, `${theme}: dock must stay on the composition's lower region`);
      } else {
        assert(proof.pageWidth <= viewport.width + 1, `${theme}: narrow page must not overflow horizontally`);
        assert(proof.date.visible && proof.date.bounds.left >= 0 && proof.date.bounds.right <= viewport.width + 1 && proof.date.bounds.top >= 0 && proof.date.bounds.bottom <= viewport.height, `${theme}: narrow date must remain visible inside the viewport`);
        assert(proof.date.scrollWidth <= proof.date.clientWidth + 2, `${theme}: narrow date must not clip horizontally`);
      }
      assert(proof.images.some(image => image.src.includes(`/${theme}/scene-master.webp`)), `${theme}: its own scene must render`);
      assert.deepEqual(proof.textOverflow.filter(item => !['hidden', 'clip', 'auto', 'scroll'].includes(item.overflow) && item.textOverflow !== 'ellipsis'), [], `${theme}: no uncontained horizontal text overflow`);
      if (viewport.width < 620) {
        const bottom = await composition(theme).evaluate(async node => {
          const scrollers = [];
          for (let parent = node; parent; parent = parent.parentElement) {
            if (parent.scrollHeight > parent.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(parent).overflowY)) {
              parent.scrollTop = parent.scrollHeight; scrollers.push(parent);
            }
          }
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
          const last = [...node.querySelectorAll('[data-purpose-widget]')].at(-1);
          const dock = document.querySelector('[data-portrait-dock]');
          const proof = { scroll: scrollers.map(el => ({ className: el.className, top: el.scrollTop, height: el.scrollHeight, clientHeight: el.clientHeight })), lastWidget: last?.getBoundingClientRect().toJSON(), dock: dock.getBoundingClientRect().toJSON(), dockBackground: getComputedStyle(dock).backgroundColor, dockFontSize: getComputedStyle(dock.querySelector('.dock-button')).fontSize };
          return proof;
        });
        await page.screenshot({ path: resolve(output, `${viewport.width}-${theme}-bottom.png`) });
        proof.narrowBottom = bottom;
        assert(bottom.scroll.some(item => item.top > 0), `${theme}: narrow Home must scroll`);
        assert(bottom.lastWidget.bottom <= bottom.dock.top + 1 && bottom.lastWidget.bottom > 0, `${theme}: last Home widget must remain reachable above dock`);
        assert(Number.parseFloat(bottom.dockFontSize) >= 12, `${theme}: narrow dock labels must remain readable`);
        await writeFile(resolve(output, `${viewport.width}-${theme}-geometry.json`), JSON.stringify(proof, null, 2));
      }
      result.cases.push(`${viewport.width} ${theme}: own scene and live clock, loaded artwork, portrait geometry and text-overflow audit`);
      await recordProbe(`${theme}-visual`);
    }
    if (!visualOnly) {
      await visit('voltage');
      await page.getByRole('button', { name: 'Open portfolio', exact: true }).waitFor();
      assert((await composition('voltage').innerText()).includes('248,930'), 'Voltage must show the sample portfolio value');
      await composition('voltage').locator('.today-portfolio-history svg').waitFor();
      await page.evaluate(() => { window.purposeThemeProbe.holdHue = true; window.purposeThemeProbe.holdSpotify = true; });
      await page.getByRole('button', { name: 'Activate Evening', exact: true }).tap();
      await page.getByText('Waiting for Hue…', { exact: true }).waitFor();
      assert(await page.getByRole('button', { name: 'All lights off', exact: true }).isDisabled());
      await page.evaluate(() => window.purposeThemeProbe.finishHue(false));
      await page.getByText('Hue did not confirm. Try again.', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.purposeThemeProbe.state().smartHome.rooms[0].brightnessPercent), 65);
      await page.getByRole('button', { name: 'Activate Focus', exact: true }).tap();
      await page.getByText('Waiting for Hue…', { exact: true }).waitFor(); await page.evaluate(() => window.purposeThemeProbe.finishHue(true));
      await page.waitForFunction(() => window.purposeThemeProbe.state().smartHome.rooms[0].brightnessPercent === 90 && !document.querySelector('[aria-label="Activate Focus"]').disabled);
      await page.getByRole('button', { name: 'Play Spotify', exact: true }).tap(); await page.getByText('Waiting for Spotify…', { exact: true }).waitFor();
      assert(await page.getByRole('button', { name: 'Next Spotify track', exact: true }).isDisabled());
      await page.evaluate(() => window.purposeThemeProbe.finishSpotify(false)); await page.getByText('Spotify did not confirm. Try again.', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.purposeThemeProbe.state().media.playbackState), 'paused');
      await page.getByRole('button', { name: 'Play Spotify', exact: true }).tap(); await page.getByText('Waiting for Spotify…', { exact: true }).waitFor();
      await page.evaluate(() => window.purposeThemeProbe.finishSpotify(true)); await page.getByRole('button', { name: 'Pause Spotify', exact: true }).waitFor();
      await recordProbe('voltage-confirmations');
      result.cases.push(`${viewport.width} Voltage: real Hue and Spotify controls lock while pending, preserve state after failure and update on confirmation; portfolio sample visible`);

      await visit('stillwater');
      await page.getByRole('button', { name: 'Open photo Sunday at the lake', exact: true }).tap(); await active('photos');
      await page.locator('.digital-photo-frame[data-photo-ready="true"]').waitFor();
      await page.getByRole('button', { name: 'Pause slideshow', exact: true }).tap();
      await page.locator('.digital-photo-frame[data-slideshow-playing="false"]').waitFor();
      await page.screenshot({ path: resolve(output, `${viewport.width}-stillwater-photo-frame.png`) });
      await page.getByRole('button', { name: 'Back to Home', exact: true }).tap(); await ready('stillwater');
      await page.getByRole('button', { name: 'Open recipe Garden pasta', exact: true }).tap(); await active('recipes');
      await page.locator('.recipe-detail').getByRole('heading', { name: 'Garden pasta', exact: true }).waitFor();
      await page.locator('.recipe-detail-image').evaluate(async image => image.decode()); await home('stillwater');
      await page.getByRole('button', { name: 'Open calendar item Garden delivery', exact: true }).tap(); await active('calendar');
      await page.locator('.calendar-route').getByText('Garden delivery', { exact: true }).first().waitFor(); await home('stillwater');
      await recordProbe('stillwater-real-routes');
      result.cases.push(`${viewport.width} Stillwater: family photo opens loaded real frame, recipe opens selected real recipe, calendar event opens Calendar`);

      await visit('playhouse');
      await page.locator('[data-calendar-mode-option="week"]').tap();
      await page.locator('[data-calendar-mode="week"] [role="grid"][aria-busy="false"]').waitFor();
      const date = page.getByRole('button', { name: 'Show calendar day 2026-09-16', exact: true });
      await date.tap(); await date.locator('xpath=self::*[@aria-pressed="true"]').waitFor(); await active('today');
      await page.screenshot({ path: resolve(output, `${viewport.width}-playhouse-calendar-week.png`) });
      await page.getByRole('button', { name: 'Open calendar item Garden delivery', exact: true }).tap(); await active('calendar');
      await page.getByRole('button', { name: 'September 16, 2026', exact: true }).locator('xpath=self::*[@aria-pressed="true"]').waitFor(); await home('playhouse');
      await page.locator('[data-calendar-mode-option="agenda"]').tap();
      await page.locator('[data-home-calendar-mode="agenda"]').waitFor();
      await page.getByRole('button', { name: 'Mark Water the herbs complete', exact: true }).tap();
      await page.getByRole('button', { name: 'Mark Water the herbs incomplete', exact: true }).waitFor(); await active('today');
      await page.getByRole('button', { name: 'Add task on Home', exact: true }).tap();
      const dialog = page.getByRole('dialog', { name: 'New task', exact: true }); await dialog.waitFor();
      await keyboardType(dialog.getByLabel('Task title', { exact: true }), 'basil');
      await dialog.getByRole('button', { name: 'Add task', exact: true }).tap(); await dialog.waitFor({ state: 'hidden' });
      await page.getByRole('button', { name: 'Mark basil complete', exact: true }).waitFor(); await active('today');
      assert(await page.evaluate(() => window.purposeThemeProbe.fixtureMutations.some(item => item.kind === 'task.create' && item.title === 'basil' && item.taskListId === 'sample-google')));
      assert.equal(await page.evaluate(() => window.purposeThemeProbe.boardMutations.length), 0, 'Opening empty Playhouse must not create Board data');
      const canvas = page.locator('[data-studio-board] canvas.interactive');
      await canvas.scrollIntoViewIfNeeded(); const box = await canvas.boundingBox(); assert(box);
      const x = box.x + box.width * .2, y = box.y + box.height * .45;
      await touchPoint('touchStart', x, y);
      for (let step = 1; step <= 16; step++) await touchPoint('touchMove', x + box.width * .025 * step, y + Math.sin(step / 3) * Math.min(25, box.height * .12));
      await touchPoint('touchEnd', x + box.width * .4, y);
      await page.waitForFunction(() => Object.values(window.purposeThemeProbe.board().scenes).some(scene => scene.elements.some(element => element.type === 'freedraw' && !element.isDeleted)));
      const ink = await page.evaluate(() => Object.entries(window.purposeThemeProbe.board().scenes).map(([id, scene]) => ({ id, elements: scene.elements.filter(element => !element.isDeleted) })).find(scene => scene.elements.some(element => element.type === 'freedraw')));
      assert(ink.elements.find(element => element.type === 'freedraw').points.length >= 8, 'Touch must produce genuine multi-point Board ink'); await active('today');
      await page.screenshot({ path: resolve(output, `${viewport.width}-playhouse-ink.png`) });
      await page.locator('[data-portrait-dock]').getByRole('button', { name: 'Media', exact: true }).tap(); await active('media'); await home('playhouse');
      await page.reload({ waitUntil: 'networkidle' }); await ready('playhouse');
      assert.deepEqual(await page.evaluate(id => window.purposeThemeProbe.board().scenes[id].elements.filter(element => !element.isDeleted), ink.id), ink.elements);
      await recordProbe('playhouse-ink-persistence');
      result.cases.push(`${viewport.width} Playhouse: date control selects the real date, inline tasks complete/add using touch keyboard, native Board ink persists across route departure and reload`);
    }
    if (cinematic) for (const theme of themes) {
      await visit(theme, 'cinematic');
      const video = composition(theme).locator(`[data-cinematic-background="${theme}"] video`);
      await video.waitFor(); await video.evaluate(async node => { if (node.readyState < 2) await new Promise((resolve, reject) => { node.addEventListener('loadeddata', resolve, { once: true }); node.addEventListener('error', reject, { once: true }); }); });
      const initial = await video.evaluate(node => ({ time: node.currentTime, frames: node.getVideoPlaybackQuality().totalVideoFrames }));
      await page.waitForFunction(({ theme, initial }) => { const node = document.querySelector(`[data-purpose-theme="${theme}"] video`); return node && !node.paused && node.currentTime > initial.time + .2 && node.getVideoPlaybackQuality().totalVideoFrames > initial.frames; }, { theme, initial });
      result.cases.push(`${viewport.width} ${theme}: cinematic media decoded and advanced real frames`);
    }
    await context.close(); context = undefined; page = undefined;
  }
  assert.deepEqual(result.errors, []); assert.deepEqual(result.consoleErrors, []); assert.deepEqual(result.blockedRequests, []); assert.deepEqual(result.failedResponses, []);
  result.verdict = 'PASS';
} catch (error) {
  result.failure = String(error.stack ?? error); process.exitCode = 1;
  result.diagnostics = await page?.evaluate(() => ({ text: document.body.innerText, route: document.querySelector('.portrait-shell')?.getAttribute('data-active-module'), board: window.purposeThemeProbe?.board(), mutations: window.purposeThemeProbe?.fixtureMutations })).catch(() => null);
  await page?.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {});
} finally {
  await context?.close(); await browser?.close(); await server.close();
  await writeFile(resolve(output, `${visualOnly ? 'visual-' : ''}${selectedWidth ? selectedWidth + '-' : ''}result.json`), JSON.stringify(result, null, 2));
}
console.log(JSON.stringify({ verdict: result.verdict, failure: result.failure, cases: result.cases, captures: result.captures.map(({ theme, viewport, path }) => ({ theme, width: viewport.width, path })), errors: result.errors, consoleErrors: result.consoleErrors, output }, null, 2));
