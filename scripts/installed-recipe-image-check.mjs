import assert from 'node:assert/strict';

// Runs only inside check-installed-app's verified disposable personal-profile copy.
// One replacement attempt; acceptance and reload affect the copy, never the owner profile.
export async function checkInstalledRecipeImage(page, capture) {
  const recipe = await page.evaluate(async () => (await window.wallTouch.getSnapshot()).today.recipe);
  assert(recipe, 'A current recipe is required for connected image verification');
  const current = await page.evaluate(id => window.wallTouch.getRecipeImage(id), recipe.id);
  assert.equal(current.status, 'ready', 'The existing recipe image must remain available');
  const openRecipe = async () => {
    await page.evaluate(() => window.wallTouch.navigate('recipes'));
    await page.locator('[data-active-module="recipes"]').waitFor();
    const entry = page.locator('.recipe-list button').filter({ has: page.getByText(recipe.title, { exact: true }) });
    await entry.and(page.locator(':enabled')).click();
    await page.locator('.recipe-detail').getByRole('heading', { name: recipe.title, exact: true }).waitFor();
  };
  await openRecipe();
  const detailImage = page.locator('.recipe-detail-image');
  await page.waitForFunction(url => {
    const image = document.querySelector('.recipe-detail-image');
    return image?.getAttribute('src') === url && image.complete && image.naturalWidth > 0;
  }, current.assetUrl);
  const originalSize = await detailImage.evaluate(image => ({ width: image.naturalWidth, height: image.naturalHeight }));
  await capture('recipe-image-original.png');
  await page.getByRole('button', { name: 'Replace image', exact: true }).and(page.locator(':enabled')).click();
  const previewImage = page.locator('.recipe-image-preview img');
  await previewImage.waitFor({ timeout: 20000 });
  const keep = page.getByRole('button', { name: 'Keep new image', exact: true });
  await keep.and(page.locator(':enabled')).waitFor();
  const candidate = await previewImage.evaluate(image => ({ url: image.getAttribute('src'), width: image.naturalWidth, height: image.naturalHeight, complete: image.complete }));
  assert(candidate.complete && Math.max(candidate.width, candidate.height) >= 640 && Math.min(candidate.width, candidate.height) >= 360, 'The real replacement must decode at wall-usable resolution');
  assert.notEqual(candidate.url, current.assetUrl, 'Replacement must differ from the current image');
  assert.deepEqual(await page.evaluate(id => window.wallTouch.getRecipeImage(id), recipe.id), current, 'Previewing must not replace current artwork');
  await previewImage.scrollIntoViewIfNeeded();
  await capture('recipe-image-sharper-preview.png');
  await keep.click();
  await previewImage.waitFor({ state: 'detached' });
  await page.waitForFunction(url => document.querySelector('.recipe-detail-image')?.getAttribute('src') === url, candidate.url);
  assert.equal((await page.evaluate(id => window.wallTouch.getRecipeImage(id), recipe.id)).assetUrl, candidate.url);
  await page.reload();
  await page.locator('[data-active-module]').waitFor();
  await page.evaluate(() => window.wallTouch.navigate('today'));
  await page.locator('[data-active-module="today"]').waitFor();
  assert.equal((await page.evaluate(id => window.wallTouch.getRecipeImage(id), recipe.id)).assetUrl, candidate.url, 'Accepted artwork must survive renderer reload');
  await page.waitForFunction(url => [...document.images].some(image => image.getAttribute('src') === url && image.complete && image.naturalWidth > 0), candidate.url);
  await capture('recipe-image-home-after-accept.png');
  return { originalSize, replacementSize: { width: candidate.width, height: candidate.height }, previewPreservedOriginal: true, acceptedInDisposableCopy: true, restoredAfterReload: true, replacementAttempts: 1 };
}
