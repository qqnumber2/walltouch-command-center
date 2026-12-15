import assert from 'node:assert/strict';

// Shared browser/packaged-Electron check. Changes only the caller's disposable profile.
export async function checkHomeWidgets(page, capture, { narrow = false, prefix = 'widgets' } = {}) {
  const button = name => page.getByRole('button', { name, exact: true });
  const layout = () => page.evaluate(async () => window.wallTouch?.getHomeWidgets
    ? window.wallTouch.getHomeWidgets() : JSON.parse(localStorage.getItem('walltouch-home-widgets') ?? 'null'));
  const card = id => page.locator(`[data-home-widget="${id}"]`);
  const waitHeight = (id, height) => page.waitForFunction(({ id, height }) => document.querySelector(`[data-home-widget="${id}"]`)?.getAttribute('data-widget-height') === String(height), { id, height });
  const original = await layout();
  assert(!original?.customized, 'Start with the authored layout in a disposable profile');
  await button('Edit Home').and(page.locator(':enabled')).click();
  await page.locator('.home-authored-preview').waitFor();
  await page.locator('[data-authored-widget="clock"]').waitFor();
  await page.getByLabel('Choose widget').selectOption('clock');
  if (!narrow) await button('Half width').click(); // Selecting the current size is not an edit.
  assert.equal(await page.locator('.home-widget-grid').count(), 0);
  await page.locator('.home-widget-editor').scrollIntoViewIfNeeded();
  await capture(`${prefix}-authored-editor.png`);
  await button('Save layout').click();
  await button('Edit Home').waitFor();
  assert.deepEqual(await layout(), original, 'No-op edit must not write the layout');
  await button('Edit Home').click();
  await page.getByLabel('Choose widget').selectOption('clock');
  await button('Taller').click();
  await waitHeight('clock', 4);
  const clockBefore = await card('clock').boundingBox();
  await button('Taller').click();
  await waitHeight('clock', 5);
  const clockAfter = await card('clock').boundingBox();
  assert(clockAfter.height > clockBefore.height + 90, 'Height control must visibly resize');
  if (narrow) {
    assert(await button('Half width').isDisabled());
    assert(await button('Full width').isDisabled());
    assert.equal(await card('clock').getAttribute('data-widget-width'), '4');
  } else {
    await button('Full width').click();
    assert.equal(await card('clock').getAttribute('data-widget-width'), '4');
    assert((await card('clock').boundingBox()).width > clockAfter.width * 1.8);
    await button('Half width').click();
    await button('Shorter').click();
    await button('Shorter').click();
    await waitHeight('clock', 3);
    const drag = async (dx, dy) => {
      const handle = button('Drag Clock & date');
      await handle.scrollIntoViewIfNeeded();
      const box = await handle.boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y); await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 12 });
      await page.waitForFunction(() => Boolean(document.querySelector('[data-home-widget="clock"]')?.style.transform));
      await page.mouse.up();
      await page.waitForFunction(() => !document.querySelector('[data-home-widget="clock"]')?.style.transform);
    };
    const order = () => page.locator('[data-home-widget]').evaluateAll(nodes => nodes.map(node => node.dataset.homeWidget));
    const before = await order();
    await drag(20, 0);
    assert.deepEqual(await order(), before, 'A drag inside its original card must not reorder');
    const [clockBox, weatherBox] = await Promise.all([card('clock').boundingBox(), card('weather').boundingBox()]);
    await drag(weatherBox.x + weatherBox.width / 2 - clockBox.x - clockBox.width / 2, 0);
    await page.waitForFunction(() => document.querySelector('[data-home-widget]')?.getAttribute('data-home-widget') === 'weather');
  }
  await page.getByLabel('Choose widget').selectOption('tasks');
  await button('Hide widget').click();
  assert.equal(await card('tasks').count(), 0);
  await button('Add Tasks').click();
  await card('tasks').waitFor();
  await button('Save layout').click();
  await page.getByText('Layout saved', { exact: true }).waitFor();
  const saved = await layout();
  assert(saved.customized);
  assert.equal(saved.widgets.find(item => item.id === 'clock').width, 2, 'Responsive projection must preserve saved width');
  assert.equal(saved.widgets.find(item => item.id === 'clock').height, narrow ? 5 : 3);
  const styles = await card('clock').evaluate(node => ({
    clock: getComputedStyle(node.querySelector('time')).fontFamily,
    body: getComputedStyle(document.querySelector('[data-home-widget="tasks"] .today-module')).fontFamily,
    horizontalOverflow: document.documentElement.scrollWidth > innerWidth
  }));
  assert(!styles.horizontalOverflow);
  await card('clock').scrollIntoViewIfNeeded();
  await capture(`${prefix}-custom-home.png`);
  await page.reload();
  await page.locator('.home-widget-grid').waitFor();
  assert.deepEqual(await layout(), saved, 'Saved dimensions/order survive reload');
  if (narrow) {
    const viewport = page.viewportSize();
    await page.setViewportSize({ ...viewport, width: 900 });
    await page.waitForFunction(() => document.querySelector('[data-home-widget="clock"]')?.getAttribute('data-widget-width') === '2');
    await page.setViewportSize(viewport);
    await page.waitForFunction(() => document.querySelector('[data-home-widget="clock"]')?.getAttribute('data-widget-width') === '4');
    assert.deepEqual(await layout(), saved, 'Responsive width changes must not overwrite saved dimensions');
  }
  if (await page.evaluate(() => Boolean(window.wallTouch))) await card('clock').locator('time').click(); // Display wake only.
  await button('Edit Home').click();
  await page.getByLabel('Choose widget').selectOption('tasks');
  await button('Hide widget').click();
  await button('Cancel editing').click();
  await card('tasks').waitFor();
  assert.deepEqual(await layout(), saved, 'Cancel must keep the saved arrangement');
  await button('Edit Home').click();
  await button('Use theme layout').click();
  await page.locator('.home-authored-preview').waitFor();
  await button('Save layout').click();
  await button('Edit Home').waitFor();
  assert.equal((await layout()).customized, false);
  return { narrow, authoredPreserved: true, visibleResize: true, smallDragIgnored: !narrow, reorder: !narrow, persisted: true, canceled: true, themeRestored: true, ...styles };
}
