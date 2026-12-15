import assert from 'node:assert/strict';
import { waitForAppState } from './wait-for-app-state.mjs';

export async function checkInstalledSpotifyPages(page, capture) {
  await page.evaluate(() => window.wallTouch.navigate('media'));
  await page.locator('[data-active-module="media"]').waitFor();
  await waitForAppState(page, async () => (await window.wallTouch.getSpotifyConnection()).connection.state === 'connected', undefined, { timeout: 30000, label: 'connected Spotify for playlist reads' });
  const before = await page.evaluate(() => window.wallTouch.getSpotifyConnection());
  await page.getByRole('button', { name: 'Refresh playlists', exact: true }).and(page.locator(':enabled')).click();
  await page.getByRole('button', { name: 'Refresh playlists', exact: true }).and(page.locator(':enabled')).waitFor({ timeout: 45000 });
  const first = await page.evaluate(() => window.wallTouch.getSpotifyConnection());
  assert.equal(first.playlistError ?? null, null, 'Playlist refresh must succeed');
  assert(first.playlistPage, 'Playlist paging metadata must be available');
  assert.equal(first.playlistPage.offset, 0);
  assert(first.playlists.length <= 24, 'Each native page must be bounded');
  const controls = page.getByRole('navigation', { name: 'Playlist pages', exact: true });
  await controls.waitFor();
  await page.waitForFunction(count => document.querySelectorAll('.spotify-playlist-rail .spotify-library-item').length === count, first.playlists.length);
  const firstLabel = first.playlists.length > 0
    ? `Showing playlists 1–${first.playlists.length} of ${first.playlistPage.total}`
    : 'No playlists found in your library.';
  await page.waitForFunction(expected => document.querySelector('.spotify-playlist-count')?.textContent === expected, firstLabel);
  assert(await page.getByRole('button', { name: 'Previous playlists', exact: true }).isDisabled());
  const result = { total: first.playlistPage.total, firstPageCount: first.playlists.length, traversedNextAndPrevious: false, playbackCommandsSent: 0 };
  await controls.scrollIntoViewIfNeeded();
  await capture('installed-spotify-playlists-first.png');
  if (first.playlistPage.nextOffset !== null) {
    await page.getByRole('button', { name: 'Next playlists', exact: true }).click();
    await waitForAppState(page, async offset => (await window.wallTouch.getSpotifyConnection()).playlistPage?.offset === offset, first.playlistPage.nextOffset, { timeout: 45000, label: 'next playlist page' });
    const next = await page.evaluate(() => window.wallTouch.getSpotifyConnection());
    await page.waitForFunction(expected => document.querySelector('.spotify-playlist-count')?.textContent === expected, `Showing playlists ${next.playlistPage.offset + 1}–${next.playlistPage.offset + next.playlists.length} of ${next.playlistPage.total}`);
    await controls.scrollIntoViewIfNeeded();
    await capture('installed-spotify-playlists-next.png');
    assert(next.playlists.length <= 24);
    result.nextPageCount = next.playlists.length;
    await page.getByRole('button', { name: 'Previous playlists', exact: true }).click();
    await waitForAppState(page, async () => (await window.wallTouch.getSpotifyConnection()).playlistPage?.offset === 0, undefined, { timeout: 45000, label: 'previous playlist page' });
    await page.waitForFunction(expected => document.querySelector('.spotify-playlist-count')?.textContent === expected, firstLabel);
    assert(await page.getByRole('button', { name: 'Previous playlists', exact: true }).isDisabled());
    result.traversedNextAndPrevious = true;
  } else assert(await page.getByRole('button', { name: 'Next playlists', exact: true }).isDisabled());
  const after = await page.evaluate(() => window.wallTouch.getSpotifyConnection());
  assert.equal(after.connection.state, 'connected');
  assert.equal(after.playlistError ?? null, null);
  assert.deepEqual(after.commands, before.commands, 'Browsing must not send playback commands');
  const sizes = await controls.locator('button').evaluateAll(buttons => buttons.map(button => { const rect = button.getBoundingClientRect(); return { width: rect.width, height: rect.height }; }));
  assert(sizes.every(size => size.width >= 72 && size.height >= 72));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.evaluate(() => window.wallTouch.navigate('today'));
  await page.locator('[data-active-module="today"]').waitFor();
  return result;
}
