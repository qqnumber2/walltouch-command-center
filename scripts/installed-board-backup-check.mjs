import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { waitForAppState } from './wait-for-app-state.mjs';

// Call only from the parent harness's verified disposable packaged profile.
export async function checkInstalledBoardBackup(app, page, capture) {
  const path = await app.evaluate(({ app, dialog }) => {
    const profile = app.getPath('userData');
    if (!/[\\/]wt-check-[A-Za-z0-9]+$/.test(profile)) throw new Error('Refusing to export into a normal profile');
    const path = profile + '/regression.walltouch-board.json';
    const original = dialog.showSaveDialog;
    globalThis.__boardBackupDialogCalls = 0;
    globalThis.__restoreBoardBackupDialog = () => { dialog.showSaveDialog = original; };
    dialog.showSaveDialog = async () => { globalThis.__boardBackupDialogCalls++;return { canceled: false, filePath: path }; };
    return path;
  });
  try {
    await page.evaluate(() => window.wallTouch.navigate('board'));
    await page.getByRole('heading', { name: 'Board', exact: true }).waitFor();
    const original = await page.evaluate(async () => (await window.wallTouch.getBoard()).document);
    const rail = page.getByRole('navigation', { name: 'Board pages', exact: true });
    await rail.getByRole('button', { name: 'New page', exact: true }).click();
    await waitForAppState(page, async count => (await window.wallTouch.getBoard()).document.pages.length === count + 1, original.pages.length, { label: 'new verification Board page' });
    const addedPage = await page.evaluate(async ids => (await window.wallTouch.getBoard()).document.pages.find(item => !ids.includes(item.id)), original.pages.map(item => item.id));
    const pageTitle = addedPage.title;
    await rail.getByRole('button', { name: pageTitle, exact: true }).and(page.locator('[aria-pressed="true"]')).waitFor();
    await page.getByRole('button', { name: 'Add to Board', exact: true }).click();
    await page.getByRole('dialog', { name: 'Add to Board', exact: true }).getByRole('button', { name: 'New note', exact: true }).click();
    const title = page.getByRole('textbox', { name: 'Note title', exact: true });
    const body = page.getByRole('textbox', { name: 'Note body', exact: true });
    await title.fill('');await body.fill('x'.repeat(5001));
    await page.waitForFunction(() => document.querySelector('[aria-label="Note body"]')?.getAttribute('aria-invalid') === 'true');
    const card = page.locator('.board-item-card[data-board-kind="note"]');
    const validation = card.locator('.board-item-card__validation');
    await validation.scrollIntoViewIfNeeded();
    assert.match(await validation.innerText(), /5,000/);
    const geometry = await validation.evaluate(node => {
      const range = document.createRange();range.selectNodeContents(node);
      const box = node.getBoundingClientRect();
      return { fits: [...range.getClientRects()].every(rect => rect.width === 0 || (rect.left >= box.left - 1 && rect.right <= box.right + 1)), height: box.height };
    });
    assert(geometry.fits && geometry.height > 20, 'Draft feedback must be readable inside the card');
    await capture('board-backup-invalid-draft.png');
    await page.getByRole('button', { name: 'Export backup', exact: true }).click();
    await page.getByText(/before exporting.*visible work remains/i).waitFor();
    assert.equal(await app.evaluate(() => globalThis.__boardBackupDialogCalls), 0);
    assert.equal((await body.inputValue()).length, 5001);
    await title.fill('Backup verification note');await body.fill('This focused edit belongs in the backup.');
    await validation.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Export backup', exact: true }).click();
    await page.getByText('Backup saved as regression.walltouch-board.json.', { exact: true }).waitFor();
    const bundle = JSON.parse(await readFile(path, 'utf8'));
    const saved = bundle.document.items.find(item => item.kind === 'note' && item.title === 'Backup verification note');
    assert.equal(saved?.body, 'This focused edit belongs in the backup.');
    for (const item of original.items) assert.deepEqual(bundle.document.items.find(candidate => candidate.id === item.id), item);
    assert.equal(await app.evaluate(() => globalThis.__boardBackupDialogCalls), 1);
    await waitForAppState(page, async id => { const board = await window.wallTouch.getBoard();return !board.dirty && board.document.items.some(item => item.id === id && item.body === 'This focused edit belongs in the backup.'); }, saved.id, { label: 'note autosave before reload' });
    await page.reload();
    await page.locator('[data-active-module]').waitFor();
    // Renderer reload re-arms the first-contact wake guard. Consume that contact
    // on the clock, not by retrying a Board command (same as the widget check).
    await page.evaluate(() => window.wallTouch.navigate('today'));
    await page.locator('.today-hero-clock time').waitFor();
    await page.locator('.today-hero-clock time').click();
    await page.evaluate(() => window.wallTouch.navigate('board'));
    await rail.getByRole('button', { name: pageTitle, exact: true }).click();
    await rail.getByRole('button', { name: pageTitle, exact: true }).and(page.locator('[aria-pressed="true"]')).waitFor();
    await body.waitFor();assert.equal(await body.inputValue(), saved.body);
    await capture('board-backup-saved-and-reloaded.png');
    await page.evaluate(() => window.wallTouch.navigate('today'));
    await page.locator('[data-active-module="today"]').waitFor();
    return { invalidDraftRetained: true, invalidDraftOpenedDialog: false, validFocusedDraftExported: true, originalItemsPreserved: true, localAutosaveReloaded: true, validationFits: geometry.fits };
  } finally {
    await app.evaluate(() => { globalThis.__restoreBoardBackupDialog?.();delete globalThis.__restoreBoardBackupDialog;delete globalThis.__boardBackupDialogCalls; });
  }
}
