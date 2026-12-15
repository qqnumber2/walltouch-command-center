import assert from 'node:assert/strict';
import { waitForAppState } from './wait-for-app-state.mjs';

// Enter the entire query through dispatched touch contacts. Never fill the input,
// inject its value, use a physical keyboard, or send a Spotify playback command.
export async function checkInstalledSpotifyTouch(page, capture) {
  await page.evaluate(() => window.wallTouch.navigate('media'));
  await page.locator('[data-active-module="media"]').waitFor();
  await waitForAppState(page, async () => (await window.wallTouch.getSpotifyConnection()).connection.state === 'connected', undefined, { timeout: 30000, label: 'connected Spotify touch search' });
  const before = await page.evaluate(() => window.wallTouch.getSpotifyConnection());
  const input = page.getByRole('textbox', { name: 'Search Spotify', exact: true });
  const cdp = await page.context().newCDPSession(page);
  async function tap(locator) {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    assert(box, 'Touch target must be laid out');
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    assert(await locator.evaluate((target, at) => target.contains(document.elementFromPoint(at.x, at.y)), point), 'Touch target must not be covered');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 1, radiusX: 3, radiusY: 3, force: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  try {
    await tap(input);
    const keyboard = page.getByRole('region', { name: 'Spotify search keyboard', exact: true });
    await keyboard.waitFor({ timeout: 5000 });
    await tap(keyboard.getByRole('button', { name: 'Clear search', exact: true }));
    await page.waitForFunction(() => document.querySelector('.spotify-search input').value === '');
    let expected = '';
    for (const character of ['a', 'b', 'b', 'c']) {
      await tap(keyboard.getByRole('button', { name: `Type ${character}`, exact: true }));
      expected += character;
      await page.waitForFunction(value => document.querySelector('.spotify-search input').value === value, expected);
    }
    await tap(keyboard.getByRole('button', { name: 'Backspace', exact: true }));
    await page.waitForFunction(() => document.querySelector('.spotify-search input').value === 'abb');
    await tap(keyboard.getByRole('button', { name: 'Type a', exact: true }));
    await page.waitForFunction(() => document.querySelector('.spotify-search input').value === 'abba');
    const targets = await keyboard.locator('button').evaluateAll(buttons => buttons.map(button => { const box = button.getBoundingClientRect(); return { width: box.width, height: box.height }; }));
    assert(targets.every(target => target.width >= 72 && target.height >= 72), 'On-screen keys must have 72px touch targets');
    assert.equal(await keyboard.evaluate(element => element.scrollWidth > element.clientWidth + 1), false, 'Keyboard must not overflow');
    await capture('installed-spotify-touch-keyboard.png');
    await tap(keyboard.getByRole('button', { name: 'Search music', exact: true }));
    await keyboard.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Search', exact: true }).and(page.locator(':enabled')).waitFor({ timeout: 45000 });
    const after = await page.evaluate(() => window.wallTouch.getSpotifyConnection());
    assert.equal(after.searchError ?? null, null, 'The touch-typed request must succeed, not retain old results after failure');
    assert.equal(after.search?.query, 'abba');
    assert.notEqual(after.search?.updatedAt, before.search?.updatedAt, 'The request must produce fresh results');
    assert.deepEqual(after.commands, before.commands, 'Touch typing and search must not control playback');
    await capture('installed-spotify-touch-results.png');
    await tap(page.getByRole('button', { name: 'Show search keyboard', exact: true }));
    await keyboard.waitFor();
    await tap(keyboard.getByRole('button', { name: 'Hide keyboard', exact: true }));
    await keyboard.waitFor({ state: 'hidden' });
    return { query: after.search.query, matches: after.search.items.length, touchOnlyEntry: true, backspaceVerified: true, toggleVerified: true, keyTargets: targets.length, playbackCommandsSent: 0 };
  } finally { await cdp.detach(); }
}
