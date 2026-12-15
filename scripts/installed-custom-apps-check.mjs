import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

// Run only in check-installed-app's disposable profile. Never tap an app tile.
// Leaves one harmless shortcut so the caller can verify persistence after restart.
export async function checkInstalledCustomApps(page, capture, { app } = {}) {
  await page.evaluate(() => window.wallTouch.navigate('apps'));
  await page.locator('[data-active-module="apps"]').waitFor();
  const shelf = page.getByRole('region', { name: 'Apps', exact: true });
  const initial = await page.evaluate(async () => (await window.wallTouch.getSnapshot()).applications.applications);
  await capture('custom-apps-shelf.png');
  assert(initial.some(item => item.id === 'chatgpt' && item.route === 'chatgpt'));
  assert(initial.some(item => item.id === 'chatgpt-desktop' && item.route === null));
  let desktopPicker = 'Not exercised: provide disposable Electron app for dialog-binding stub check.';
  if (app) {
    const target = join(process.env.WINDIR || 'C:\\Windows', 'System32', 'notepad.exe');
    if (!(await stat(target)).isFile()) throw new Error('Safe system executable is unavailable');
    await app.evaluate(({ dialog }, target) => {
      if (globalThis.__wallTouchCustomAppsDialogCheck) throw new Error('Dialog check already active');
      globalThis.__wallTouchCustomAppsDialogCheck = dialog.showOpenDialog;
      let calls = 0;
      dialog.showOpenDialog = async () => ++calls === 1 ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [target] };
    }, target);
    try {
      await shelf.getByRole('button', { name: 'Add app', exact: true }).click();
      await shelf.getByRole('button', { name: 'Choose Windows app', exact: true }).click();
      await shelf.getByText('No Windows app selected.', { exact: true }).waitFor();
      assert.deepEqual(await page.evaluate(async () => (await window.wallTouch.getSnapshot()).applications.applications), initial);
      await shelf.getByRole('button', { name: 'Choose Windows app', exact: true }).and(page.locator(':enabled')).click();
      await shelf.getByRole('status').filter({ hasText: 'App added. Tap its tile to open it.' }).waitFor();
      const selected = await page.evaluate(async ids => (await window.wallTouch.getSnapshot()).applications.applications.find(item => item.custom && !ids.includes(item.id)), initial.map(item => item.id));
      assert(selected, 'Picker success must publish the selected app');
      assert.equal(selected.kind, 'desktopApplication');
      assert.equal(selected.route, null);
      assert(!Object.hasOwn(selected, 'target') && !Object.hasOwn(selected, 'path'));
      await shelf.getByLabel('Search apps', { exact: true }).fill(selected.name);
      await capture('custom-apps-desktop-binding.png');
      await shelf.getByRole('button', { name: 'Customize apps', exact: true }).click();
      const card = shelf.locator('.apps-shelf-item').filter({ hasText: selected.name }).last();
      await card.getByRole('button', { name: `Remove ${selected.name}`, exact: true }).click();
      await card.getByRole('button', { name: 'Remove from shelf', exact: true }).click();
      await shelf.getByRole('status').filter({ hasText: 'App removed from shelf.' }).waitFor();
      await shelf.getByRole('button', { name: 'Done', exact: true }).and(page.locator(':enabled')).waitFor();
      assert(await page.evaluate(async id => !(await window.wallTouch.getSnapshot()).applications.applications.some(item => item.id === id), selected.id));
      await shelf.getByRole('button', { name: 'Done', exact: true }).and(page.locator(':enabled')).click();
      await shelf.getByLabel('Search apps', { exact: true }).fill('');
      desktopPicker = 'Disposable main-process dialog binding stub: cancel then validated Windows system executable selected and removed; no execution. Physical native picker not exercised.';
    } finally {
      await app.evaluate(({ dialog }) => {
        if (globalThis.__wallTouchCustomAppsDialogCheck) {
          dialog.showOpenDialog = globalThis.__wallTouchCustomAppsDialogCheck;
          delete globalThis.__wallTouchCustomAppsDialogCheck;
        }
      });
    }
  }
  const name = `WallTouch Apps QA ${Date.now()}`;
  const addWebsite = async appName => {
    await shelf.getByRole('button', { name: 'Add app', exact: true }).click();
    await shelf.getByLabel('App name', { exact: true }).fill(appName);
    await shelf.getByLabel('Website URL', { exact: true }).fill('https://example.com/');
    await capture('custom-apps-add-form.png');
    await shelf.getByRole('button', { name: 'Save website', exact: true }).click();
    await shelf.getByRole('status').filter({ hasText: 'App added. Tap its tile to open it.' }).waitFor();
    await shelf.getByLabel('Search apps', { exact: true }).fill(appName);
    await shelf.getByRole('button', { name: appName, exact: true }).waitFor();
    const item = await page.evaluate(async appName => (await window.wallTouch.getSnapshot()).applications.applications.find(item => item.name === appName), appName);
    assert.deepEqual(Object.keys(item).sort(), ['availability', 'canLaunch', 'custom', 'id', 'kind', 'name', 'pinned', 'route'].sort());
    return item;
  };
  const item = await addWebsite(name);
  assert.equal(await shelf.locator('.apps-shelf-item').count(), 1);
  await capture('custom-apps-added.png');
  await shelf.getByRole('button', { name: 'Customize apps', exact: true }).click();
  await shelf.getByRole('button', { name: `Pin ${name}`, exact: true }).click();
  await shelf.getByRole('button', { name: `Unpin ${name}`, exact: true }).and(page.locator(':enabled')).waitFor();
  await shelf.getByRole('button', { name: `Hide ${name}`, exact: true }).click();
  await shelf.getByRole('button', { name: `Show ${name}`, exact: true }).and(page.locator(':enabled')).waitFor();
  await shelf.getByRole('button', { name: 'Done', exact: true }).click();
  assert.equal(await shelf.locator('.apps-shelf-item').count(), 0);
  await shelf.getByRole('button', { name: 'Customize apps', exact: true }).click();
  await shelf.getByRole('button', { name: `Show ${name}`, exact: true }).click();
  await shelf.getByRole('button', { name: `Hide ${name}`, exact: true }).and(page.locator(':enabled')).waitFor();
  await shelf.getByRole('button', { name: `Unpin ${name}`, exact: true }).click();
  await shelf.getByRole('button', { name: `Pin ${name}`, exact: true }).and(page.locator(':enabled')).waitFor();
  await shelf.getByRole('button', { name: `Pin ${name}`, exact: true }).click();
  await shelf.getByRole('button', { name: `Unpin ${name}`, exact: true }).and(page.locator(':enabled')).waitFor();
  await shelf.getByRole('button', { name: `Hide ${name}`, exact: true }).click();
  await shelf.getByRole('button', { name: `Show ${name}`, exact: true }).and(page.locator(':enabled')).waitFor();
  await shelf.getByRole('button', { name: `Remove ${name}`, exact: true }).click();
  assert(await shelf.getByText(/will not be uninstalled/).isVisible());
  await shelf.getByRole('button', { name: 'Keep app', exact: true }).click();
  assert(await shelf.getByRole('button', { name: `Remove ${name}`, exact: true }).isVisible());
  await shelf.getByRole('button', { name: `Remove ${name}`, exact: true }).click();
  await shelf.getByRole('button', { name: 'Remove from shelf', exact: true }).click();
  await shelf.getByRole('status').filter({ hasText: 'App removed from shelf.' }).waitFor();
  await shelf.getByRole('button', { name: 'Done', exact: true }).and(page.locator(':enabled')).waitFor();
  assert(await page.evaluate(async id => !(await window.wallTouch.getSnapshot()).applications.applications.some(item => item.id === id), item.id));
  const preferences = await page.evaluate(async () => (await window.wallTouch.getSnapshot()).settings.appsShelf);
  if (preferences?.pinnedIds.includes(item.id) || preferences?.hiddenIds.includes(item.id)) {
    const profilePath = app ? await app.evaluate(({ app }) => app.getPath('userData')) : null;
    const durablePreferences = profilePath ? JSON.parse(await readFile(join(profilePath, 'settings.json'), 'utf8')).appsShelf : null;
    assert.fail(`Removal must clear stale custom preference IDs: ${JSON.stringify({ removedId: item.id, mainPreferences: preferences, durablePreferences })}`);
  }
  await shelf.getByRole('button', { name: 'Done', exact: true }).and(page.locator(':enabled')).click();
  await shelf.getByLabel('Search apps', { exact: true }).fill('');
  const remaining = await page.evaluate(async () => (await window.wallTouch.getSnapshot()).applications.applications);
  assert.deepEqual(remaining, initial, 'Remove must preserve every pre-existing catalog entry');
  const persistence = await addWebsite(`${name} restart`);
  const controls = await shelf.locator('button, input').evaluateAll(nodes => nodes.filter(node => node.getClientRects().length).map(node => ({ label: node.getAttribute('aria-label') || node.textContent?.trim() || node.type, width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height })));
  for (const control of controls) assert(control.width >= 72 && control.height >= 72, `${control.label}: ${control.width}x${control.height}`);
  await capture('custom-apps-persistence-ready.png');
  return { search: true, websiteAddedWithoutLaunch: true, pinHideShow: true, customRemovalOnly: true, existingCatalogPreserved: true, controls72px: true, persistenceId: persistence.id, persistenceName: persistence.name, desktopPicker };
}
