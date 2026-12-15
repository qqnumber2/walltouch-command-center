import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

// Real App and real touch keyboard, with the purpose fixture's complete fake
// desktop boundary. The recipes below exist only in this isolated Vite origin.
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/recipe-ingredients-20260916/check');
const fixedNow = '2026-09-16T20:00:00.000Z';
const selectedWidth = Number(process.argv.find(arg => arg.startsWith('--width='))?.split('=')[1] ?? 0);
const viewports = [{ width: 720, height: 1280 }, { width: 1440, height: 2560 }].filter(size => !selectedWidth || size.width === selectedWidth);
assert(viewports.length, 'Supported --width values: 720 or 1440');
const recipeBase = { description: 'Synthetic recipe for the ingredient picker check.', minutes: 25, servings: 4, sourceUrl: '', steps: ['Prepare the ingredients.', 'Cook and serve.'], updatedAt: fixedNow };
const pantry = ['Almond', 'Apple', 'Apricot', 'Artichoke', 'Asparagus', 'Avocado', 'Banana', 'Barley', 'Basil', 'Beet', 'Blackberry', 'Blueberry', 'Broccoli', 'Buckwheat', 'Cabbage', 'Cardamom', 'Carrot', 'Cashew', 'Cauliflower', 'Celery', 'Cherry', 'Chickpea', 'Chive', 'Cilantro', 'Cinnamon', 'Coconut', 'Coriander', 'Corn', 'Couscous', 'Cranberry', 'Cucumber', 'Cumin', 'Dill', 'Egg', 'Eggplant', 'Fennel', 'Fig', 'Flour', 'Garlic', 'Ginger', 'Grape', 'Hazelnut', 'Honey', 'Kale', 'Kiwi', 'Lavender', 'Leek', 'Lentil', 'Lettuce', 'Lime', 'Mango', 'Mint', 'Mushroom', 'Mustard', 'Nutmeg', 'Oat', 'Olive', 'Oregano', 'Paprika', 'Parsley', 'Peach', 'Peanut', 'Pear', 'Pepper', 'Pineapple', 'Pistachio', 'Plum', 'Potato', 'Pumpkin', 'Quinoa', 'Radish', 'Raspberry', 'Rosemary', 'Saffron', 'Sage', 'Salt', 'Sesame', 'Spinach', 'Strawberry', 'Thyme', 'Tomato', 'Turmeric', 'Turnip', 'Vanilla', 'Walnut', 'Watermelon', 'Zucchini'];
const recipes = [
  { ...recipeBase, id: 'fixture-chicken-rice', title: 'Chicken rice', ingredients: ['1 lb chicken', '2 cups rice', '1 onion, diced'] },
  { ...recipeBase, id: 'fixture-lemon-roast', title: 'Lemon roast', minutes: 45, ingredients: ['Chicken', 'Lemon'] },
  { ...recipeBase, id: 'fixture-onion-soup', title: 'Onion soup', ingredients: ['2 onions, chopped', 'Stock'] },
  { ...recipeBase, id: 'fixture-pantry', title: 'Pantry sampler', ingredients: pantry }
];
const result = { verdict: 'FAIL', fixtureData: true, fixedNow, timeZone: 'America/New_York', viewports, cases: [], captures: [], probes: [], geometry: [], errors: [], consoleErrors: [], blockedRequests: [], failedResponses: [] };
const fixtureFile = resolve(root, 'scripts/fixtures/purpose-themes.tsx');
const fixtureSource = await readFile(fixtureFile, 'utf8');
const recipeDeclaration = /^const sampleRecipe = .*;\r?$/m;
const listDeclaration = 'listRecipes: async () => clone([sampleRecipe])';
assert(recipeDeclaration.test(fixtureSource), 'Expected purpose-fixture recipe declaration');
assert(fixtureSource.includes(listDeclaration), 'Expected purpose-fixture recipe API declaration');
const server = await createServer({
  root, cacheDir: resolve(output, '.vite'), configFile: false,
  plugins: [{ name: 'isolated-ingredient-recipes', enforce: 'pre', transform(code, id) {
    if (id.split('?')[0].replaceAll('\\', '/') !== fixtureFile.replaceAll('\\', '/')) return;
    return code.replace(recipeDeclaration, `const ingredientFixtureRecipes = ${JSON.stringify(recipes)};\nconst sampleRecipe = ingredientFixtureRecipes[0];`)
      .replace(listDeclaration, 'listRecipes: async () => clone(ingredientFixtureRecipes)')
      .replace("snapshot.activeRoute = 'today';", "snapshot.activeRoute = 'today';\nsnapshot.applications = { applications: [{ id: 'recipes', route: 'recipes', name: 'Recipes', kind: 'native', availability: 'available', pinned: false, canLaunch: true }] };")
      .replace('Sample data · Isolated browser fixture', 'Synthetic recipes · Isolated browser fixture');
  } }, react()],
  optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'zod', '@excalidraw/excalidraw'] },
  define: { __WALLTOUCH_BUILD_PROFILE__: JSON.stringify('release') },
  server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom'
});
server.middlewares.use(async (request, response, next) => {
  if (request.url?.startsWith('/excalidraw/')) {
    const assetRoot = resolve(root, 'node_modules/@excalidraw/excalidraw/dist/prod');
    const path = resolve(assetRoot, decodeURIComponent(new URL(request.url, 'http://fixture').pathname.slice('/excalidraw/'.length)));
    if (!path.startsWith(assetRoot + sep)) { response.statusCode = 403; response.end(); return; }
    try { const bytes = await readFile(path); response.setHeader('Content-Type', path.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream'); response.end(bytes); } catch { response.statusCode = 404; response.end(); }
    return;
  }
  if (!request.url?.startsWith('/__recipe-ingredients')) return next();
  response.setHeader('Content-Type', 'text/html');
  response.end(await server.transformIndexHtml(request.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="/scripts/fixtures/purpose-themes.tsx"></script></body></html>'));
});
let browser, context, page;
await mkdir(output, { recursive: true });
try {
  console.log('Starting isolated ingredient-picker server.');
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  console.log(`Ingredient-picker server listening at ${origin}.`);
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const viewport of viewports) {
    console.log(`Checking ingredient picker at ${viewport.width}×${viewport.height}.`);
    context = await browser.newContext({ hasTouch: true, viewport, deviceScaleFactor: 1, timezoneId: result.timeZone, serviceWorkers: 'block' });
    context.setDefaultTimeout(30000);
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
      result.blockedRequests.push(url.origin + url.pathname); return route.abort();
    });
    page = await context.newPage();
    await page.clock.setFixedTime(new Date(fixedNow));
    page.on('pageerror', error => result.errors.push({ width: viewport.width, message: error.message }));
    page.on('console', message => { if (message.type() === 'error') result.consoleErrors.push({ width: viewport.width, message: message.text() }); });
    page.on('response', response => { if (response.status() >= 400) result.failedResponses.push({ width: viewport.width, status: response.status(), url: response.url().replace(origin, '') }); });
    const options = page.locator('.recipe-ingredient-options');
    const toggle = page.getByRole('button', { name: /^Ingredients I have/ });
    const checkbox = name => options.getByRole('checkbox', { name, exact: true });
    const search = page.getByRole('searchbox', { name: 'Search ingredient checklist', exact: true });
    async function route(name) { await page.locator(`.portrait-shell[data-active-module="${name}"]`).waitFor(); }
    async function openRecipes() {
      await route('today');
      await page.locator('[data-purpose-sample-label]').waitFor();
      await page.locator('[data-portrait-dock]').getByRole('button', { name: 'Apps', exact: true }).tap();
      await route('apps');
      await page.locator('.apps-shelf').getByRole('button', { name: 'Recipes', exact: true }).tap();
      await route('recipes');
      await page.getByRole('heading', { name: 'Recipes', exact: true }).waitFor();
      await toggle.waitFor();
    }
    async function matches(titles) {
      await page.getByRole('status').filter({ hasText: new RegExp(`^${titles.length} of ${recipes.length} recipes$`) }).waitFor();
      assert.deepEqual(await page.locator('.recipe-list button strong').allTextContents(), titles);
    }
    async function openPicker() {
      if (!(await options.isVisible())) await toggle.tap();
      await options.waitFor(); await search.waitFor();
    }
    async function capture(name) {
      await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(image => image.decode().catch(() => {}))); await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); });
      const geometry = await page.evaluate(() => ({ width: innerWidth, documentWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth, shell: document.querySelector('.portrait-shell')?.getBoundingClientRect().toJSON(), options: document.querySelector('.recipe-ingredient-options')?.getBoundingClientRect().toJSON(), optionsScroll: document.querySelector('.recipe-ingredient-options')?.scrollTop }));
      assert(geometry.documentWidth <= viewport.width + 1 && geometry.bodyWidth <= viewport.width + 1, `${name}: no horizontal page overflow`);
      result.geometry.push({ width: viewport.width, name, ...geometry });
      const path = resolve(output, `${viewport.width}-${name}.png`);
      await page.screenshot({ path }); result.captures.push({ width: viewport.width, name, path });
    }
    async function keyboardText(value, screenshot) {
      await search.tap();
      const keyboard = page.getByRole('region', { name: 'On-screen keyboard', exact: true });
      await keyboard.waitFor();
      const oldLength = (await search.inputValue()).length;
      for (let index = 0; index < oldLength; index++) await keyboard.getByRole('button', { name: 'Backspace', exact: true }).tap();
      for (const character of value) await keyboard.getByRole('button', { name: character === ' ' ? 'Space' : `Type ${character}`, exact: true }).tap();
      assert.equal(await search.inputValue(), value);
      if (screenshot) await capture(screenshot);
      await keyboard.getByRole('button', { name: 'Hide keyboard', exact: true }).tap();
      await keyboard.waitFor({ state: 'hidden' });
    }
    await page.goto(`${origin}/__recipe-ingredients?theme=stillwater&motion=still`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    console.log(`${viewport.width}: fixture document loaded; waiting for app navigation.`);
    await openRecipes(); await matches(recipes.map(recipe => recipe.title)); await openPicker();
    console.log(`${viewport.width}: full recipe catalog ready.`);
    const catalogSize = await options.getByRole('checkbox').count();
    assert(catalogSize >= pantry.length + 5, 'Entire library contributes to the ingredient catalog');
    for (const name of ['Chicken', 'Rice', 'Onion', 'Stock']) assert.equal(await checkbox(name).count(), 1, `${name} has one normalized option`);
    assert.equal(await options.getByRole('checkbox', { name: /onion/i }).count(), 1, 'Amounts, prep notes and plural onions deduplicate');
    assert.equal(await options.getByRole('checkbox', { name: /(?:1 lb|2 cups|diced|chopped)/i }).count(), 0, 'Quantity and prep text are absent from picker names');
    await capture('ingredient-catalog');
    result.cases.push(`${viewport.width}: Apps > Recipes reaches all four synthetic recipes; full catalog normalizes quantity/preparation and deduplicates onion/onions`);

    const touch = await context.newCDPSession(page);
    await options.evaluate(node => { node.scrollTop = 0; node.scrollIntoView({ block: 'center' }); });
    const scrollBefore = await options.evaluate(node => {
      const ancestors = [];
      for (let parent = node.parentElement; parent; parent = parent.parentElement) ancestors.push({ tag: parent.tagName, className: parent.className, scrollTop: parent.scrollTop });
      return { top: node.scrollTop, height: node.scrollHeight, clientHeight: node.clientHeight, ancestors };
    });
    assert(scrollBefore.height > scrollBefore.clientHeight + 100, 'Long catalog must have its own scroll range');
    const box = await options.boundingBox();
    const x = box.x + box.width * .7, startY = Math.min(box.y + box.height - 24, viewport.height - 150), endY = Math.max(box.y + 24, startY - 260);
    for (let step = 0; step <= 12; step++) {
      await touch.send('Input.dispatchTouchEvent', { type: step === 0 ? 'touchStart' : 'touchMove', touchPoints: [{ x, y: startY + (endY - startY) * step / 12, id: 1, radiusX: 3, radiusY: 3, force: .7 }] });
      await page.evaluate(() => new Promise(done => requestAnimationFrame(done)));
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForFunction(() => document.querySelector('.recipe-ingredient-options').scrollTop > 30);
    const scrollAfter = await options.evaluate(node => {
      const ancestors = [];
      for (let parent = node.parentElement; parent; parent = parent.parentElement) ancestors.push({ tag: parent.tagName, className: parent.className, scrollTop: parent.scrollTop });
      return { top: node.scrollTop, ancestors };
    });
    assert.deepEqual(scrollAfter.ancestors, scrollBefore.ancestors, 'Touch scroll remains inside checklist and does not move the page');
    result.geometry.push({ width: viewport.width, name: 'touch-scroll', before: scrollBefore, after: scrollAfter });
    result.cases.push(`${viewport.width}: genuine touch drag scrolls the long checklist independently from page ancestors`);
    console.log(`${viewport.width}: independent touch scrolling verified.`);

    await checkbox('Chicken').tap(); await matches(['Chicken rice', 'Lemon roast']);
    assert.equal(await checkbox('Stock').count(), 1, 'Nonmatching recipes still contribute catalog choices');
    assert.equal(await options.getByRole('checkbox').count(), catalogSize, 'Filtering never shrinks the catalog');
    await checkbox('Rice').tap(); await matches(['Chicken rice']);
    await checkbox('Onion').tap(); await matches(['Chicken rice']);
    await page.getByRole('button', { name: 'Remove Chicken', exact: true }).tap(); await matches(['Chicken rice']);
    await page.getByRole('button', { name: 'Remove Rice', exact: true }).tap(); await matches(['Chicken rice', 'Onion soup']);
    await page.getByRole('button', { name: 'Remove Onion', exact: true }).tap(); await matches(recipes.map(recipe => recipe.title));
    await checkbox('Chicken').tap(); await checkbox('Rice').tap(); await matches(['Chicken rice']);
    await options.evaluate(node => { node.scrollTop = 0; });
    await capture('chicken-and-rice');
    result.cases.push(`${viewport.width}: selections use AND matching, permit extra recipe ingredients, keep full catalog and support individual chip removal`);
    console.log(`${viewport.width}: ingredient filtering and chip controls verified.`);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await openRecipes(); await matches(['Chicken rice']); await openPicker();
    assert(await checkbox('Chicken').isChecked()); assert(await checkbox('Rice').isChecked());
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('walltouch-recipe-ingredients-v1')));
    assert.deepEqual(stored.slice().sort(), ['chicken', 'rice']);
    result.cases.push(`${viewport.width}: selected chicken/rice persist across reload in the isolated local-storage key`);

    await keyboardText('onion', 'touch-keyboard-search');
    assert.equal(await options.getByRole('checkbox').count(), 1); await checkbox('Onion').waitFor();
    await matches(['Chicken rice']);
    await checkbox('Onion').tap(); await matches(['Chicken rice']);
    await keyboardText('');
    assert.equal(await options.getByRole('checkbox').count(), catalogSize);
    await checkbox('Stock').tap(); await matches([]);
    await page.getByRole('heading', { name: 'No matching recipes', exact: true }).waitFor();
    await capture('no-matching-recipes');
    await page.getByRole('button', { name: 'Clear filters', exact: true }).tap();
    await matches(recipes.map(recipe => recipe.title));
    await openPicker();
    assert.equal(await options.locator('input:checked').count(), 0);
    await checkbox('Chicken').tap(); await matches(['Chicken rice', 'Lemon roast']);
    await page.getByRole('button', { name: 'Clear ingredients', exact: true }).tap(); await matches(recipes.map(recipe => recipe.title));
    assert.equal(await options.locator('input:checked').count(), 0);
    result.cases.push(`${viewport.width}: touch keyboard searches only checklist; empty match clears through Clear filters; Clear ingredients resets selections`);

    const probe = await page.evaluate(() => { const p = window.purposeThemeProbe; return { sampleOnly: p.sampleOnly, externalWrites: p.externalWrites, unexpectedCalls: p.unexpectedCalls, mutations: p.fixtureMutations, settings: p.settings, navigation: p.navigation }; });
    assert.equal(probe.sampleOnly, true); assert.deepEqual(probe.externalWrites, []); assert.deepEqual(probe.unexpectedCalls, []); assert.deepEqual(probe.mutations, []); assert.deepEqual(probe.settings, []);
    result.probes.push({ width: viewport.width, ...probe });
    await context.close(); context = undefined; page = undefined;
  }
  assert.deepEqual(result.errors, []); assert.deepEqual(result.consoleErrors, []); assert.deepEqual(result.blockedRequests, []); assert.deepEqual(result.failedResponses, []);
  result.verdict = 'PASS';
} catch (error) {
  result.failure = String(error.stack ?? error); process.exitCode = 1;
  result.diagnostics = await page?.evaluate(() => ({ text: document.body.innerText, route: document.querySelector('.portrait-shell')?.getAttribute('data-active-module'), stored: localStorage.getItem('walltouch-recipe-ingredients-v1') })).catch(() => null);
  await page?.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {});
} finally {
  await context?.close(); await browser?.close(); await server.close();
  await writeFile(resolve(output, `${selectedWidth ? selectedWidth + '-' : ''}result.json`), JSON.stringify(result, null, 2));
}
console.log(JSON.stringify({ verdict: result.verdict, failure: result.failure, cases: result.cases, captures: result.captures, errors: result.errors, consoleErrors: result.consoleErrors, output }, null, 2));
