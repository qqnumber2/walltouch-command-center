import assert from 'node:assert/strict';

export async function checkInstalledWeatherDetails(page, capture, theme) {
  await page.waitForFunction(async () => { const weather = (await window.wallTouch.getSnapshot()).today.weather; return weather?.dailyForecast?.length === 7 && weather.hourlyForecast?.length === 24; }, undefined, { timeout: 45000 });
  assert.equal(await page.locator('.today-forecast-day').count(), 3, 'Home must retain its compact three-day forecast');
  await page.getByRole('button', { name: 'Open Weather widget', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Weather details', exact: true });
  await dialog.waitFor();
  assert.equal(await dialog.locator('.weather-details-daily li').count(), 7);
  assert.equal(await dialog.locator('.weather-hourly-list li').count(), 24);
  assert(await dialog.locator('.weather-hourly-curve').isVisible());
  assert(await dialog.evaluate(node => node.matches(':modal')), 'Weather must trap focus in a native modal');
  assert(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1), 'Weather must not overflow horizontally');
  const hours = dialog.getByRole('list', { name: 'Hourly forecast' });
  await hours.evaluate(node => node.scrollTo({ left: 0, behavior: 'instant' }));
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  try {
    const bounds = await hours.boundingBox();
    assert(bounds, 'Hourly forecast needs visible bounds');
    const x = bounds.x + bounds.width * .75, y = bounds.y + bounds.height / 2;
    const touch = distance => ({ x: x - distance, y, id: 0, radiusX: 5, radiusY: 5, force: .7 });
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touch(0)] });
    for (const distance of [10, 30, 75, 125, 200, 300]) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [touch(distance)] });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForFunction(() => document.querySelector('.weather-hourly-list').scrollLeft > 100, undefined, { timeout: 3000 });
  } finally {
    await session.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await session.detach();
  }
  await hours.evaluate(node => new Promise(resolve => {
    let previous = node.scrollLeft, stableFrames = 0;
    function settle() {
      const current = node.scrollLeft;
      stableFrames = current === previous ? stableFrames + 1 : 0;
      previous = current;
      if (stableFrames >= 6) resolve();
      else requestAnimationFrame(settle);
    }
    requestAnimationFrame(settle);
  }));
  await capture(`weather-detail-${theme}.png`);
  await dialog.getByRole('button', { name: 'Close weather', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.locator(`[data-visual-theme="${theme}"][data-active-module="today"]`).waitFor();
  return { theme, daily: 7, hourly: 24, modal: true, horizontalScroll: true, emulatedTouchScroll: true, closedToHome: true };
}

// Invoked only by the personal-profile-copy test runner; all mutations are local.
export async function checkInstalledBoardEditing(page, capture) {
  await page.evaluate(() => window.wallTouch.navigate('board'));
  await page.locator('[data-active-module="board"]').waitFor();
  const original = await page.evaluate(async () => (await window.wallTouch.getBoard()).document);
  const rail = page.getByRole('navigation', { name: 'Board pages' });
  const originalPage = await rail.locator('[aria-pressed="true"]').innerText();
  await rail.getByRole('button', { name: 'New page', exact: true }).click();
  await page.waitForFunction(previous => document.querySelector('.board-page-rail button[aria-pressed="true"]')?.textContent !== previous, originalPage);
  const selectedPage = await rail.locator('[aria-pressed="true"]').innerText();
  await page.waitForFunction(async title => (await window.wallTouch.getBoard()).document.pages.some(item => item.title === title), selectedPage);
  const filled = await page.evaluate(async title => {
    const before = await window.wallTouch.getBoard();
    const page = before.document.pages.find(item => item.title === title);
    if (!page) throw new Error('Disposable Board page missing');
    const at = new Date().toISOString();
    const id = `qa-full-${crypto.randomUUID()}`;
    const result = await window.wallTouch.mutateBoard({ kind: 'item.create', item: { id, pageId: page.id, kind: 'note', title: 'Capacity check', body: 'Disposable preview only', rect: { x: 0, y: 0, width: 1200, height: 1920 }, zIndex: 1, createdAt: at, updatedAt: at } });
    if (result.status !== 'committed') throw new Error('Could not prepare disposable capacity check');
    return { pageId: page.id, id };
  }, selectedPage);
  await page.getByRole('textbox', { name: 'Note title', exact: true }).and(page.locator('[value="Capacity check"]')).waitFor();
  await page.getByRole('button', { name: 'Add to Board', exact: true }).click();
  await page.getByRole('dialog', { name: 'Add to Board' }).getByRole('button', { name: 'New note', exact: true }).click();
  const full = page.getByRole('alert').filter({ hasText: 'This page is full' });
  await full.waitFor();
  assert.equal(await page.evaluate(async id => (await window.wallTouch.getBoard()).document.items.filter(item => item.pageId === id).length, filled.pageId), 1);
  await capture('board-full-page-recovery.png');
  await full.getByRole('button', { name: 'New page', exact: true }).click();
  await page.waitForFunction(previous => document.querySelector('.board-page-rail button[aria-pressed="true"]')?.textContent !== previous, selectedPage);
  await page.getByRole('button', { name: 'Add to Board', exact: true }).click();
  await page.getByRole('dialog', { name: 'Add to Board' }).getByRole('button', { name: 'New checklist', exact: true }).click();
  await page.getByRole('textbox', { name: 'Checklist item 1', exact: true }).fill('Remove this');
  await page.getByRole('button', { name: 'Add checklist item', exact: true }).click();
  await page.getByRole('textbox', { name: 'Checklist item 2', exact: true }).fill('Keep this');
  await page.getByRole('button', { name: 'Remove Remove this', exact: true }).click();
  assert.equal(await page.getByRole('textbox', { name: 'Checklist item 1', exact: true }).inputValue(), 'Keep this');
  await page.waitForFunction(async () => (await window.wallTouch.getBoard()).document.items.some(item => item.kind === 'checklist' && item.entries.length === 1 && item.entries[0].text === 'Keep this'));
  const checkbox = page.getByRole('checkbox', { name: 'Keep this', exact: true });
  const checkboxBounds = await checkbox.boundingBox();
  const markBounds = await page.locator('.board-checklist-mark').boundingBox();
  assert(checkboxBounds.width >= 72 && checkboxBounds.height >= 72, 'Checklist must keep its large touch target');
  assert(markBounds.width <= 40 && markBounds.height <= 40, 'Checklist mark should be visually compact');
  const touch = { x: checkboxBounds.x + checkboxBounds.width / 2, y: checkboxBounds.y + checkboxBounds.height / 2, id: 0, radiusX: 5, radiusY: 5, force: .7 };
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touch] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForFunction(async () => (await window.wallTouch.getBoard()).document.items.some(item => item.kind === 'checklist' && item.entries.length === 1 && item.entries[0].text === 'Keep this' && item.entries[0].completed));
  } finally {
    await session.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await session.detach();
  }
  await capture('board-checklist-remove.png');
  const checklistPage = await rail.locator('[aria-pressed="true"]').innerText();
  await page.getByRole('button', { name: 'Delete page', exact: true }).click();
  let confirmation = page.getByRole('alertdialog', { name: `Delete ${checklistPage}?`, exact: true });
  await confirmation.waitFor();
  assert.match(await confirmation.innerText(), /1 item/);
  await capture('board-delete-page-confirmation.png');
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await confirmation.waitFor({ state: 'detached' });
  assert(await checkbox.isChecked(), 'Cancel must leave the checklist intact');
  for (const title of [checklistPage, selectedPage]) {
    await rail.getByRole('button', { name: title, exact: true }).click();
    await page.waitForFunction(title => document.querySelector('.board-page-rail button[aria-pressed="true"]')?.textContent === title, title);
    await page.getByRole('button', { name: 'Delete page', exact: true }).click();
    confirmation = page.getByRole('alertdialog', { name: `Delete ${title}?`, exact: true });
    await confirmation.getByRole('button', { name: `Delete ${title}`, exact: true }).click();
    await page.waitForFunction(async title => !(await window.wallTouch.getBoard()).document.pages.some(item => item.title === title), title);
    await confirmation.waitFor({ state: 'detached' });
  }
  const after = await page.evaluate(async () => (await window.wallTouch.getBoard()).document);
  assert.deepEqual(after.pages, original.pages, 'Other Board pages must remain unchanged');
  assert.deepEqual(after.items, original.items, 'Other Board content must remain unchanged');
  if (original.pages.length === 1) assert(await page.getByRole('button', { name: 'Delete page', exact: true }).isDisabled(), 'Last page must be protected');
  await capture('board-page-management-finished.png');
  await page.evaluate(() => window.wallTouch.navigate('today'));
  await page.locator('[data-active-module="today"]').waitFor();
  return { fullPageKeptContent: true, newPageRecovery: true, checklistRemovalSaved: true, checklistTouchToggle: true, cancelPreservedPage: true, confirmedPageDeletion: true, originalContentUnchanged: true };
}
