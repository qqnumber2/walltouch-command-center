import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/home-controls-20260915/browser');
const server = await createServer({ root, cacheDir: resolve(output, '.vite'), configFile: false, plugins: [react()], optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'zod'] }, define: { __WALLTOUCH_BUILD_PROFILE__: JSON.stringify('release') }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith('/__controls')) return next();
  response.setHeader('Content-Type', 'text/html');
  response.end(await server.transformIndexHtml(request.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="/scripts/fixtures/touch-home.tsx"></script></body></html>'));
});
const result = { verdict: 'FAIL', fixtureData: true, cases: [], errors: [], blockedRequests: [], geometry: [] };
let browser, page;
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
    result.blockedRequests.push(url.origin + url.pathname); return route.abort();
  });
  page = await context.newPage();
  page.on('pageerror', error => result.errors.push(error.message));
  const touch = await context.newCDPSession(page);
  async function point(type, x, y) {
    await touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(done)));
  }
  async function swipe(x, y, dy) {
    await point('touchStart', x, y);
    for (let step = 1; step <= 10; step++) await point('touchMove', x, y + dy * step / 10);
    await point('touchEnd', x, y + dy);
  }
  async function settledScroll(locator) {
    await locator.evaluate(node => new Promise(resolve => {
      let previous = node.scrollTop, stable = 0, frames = 0;
      const frame = () => { stable = Math.abs(node.scrollTop - previous) < .1 ? stable + 1 : 0; previous = node.scrollTop; if (stable >= 8 || ++frames >= 180) resolve(); else requestAnimationFrame(frame); };
      requestAnimationFrame(frame);
    }));
  }
  async function ready() {
    await page.getByRole('button', { name: 'Edit Home', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Add task on Home', exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector('[aria-label="Add task on Home"]').disabled);
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(img => img.decode().catch(() => {}))); });
  }
  await page.goto(origin + '/__controls?controls&theme=living-canopy', { waitUntil: 'networkidle', timeout: 120000 });
  await ready();
  await page.evaluate(() => localStorage.setItem('touch-home-layout', JSON.stringify({ version: 1, revision: 0, customized: true, tasksMode: 'tasks', calendarMode: 'week', widgets: [
    { id: 'clock', width: 2, height: 3, visible: true }, { id: 'weather', width: 2, height: 3, visible: true },
    { id: 'house', width: 4, height: 1, visible: true }, { id: 'tasks', width: 2, height: 3, visible: true }, { id: 'news', width: 2, height: 3, visible: true },
    { id: 'portfolio', width: 4, height: 3, visible: true }, { id: 'calendar', width: 4, height: 4, visible: true },
    ...['recipes', 'photos', 'spotify', 'ai'].map(id => ({ id, width: 2, height: 3, visible: false }))
  ] })));
  await page.reload({ waitUntil: 'networkidle' }); await ready();
  if (process.argv.includes('--diagnose-scroll')) {
    result.scrollTrials = [];
    for (const variant of ['fresh-boundary', 'no-intermediate-overflow', 'outer-auto', 'touch-auto', 'page-gap']) {
      await page.reload({ waitUntil: 'networkidle' }); await ready();
      await page.evaluate(variant => {
        const rows = document.querySelector('.home-tasks-rows'); rows.scrollTop = rows.scrollHeight;
        if (variant === 'no-intermediate-overflow') rows.closest('.home-widget-content').style.overflow = 'visible';
        if (variant === 'outer-auto') document.querySelector('.today-canvas').style.overscrollBehavior = 'auto';
        if (variant === 'touch-auto') { rows.style.touchAction = 'auto'; rows.closest('.home-widget-content').style.touchAction = 'auto'; }
      }, variant);
      const diagnosticRows = page.locator('.home-tasks-rows'); await settledScroll(diagnosticRows);
      const box = await diagnosticRows.boundingBox();
      await swipe(variant === 'page-gap' ? 6 : box.x + box.width - 8, box.y + box.height - 20, -160);
      await settledScroll(page.locator('.today-canvas'));
      result.scrollTrials.push(await page.evaluate(variant => ({ variant, page: document.querySelector('.today-canvas').scrollTop, rows: document.querySelector('.home-tasks-rows').scrollTop }), variant));
    }
    throw Error('Diagnostic-only run complete');
  }
  await page.screenshot({ path: resolve(output, 'canopy-home.png') });
  const task = page.locator('[data-home-widget="tasks"]');
  await task.screenshot({ path: resolve(output, 'home-tasks-widget.png') });
  const toolbar = task.locator('.home-tasks-toolbar');
  const taskBox = await task.boundingBox(), toolbarBox = await toolbar.boundingBox();
  assert(toolbarBox.height <= 58 && toolbarBox.height < taskBox.height * .25, 'Selector/add header must not take over a small widget');
  assert.equal(await task.locator('.home-task-check').count(), 12, 'Resizing must not discard remaining tasks');
  await page.getByRole('button', { name: 'Mark Water indoor plants complete', exact: true }).tap();
  await page.getByRole('button', { name: 'Mark Water indoor plants incomplete', exact: true }).waitFor();
  assert.equal(await page.locator('.portrait-shell').getAttribute('data-active-module'), 'today');
  result.cases.push('Small task header and independent committed completion stay on Home');

  await page.getByRole('button', { name: 'Add task on Home', exact: true }).tap();
  const dialog = page.getByRole('dialog', { name: 'New task', exact: true });
  await dialog.waitFor();
  await dialog.getByLabel('Task title', { exact: true }).tap();
  const keyboard = page.getByRole('region', { name: 'On-screen keyboard', exact: true });
  await keyboard.waitFor();
  for (const key of 'basil') await keyboard.getByRole('button', { name: 'Type ' + key, exact: true }).tap();
  assert.equal(await dialog.getByLabel('Task title', { exact: true }).inputValue(), 'basil');
  await page.screenshot({ path: resolve(output, 'home-add-touch-keyboard.png') });
  await keyboard.getByRole('button', { name: 'Hide keyboard', exact: true }).tap();
  await keyboard.waitFor({ state: 'hidden' });
  await dialog.getByRole('button', { name: 'Add task', exact: true }).tap();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Mark basil complete', exact: true }).waitFor();
  const created = await page.evaluate(() => window.touchHomeProbe.fixtureMutations.find(item => item.kind === 'task.create'));
  assert.equal(created.title, 'basil'); assert.equal(created.source, 'google'); assert.equal(created.taskListId, 'sample-google');
  result.cases.push('Touch-only keyboard creates Google-list sample task without navigation or account writes');

  if (!process.argv.includes('--visual-only')) {
  const rows = task.locator('.home-tasks-rows');
  await task.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    let parent = document.querySelector('[data-home-widget="tasks"]').parentElement;
    while (parent && !(parent.scrollHeight > parent.clientHeight + 5 && /auto|scroll/.test(getComputedStyle(parent).overflowY))) parent = parent.parentElement;
    window.homeScrollOwner = parent ?? document.scrollingElement;
  });
  assert(await page.evaluate(() => Boolean(window.homeScrollOwner)), 'Page must have a native scroll owner');
  const startPage = await page.evaluate(() => window.homeScrollOwner.scrollTop);
  const rowBox = await rows.boundingBox();
  await swipe(rowBox.x + rowBox.width - 8, rowBox.y + rowBox.height - 20, -100);
  await page.waitForFunction(() => document.querySelector('.home-tasks-rows').scrollTop > 30);
  await settledScroll(rows);
  assert(Math.abs(await page.evaluate(() => window.homeScrollOwner.scrollTop) - startPage) < 3, 'Inner swipe should not move page while widget can scroll');
  const endRows = await rows.evaluate(node => { node.scrollTop = node.scrollHeight; return node.scrollTop; });
  await settledScroll(rows);
  assert(endRows > 100);
  const edgeBox = await rows.boundingBox();
  await swipe(edgeBox.x + edgeBox.width - 8, edgeBox.y + edgeBox.height - 20, -100);
  await page.waitForFunction(before => window.homeScrollOwner.scrollTop > before + 20, startPage);
  result.cases.push('Real touch scrolls task rows first and chains to page at widget boundary');

  await page.evaluate(() => { window.homeScrollOwner.scrollTop = 0; document.querySelector('.home-tasks-rows').scrollTop = 0; });
  await swipe(6, 700, -200);
  await page.waitForFunction(() => window.homeScrollOwner.scrollTop > 40);
  assert.equal(await rows.evaluate(node => node.scrollTop), 0, 'A page-margin swipe must not scroll widget rows');
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('*')].filter(node => /auto|scroll/.test(getComputedStyle(node).overflowY) && getComputedStyle(node).scrollbarWidth !== 'none').length), 0);
  result.cases.push('Page-margin touch scrolls page, with all scrollbar tracks hidden');

  await page.locator('[aria-label="Home tasks widget shows"]').selectOption('lists');
  await page.getByRole('button', { name: 'Mark Basil complete', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Mark Basil complete', exact: true }).tap();
  await page.getByRole('button', { name: 'Mark Basil incomplete', exact: true }).waitFor();
  await page.locator('[aria-label="Home tasks widget shows"]').selectOption('reminders');
  await page.getByRole('button', { name: 'Mark Bring in the herbs complete', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Mark Bring in the herbs complete', exact: true }).tap();
  await page.getByRole('button', { name: 'Bring in the herbs completed', exact: true }).waitFor();
  result.cases.push('Lists and reminders can also be checked off directly on Home');
  await page.locator('[aria-label="Home tasks widget shows"]').selectOption('tasks');
  }

  for (const theme of ['bathysphere', 'living-canopy', 'colorful', 'open-house', 'techno', 'deep-space', 'deep-sea', 'fantasy', 'nature', 'signal-lattice', 'moonlit-archive', 'gallery-two', 'living-canopy-cinematic', 'aurora-falls-cinematic']) {
    await page.goto(origin + '/__controls?controls&theme=' + theme, { waitUntil: 'networkidle' }); await ready();
    const clock = page.locator('[data-home-widget="clock"]');
    const geometry = await clock.evaluate(node => {
      const bounds = node.getBoundingClientRect();
      const timer = node.querySelector('time').getBoundingClientRect();
      const date = node.querySelector('.today-hero-date').getBoundingClientRect();
      const frame = node.querySelector('.home-themed-clock-face').getBoundingClientRect();
      return { theme: node.querySelector('[data-clock-theme]').dataset.clockTheme, bounds: bounds.toJSON(), time: timer.toJSON(), date: date.toJSON(), frame: frame.toJSON(), family: getComputedStyle(node.querySelector('time')).fontFamily };
    });
    result.geometry.push(geometry);
    assert(geometry.time.left >= geometry.bounds.left && geometry.time.right <= geometry.bounds.right + 1 && geometry.date.bottom <= geometry.bounds.bottom + 1, `${theme} clock must fit its resized card`);
    if (theme === 'bathysphere') assert(Math.abs(geometry.frame.width - geometry.frame.height) < 1, 'Bathysphere clock must remain circular');
    if (['bathysphere', 'living-canopy', 'colorful', 'open-house'].includes(theme)) await page.screenshot({ path: resolve(output, theme + '-home.png') });
  }
  result.cases.push('All 14 custom theme clocks fit and retain theme identities; Bathysphere porthole stays circular');
  await page.evaluate(() => { const layout = JSON.parse(localStorage.getItem('touch-home-layout')); layout.widgets.find(item => item.id === 'tasks').width = 1; layout.widgets.find(item => item.id === 'clock').width = 1; layout.widgets.find(item => item.id === 'clock').height = 2; localStorage.setItem('touch-home-layout', JSON.stringify(layout)); });
  await page.goto(origin + '/__controls?controls&theme=bathysphere', { waitUntil: 'networkidle' }); await ready();
  assert.equal(await page.locator('.home-themed-clock-nameplate').isVisible(), false, 'Tiny porthole prioritizes live time/date over decorative name');
  const tinyClock = await page.locator('.bathysphere-clock-porthole').evaluate(node => ({ rim: node.getBoundingClientRect().bottom, date: node.querySelector('.today-hero-date').getBoundingClientRect().bottom }));
  assert(tinyClock.date <= tinyClock.rim - 14, 'Date must clear the inner brass rim in the smallest clock');
  await page.screenshot({ path: resolve(output, 'smallest-bathysphere-widgets.png') });
  await page.locator('[data-home-widget="tasks"]').screenshot({ path: resolve(output, 'smallest-task-widget.png') });
  for (const theme of ['living-canopy', 'bathysphere']) {
    await page.evaluate(() => localStorage.removeItem('touch-home-layout'));
    await page.goto(origin + '/__controls?controls&theme=' + theme, { waitUntil: 'networkidle' }); await ready();
    await page.screenshot({ path: resolve(output, theme + '-authored.png') });
    await page.getByRole('button', { name: 'Add task on Home', exact: true }).tap();
    const panel = page.getByRole('dialog', { name: 'New task', exact: true }); await panel.waitFor();
    const box = await panel.boundingBox();
    assert(box.y >= 0 && box.y + box.height <= 1281, 'Creator opened from a scrolled authored widget stays inside the viewport');
    await panel.getByRole('button', { name: 'Cancel new item', exact: true }).tap(); await panel.waitFor({ state: 'hidden' });
  }
  result.cases.push('Authored Canopy and Bathysphere keep their theme layout and usable viewport-anchored Home creator');
  assert.equal(await page.evaluate(() => window.touchHomeProbe.externalWrites.length), 0);
  assert.deepEqual(result.errors, []); assert.deepEqual(result.blockedRequests, []);
  result.verdict = 'PASS';
} catch (error) {
  result.failure = String(error.stack ?? error); process.exitCode = 1;
  result.scrollDebug = await page?.evaluate(() => {
    const chain = []; let node = document.querySelector('.home-tasks-rows');
    while (node) { const style = getComputedStyle(node); chain.push({ tag: node.tagName, className: node.className, scrollTop: node.scrollTop, height: node.clientHeight, scrollHeight: node.scrollHeight, overflow: style.overflowY, overscroll: style.overscrollBehaviorY, touch: style.touchAction, pointer: style.pointerEvents }); node = node.parentElement; }
    return { chain, trace: window.touchHomeTrace, owner: window.homeScrollOwner?.className };
  }).catch(() => null);
  await page?.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {});
}
finally { await browser?.close(); await server.close(); await writeFile(resolve(output, 'result.json'), JSON.stringify(result, null, 2)); }
console.log(JSON.stringify(result, null, 2));
