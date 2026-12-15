import assert from 'node:assert/strict';

// Read geometry and enter/cancel the editor in the disposable packaged profile.
// No appearance overrides, layout saves, or provider commands.
export async function checkInstalledHomeCompositing(page) {
  const edit = page.getByRole('button', { name: 'Edit Home', exact: true });
  await edit.and(page.locator(':enabled')).waitFor();
  await edit.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const metrics = await page.evaluate(() => {
    const rect = node => node.getBoundingClientRect();
    const host = document.querySelector('.home-widgets-host');
    const composition = host.querySelector('.today-composition');
    if (!composition) throw new Error('Authored theme arrangement required for compositing check');
    const entry = host.querySelector('.home-edit-entry button'), box = rect(entry);
    const content = [...composition.querySelectorAll('.today-hero-clock,.today-weather-scene')].map(rect);
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return {
      stripHeight: rect(composition).y - rect(host).y,
      coversViewport: rect(composition).height >= innerHeight - 1,
      legacyHeaders: document.querySelectorAll('.theme-stage-header-surface [data-decoded-theme-surface]').length,
      overlaps: content.some(r => r.x < box.right && r.right > box.x && r.y < box.bottom && r.bottom > box.y),
      editReachable: entry.contains(hit), editHeight: box.height,
      horizontalOverflow: document.documentElement.scrollWidth - innerWidth
    };
  });
  assert(Math.abs(metrics.stripHeight) <= 1, 'Home artwork must start without a detached toolbar strip');
  assert(metrics.coversViewport, 'Home artwork must cover the bottom of the viewport');
  assert.equal(metrics.legacyHeaders, 0, 'Authored Home must not render a second legacy header');
  assert(!metrics.overlaps && metrics.editReachable && metrics.editHeight >= 72, 'Edit Home must remain reachable without covering clock/weather');
  assert(metrics.horizontalOverflow <= 0, 'Home must not overflow horizontally');
  const before = await page.evaluate(() => window.wallTouch.getHomeWidgets());
  await edit.click();
  await page.getByRole('region', { name: 'Edit Home widgets', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Cancel editing', exact: true }).click();
  await edit.waitFor();
  assert.deepEqual(await page.evaluate(() => window.wallTouch.getHomeWidgets()), before, 'Cancel must preserve the saved widget layout');
  return { ...metrics, editorCancelPreservesLayout: true, providerWrites: 0 };
}
