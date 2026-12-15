import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { _electron as electron } from 'playwright-core';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';

// Real App and real touch keyboard, with the purpose fixture's complete fake
// desktop boundary. The recipes below exist only in this isolated Vite origin.
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/recipe-nutrition-20261007/source');
const fixedNow = '2026-09-16T20:00:00.000Z';
const viewports = [{width:900,height:1600},{width:720,height:1280},{width:1440,height:2560}];
const recipeBase = { description: 'Synthetic recipe for the ingredient picker check.', minutes: 25, servings: 4, sourceUrl: '', steps: ['Prepare the ingredients.', 'Cook and serve.'], updatedAt: fixedNow };
const pantry = ['Almond', 'Apple', 'Apricot', 'Artichoke', 'Asparagus', 'Avocado', 'Banana', 'Barley', 'Basil', 'Beet', 'Blackberry', 'Blueberry', 'Broccoli', 'Buckwheat', 'Cabbage', 'Cardamom', 'Carrot', 'Cashew', 'Cauliflower', 'Celery', 'Cherry', 'Chickpea', 'Chive', 'Cilantro', 'Cinnamon', 'Coconut', 'Coriander', 'Corn', 'Couscous', 'Cranberry', 'Cucumber', 'Cumin', 'Dill', 'Egg', 'Eggplant', 'Fennel', 'Fig', 'Flour', 'Garlic', 'Ginger', 'Grape', 'Hazelnut', 'Honey', 'Kale', 'Kiwi', 'Lavender', 'Leek', 'Lentil', 'Lettuce', 'Lime', 'Mango', 'Mint', 'Mushroom', 'Mustard', 'Nutmeg', 'Oat', 'Olive', 'Oregano', 'Paprika', 'Parsley', 'Peach', 'Peanut', 'Pear', 'Pepper', 'Pineapple', 'Pistachio', 'Plum', 'Potato', 'Pumpkin', 'Quinoa', 'Radish', 'Raspberry', 'Rosemary', 'Saffron', 'Sage', 'Salt', 'Sesame', 'Spinach', 'Strawberry', 'Thyme', 'Tomato', 'Turmeric', 'Turnip', 'Vanilla', 'Walnut', 'Watermelon', 'Zucchini'];
const unusedRecipes = [
  { ...recipeBase, id: 'fixture-chicken-rice', title: 'Lemon & herb chicken', description: 'A bright, comforting skillet supper with a silky lemon sauce and fresh garden herbs.', ingredients: ['4 boneless chicken thighs, patted dry', '2 tablespoons extra-virgin olive oil', '1 unwaxed lemon, zested and juiced', '3 garlic cloves, finely chopped', 'A small handful of fresh flat-leaf parsley'], steps: ['Pat the chicken dry and season generously with salt and pepper.', 'Heat the olive oil in a wide skillet over medium-high heat.', 'Sear the chicken for 6 minutes on each side until golden.', 'Lower the heat. Add the garlic and stir for 30 seconds.', 'Pour in the lemon juice and a splash of water. Simmer gently until the chicken is cooked through.', 'Scatter with parsley and lemon zest. Spoon the pan sauce over the chicken and serve.'] },
  { ...recipeBase, id: 'fixture-long', title: 'Long instruction test', ingredients: ['2 tablespoons of finely chopped herbs with an intentionally long description that must wrap without touching the checkbox', ...pantry], steps: ['Prepare the pan.', 'Keep stirring gently and scraping the bottom of the pan. '.repeat(16), 'Rest for five minutes.', 'Serve warm.'] }
];
const recipes = JSON.parse(await readFile(resolve(root, "artifacts/recipe-nutrition-20261007/recipes-with-nutrition.json"), "utf8")).recipes;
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
      .replace(listDeclaration, 'listRecipes: async () => clone(ingredientFixtureRecipes), setCookingWakeLock: async (active) => ({active})')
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
let application;
await mkdir(output, { recursive: true });
try {
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  const profile = await mkdtemp(resolve(tmpdir(), 'wt-recipe-ui-'));
  const entry = resolve(profile, 'fixture.cjs');
  await writeFile(entry, `const {app,BrowserWindow,session}=require('electron');app.setPath('userData',${JSON.stringify(profile)});app.whenReady().then(()=>{session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith(${JSON.stringify(origin)})&&!/^(data|blob):/.test(d.url)}));new BrowserWindow({width:1000,height:1500,show:true,webPreferences:{backgroundThrottling:false,nodeIntegration:false,contextIsolation:true}}).loadURL(${JSON.stringify(origin+'/__recipe-ingredients?theme=stillwater&motion=still')});});`);
  const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
  application = await electron.launch({executablePath:resolve(root,'node_modules/electron/dist/electron.exe'),args:[entry],env,timeout:60000});
  const page=await application.firstWindow();
  page.on('pageerror', e=>{result.errors.push(e.message);console.log('Page error: '+e.message)});
  console.log('Electron fixture window ready');
  page.setDefaultTimeout(30000);
  await page.locator('.portrait-shell').waitFor({timeout:120000});
  await page.locator('[data-portrait-dock]').getByRole('button',{name:'Apps',exact:true}).click();
  await page.locator('.apps-shelf').getByRole('button',{name:'Recipes',exact:true}).click();
  await page.getByRole('button',{name:'Cooking mode',exact:true}).waitFor();
  for (const size of viewports) {
    await page.setViewportSize(size);
    const toggle=page.getByRole('button',{name:'Nutrition Show',exact:true});
    await toggle.scrollIntoViewIfNeeded();
    assert.equal(await page.getByRole('region',{name:'Nutrition facts'}).count(),0);
    const collapsed=await page.locator('.recipe-nutrition').boundingBox();
    assert(collapsed.height<=70,'Collapsed nutrition must occupy only one touch row');
    await page.screenshot({path:resolve(output,`collapsed-${size.width}.png`)});
    await toggle.click();
    const region=page.getByRole('region',{name:'Nutrition facts'});await region.waitFor();
    await region.getByRole('button',{name:'1 serving',exact:true}).click();
    await region.scrollIntoViewIfNeeded();
    await page.screenshot({path:resolve(output,`expanded-${size.width}.png`)});
    const before=Number((await page.locator('.nutrition-calories strong').innerText()).replaceAll(',',''));
    await region.getByRole('button',{name:'2 servings',exact:true}).click();
    const after=Number((await page.locator('.nutrition-calories strong').innerText()).replaceAll(',',''));
    assert(Math.abs(after-2*before)<=1,'Portion calculation visible');
    const boxes=await page.locator('.recipe-nutrition button').evaluateAll(nodes=>nodes.map(n=>{const b=n.getBoundingClientRect();return {height:b.height,left:b.left,right:b.right};}));
    assert(boxes.every(b=>b.height>=63 && b.left>=0 && b.right<=size.width),'Touch controls fit viewport');
    assert(await page.locator('.recipe-nutrition').evaluate(n=>n.scrollWidth<=n.clientWidth+2),'No nutrition overflow');
    await page.getByRole('button',{name:'Nutrition Hide',exact:true}).click();
    result.geometry.push({size,collapsedHeight:collapsed.height,portionCheck:true});
  }
  await page.locator('.recipe-list button').filter({hasText:'Slow-Cooker Chicken Cheesesteak Bowls'}).click();
  await page.getByRole('button',{name:'Nutrition Show',exact:true}).click();
  const base=Number((await page.locator('.nutrition-calories strong').innerText()).replaceAll(',',''));
  await page.getByRole('checkbox',{name:'1 tbsp ranch per serving',exact:true}).check();
  assert(Number((await page.locator('.nutrition-calories strong').innerText()).replaceAll(',',''))>base);
  await page.locator('.recipe-nutrition').scrollIntoViewIfNeeded();
  await page.screenshot({path:resolve(output,'cheesesteak-expanded.png')});
  await page.reload();
  await page.locator('[data-portrait-dock]').getByRole('button',{name:'Apps',exact:true}).click();
  await page.locator('.apps-shelf').getByRole('button',{name:'Recipes',exact:true}).click();
  assert.equal(await page.getByRole('region',{name:'Nutrition facts'}).count(),0);
  assert.deepEqual(result.errors,[]);result.verdict='PASS';
} catch(error) { result.error=String(error.stack??error);process.exitCode=1;
  const p=application?.windows()[0];if(p){await p.screenshot({path:resolve(output,'failure.png')});await writeFile(resolve(output,'failure.txt'),await p.locator('body').innerText());}
} finally {await application?.close();await server.close();await writeFile(resolve(output,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({verdict:result.verdict,error:result.error,cases:result.geometry.length}));}
