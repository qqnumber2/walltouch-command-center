import assert from 'node:assert/strict';

// Used only by check-installed-app's disposable copy of the personal profile.
// Create one local list through the actual renderer/IPC, never a Google task.
export async function checkInstalledGlobalKeyboard(page, capture) {
  const cdp = await page.context().newCDPSession(page);
  const keyboard = page.getByRole('region', { name: 'On-screen keyboard', exact: true });
  const key = name => keyboard.getByRole('button', { name, exact: true });
  async function tap(locator) {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    assert(box, 'Touch target must be laid out');
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    assert(await locator.evaluate((target, at) => target.contains(document.elementFromPoint(at.x, at.y)), point), 'Touch target must not be covered');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 1, radiusX: 3, radiusY: 3, force: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  async function type(text, field) {
    let expected = await field.inputValue();
    for (const character of text) {
      await tap(key(character === ' ' ? 'Space' : character === '\n' ? 'New line' : `Type ${character}`));
      expected += character;
      await page.waitForFunction(({ name, value }) => [...document.querySelectorAll('input,textarea')].find(input => input.getAttribute('aria-label') === name)?.value === value, { name: await field.getAttribute('aria-label'), value: expected });
    }
  }
  try {
    const before = await page.evaluate(() => window.wallTouch.getTasksDetail({ mode: 'lists', offset: 0, limit: 100 }));
    await page.evaluate(() => window.wallTouch.navigate('tasks'));
    await page.locator('[data-active-module="tasks"]').waitFor();
    await tap(page.getByRole('radio', { name: 'Lists', exact: true }));
    await tap(page.getByRole('button', { name: 'Add local list', exact: true }));
    const title = page.getByRole('textbox', { name: 'List title', exact: true });
    await tap(title); await keyboard.waitFor();
    await type('touch list check', title);
    await tap(key('Next field'));
    const notes = page.getByRole('textbox', { name: 'List notes', exact: true });
    await type('milk\nbread', notes);
    const geometry = await notes.evaluate(element => {
      const field = element.getBoundingClientRect(), panel = document.querySelector('.wt-touch-keyboard').getBoundingClientRect();
      return { fieldTop: field.top, fieldBottom: field.bottom, keyboardTop: panel.top };
    });
    assert(geometry.fieldTop >= 0 && geometry.fieldBottom < geometry.keyboardTop, 'List notes must remain visible above keyboard');
    await capture('installed-list-touch-keyboard.png');
    await tap(key('Done')); await keyboard.waitFor({ state: 'hidden' });
    assert.equal((await page.evaluate(() => window.wallTouch.getTasksDetail({ mode: 'lists', offset: 0, limit: 100 }))).checklists.length, before.checklists.length, 'Done must not submit');
    await tap(page.getByRole('button', { name: 'Add list', exact: true }));
    await page.getByRole('button', { name: 'Edit touch list check', exact: true }).waitFor();
    const after = await page.evaluate(() => window.wallTouch.getTasksDetail({ mode: 'lists', offset: 0, limit: 100 }));
    const created = after.checklists.find(item => !before.checklists.some(old => old.id === item.id));
    assert.equal(created?.title, 'touch list check'); assert.equal(created?.notes, 'milk\nbread'); assert.equal(created?.source, 'local');
    await tap(page.getByRole('button', { name: 'Edit touch list check', exact: true }));
    await tap(title); await keyboard.waitFor();
    assert.equal(await title.inputValue(), 'touch list check');
    await tap(key('Hide keyboard')); await keyboard.waitFor({ state: 'hidden' });
    await page.evaluate(() => window.wallTouch.navigate('today'));
    await page.locator('[data-active-module="today"]').waitFor();
    return { touchOnlyEntry: true, localListSavedAndReopened: true, multilineNotes: true, doneDoesNotSubmit: true, geometry, externalMutations: 0 };
  } finally { await cdp.detach(); }
}
