import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { armInkProbe, finishInkProbe } from './installed-board-ink-check.mjs';

export async function readDrawingScenes(page) {
  return page.evaluate(async () => {
    const snapshot = await window.wallTouch.getSnapshot();
    const scenes = {};
    for (const item of snapshot.board.document.items.filter(item => item.kind === 'drawing-region')) {
      const loaded = await window.wallTouch.getBoardScene(item.sceneId);
      if (loaded.status === 'loaded') scenes[item.sceneId] = loaded.scene.elements;
    }
    return scenes;
  });
}

export function drawingDigest(scenes) {
  return createHash('sha256').update(JSON.stringify(scenes)).digest('hex');
}

// Catches dropped input or a departure that unmounts before pending ink saves.
// Only call with the explicitly isolated installed-app verification profile.
export async function checkInstalledBoard(page, capture) {
  async function route(name, id) {
    await page.getByRole('navigation', { name: 'WallTouch apps', exact: true }).getByRole('button', { name, exact: true }).click();
    await page.locator(`[data-active-module="${id}"]`).waitFor();
    await page.waitForFunction(async route => (await window.wallTouch.getSnapshot()).activeRoute === route, id);
  }
  async function openDrawing() {
    await route('Board', 'board');
    await page.getByRole('group', { name: 'Board mode', exact: true }).getByRole('button', { name: 'Draw', exact: true }).click();
    await page.locator('.excalidraw canvas.interactive').waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="Drawing mode"] button')].find(button => button.textContent === 'Draw')?.getAttribute('aria-pressed') === 'true');
  }
  await route('Board', 'board');
  // Real editor regression on disposable pages, never the user's live Board.
  const rail = page.getByRole('navigation', { name: 'Board pages' });
  await rail.getByRole('button', { name: 'New page', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.board-page-rail button[aria-pressed="true"]')?.textContent?.startsWith('Board '));
  const sourcePage = await rail.locator('[aria-pressed="true"]').innerText();
  await page.getByRole('button', { name: 'Add to Board', exact: true }).click();
  await page.getByRole('dialog', { name: 'Add to Board' }).getByRole('button', { name: 'New note', exact: true }).click();
  const title = page.getByRole('textbox', { name: 'Note title', exact: true });
  const body = page.getByRole('textbox', { name: 'Note body', exact: true });
  await title.fill('');
  await body.fill('Keep this unfinished note when changing Board views.');
  for (const destination of ['New page', 'Draw']) {
    const control = destination === 'New page' ? rail.getByRole('button', { name: destination, exact: true })
      : page.getByRole('group', { name: 'Board mode', exact: true }).getByRole('button', { name: destination, exact: true });
    await control.click();
    await page.getByRole('alert').filter({ hasText: 'Finish the current Board text edit' }).waitFor();
    assert.equal(await title.inputValue(), '', 'Invalid title must stay editable');
    assert.equal(await body.inputValue(), 'Keep this unfinished note when changing Board views.');
    assert.equal(await rail.locator('[aria-pressed="true"]').innerText(), sourcePage);
  }
  await capture('installed-board-draft-retained.png');
  await title.fill('Saved regression note');
  await rail.getByRole('button', { name: 'New page', exact: true }).click();
  await page.waitForFunction(previous => document.querySelector('.board-page-rail button[aria-pressed="true"]')?.textContent !== previous, sourcePage);
  await rail.getByRole('button', { name: sourcePage, exact: true }).click();
  await title.waitFor();
  assert.equal(await title.inputValue(), 'Saved regression note');
  assert.equal(await body.inputValue(), 'Keep this unfinished note when changing Board views.');
  await openDrawing();
  const baseline = await readDrawingScenes(page);
  const baselineIds = new Set(Object.values(baseline).flat().map(element => element.id));
  const canvas = page.locator('.excalidraw canvas.interactive');
  const box = await canvas.boundingBox();
  assert(box && box.width > 400 && box.height > 400, 'Drawing canvas must be usable');
  await page.evaluate(() => {
    const probe = window.__installedDrawingProbe = { events: {}, frames: [], longTasks: [], pendingFrames: 0 };
    document.addEventListener('pointermove', event => {
      if (!event.buttons || !event.target.closest?.('.excalidraw')) return;
      const start = performance.now();
      probe.events[event.pointerType] = (probe.events[event.pointerType] ?? 0) + 1;
      probe.pendingFrames++;
      requestAnimationFrame(() => { probe.frames.push(performance.now() - start); probe.pendingFrames--; });
    }, { capture: true });
    const observer = new PerformanceObserver(list => probe.longTasks.push(...list.getEntries().map(entry => entry.duration)));
    observer.observe({ type: 'longtask', buffered: false });
    window.__stopInstalledDrawingProbe = () => {
      probe.longTasks.push(...observer.takeRecords().map(entry => entry.duration));
      observer.disconnect();
    };
  });
  const startX = box.x + box.width * .3;
  const startY = box.y + box.height * .4;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  for (let i = 1; i <= 45; i++) {
    if (i === 41) await armInkProbe(page, { x: startX + 215, y: startY - 80, width: 40, height: 160 }, process.argv.includes('--board-ink-negative-control'));
    await page.mouse.move(startX + i * 5, startY + Math.sin(i / 5) * 50);
  }
  const mouseInk = await finishInkProbe(page, 'mouse');
  await page.mouse.up();
  const session = await page.context().newCDPSession(page);
  const touch = (x, y) => ({ x, y, id: 0, radiusX: 4, radiusY: 4, force: .7 });
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touch(startX, startY + 180)] });
  for (let i = 1; i <= 45; i++) {
    if (i === 41) await armInkProbe(page, { x: startX + 215, y: startY + 100, width: 40, height: 160 });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [touch(startX + i * 5, startY + 180 + Math.sin(i / 5) * 50)] });
  }
  const touchInk = await finishInkProbe(page, 'touch');
  await capture('installed-board-touch-held.png');
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await session.detach();
  // Intentionally do not wait for the quiet-period autosave before leaving.
  await route('Home', 'today');
  await page.waitForFunction(() => window.__installedDrawingProbe.pendingFrames === 0);
  const timing = await page.evaluate(() => {
    window.__stopInstalledDrawingProbe();
    return window.__installedDrawingProbe;
  });
  assert(timing.events.mouse >= 20 && timing.events.touch >= 20, 'Both mouse and simulated touch must reach the canvas');
  const saved = await readDrawingScenes(page);
  const added = Object.values(saved).flat().filter(element => !baselineIds.has(element.id) && !element.isDeleted && element.type === 'freedraw');
  assert.equal(added.length, 2, 'Both newly drawn strokes must survive immediate route departure');
  // Current installed Excalidraw records down + 45 moves + the final up point.
  // Do not accept a partially saved line merely because some ink survived.
  for (const element of added) assert.equal(element.points.length, 47, 'Every dispatched stroke point must survive departure');
  await openDrawing();
  await capture('installed-board-reopened.png');
  const sorted = timing.frames.toSorted((a, b) => a - b);
  return {
    internalDraftRetention: true,
    savedDigest: drawingDigest(saved),
    addedStrokes: added.length,
    pointsPerStroke: added.map(element => element.points.length),
    pointerEvents: timing.events,
    eventToNextFrameMs: { p50: sorted[Math.floor(sorted.length * .5)], p95: sorted[Math.floor(sorted.length * .95)], max: sorted.at(-1) },
    longTasksMs: timing.longTasks,
    timingScope: 'pointer input through route departure; scheduling, not presentation',
    physicalLatencyVerified: false,
    inkWhileHeld: [mouseInk, touchInk]
  };
}
