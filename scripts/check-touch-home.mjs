import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

// Real Chromium touch gestures against App; only the IPC data boundary is a
// deterministic fixture. No owner account, provider write, or network access.
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/mobile-ui-20260915/browser');
const server = await createServer({ root, cacheDir: resolve(output, '.vite'), configFile: false, plugins: [react()], optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'zod'] }, define: { __WALLTOUCH_BUILD_PROFILE__: JSON.stringify('release') }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith('/__touch-home')) return next();
  response.setHeader('Content-Type', 'text/html');
  response.end(await server.transformIndexHtml(request.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="/scripts/fixtures/touch-home.tsx"></script></body></html>'));
});
let browser, page, touch;
const result = { verdict: 'FAIL', fixtureData: true, errors: [], cases: [], blockedRequests: [] };
await mkdir(output, { recursive: true });
try {
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1440, height: 2560 }, serviceWorkers: 'block' });
  context.setDefaultTimeout(15000);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'data:') return route.continue();
    result.blockedRequests.push(url.origin + url.pathname);
    return route.abort();
  });
  page = await context.newPage();
  page.on('pageerror', error => result.errors.push(error.message));
  touch = await context.newCDPSession(page);
  async function point(type, x, y) {
    await touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => done())));
  }
  async function gesture(x, y, dx, dy, end = 'touchEnd') {
    await point('touchStart', x, y);
    for (let step = 1; step <= 8; step++) await point('touchMove', x + dx * step / 8, y + dy * step / 8);
    await point(end, x + dx, y + dy);
  }
  async function route(id) {
    await page.evaluate(id => window.wallTouch.navigate(id), id);
    await page.locator(`[data-active-module="${id}"]`).waitFor();
  }
  async function calendar(mode) {
    const picker = page.locator(`[data-calendar-mode-option="${mode}"]`);
    await picker.tap();
    await page.waitForFunction(mode => JSON.parse(localStorage.getItem('touch-home-layout') ?? '{}').calendarMode === mode, mode);
    assert.equal(await page.locator('.portrait-shell').getAttribute('data-active-module'), 'today', 'Mode taps stay on Home');
    assert.equal(await picker.getAttribute('aria-pressed'), 'true');
    if (mode !== 'agenda') await page.locator(`[data-calendar-mode="${mode}"] [role="grid"][aria-busy="false"]`).waitFor();
  }
  async function screenshot(name) { await page.screenshot({ path: resolve(output, name + '.png'), fullPage: true }); }
  async function home() {
    await route('today');
    await page.getByRole('button', { name: 'Edit Home', exact: true }).waitFor();
  }
  await page.goto(origin + '/__touch-home', { waitUntil: 'networkidle', timeout: 60000 });
  await home();
  await calendar('week');
  assert.equal(await page.getByRole('gridcell').count(), 7);
  await page.getByRole('button', { name: 'Open calendar item Team planning', exact: true }).waitFor();
  await page.getByText('1:00 PM – 2:00 PM', { exact: true }).waitFor();
  await screenshot('canopy-week');
  await page.locator('.home-calendar-grid-view').screenshot({ path: resolve(output, 'calendar-detail.png') });
  await page.getByRole('button', { name: 'Show calendar day 2026-09-16', exact: true }).tap();
  await page.getByText('6:00 PM – 7:00 PM', { exact: true }).waitFor();
  assert.equal(await page.locator('.portrait-shell').getAttribute('data-active-module'), 'today', 'Selecting a day stays inside Home widget');
  for (const date of ['2026-09-18', '2026-09-19']) {
    await page.getByRole('button', { name: 'Show calendar day ' + date, exact: true }).tap();
    await page.getByRole('button', { name: 'Open calendar item Weekend away', exact: true }).waitFor();
    await page.getByText('All day', { exact: true }).waitFor();
  }
  await page.getByRole('button', { name: 'Today', exact: true }).tap();
  assert(await page.locator('.home-calendar-date').evaluateAll(nodes => nodes.every(node => node.getBoundingClientRect().width >= node.parentElement.getBoundingClientRect().width * .75)), 'Date headers must span their cells, not inherit old agenda row columns');
  await calendar('month');
  assert.equal(await page.getByRole('gridcell').count(), 42);
  assert.equal(await page.getByRole('button', { name: 'Open calendar item Weekend away', exact: true }).count(), 3, 'All-day exclusive end does not spill into Monday');
  await screenshot('canopy-month');
  await page.getByRole('button', { name: 'Next month', exact: true }).tap();
  const future = page.getByRole('button', { name: 'Open calendar item October planning', exact: true });
  await future.waitFor(); await future.tap();
  await page.locator('[data-active-module="calendar"]').waitFor();
  await page.getByRole('heading', { name: 'Monday, October 12', exact: true }).waitFor();
  await page.waitForFunction(() => window.touchHomeProbe.spotifySurfaces.at(-1) === 'hidden');
  await page.getByRole('button', { name: 'Open quick settings', exact: true }).tap();
  await page.getByRole('dialog', { name: 'Quick settings', exact: true }).waitFor();
  await page.waitForFunction(() => window.touchHomeProbe.spotifySurfaces.at(-1) === 'today');
  await page.getByRole('button', { name: 'Close quick settings', exact: true }).tap();
  await page.waitForFunction(() => window.touchHomeProbe.spotifySurfaces.at(-1) === 'hidden');
  result.cases.push('Quick Settings activates existing Spotify polling on Calendar and restores hidden ownership on close');
  result.cases.push('Week/month dates, multi-day exclusive end, and detail event beyond Home agenda');
  await home();
  assert.equal(await page.locator('[data-calendar-mode-option="month"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('touch-home-layout')).customized), false);
  await calendar('agenda');

  // Pull starts on the visible in-app control, never the Windows screen edge.
  const edge = await page.getByRole('button', { name: 'Open quick settings', exact: true }).boundingBox();
  assert(edge);
  assert(edge.y >= 32, 'Quick Settings is inset from Windows edge gestures');
  await gesture(edge.x + edge.width / 2, edge.y + edge.height / 2, 0, 150);
  const quick = page.getByRole('dialog', { name: 'Quick settings', exact: true });
  await quick.waitFor();
  await quick.getByRole('radio', { name: 'Subtle', exact: true }).tap();
  await page.waitForFunction(() => localStorage.getItem('touch-home-sound') === 'subtle');
  await screenshot('quick-settings');
  await quick.getByRole('button', { name: 'Close quick settings', exact: true }).tap();
  await quick.waitFor({ state: 'hidden' });
  result.cases.push('Real touch inset pull opens quick settings and sound preference saves');
  for (const [name, id] of [['All settings', 'settings'], ['Connections', 'settings'], ['Photos', 'photos'], ['Media', 'media'], ['Lights', 'home-control']]) {
    await page.getByRole('button', { name: 'Open quick settings', exact: true }).tap();
    await quick.waitFor();
    await quick.getByRole('button', { name, exact: true }).tap();
    await page.locator(`[data-active-module="${id}"]`).waitFor();
    await quick.waitFor({ state: 'hidden' });
    // Photo-frame mode intentionally has no shell tab; reset between destinations.
    await home();
  }
  result.cases.push('Every quick destination and explicit open/close controls respond to real touch');
  await home();

  // Find an unclaimed gutter (never inject a target or remove protection).
  const start = await page.locator('.route-swipe-region').evaluate(region => {
    const r = region.getBoundingClientRect();
    for (let y = Math.max(80, r.top + 80); y < Math.min(innerHeight - 160, r.bottom); y += 30) {
      for (const x of [r.left + 12, r.right - 12, r.left + r.width * .5]) {
        const hit = document.elementFromPoint(x, y);
        if (hit && region.contains(hit) && !hit.closest('button,a,input,select,textarea,label,[role="button"],[data-wt-contact-owner]')) return { x, y };
      }
    }
    throw Error('No unclaimed route swipe start');
  });
  const dockBefore = await page.locator('[data-portrait-dock]').boundingBox();
  const swipeX = start.x > 720 ? start.x : 1100;
  await point('touchStart', swipeX, start.y);
  for (let step = 1; step <= 6; step++) await point('touchMove', swipeX - 90 * step, start.y + step);
  const peek = await page.locator('[data-route-page="media"]').boundingBox();
  assert(peek && peek.x > 0 && peek.x < 1440 - 100, 'Actual neighboring Media page must be visible before release');
  assert.equal(await page.locator('.portrait-shell').getAttribute('data-active-module'), 'today');
  assert.equal(await page.locator('[data-route-page="media"]').getAttribute('inert'), '');
  await screenshot('mid-swipe-home-media');
  await point('touchEnd', swipeX - 540, start.y + 6);
  await page.locator('[data-active-module="media"]').waitFor();
  await page.locator('[data-route-pager-phase="idle"]').waitFor();
  assert.deepEqual(await page.locator('[data-portrait-dock]').boundingBox(), dockBefore, 'Dock stays fixed');
  await page.getByRole('textbox', { name: 'Search Spotify', exact: true }).fill('keep this music search');
  await page.evaluate(() => { window.retainedSearchInput = document.querySelector('[aria-label="Search Spotify"]'); });
  await route('home-control');
  await route('media');
  assert.equal(await page.getByRole('textbox', { name: 'Search Spotify', exact: true }).inputValue(), 'keep this music search');
  assert(await page.evaluate(() => document.querySelector('[aria-label="Search Spotify"]') === window.retainedSearchInput), 'Media input DOM persists across page changes');
  assert.equal(await page.evaluate(() => window.touchHomeProbe.spotifySurfaces.at(-1)), 'media', 'Only active page owns Spotify polling');
  result.cases.push('Real touch shows adjacent page while dragging, snaps with stationary dock, and preserves Media input state');
  await home();
  await point('touchStart', swipeX, start.y);
  await point('touchMove', swipeX - 180, start.y);
  await point('touchCancel', 0, 0);
  await page.locator('[data-route-pager-phase="idle"]').waitFor();
  assert.equal(await page.locator('.portrait-shell').getAttribute('data-active-module'), 'today');
  assert(Math.abs((await page.locator('[data-route-page="today"]').boundingBox()).x) < 2, 'Cancelled page drag snaps back to Home');
  result.cases.push('Touch cancellation returns Home to its original position without navigating');

  // Hold a widget's heading; release must not open its native tool.
  const heading = page.locator('.today-task-list .today-module-heading').first();
  const holdBox = await heading.boundingBox();
  assert(holdBox);
  await point('touchStart', holdBox.x + 30, holdBox.y + 20);
  await page.getByRole('region', { name: 'Edit Home widgets', exact: true }).waitFor();
  await point('touchEnd', holdBox.x + 30, holdBox.y + 20);
  assert.equal(await page.locator('.portrait-shell').getAttribute('data-active-module'), 'today');
  assert.equal(await page.locator('.home-widget-picker select').inputValue(), 'tasks');
  const authored = page.locator('[data-authored-widget="tasks"]');
  const before = await authored.boundingBox();
  const handle = page.getByRole('button', { name: 'Resize bottom Tasks widget', exact: true });
  await handle.scrollIntoViewIfNeeded();
  let hb = await handle.boundingBox(); assert(hb);
  await point('touchStart', hb.x + hb.width / 2, hb.y + hb.height / 2);
  await point('touchMove', hb.x + hb.width / 2, hb.y + hb.height / 2 + 220);
  assert((await authored.boundingBox()).height > before.height + 100, 'Authored resize preview changes before release');
  await point('touchCancel', 0, 0);
  assert(Math.abs((await authored.boundingBox()).height - before.height) < 2, 'Cancelled resize restores original shape');
  hb = await handle.boundingBox(); assert(hb);
  await gesture(hb.x + hb.width / 2, hb.y + hb.height / 2, 0, 240);
  await page.locator('[data-home-widget="tasks"][data-widget-height]').waitFor();
  await screenshot('touch-widget-editing');
  await page.getByRole('button', { name: 'Save layout', exact: true }).tap();
  await page.getByText('Layout saved', { exact: true }).waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('touch-home-layout')));
  assert(saved.customized);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('[data-home-widget="tasks"][data-widget-height]').waitFor();
  assert.equal(await page.locator('[data-home-widget="tasks"]').getAttribute('data-widget-height'), String(saved.widgets.find(widget => widget.id === 'tasks').height));
  result.cases.push('Long press selects widget without opening; live resize previews, cancellation restores, committed size survives reload');
  await calendar('week');
  const compactTime = page.locator('[data-home-widget="calendar"] .home-calendar-day-details .home-calendar-event-copy small').first();
  await compactTime.scrollIntoViewIfNeeded();
  assert.equal(await compactTime.innerText(), '1:00 PM – 2:00 PM');
  assert(await compactTime.evaluate(node => { const b = node.getBoundingClientRect(); const card = node.closest('.home-widget-card').getBoundingClientRect(); return getComputedStyle(node).display !== 'none' && parseFloat(getComputedStyle(node).fontSize) >= 16 && b.top >= card.top && b.bottom <= card.bottom; }), 'Compact week retains visible, readable complete time range');
  await screenshot('compact-week');
  await calendar('agenda');
  const compactAgendaEntry = page.locator('[data-home-widget="calendar"] .today-dense-action').first();
  await compactAgendaEntry.scrollIntoViewIfNeeded();
  assert(await compactAgendaEntry.evaluate(node => { const b = node.getBoundingClientRect(); const rows = node.closest('.today-dense-rows').getBoundingClientRect(); return b.height >= 44 && b.top >= rows.top - 1 && b.bottom <= rows.bottom + 1; }), 'Default two-row Agenda must retain a readable, unclipped event');
  await screenshot('compact-agenda');
  result.cases.push('Default compact Agenda keeps its next event fully readable');
  await calendar('month');
  await page.getByRole('button', { name: 'Edit Home', exact: true }).tap();
  await page.locator('.home-widget-picker select').selectOption('calendar');
  await page.getByRole('button', { name: 'Half width', exact: true }).tap();
  await page.getByRole('button', { name: 'Save layout', exact: true }).tap();
  await page.getByText('Layout saved', { exact: true }).waitFor();
  const resized = await page.evaluate(() => JSON.parse(localStorage.getItem('touch-home-layout')));
  await page.getByRole('button', { name: 'Undo layout', exact: true }).tap();
  await page.waitForFunction(previous => { const next = JSON.parse(localStorage.getItem('touch-home-layout')); return next.revision > previous.revision && next.widgets.find(w => w.id === 'calendar').width === 4; }, resized);
  assert.equal(await page.locator('[data-calendar-mode-option="month"]').getAttribute('aria-pressed'), 'true', 'Undo arrangement preserves current calendar mode');
  result.cases.push('Undo layout restores saved arrangement while preserving current calendar mode');
  await page.getByRole('button', { name: 'Edit Home', exact: true }).tap();
  await page.locator('.home-widget-picker select').selectOption('calendar');
  await page.getByRole('button', { name: 'Half width', exact: true }).tap();
  await page.getByRole('button', { name: 'Save layout', exact: true }).tap();
  await page.getByText('Layout saved', { exact: true }).waitFor();
  const count = page.locator('[data-home-widget="calendar"] .home-calendar-count').first();
  await count.scrollIntoViewIfNeeded();
  assert(await count.evaluate(node => { const b = node.getBoundingClientRect(); const cell = node.closest('.home-calendar-day').getBoundingClientRect(); return b.top >= cell.top && b.bottom <= cell.bottom && b.left >= cell.left && b.right <= cell.right; }), 'Compact calendar keeps event count inside visible date cell');
  await screenshot('compact-month');
  result.cases.push('Half-width minimum-height month retains visible event counts');

  // Restore only this synthetic layout and verify differently authored themes.
  for (const [theme, width, height] of [['open-house', 1440, 2560], ['colorful', 1440, 2560], ['living-canopy', 720, 1280]]) {
    await page.evaluate(() => localStorage.removeItem('touch-home-layout'));
    await page.setViewportSize({ width, height });
    await page.goto(origin + '/__touch-home?theme=' + theme, { waitUntil: 'networkidle' });
    await calendar('month');
    const grids = page.getByRole('grid', { name: 'Month calendar', exact: true });
    assert.equal(await grids.count(), 1, 'One actionable calendar per authored Home');
    const overflow = await grids.evaluate(grid => ({ width: grid.clientWidth, scroll: grid.scrollWidth, cells: [...grid.querySelectorAll('[role="gridcell"]')].map(cell => ({ width: cell.clientWidth, scroll: cell.scrollWidth })) }));
    assert(overflow.scroll <= overflow.width + 2 && overflow.cells.every(cell => cell.scroll <= cell.width + 2), 'Calendar fits available width: ' + JSON.stringify({ theme, width, overflow }));
    await screenshot(`${theme}-${width}-month`);
    result.cases.push(`${theme} ${width}px: one month grid, no cell overflow`);
    await calendar('week');
    await page.getByText('1:00 PM – 2:00 PM', { exact: true }).waitFor();
    await screenshot(`${theme}-${width}-week`);
    if (width === 720) {
      const before = await page.evaluate(() => [...document.querySelectorAll('*')].reduce((sum, node) => sum + node.scrollTop, 0));
      await gesture(12, 950, 0, -500);
      await page.waitForFunction(before => [...document.querySelectorAll('*')].reduce((sum, node) => sum + node.scrollTop, 0) > before + 50, before);
      assert.equal(await page.locator('.portrait-shell').getAttribute('data-active-module'), 'today');
      result.cases.push('Real vertical touch scroll reaches lower Home content without page navigation');
      await route('media');
      const scroller = page.locator('[data-route-page="media"] [data-route-scroll-owner="true"]');
      const retainedScroll = await scroller.evaluate(node => { node.scrollTop = 140; return node.scrollTop; });
      assert(retainedScroll > 50, 'Media has natural vertically scrollable content at touch-display width');
      await route('home-control');
      await route('media');
      assert.equal(await scroller.evaluate(node => node.scrollTop), retainedScroll, 'Media scroll position survives leaving and returning');
      result.cases.push('Media retains vertical scroll position when switching pages');
    }
  }
  // Controlled provider-boundary response; never sends playback to a real account.
  await page.goto(origin + '/__touch-home?theme=living-canopy&music=1', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open quick settings', exact: true }).tap();
  await quick.getByText('Quiet afternoon', { exact: true }).waitFor();
  await quick.getByRole('button', { name: 'Pause Spotify', exact: true }).tap();
  await quick.getByText('Waiting for Spotify…', { exact: true }).waitFor();
  assert(await quick.getByRole('button', { name: 'Pause Spotify', exact: true }).isDisabled());
  await quick.screenshot({ path: resolve(output, 'quick-now-playing-pending.png') });
  await page.evaluate(() => window.touchHomeProbe.finishPlayback(false));
  await quick.getByRole('alert').waitFor();
  assert.equal(await quick.locator('.today-spotify-mini').getAttribute('data-playback-state'), 'playing');
  await quick.getByRole('button', { name: 'Pause Spotify', exact: true }).tap();
  await quick.getByText('Waiting for Spotify…', { exact: true }).waitFor();
  await page.evaluate(() => window.touchHomeProbe.finishPlayback(true));
  await quick.getByRole('button', { name: 'Play Spotify', exact: true }).waitFor();
  assert.equal(await page.locator('.portrait-shell').getAttribute('data-active-module'), 'today');
  assert.deepEqual(await page.evaluate(() => window.touchHomeProbe.playbackCommands), [{ kind: 'pause' }, { kind: 'pause' }]);
  await quick.screenshot({ path: resolve(output, 'quick-now-playing.png') });
  result.cases.push('Quick Settings shows current music, guards pending transport, displays failed confirmation and allows retry without navigation');
  await quick.getByRole('button', { name: 'Close quick settings', exact: true }).tap();
  await quick.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Edit Home', exact: true }).tap();
  await page.getByRole('button', { name: 'Add Spotify', exact: true }).tap();
  await page.getByRole('button', { name: 'Save layout', exact: true }).tap();
  await page.getByText('Layout saved', { exact: true }).waitFor();
  const topControls = await Promise.all(['Undo layout', 'Open quick settings', 'Edit Home'].map(name => page.getByRole('button', { name, exact: true }).boundingBox()));
  for (let a = 0; a < topControls.length; a++) for (let b = a + 1; b < topControls.length; b++) {
    const left = topControls[a], right = topControls[b]; assert(left && right);
    assert(left.x + left.width <= right.x || right.x + right.width <= left.x || left.y + left.height <= right.y || right.y + right.height <= left.y, 'Top touch controls do not overlap at720px');
  }
  assert(await page.getByText('Layout saved', { exact: true }).evaluate(node => {
    const range = document.createRange(); range.selectNodeContents(node);
    return range.getBoundingClientRect().top >= 112;
  }), 'Save feedback appears below the top controls');
  await screenshot('narrow-layout-undo');
  const mini = page.locator('[data-home-widget="spotify"]');
  assert.equal(await mini.getAttribute('data-widget-height'), '1');
  await mini.getByRole('button', { name: 'Play Spotify', exact: true }).tap();
  await mini.getByRole('status').waitFor();
  await page.evaluate(() => window.touchHomeProbe.finishPlayback(false));
  const compactError = mini.getByRole('alert');
  await compactError.waitFor();
  assert(await compactError.evaluate(node => { const a = node.getBoundingClientRect(), b = node.closest('.home-widget-card').getBoundingClientRect(); return a.top >= b.top && a.bottom <= b.bottom && a.left >= b.left && a.right <= b.right; }), 'One-row Spotify error stays inside visible widget');
  await mini.screenshot({ path: resolve(output, 'compact-playback-error.png') });
  await page.getByRole('button', { name: 'Undo layout', exact: true }).tap();
  await page.locator('[data-home-widget="spotify"]').waitFor({ state: 'hidden' });
  result.cases.push('One-row music feedback remains visible; 720px Undo/Edit/Quick controls do not overlap and touch undo restores theme layout');
  assert.deepEqual(await page.evaluate(() => window.touchHomeProbe.externalWrites), []);
  assert.deepEqual(result.errors, []);
  result.verdict = 'PASS';
} catch (error) {
  result.failure = error.stack;
  if (page) {
    result.touchTrace = await page.evaluate(() => window.touchHomeTrace).catch(() => []);
    await page.screenshot({ path: resolve(output, 'failure.png'), fullPage: true }).catch(() => {});
    await writeFile(resolve(output, 'failure-dom.html'), await page.content().catch(() => ''));
  }
  process.exitCode = 1;
} finally {
  await writeFile(resolve(output, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  await browser?.close();
  await server.close();
}
