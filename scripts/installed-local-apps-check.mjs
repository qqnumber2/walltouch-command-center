import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// capturePage forwards to one webContents and can omit sibling native views.
// Capture only this app's exact window source, never the desktop or other apps.
export async function captureLocalAppWindow(app, page, path) {
  const window = await app.browserWindow(page);
  const id = await window.evaluate(shell => shell.id);
  const png = await app.evaluate(async ({ BrowserWindow, desktopCapturer, screen }, windowId) => {
    const shell = BrowserWindow.fromId(windowId);
    if (!shell || !shell.isVisible()) throw new Error('WallTouch capture window is unavailable');
    const bounds = shell.getBounds();
    const scale = screen.getDisplayMatching(bounds).scaleFactor;
    const sourceId = shell.getMediaSourceId();
    const sources = await desktopCapturer.getSources({ types: ['window'], fetchWindowIcons: false,
      thumbnailSize: { width: Math.round(bounds.width * scale), height: Math.round(bounds.height * scale) } });
    const source = sources.find(candidate => candidate.id === sourceId);
    if (!source || source.thumbnail.isEmpty()) throw new Error('Exact WallTouch window capture unavailable');
    return source.thumbnail.toPNG().toString('base64');
  }, id);
  await writeFile(path, Buffer.from(png, 'base64'));
}

// Run only in check-installed-app's explicitly isolated profile.
export async function checkInstalledLocalApps(app, page, output) {
  const window = await app.browserWindow(page);
  const errors = [];
  const results = [];
  const observeChild = child => {
    if (child !== page) child.on('pageerror', error => errors.push({ url: child.url(), message: error.message, stack: error.stack }));
  };
  app.context().pages().forEach(observeChild);
  app.context().on('page', observeChild);
  const windowCount = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  async function route(label, id) {
    const target = id === 'today' ? page.getByRole('navigation', { name: 'WallTouch apps', exact: true }) : page;
    await target.getByRole('button', { name: label, exact: true }).click();
    await page.locator(`[data-active-module="${id}"]`).waitFor();
    await page.waitForFunction(async routeId => (await window.wallTouch.getSnapshot()).activeRoute === routeId, id);
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), windowCount, `Navigation to ${id} must not create a separate window`);
  }
  async function localViews() {
    return window.evaluate(shell => shell.contentView.children
      .filter(view => view.webContents && view.webContents.id !== shell.webContents.id)
      .map(view => ({ id: view.webContents.id, url: view.webContents.getURL(), bounds: view.getBounds(), visible: view.getVisible() })));
  }
  async function waitForView() {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const views = (await localViews()).filter(view => view.visible && view.bounds.width > 0 && view.bounds.height > 0);
      if (views.length === 1 && /^http:\/\/127\.0\.0\.1:\d+\//.test(views[0].url)) return views[0];
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail('One visible local child view must attach inside the WallTouch window');
  }
  for (const tool of [{ label: 'Traffic Research Lab', id: 'trafficLab' }, { label: 'Pokemon', id: 'pokemon' }]) {
    await route('Apps', 'apps');
    await route(tool.label, tool.id);
    await page.waitForFunction(() => document.getAnimations().every(animation => !Number.isFinite(animation.effect?.getComputedTiming().endTime) || animation.playState === 'finished' || animation.playState === 'idle'));
    const view = await waitForView();
    assert(await window.evaluate(shell => shell.isVisible()), 'Opening a local tool must not hide WallTouch');
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), windowCount, 'A local tool must not create a separate window');
    const dock = await page.locator('[data-portrait-dock]').boundingBox();
    const viewport = await page.locator(`[data-embedded-local-viewport="${tool.id}"]`).boundingBox();
    assert(viewport && Math.abs(view.bounds.x - viewport.x) <= 1 && Math.abs(view.bounds.y - viewport.y) <= 1, 'Native view must align with its viewport after route animation settles');
    assert(dock && view.bounds.y + view.bounds.height <= dock.y + 1, 'Local app must stay above the real WallTouch dock');
    assert(view.bounds.width >= 400 && view.bounds.height >= 400, 'Embedded tool viewport must have usable dimensions');
    let child;
    const deadline = Date.now() + 10000;
    while (!child && Date.now() < deadline) {
      child = app.context().pages().find(candidate => candidate !== page && candidate.url() === view.url);
      if (!child) await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert(child, 'Playwright must attach to the real local app renderer');
    await child.waitForLoadState('domcontentloaded');
    assert(await child.evaluate(() => typeof window.wallTouch === 'undefined' && typeof window.require === 'undefined'), 'Local tools must not receive WallTouch or Node privileges');
    let interaction;
    if (tool.id === 'trafficLab') {
      const pause = child.getByRole('button', { name: 'Pause simulation', exact: true });
      const play = child.getByRole('button', { name: 'Play simulation', exact: true });
      await child.locator('button[aria-label="Play simulation"], button[aria-label="Pause simulation"]').waitFor();
      // Button state alone can change before the worker has produced a snapshot.
      await child.locator('.canvas-shell canvas').waitFor({ timeout: 30000 });
      await child.locator('.empty-stage').waitFor({ state: 'hidden' });
      if (await pause.count() > 0) { await pause.click(); await play.waitFor(); }
      const simulationTime = child.locator('.stage-stat').filter({ hasText: 'Simulation time' }).locator('b');
      const initialTime = await simulationTime.innerText();
      await play.click();
      await pause.waitFor();
      await child.waitForFunction(before => {
        const stat = [...document.querySelectorAll('.stage-stat')].find(item => item.textContent.includes('Simulation time'));
        const time = stat?.querySelector('b')?.textContent;
        return Boolean(time && time !== before);
      }, initialTime, { timeout: 15000 });
      // Finish paused to avoid needless background simulation work in the trial.
      await pause.click();
      await play.waitFor();
      interaction = 'Worker rendered the network; simulation time advanced after Play, then Pause restored';
    } else {
      await child.locator('.page').first().waitFor();
      const before = await child.evaluate(() => scrollY);
      await child.mouse.move(250, 300);
      await child.mouse.wheel(0, 700);
      await child.waitForFunction(initial => scrollY > initial + 100, before);
      interaction = 'Guide scrolled through real wheel input';
    }
    const screenshot = `embedded-${tool.id}.png`;
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), windowCount, 'Local tool interaction must not create a separate window');
    await captureLocalAppWindow(app, page, join(output, screenshot));
    await route('Home', 'today');
    assert((await localViews()).every(item => !item.visible || item.bounds.width === 0 || item.bounds.height === 0), 'Local view must detach or hide on return to Home');
    await route('Apps', 'apps');
    await route(tool.label, tool.id);
    const reopened = await waitForView();
    await route('Home', 'today');
    assert((await localViews()).every(item => !item.visible || item.bounds.width === 0 || item.bounds.height === 0), 'Reopened local view must leave navigation usable');
    results.push({ tool: tool.id, bounds: view.bounds, interaction, screenshot, reopened: true, reusedView: reopened.id === view.id });
    console.log(`Embedded ${tool.label}: interaction, dock return and reopen verified`);
  }
  assert.deepEqual(errors, [], 'Local tool renderers must not throw');
  app.context().off('page', observeChild);
  return results;
}
