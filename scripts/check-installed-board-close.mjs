import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { _electron as electron } from 'playwright-core';
import { readDrawingScenes } from './installed-board-check.mjs';

assert(process.argv.includes('--personal-data'), 'Requires authorized isolated profile copy');
const root = resolve(import.meta.dirname, '..');
const candidate = process.argv.includes('--packaged-candidate');
const quit = process.argv.includes('--quit');
const executablePath = candidate ? join(root, 'release/win-unpacked/WallTouch Command Center.exe')
  : join(process.env.LOCALAPPDATA, 'Programs/walltouch-command-center/WallTouch Command Center.exe');
const profile = await mkdtemp(join(tmpdir(), 'wt-close-'));
const source = join(process.env.APPDATA, 'walltouch-command-center');
for (const name of ['Local State', 'settings.json', 'home-layout.json', 'home-widgets.json', 'custom-apps.json', 'auth', 'data', 'weather']) {
  if (await stat(join(source, name)).catch(() => null)) await cp(join(source, name), join(profile, name), { recursive: true, errorOnExist: true });
}
const output = join(root, 'artifacts/board-close', `${candidate ? 'candidate' : 'installed'}-${quit ? 'quit' : 'window'}`);
await mkdir(output, { recursive: true });
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_RENDERER_URL;
let app, page;
const result = { verdict: 'FAIL', candidate, quit, isolatedProfile: true };
async function launch() {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`], env, timeout: 30000 });
  const identity = await app.evaluate(({ app }) => ({ version: app.getVersion(), path: app.getPath('userData'), packaged: app.isPackaged, exe: app.getPath('exe') }));
  assert.equal(resolve(identity.path).toLowerCase(), resolve(profile).toLowerCase());
  assert.equal(resolve(identity.exe).toLowerCase(), resolve(executablePath).toLowerCase());
  assert(identity.packaged);
  result.version = identity.version;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    for (const page of app.windows()) {
      if (await page.evaluate(() => Boolean(window.wallTouch?.flushBoard)).catch(() => false)) {
        page.setDefaultTimeout(15000);
        await page.locator('[data-active-module="today"]').waitFor();
        // Consume the display-wake contact on non-interactive window chrome,
        // not on the first stroke or a test setup action.
        await page.mouse.click(2, 2);
        return page;
      }
    }
    await new Promise(resolveWait => setTimeout(resolveWait, 100));
  }
  throw new Error('Shell not ready');
}
try {
  page = await launch();
  await page.waitForFunction(async () => (await window.wallTouch.getGoogleConnection()).account.state === 'connected');
  await page.evaluate(() => window.wallTouch.navigate('board'));
  await page.locator('[data-active-module="board"]').waitFor();
  const initialPages = page.getByRole('navigation', { name: 'Board pages' });
  const initialPageName = await initialPages.locator('[aria-pressed="true"]').innerText();
  await initialPages.getByRole('button', { name: 'New page', exact: true }).press('Enter');
  await page.waitForFunction(previous => document.querySelector('.board-page-rail button[aria-pressed="true"]')?.textContent !== previous, initialPageName);
  await page.getByRole('button', { name: 'Add to Board', exact: true }).press('Enter');
  await page.getByRole('dialog', { name: 'Add to Board' }).getByRole('button', { name: 'New note', exact: true }).press('Enter');
  const noteTitle = `Close check ${Date.now()}`;
  await page.getByRole('textbox', { name: 'Note title', exact: true }).fill(noteTitle);
  await page.waitForFunction(async title => (await window.wallTouch.getSnapshot()).board.document.items.some(item => item.kind === 'note' && item.title === title), noteTitle);
  await page.evaluate(() => window.wallTouch.flushBoard());
  const handle = await app.browserWindow(page);
  if (process.argv.includes('--invalid')) {
    await page.getByRole('textbox', { name: 'Note title', exact: true }).fill('');
    if (quit) await app.evaluate(({ app }) => { setImmediate(() => app.quit()); });
    else await handle.evaluate(window => { setImmediate(() => window.close()); });
    await page.getByRole('alert').filter({ hasText: 'Finish the current Board text edit' }).waitFor();
    assert.equal(await page.getByRole('textbox', { name: 'Note title', exact: true }).inputValue(), '');
    await page.getByRole('textbox', { name: 'Note title', exact: true }).fill(noteTitle);
    result.failedSaveKeptWindowEditable = true;
  }
  const text = 'The final words typed immediately before closing must survive.';
  const start = Date.now();
  await page.getByRole('textbox', { name: 'Note body', exact: true }).fill(text);
  result.fillToCloseRequestMs = Date.now() - start;
  assert(result.fillToCloseRequestMs < 500, 'Reproduction must close before the 600ms debounce');
  const closed = app.waitForEvent('close', { timeout: 20000 });
  if (quit) await app.evaluate(({ app }) => { setImmediate(() => app.quit()); });
  else await handle.evaluate(window => { setImmediate(() => window.close()); });
  await closed;
  app = undefined;
  page = await launch();
  const stored = await page.evaluate(async title => (await window.wallTouch.getSnapshot()).board.document.items.find(item => item.kind === 'note' && item.title === title), noteTitle);
  result.finalDraftRestored = stored?.body === text;
  assert.equal(stored?.body, text, 'Closing immediately must save the renderer draft before teardown');
  if (process.argv.includes('--drawing')) {
    await page.evaluate(() => window.wallTouch.navigate('board'));
    await page.waitForFunction(async () => (await window.wallTouch.getSnapshot()).activeRoute === 'board' && Boolean(document.querySelector('.board-view[aria-busy="false"]')));
    const pages = page.getByRole('navigation', { name: 'Board pages' });
    const previousPage = await pages.locator('[aria-pressed="true"]').innerText();
    await pages.getByRole('button', { name: 'New page', exact: true }).press('Enter');
    await page.waitForFunction(previous => document.querySelector('.board-page-rail button[aria-pressed="true"]')?.textContent !== previous, previousPage);
    await page.getByRole('group', { name: 'Board mode', exact: true }).getByRole('button', { name: 'Draw', exact: true }).press('Enter');
    const canvas = page.locator('.excalidraw canvas.interactive');
    await canvas.waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="Drawing mode"] button')].some(button => button.textContent === 'Draw' && button.getAttribute('aria-pressed') === 'true'));
    const baseline = new Set(Object.values(await readDrawingScenes(page)).flat().map(item => item.id));
    const windowHandle = await app.browserWindow(page);
    const box = await canvas.boundingBox();
    assert(box && box.width > 400 && box.height > 400);
    const x = box.x + box.width * .3;
    const y = box.y + box.height * .4;
    await page.evaluate(() => {
      window.__closeInkEvents = [];
      for (const kind of ['pointerdown', 'pointermove', 'pointerup']) document.addEventListener(kind, event => {
        if (event.buttons || kind === 'pointerup') window.__closeInkEvents.push({ kind, target: event.target.tagName, canvas: !!event.target.closest?.('.excalidraw'), x: event.clientX, y: event.clientY });
      }, { capture: true });
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 30; i++) await page.mouse.move(x + i * 6, y + Math.sin(i / 4) * 60);
    await page.screenshot({ path: join(output, 'held-stroke.png') });
    await page.mouse.up();
    result.inkEvents = await page.evaluate(() => window.__closeInkEvents);
    const drawingClosed = app.waitForEvent('close', { timeout: 20000 });
    if (quit) await app.evaluate(({ app }) => { setImmediate(() => app.quit()); });
    else await windowHandle.evaluate(window => { setImmediate(() => window.close()); });
    await drawingClosed;
    app = undefined;
    page = await launch();
    const added = Object.values(await readDrawingScenes(page)).flat().filter(item => !baseline.has(item.id) && item.type === 'freedraw' && !item.isDeleted);
    assert.equal(added.length, 1, 'Final stroke must survive immediate close');
    assert.equal(added[0].points.length, 32, 'Every point including pointer-up must survive close');
    result.drawingRestored = true;
    result.drawingPointsRestored = added[0].points.length;
  }
  result.verdict = 'PASS';
} catch (error) {
  result.error = error.message;
  if (page && !page.isClosed()) {
    result.visibleAlerts = await page.getByRole('alert').allTextContents().catch(() => []);
    await page.screenshot({ path: join(output, 'failure.png') }).catch(() => undefined);
  }
  process.exitCode = 1;
} finally {
  await app?.close().catch(() => undefined);
  await writeFile(join(output, 'results.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  const child = relative(resolve(tmpdir()), resolve(profile));
  assert(!child.startsWith('..') && child.startsWith('wt-close-'));
  await rm(profile, { recursive: true, force: true });
}
