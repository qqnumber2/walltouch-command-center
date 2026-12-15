import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron } from 'playwright-core';
import { waitForAppState } from './wait-for-app-state.mjs';

// Run only after the 0.4.135 candidate is built. The shipped ASAR is never
// changed: a guarded staging wrapper loads its byte-for-byte copy. All recipe
// and preference writes belong to a new temporary profile, with no owner data.
const root = resolve(import.meta.dirname, '..');
const output = join(root, 'artifacts/recipe-ingredients-20260916/candidate');
const sourceDirectory = join(root, 'release/win-unpacked');
const expectedVersion = '0.4.135';
const storageKey = 'walltouch-recipe-ingredients-v1';
const sha256 = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const recipes = [
  { title: 'Chicken rice', minutes: 25, ingredients: ['1 lb chicken', '2 cups rice', '1 onion, diced'] },
  { title: 'Lemon roast', minutes: 60, ingredients: ['Chicken', 'Lemon'] },
  { title: 'Onion soup', minutes: 20, ingredients: ['2 onions, chopped', 'Stock'] }
].map(recipe => ({ ...recipe, description: 'Isolated package-check recipe', servings: 2, steps: ['Cook the synthetic test recipe.'], sourceUrl: '' }));
const result = { verdict: 'FAIL', recipeIngredientsVerdict: 'FAIL', version: expectedVersion, originalAsarSha256: null, rendererErrors: [], cases: [] };
let application, page, touch, profile, staging;
await mkdir(output, { recursive: true });

async function point(type, x, y) {
  await touch.send('Input.dispatchTouchEvent', { type, touchPoints: ['touchEnd', 'touchCancel'].includes(type) ? [] : [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
  await page.evaluate(() => new Promise(done => requestAnimationFrame(done)));
}

async function tap(locator) {
  await locator.scrollIntoViewIfNeeded();
  const bounds = await locator.boundingBox();
  assert(bounds, 'Touch target must have visible bounds');
  await point('touchStart', bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await point('touchEnd', bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
}

async function openRecipes() {
  const shell = page.locator('.portrait-shell[data-active-module]');
  await shell.waitFor();
  if (await shell.getAttribute('data-active-module') !== 'today') {
    await tap(page.locator('[data-portrait-dock]').getByRole('button', { name: 'Home', exact: true }));
  }
  await page.locator('.portrait-shell[data-active-module="today"]').waitFor();
  await tap(page.locator('[data-portrait-dock]').getByRole('button', { name: 'Apps', exact: true }));
  await page.locator('.portrait-shell[data-active-module="apps"]').waitFor();
  await tap(page.locator('.apps-shelf').getByRole('button', { name: 'Recipes', exact: true }));
  await page.locator('.portrait-shell[data-active-module="recipes"]').waitFor();
  await page.getByRole('heading', { name: 'Recipes', exact: true }).waitFor();
  const options = page.locator('.recipe-ingredient-options');
  if (!await options.isVisible()) await tap(page.getByRole('button', { name: /^Ingredients I have/ }));
  await options.waitFor();
}

async function matches(titles) {
  await page.getByRole('status').filter({ hasText: new RegExp(`^${titles.length} of ${recipes.length} recipes$`) }).waitFor();
  assert.deepEqual(await page.locator('.recipe-list button strong').allTextContents(), titles);
}

try {
  assert.equal(JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version, expectedVersion);
  const sourceAsar = join(sourceDirectory, 'resources/app.asar');
  const bytes = await readFile(sourceAsar);
  const header = JSON.parse(bytes.subarray(16, 16 + bytes.readUInt32LE(12)).toString());
  const packageEntry = header.files['package.json'];
  const offset = 8 + bytes.readUInt32LE(4) + Number(packageEntry.offset);
  const sourcePackage = JSON.parse(bytes.subarray(offset, offset + packageEntry.size).toString());
  assert.equal(sourcePackage.version, expectedVersion, 'Refuse an old or mismatched package');
  result.originalAsarSha256 = await sha256(sourceAsar);
  profile = await mkdtemp(join(tmpdir(), 'wt-display-idle-'));
  staging = join(await mkdtemp(join(tmpdir(), 'wt-recipe-ingredients-stage-')), 'application');
  result.profile = profile;
  result.staging = staging;
  await cp(sourceDirectory, staging, { recursive: true, force: false, errorOnExist: true });
  const executablePath = join(staging, 'WallTouch Command Center.exe');
  assert.equal(await sha256(executablePath), await sha256(join(sourceDirectory, 'WallTouch Command Center.exe')));
  await rename(join(staging, 'resources/app.asar'), join(staging, 'resources/original-app.asar'));
  assert.equal(await sha256(join(staging, 'resources/original-app.asar')), result.originalAsarSha256);
  const wrapper = join(staging, 'resources/app');
  await mkdir(wrapper);
  await writeFile(join(wrapper, 'package.json'), JSON.stringify({ ...sourcePackage, main: 'bootstrap.cjs' }));
  const bootstrap = await readFile(join(root, 'scripts/check-display-idle-bootstrap.cjs'), 'utf8');
  const networkGuard = `
globalThis.__displayIdleProbe.blockedFetches = [];
globalThis.fetch = async input => {
  const value = typeof input === 'string' ? input : input?.url ?? String(input);
  let host = 'unknown'; try { host = new URL(value).hostname; } catch {}
  globalThis.__displayIdleProbe.blockedFetches.push(host);
  throw new Error('Remote fetches disabled in isolated recipe-ingredient check');
};
app.once('ready', () => require('electron').session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
  const protocol = new URL(details.url).protocol;
  callback({ cancel: protocol === 'http:' || protocol === 'https:' });
}));
`;
  assert(bootstrap.includes('const archive ='));
  await writeFile(join(wrapper, 'bootstrap.cjs'), bootstrap.replace('const archive =', networkGuard + '\nconst archive ='));
  await writeFile(join(profile, 'settings.json'), JSON.stringify({ version: 4, visualTheme: 'living-canopy', colorScheme: 'day', motionLevel: 'still', soundFeedback: 'off', touchEffects: 'off', startAtLogin: false, newsFeedUrl: 'https://example.invalid/isolated-recipe-feed', photoFolder: null, pokemonUrl: 'http://localhost:3000/', calendarProvider: 'outlook', taskProvider: 'microsoft', photoProvider: 'local', displayOffMinutes: 0, ambientPhotoSeconds: 45, googleOAuthClientId: null }));
  await mkdir(join(profile, 'data'));
  await writeFile(join(profile, 'data/recipes.json'), JSON.stringify({ version: 1, recipes: [] }));
  const env = { ...process.env, WALLTOUCH_DISPLAY_IDLE_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  application = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`], env, timeout: 30000 });
  result.identity = await application.evaluate(({ app }) => ({ profile: app.getPath('userData'), packaged: app.isPackaged, version: app.getVersion(), guarded: globalThis.__displayIdleProbe?.startupGuard }));
  assert.equal(resolve(result.identity.profile).toLowerCase(), resolve(profile).toLowerCase());
  assert(result.identity.packaged && result.identity.guarded);
  assert.equal(result.identity.version, expectedVersion);
  const deadline = Date.now() + 30000;
  while (!page && Date.now() < deadline) {
    page = application.windows().find(candidate => candidate.url().startsWith('file:') && new URL(candidate.url()).pathname.endsWith('/dist-release/renderer/shell.html'));
    if (!page) await new Promise(done => setTimeout(done, 100));
  }
  assert(page, 'Packaged release shell must load');
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => result.rendererErrors.push(error.message));
  const windowHandle = await application.browserWindow(page);
  await windowHandle.evaluate(window => { window.setOpacity(1); window.setFocusable(true); window.setIgnoreMouseEvents(false); window.webContents.setBackgroundThrottling(false); window.setFullScreen(true); window.show(); window.focus(); });
  await page.waitForFunction(() => document.visibilityState === 'visible' && document.hasFocus() && typeof window.wallTouch?.getSnapshot === 'function');
  await application.evaluate(() => { const helper = process._getActiveHandles().find(handle => /WallTouch\.DisplayWatch\.exe$/i.test(handle.spawnfile ?? '')); if (!helper?.stdin?.write.__displayIdleSafe) throw Error('Display OFF interception missing'); });
  await waitForAppState(page, async () => { const settings = (await window.wallTouch.getSnapshot()).settings; return settings.displayOffMinutes === 0 && settings.startAtLogin === false && settings.googleOAuthClientId === null && settings.photoFolder === null; }, undefined, { label: 'isolated safe profile' });
  touch = await page.context().newCDPSession(page);
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  assert.deepEqual(await page.evaluate(() => window.wallTouch.listRecipes()), [], 'Only the new empty temporary library may be seeded');
  // saveRecipe prepends, so reverse insertion preserves the declared order.
  await page.evaluate(async inputs => { for (const input of [...inputs].reverse()) await window.wallTouch.saveRecipe(input); }, recipes);
  assert.deepEqual(await page.evaluate(async () => (await window.wallTouch.listRecipes()).map(recipe => recipe.title)), recipes.map(recipe => recipe.title));
  // Reload asks the unmodified renderer to fetch the newly saved library.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openRecipes();
  await matches(recipes.map(recipe => recipe.title));
  const options = page.locator('.recipe-ingredient-options');
  const checkbox = name => options.getByRole('checkbox', { name, exact: true });
  const catalogSize = await options.getByRole('checkbox').count();
  for (const name of ['Chicken', 'Rice', 'Onion', 'Lemon', 'Stock']) assert.equal(await checkbox(name).count(), 1, `${name} must have one normalized checkbox`);
  assert.equal(await options.getByRole('checkbox', { name: /onion/i }).count(), 1, 'Onion and prepared plural onions must share one choice');
  result.cases.push('Real packaged saveRecipe persists three isolated fixtures; Apps > Recipes exposes one normalized onion choice');
  await tap(checkbox('Chicken'));
  await matches(['Chicken rice', 'Lemon roast']);
  await tap(checkbox('Rice'));
  await matches(['Chicken rice']);
  assert(await checkbox('Chicken').isChecked());
  assert(await checkbox('Rice').isChecked());
  assert.equal(await checkbox('Stock').count(), 1, 'Filtering must retain ingredients from hidden recipes');
  assert.equal(await options.getByRole('checkbox').count(), catalogSize);
  assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).sort(), storageKey), ['chicken', 'rice']);
  result.cases.push('On-screen Chicken + Rice touch checks use AND matching, permit extra onion, and retain the complete checklist');
  await page.evaluate(async () => { await document.fonts.ready; await new Promise(done => requestAnimationFrame(done)); });
  result.screenshot = 'recipe-ingredients.png';
  await page.screenshot({ path: join(output, result.screenshot), fullPage: true });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openRecipes();
  await matches(['Chicken rice']);
  assert(await checkbox('Chicken').isChecked());
  assert(await checkbox('Rice').isChecked());
  result.cases.push('Chicken and Rice selections survive a packaged renderer reload');
  await tap(page.getByRole('button', { name: 'Clear ingredients', exact: true }));
  await matches(recipes.map(recipe => recipe.title));
  assert.equal(await options.locator('input:checked').count(), 0);
  assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey), []);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openRecipes();
  await matches(recipes.map(recipe => recipe.title));
  assert.equal(await options.locator('input:checked').count(), 0);
  result.cases.push('Clear ingredients restores all recipes and remains cleared after reload');
  result.guards = await application.evaluate(() => globalThis.__displayIdleProbe);
  assert(result.guards.startupGuard);
  assert.deepEqual(result.guards.commands, []);
  assert.deepEqual(result.rendererErrors, []);
  assert.equal(await sha256(sourceAsar), result.originalAsarSha256, 'Source package must remain untouched');
  assert.equal(await sha256(join(staging, 'resources/original-app.asar')), result.originalAsarSha256, 'Staged package must remain untouched');
  result.recipeIngredientsVerdict = 'PASS';
  result.verdict = 'PASS';
} catch (error) {
  result.error = String(error.stack ?? error);
  process.exitCode = 1;
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {});
    await writeFile(join(output, 'failure.html'), await page.content().catch(() => ''));
  }
} finally {
  // ElectronApplication.close requests normal application quit; never force-kill.
  if (application) {
    try { await application.close(); result.normalClose = true; }
    catch (error) { result.normalClose = false; result.closeError = String(error); result.verdict = 'FAIL'; result.recipeIngredientsVerdict = 'FAIL'; process.exitCode = 1; }
  }
  await writeFile(join(output, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}
