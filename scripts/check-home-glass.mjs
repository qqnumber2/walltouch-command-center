import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

// Render real Home code with local sample data; never use the owner profile.
const root = resolve(import.meta.dirname, '..');
const baseline = process.argv.includes('--before');
const nightOnly = process.argv.includes('--night-only');
const output = resolve(root, 'artifacts/home-glass-20260915', baseline ? 'before' : nightOnly ? 'after-night' : 'after');
const server = await createServer({ root, cacheDir: resolve(output, '.vite'), configFile: false, plugins: [react()], optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'zod'] }, define: { __WALLTOUCH_BUILD_PROFILE__: JSON.stringify('release') }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith('/__glass')) return next();
  response.setHeader('Content-Type', 'text/html');
  response.end(await server.transformIndexHtml(request.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="/scripts/fixtures/touch-home.tsx"></script></body></html>'));
});
const result = { verdict: 'FAIL', fixtureData: true, cases: [], errors: [], blockedRequests: [], materials: [] };
let browser;
await mkdir(output, { recursive: true });
try {
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 720, height: 1280 }, serviceWorkers: 'block' });
  context.setDefaultTimeout(25000);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'data:') return route.continue();
    result.blockedRequests.push(url.origin + url.pathname);
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', error => result.errors.push(error.message));
  for (const [theme, custom, scheme = 'day'] of [['living-canopy', true], ['living-canopy', false], ['colorful', true], ['colorful', true, 'night'], ['open-house', true], ['open-house', false], ['gallery-two', false], ['deep-space', true]]) {
    if (nightOnly && scheme !== 'night') continue;
    await page.goto(origin + '/__glass?theme=' + theme + '&scheme=' + scheme, { waitUntil: 'networkidle', timeout: 60000 });
    await page.evaluate(custom => {
      localStorage.removeItem('touch-home-layout');
      if (custom) localStorage.setItem('touch-home-layout', JSON.stringify({ version: 1, revision: 0, customized: true, tasksMode: 'tasks', calendarMode: 'week', widgets: [
        { id: 'clock', width: 2, height: 2, visible: true }, { id: 'weather', width: 2, height: 2, visible: true },
        { id: 'house', width: 4, height: 1, visible: true }, { id: 'calendar', width: 4, height: 4, visible: true },
        { id: 'tasks', width: 2, height: 3, visible: true }, { id: 'portfolio', width: 2, height: 3, visible: true },
        ...['news', 'recipes', 'photos', 'spotify', 'ai'].map(id => ({ id, width: 2, height: 3, visible: false }))
      ] }));
    }, custom);
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Edit Home', exact: true }).waitFor();
    if (custom) await page.locator('[data-home-widget="calendar"]').waitFor();
    assert.equal(await page.getByText(/Home layout could not be loaded/).count(), 0);
    console.log('Capturing', theme, custom ? 'custom' : 'authored');
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(img => img.decode().catch(() => {}))); });
    if (!custom) {
      await page.locator('[data-calendar-mode-option="week"]').tap();
    }
    await page.getByRole('button', { name: 'Open calendar item Team planning', exact: true }).waitFor();
    const name = `${theme}-${custom ? 'custom' : 'authored'}${scheme === 'night' ? '-night' : ''}`;
    await page.screenshot({ path: resolve(output, name + '.png') });
    const materials = await page.locator('.home-widget-card:not([data-home-widget="clock"]):not([data-home-widget="weather"]), .canopy-paper, .canopy-household-ribbons, .home-calendar-event, .home-calendar-date[aria-pressed="true"]').evaluateAll(nodes => nodes.map(node => {
      const style = getComputedStyle(node);
      const probe = document.createElement('canvas').getContext('2d');
      probe.fillStyle = style.backgroundColor; probe.fillRect(0, 0, 1, 1);
      return { selector: node.className, alpha: probe.getImageData(0, 0, 1, 1).data[3] / 255, opacity: style.opacity, color: style.color, background: style.backgroundImage, blur: style.backdropFilter };
    }));
    result.materials.push({ name, materials });
    if (scheme === 'night') {
      const elevated = await page.locator('.widget-home').evaluate(node => getComputedStyle(node).getPropertyValue('--wt-surfaceElevated').trim());
      assert.equal(elevated, '#f2eafa', 'Prism dark ink must retain a light pressed surface');
    }
    if (!baseline && custom) {
      assert(materials.every(m => m.alpha <= .37), `${name}: Home cards and inner calendar controls should be light glass, not stacked solid fills`);
      assert(materials.every(m => m.opacity === '1'), `${name}: keep content opacity intact`);
    }
    await page.getByRole('button', { name: 'Show calendar day 2026-09-16', exact: true }).tap();
    await page.getByText('6:00 PM – 7:00 PM', { exact: true }).waitFor();
    assert.equal(await page.locator('.portrait-shell').getAttribute('data-active-module'), 'today');
    result.cases.push(`${name}: renders with art, full-strength content, and touch day selection`);
  }
  await page.getByRole('button', { name: 'Open quick settings', exact: true }).tap();
  await page.getByRole('dialog', { name: 'Quick settings', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Close quick settings', exact: true }).tap();
  await page.getByRole('dialog', { name: 'Quick settings', exact: true }).waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Edit Home', exact: true }).tap();
  await page.getByRole('region', { name: 'Edit Home widgets', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Save layout', exact: true }).tap();
  await page.getByText('Layout unchanged', { exact: true }).waitFor();
  await page.getByRole('region', { name: 'Edit Home widgets', exact: true }).waitFor({ state: 'hidden' });
  result.cases.push('Quick Settings and Edit Home open and close with touch without altering the saved layout');
  await page.emulateMedia({ forcedColors: 'active' });
  const forced = await page.locator('[data-home-widget="tasks"]').evaluate(node => getComputedStyle(node).backgroundColor);
  assert.equal(forced, 'rgb(255, 255, 255)', 'High contrast retains solid system surfaces');
  result.cases.push('Forced-colors retains solid readable cards');
  assert.deepEqual(result.errors, []); assert.deepEqual(result.blockedRequests, []);
  result.verdict = 'PASS';
} catch (error) { result.failure = String(error.stack ?? error); process.exitCode = 1; }
finally { await browser?.close(); await server.close(); await writeFile(resolve(output, 'result.json'), JSON.stringify(result, null, 2)); }
console.log(JSON.stringify({ ...result, materials: undefined }, null, 2));
