import assert from 'node:assert/strict';

// Read-only provider data; only local detail disclosure is exercised.
export async function checkInstalledSpotifyLibrary(page, runtime, capture) {
  const items = runtime.search?.items ?? [];
  assert(items.length > 0, 'Connected library verification requires saved search results');
  await page.waitForFunction(count => document.querySelectorAll('.spotify-search-results .spotify-library-item').length === count, items.length);
  await page.waitForFunction(() => [...document.querySelectorAll('.spotify-library-play img')].every(image => image.complete && image.naturalWidth > 0));
  const artwork = await page.locator('.spotify-library-play').evaluateAll(buttons => ({
    decodedImages: buttons.filter(button => button.querySelector('img')?.naturalWidth > 0).length,
    fallbackIcons: buttons.filter(button => button.querySelector(':scope > svg')).length
  }));
  const geometry = await page.locator('.spotify-library-item').evaluateAll(rows => rows.map(row => {
    const box = row.getBoundingClientRect();
    return { width: box.width, height: box.height, controls: [...row.querySelectorAll('button')].map(button => {
      const rect = button.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    }) };
  }));
  assert(geometry.every(row => row.height <= 132 && row.controls.every(control => control.width >= 72 && control.height >= 72)), 'Connected library rows must stay compact with touch-sized controls');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await capture('installed-spotify-compact-library.png');
  const index = items.reduce((selected, item, current) => item.subtitle.length > items[selected].subtitle.length ? current : selected, 0);
  const row = page.locator('.spotify-search-results .spotify-library-item').nth(index);
  const expand = row.locator('.spotify-library-expand');
  await expand.click();
  const details = row.locator('.spotify-library-item-details');
  await details.waitFor({ state: 'visible' });
  assert.equal(await details.locator('h3').textContent(), items[index].title);
  if (items[index].subtitle) assert.equal(await details.locator('p').textContent(), items[index].subtitle);
  await details.scrollIntoViewIfNeeded();
  await capture('installed-spotify-library-details.png');
  await expand.click();
  await details.waitFor({ state: 'hidden' });
  assert.equal(artwork.decodedImages + artwork.fallbackIcons, geometry.length, 'Every library item must have decoded artwork or a clean fallback');
  return { itemCount: geometry.length, searchCount: items.length, maxCollapsedHeight: Math.max(...geometry.map(row => row.height)), artwork, fullTitleAndDescriptionRetained: true, expandedAndCollapsed: true };
}
