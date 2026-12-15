import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

// Actual App, isolated browser-only desktop boundary. No owner profile/account
// is opened; every request beyond this ephemeral localhost origin is blocked.
const root = resolve(import.meta.dirname, '..');
const tag = process.argv.find(arg => arg.startsWith('--tag='))?.split('=')[1];
assert(!tag || /^[a-z0-9-]+$/i.test(tag), '--tag must be an alphanumeric label');
const output = resolve(root, 'artifacts/reference-themes-20260916/check', tag ?? '.');
const width = Number(process.argv.find(arg => arg.startsWith('--width='))?.split('=')[1] ?? 948);
const viewport = ({ 948: { width: 948, height: 1659 }, 1440: { width: 1440, height: 2560 } })[width];
assert(viewport, 'Supported --width values: 948 or 1440');
const fixedNow = '2026-09-15T23:50:00.000Z';
const themes = ['voltage', 'stillwater', 'playhouse'];
const result = { verdict: 'FAIL', fixtureData: true, fixedNow, timeZone: 'America/New_York', viewport, captures: [], cases: [], probes: [], errors: [], consoleErrors: [], blockedRequests: [], failedResponses: [], failures: [] };
await mkdir(output, { recursive: true });
const referenceFixture = {
  name: 'reference-fixture-clock', enforce: 'pre',
  transform(source, id) {
    if (!id.split('?')[0].replaceAll('\\', '/').endsWith('/scripts/fixtures/purpose-themes.tsx')) return;
    // Authored reference labels are mock data, not owner information. Keep the
    // fake boundary/sample note and tailor its titles/weather before App mounts.
    const referenceData = `
const referenceTheme = snapshot.settings.visualTheme;
const referenceEvents = referenceTheme === 'voltage'
  ? [{ title: 'Movie night', location: 'Media Room', hour: '00:30', day: '16' }]
  : [{ title: 'Dinner at home', location: referenceTheme === 'stillwater' ? 'In the kitchen' : 'At home', hour: '22:00', day: '15' },
    { title: referenceTheme === 'stillwater' ? 'Read and unwind' : 'Movie night in', location: 'Living room', hour: '00:30', day: '16' }];
events.splice(0, 1, ...referenceEvents.map((event, index) => {
  const startAt = '2026-09-' + event.day + 'T' + event.hour + ':00.000Z';
  return { ...eventBase, id: 'sample-reference-' + index, title: event.title, location: event.location, startAt, endAt: new Date(Date.parse(startAt) + 3600000).toISOString() };
}));
tasks.tasks[0].taskListLabel = referenceTheme === 'voltage' ? 'Terrace' : referenceTheme === 'playhouse' ? 'Kitchen' : 'Backyard';
tasks.tasks[1].taskListLabel = referenceTheme === 'playhouse' ? 'Outside' : 'Personal';
tasks.tasks[2].taskListLabel = 'Groceries';
if (referenceTheme === 'voltage') {
  snapshot.today.weather = { ...snapshot.today.weather!, category: 'rain', temperatureF: 68, apparentTemperatureF: 68, isDay: false, weatherCode: 61, dailyForecast: [
    { date: '2026-09-16', weatherCode: 61, highF: 72, lowF: 60, precipitationProbability: null },
    { date: '2026-09-17', weatherCode: 2, highF: 75, lowF: 61, precipitationProbability: null },
    { date: '2026-09-18', weatherCode: 0, highF: 76, lowF: 62, precipitationProbability: null }
  ] };
  snapshot.smartHome.rooms[0].name = 'Living Room';
  snapshot.media.currentItem = { ...snapshot.media.currentItem!, title: 'Midnight Drive', subtitle: 'Luna Vale', durationSeconds: 260 };
  snapshot.media.progressSeconds = 102; snapshot.media.playbackState = 'playing';
} else if (referenceTheme === 'stillwater') {
  snapshot.today.weather = { ...snapshot.today.weather!, category: 'clear', temperatureF: 72, apparentTemperatureF: 72, isDay: false, weatherCode: 0 };
  snapshot.media.currentItem = { ...snapshot.media.currentItem!, title: 'Rain garden · Ambient mix', subtitle: 'Stillwater Sessions' };
  snapshot.media.playbackState = 'playing';
  snapshot.smartHome.scenes[1].name = 'Reading';
} else {
  snapshot.media.currentItem = { ...snapshot.media.currentItem!, title: 'Evening groove', subtitle: 'Luna Fields', durationSeconds: 252 };
  snapshot.media.progressSeconds = 94;
}
projectInformation();
`;
    return source.replaceAll('21:20:00.000Z', '23:50:00.000Z')
      .replace("const layoutKey =", referenceData + "\nconst layoutKey =");
  }
};
console.log('START reference check: preparing isolated Vite server');
const server = await createServer({ root, cacheDir: resolve(output, '.vite-home'), configFile: false, plugins: [referenceFixture, react()], optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'zod'], exclude: ['@excalidraw/excalidraw'] }, define: { __WALLTOUCH_BUILD_PROFILE__: JSON.stringify('release') }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith('/__reference')) return next();
  response.setHeader('Content-Type', 'text/html');
  response.end(await server.transformIndexHtml(request.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="/scripts/fixtures/purpose-themes.tsx"></script></body></html>'));
});
let browser, context, page;
try {
  await server.listen();
  console.log('START reference check: local server listening; launching isolated headless Edge');
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  context = await browser.newContext({ viewport, hasTouch: true, deviceScaleFactor: 1, timezoneId: result.timeZone, serviceWorkers: 'block' });
  context.setDefaultTimeout(20000);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    result.blockedRequests.push(url.origin + url.pathname); return route.abort();
  });
  page = await context.newPage();
  await page.clock.setFixedTime(new Date(fixedNow));
  page.on('pageerror', error => result.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') result.consoleErrors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) result.failedResponses.push({ status: response.status(), url: response.url().replace(origin, '') }); });
  const composition = theme => page.locator(`[data-purpose-theme="${theme}"]`);
  async function visit(theme, motion) {
    await page.goto(`${origin}/__reference?theme=${theme}&motion=${motion}`, { waitUntil: 'networkidle', timeout: 120000 });
    await page.locator('.portrait-shell[data-active-module="today"]').waitFor();
    await composition(theme).waitFor();
    await page.locator('[data-purpose-sample-label]').waitFor();
    await composition(theme).locator('[data-purpose-clock] [role="timer"]').waitFor();
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(image => image.decode())); await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); });
  }
  async function probe(phase) {
    const data = await page.evaluate(() => {
      const p = window.purposeThemeProbe;
      return { sampleOnly: p.sampleOnly, externalWrites: p.externalWrites, unexpectedCalls: p.unexpectedCalls, information: p.fixtureMutations, hue: p.hueCommands, spotify: p.spotifyCommands, navigation: p.navigation, calendarReads: p.calendarReads };
    });
    assert.equal(data.sampleOnly, true); assert.deepEqual(data.externalWrites, []); assert.deepEqual(data.unexpectedCalls, []);
    result.probes.push({ phase, ...data });
  }
  async function geometry(theme) {
    return composition(theme).evaluate(node => {
      const bounds = el => el?.getBoundingClientRect().toJSON() ?? null;
      const visible = el => { const s = getComputedStyle(el), r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
      const styleSelectors = ['.reference-dial', 'svg.reference-dial-face', '.purpose-clock-time', '.purpose-clock-time > small', '.purpose-clock-date', '.concept-media-progress', '.concept-media-progress progress', '.concept-media-open', '.concept-media-open img', '.concept-media-open .concept-album-empty', '.home-tasks-rows', '.home-task-row'];
      const computedProperties = ['display', 'position', 'width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'left', 'right', 'top', 'bottom', 'fontFamily', 'fontSize', 'lineHeight', 'gridArea', 'gridTemplateColumns', 'gridTemplateRows', 'alignItems', 'justifyContent', 'objectFit', 'overflow', 'overflowX', 'overflowY', 'whiteSpace', 'transform', 'opacity', 'visibility', 'padding', 'margin', 'boxSizing'];
      const styles = styleSelectors.flatMap(selector => [...node.querySelectorAll(selector)].map(el => {
        const computed = getComputedStyle(el), matching = [];
        const scan = (rules, source, conditions = []) => {
          for (const rule of rules) {
            if (rule.selectorText) {
              try { if (el.matches(rule.selectorText)) matching.push({ source, selector: rule.selectorText, css: rule.style.cssText, conditions }); } catch { /* Ignore selectors unsupported by Element.matches. */ }
            }
            if (rule.cssRules) scan(rule.cssRules, source, rule.conditionText ? [...conditions, rule.conditionText] : conditions);
          }
        };
        for (const sheet of document.styleSheets) { try { scan(sheet.cssRules, sheet.href ?? 'inline'); } catch { /* A non-readable stylesheet cannot supply diagnostic rules. */ } }
        return { requestedSelector: selector, tag: el.tagName, className: el.getAttribute('class'), bounds: bounds(el), visible: visible(el), computed: Object.fromEntries(computedProperties.map(property => [property, computed[property]])), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, inline: el.getAttribute('style'), matching };
      }));
      const overflow = [...node.querySelectorAll('*')].filter(el => el instanceof HTMLElement && visible(el) && [...el.childNodes].some(child => child.nodeType === Node.TEXT_NODE && child.textContent.trim()) && el.scrollWidth > el.clientWidth + 3).map(el => ({ tag: el.tagName, className: el.className, text: el.textContent.slice(0, 100), bounds: bounds(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, overflow: getComputedStyle(el).overflowX, textOverflow: getComputedStyle(el).textOverflow }));
      return { shell: bounds(node.closest('.portrait-shell')), composition: bounds(node), scene: bounds(node.querySelector('.purpose-scene, [data-cinematic-background]')), clock: { bounds: bounds(node.querySelector('[data-purpose-clock]')), label: node.querySelector('[role="timer"]')?.getAttribute('aria-label') }, date: { bounds: bounds(node.querySelector('.purpose-clock-date')), text: node.querySelector('.purpose-clock-date')?.textContent }, widgets: [...node.querySelectorAll('[data-purpose-widget]')].map(el => ({ kind: el.getAttribute('data-purpose-widget'), bounds: bounds(el) })), dock: bounds(document.querySelector('[data-portrait-dock]')), page: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight }, text: node.innerText, overflow, styles, images: [...node.querySelectorAll('img')].map(image => ({ src: image.currentSrc, loaded: image.complete && image.naturalWidth > 0, width: image.naturalWidth, height: image.naturalHeight })) };
    });
  }
  async function capture(theme, motion) {
    const path = resolve(output, `${width}-${theme}-${motion}.png`);
    const proof = await geometry(theme);
    await page.screenshot({ path });
    const reference = resolve(root, `docs/theme-art/references/concepts/${theme}-approved.png`);
    const referenceBytes = await sharp(reference).resize(viewport.width, viewport.height, { fit: 'fill' }).png().toBuffer();
    const renderBytes = await readFile(path);
    const montage = resolve(output, `${width}-${theme}-${motion}-comparison.png`);
    await sharp({ create: { width: viewport.width * 2, height: viewport.height, channels: 4, background: '#111' } }).composite([{ input: referenceBytes, left: 0, top: 0 }, { input: renderBytes, left: viewport.width, top: 0 }]).png().toFile(montage);
    const geometryPath = resolve(output, `${width}-${theme}-${motion}-geometry.json`);
    await writeFile(geometryPath, JSON.stringify(proof, null, 2));
    result.captures.push({ theme, motion, path, reference, montage, geometryPath, proof });
    await writeFile(resolve(output, `${width}-progress.json`), JSON.stringify(result, null, 2));
    console.log(`CAPTURE ${theme} ${motion}: ${path}\nCOMPARISON ${montage}`);
    assert(proof.images.every(image => image.loaded), `${theme}: images decode`);
    assert(proof.shell.width <= viewport.width + 1 && proof.shell.height <= viewport.height + 1, `${theme}: shell fits viewport`);
    assert(proof.page.width <= viewport.width + 1, `${theme}: no horizontal page overflow`);
    assert(proof.clock.label?.includes('7:50'), `${theme}: reference clock reads 7:50 PM`);
    const uncontained = proof.overflow.filter(item => !['hidden', 'clip', 'auto', 'scroll'].includes(item.overflow) && item.textOverflow !== 'ellipsis');
    if (uncontained.length) result.failures.push({ phase: `${theme}-${motion}-geometry`, message: 'Uncontained horizontal text overflow', details: uncontained });
    await probe(`${theme}-${motion}`);
  }
  for (const theme of themes) {
    for (const motion of ['still', 'cinematic']) {
      try {
        await visit(theme, motion);
        if (motion === 'cinematic') {
          const video = composition(theme).locator(`[data-cinematic-background="${theme}"] video`);
          await video.waitFor();
          await video.evaluate(async node => { if (node.readyState < 2) await new Promise((done, reject) => { node.addEventListener('loadeddata', done, { once: true }); node.addEventListener('error', reject, { once: true }); }); });
          const initial = await video.evaluate(node => ({ time: node.currentTime, frames: node.getVideoPlaybackQuality().totalVideoFrames }));
          await page.waitForFunction(({ theme, initial }) => { const node = document.querySelector(`[data-purpose-theme="${theme}"] video`); return node && !node.paused && node.currentTime > initial.time + .2 && node.getVideoPlaybackQuality().totalVideoFrames > initial.frames; }, { theme, initial });
          result.cases.push(`${theme}: cinematic clip decoded and advanced actual frames`);
        }
        await capture(theme, motion);
        result.cases.push(`${theme} ${motion}: actual App screenshot, reference comparison, geometry, isolated-boundary probe`);
      } catch (error) {
        result.failures.push({ phase: `${theme}-${motion}`, message: String(error.stack ?? error) });
        await page.screenshot({ path: resolve(output, `${width}-${theme}-${motion}-failure.png`) }).catch(() => {});
      }
    }
  }
  const touch = await context.newCDPSession(page);
  async function dial(label, expectedCommand) {
    const control = page.getByRole('slider', { name: label, exact: true });
    await control.waitFor(); assert(await control.isEnabled(), `${label}: enabled`);
    const before = Number(await control.inputValue());
    const box = await control.boundingBox(); assert(box);
    const x = box.x + box.width * .7, y = box.y + box.height * .15;
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + box.width * .12, y: y + box.height * .1, id: 1 }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForFunction(({ expectedCommand, before }) => {
      const p = window.purposeThemeProbe, command = p[expectedCommand].at(-1), state = p.state();
      if (!command) return false;
      return expectedCommand === 'hueCommands'
        ? command.kind === 'set-group' && command.brightnessPercent !== before && state.smartHome.rooms[0].brightnessPercent === command.brightnessPercent
        : command.kind === 'volume' && command.volumePercent !== before && state.media.volumePercent === command.volumePercent;
    }, { expectedCommand, before });
    assert(await control.isEnabled(), `${label}: unlocked after confirmation`);
    await page.locator('.portrait-shell[data-active-module="today"]').waitFor();
  }
  for (const check of [
    { name: 'Playhouse weekday and tasks', run: async () => {
      await visit('playhouse', 'still');
      const before = await composition('playhouse').locator('.reference-calendar-events').innerText();
      const date = page.getByRole('button', { name: 'Open calendar for 2026-09-17', exact: true });
      await date.tap(); await date.locator('xpath=self::*[@aria-pressed="true"]').waitFor();
      await page.locator('.portrait-shell[data-active-module="today"]').waitFor();
      const after = await composition('playhouse').locator('.reference-calendar-events').innerText();
      assert.notEqual(before, after); assert(after.includes('Dinner with friends'));
      await page.getByRole('button', { name: 'Mark Water the herbs complete', exact: true }).tap();
      await page.getByRole('button', { name: 'Mark Water the herbs incomplete', exact: true }).waitFor();
      await page.locator('.portrait-shell[data-active-module="today"]').waitFor();
      await page.screenshot({ path: resolve(output, `${width}-playhouse-touch-state.png`) }); await probe('playhouse-touch');
    } },
    { name: 'Voltage Hue brightness touch dial', run: async () => { await visit('voltage', 'still'); await dial('Room brightness', 'hueCommands'); await probe('voltage-touch-dial'); } },
    { name: 'Playhouse Spotify volume touch dial', run: async () => { await visit('playhouse', 'still'); await dial('Spotify volume', 'spotifyCommands'); await probe('playhouse-touch-dial'); } }
  ]) {
    try { await check.run(); result.cases.push(check.name); }
    catch (error) { result.failures.push({ phase: check.name, message: String(error.stack ?? error) }); }
  }
  assert.deepEqual(result.errors, []); assert.deepEqual(result.consoleErrors, []); assert.deepEqual(result.blockedRequests, []); assert.deepEqual(result.failedResponses, []);
  result.verdict = result.failures.length ? 'FAIL' : 'PASS';
  if (result.verdict === 'FAIL') process.exitCode = 1;
} catch (error) {
  result.failures.push({ phase: 'runner', message: String(error.stack ?? error) }); process.exitCode = 1;
} finally {
  await context?.close(); await browser?.close(); await server.close();
  await writeFile(resolve(output, `${width}-result.json`), JSON.stringify(result, null, 2));
}
console.log(JSON.stringify({ verdict: result.verdict, cases: result.cases, failures: result.failures, errors: result.errors, consoleErrors: result.consoleErrors, captures: result.captures.map(({ theme, motion, path, montage, geometryPath }) => ({ theme, motion, path, montage, geometryPath })), output }, null, 2));
