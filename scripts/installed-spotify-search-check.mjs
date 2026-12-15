import assert from 'node:assert/strict';
import { waitForAppState } from './wait-for-app-state.mjs';

// Reads the actual provider through native UI; never selects a device or plays media.
export async function checkInstalledSpotifySearch(page, capture) {
  await page.evaluate(() => window.wallTouch.navigate('media'));
  await page.locator('[data-active-module="media"]').waitFor();
  await waitForAppState(page, async () => (await window.wallTouch.getSpotifyConnection()).connection.state === 'connected', undefined, { timeout: 30000, label: 'connected Spotify search' });
  const before = await page.evaluate(() => window.wallTouch.getSpotifyConnection());
  const category = page.getByRole('combobox', { name: 'Search category', exact: true });
  await category.waitFor();
  const result = { hadActiveDevice: before.media.selectedDevice?.active === true || before.devices.some(device => device.active), categories: [], playbackCommandsSent: 0 };
  const discovery = await page.locator('.spotify-discovery').boundingBox();
  assert(discovery.y < 500, 'Search must be visible near the top of Media');
  result.searchTop = discovery.y;
  const chooseDevice = page.getByRole('button', { name: 'Choose device', exact: true });
  await chooseDevice.click();
  await page.locator('#spotify-device-choice-panel').waitFor({ state: 'visible' });
  await chooseDevice.click();
  await page.locator('#spotify-device-choice-panel').waitFor({ state: 'hidden' });
  result.devicePickerReachable = true;
  for (const type of ['track', 'album', 'artist', 'playlist', 'show', 'episode']) {
    const query = ['show', 'episode'].includes(type) ? 'sleep' : 'evening';
    await page.getByRole('textbox', { name: 'Search Spotify', exact: true }).fill(query);
    await category.selectOption(type);
    await page.getByRole('button', { name: 'Search', exact: true }).and(page.locator(':enabled')).click();
    // An old searchError may remain while this request runs; it is not a
    // completion signal. The form reenables only after the current IPC settles.
    await page.getByRole('button', { name: 'Search', exact: true }).and(page.locator(':enabled')).waitFor({ timeout: 45000 });
    const runtime = await page.evaluate(() => window.wallTouch.getSpotifyConnection());
    assert.equal(runtime.searchError ?? null, null, `Native ${type} search must succeed`);
    assert.equal(runtime.connection.state, 'connected');
    assert.equal(runtime.search.query, query);
    assert.deepEqual(runtime.search.request, { query, types: [type], limit: 10, offset: 0 });
    assert(runtime.search.items.length <= 10);
    assert(runtime.search.items.every(item => item.kind === type));
    await page.getByRole('button', { name: 'Search', exact: true }).and(page.locator(':enabled')).waitFor();
    await page.waitForFunction(expected => {
      const status = document.querySelector('.spotify-search-status')?.textContent ?? '';
      return status.includes(`“${expected.query}”`) && !status.startsWith('Searching') && document.querySelectorAll('.spotify-search-results .spotify-library-item').length === expected.count;
    }, { query, count: runtime.search.items.length });
    if (runtime.search.items.length > 0) {
      const row = page.locator('.spotify-search-results .spotify-library-item').first();
      const detailsButton = row.locator('.spotify-library-expand');
      assert(await detailsButton.locator('span').evaluate(label => label.getBoundingClientRect().height <= parseFloat(getComputedStyle(label).lineHeight) * 1.2), 'Details label must not break across lines');
      assert.equal(await row.locator('.spotify-library-play').evaluate(button => getComputedStyle(button).opacity), '1', 'Song details must remain readable without an active device');
      await detailsButton.click();
      await row.locator('.spotify-library-item-details').waitFor({ state: 'visible' });
      assert.equal(await row.locator('.spotify-library-item-details h3').textContent(), runtime.search.items[0].title);
      await detailsButton.click();
      await row.locator('.spotify-library-item-details').waitFor({ state: 'hidden' });
      const queueButton = row.getByRole('button', { name: `Add to queue: ${runtime.search.items[0].title}`, exact: true });
      if (type === 'track' || type === 'episode') {
        await queueButton.waitFor();
        const active = (runtime.media.selectedDevice ?? runtime.devices.find(device => device.active))?.active === true;
        assert.equal(await queueButton.isDisabled(), !active || runtime.media.restrictions.includes('queue'));
        const target = await queueButton.boundingBox();
        assert(target.width >= 72 && target.height >= 72, 'Queue action must be touch sized');
      } else assert.equal(await queueButton.count(), 0, 'Only songs and episodes can be queued');
    }
    if (type === 'track' || type === 'album' || type === 'show') {
      await page.locator('.spotify-discovery').scrollIntoViewIfNeeded();
      await capture(`installed-spotify-search-${type}.png`);
    }
    result.categories.push({ type, count: runtime.search.items.length });
  }
  const after = await page.evaluate(() => window.wallTouch.getSpotifyConnection());
  assert.deepEqual(after.commands, before.commands, 'Searching must not send playback commands');
  await page.getByRole('button', { name: 'View queue', exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.id === 'spotify-queue-heading');
  result.queueNavigationVerified = true;
  // The query's enclosing label is the actual focus target, including its
  // border, icon, and padding; the inner text box excludes those pixels.
  const sizes = await page.locator('.spotify-search label, .spotify-search select, .spotify-search button').evaluateAll(elements => elements.map(element => { const rect = element.getBoundingClientRect(); return { width: rect.width, height: rect.height }; }));
  const inputBox = await page.getByRole('textbox', { name: 'Search Spotify', exact: true }).boundingBox();
  result.searchControlSizes = sizes;
  result.innerTextBoxHeight = inputBox.height;
  assert(sizes.every(size => size.width >= 72 && size.height >= 72), `Search focus/selection targets must remain touch sized: ${JSON.stringify(sizes)}`);
  await page.locator('.spotify-search label').click({ position: { x: 8, y: sizes[0].height / 2 } });
  await page.waitForFunction(() => document.activeElement === document.querySelector('.spotify-search input'));
  result.queryLabelFocusVerified = true;
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.evaluate(() => window.wallTouch.navigate('today'));
  await page.locator('[data-active-module="today"]').waitFor();
  return result;
}
