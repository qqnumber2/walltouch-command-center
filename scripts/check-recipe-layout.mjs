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
const output = resolve(root, 'artifacts/recipe-layout-20260922/source');
const fixedNow = '2026-09-16T20:00:00.000Z';
const viewports = [{width:900,height:1600},{width:720,height:1280},{width:1440,height:2560}];
const recipeBase = { description: 'Synthetic recipe for the ingredient picker check.', minutes: 25, servings: 4, sourceUrl: '', steps: ['Prepare the ingredients.', 'Cook and serve.'], updatedAt: fixedNow };
const pantry = ['Almond', 'Apple', 'Apricot', 'Artichoke', 'Asparagus', 'Avocado', 'Banana', 'Barley', 'Basil', 'Beet', 'Blackberry', 'Blueberry', 'Broccoli', 'Buckwheat', 'Cabbage', 'Cardamom', 'Carrot', 'Cashew', 'Cauliflower', 'Celery', 'Cherry', 'Chickpea', 'Chive', 'Cilantro', 'Cinnamon', 'Coconut', 'Coriander', 'Corn', 'Couscous', 'Cranberry', 'Cucumber', 'Cumin', 'Dill', 'Egg', 'Eggplant', 'Fennel', 'Fig', 'Flour', 'Garlic', 'Ginger', 'Grape', 'Hazelnut', 'Honey', 'Kale', 'Kiwi', 'Lavender', 'Leek', 'Lentil', 'Lettuce', 'Lime', 'Mango', 'Mint', 'Mushroom', 'Mustard', 'Nutmeg', 'Oat', 'Olive', 'Oregano', 'Paprika', 'Parsley', 'Peach', 'Peanut', 'Pear', 'Pepper', 'Pineapple', 'Pistachio', 'Plum', 'Potato', 'Pumpkin', 'Quinoa', 'Radish', 'Raspberry', 'Rosemary', 'Saffron', 'Sage', 'Salt', 'Sesame', 'Spinach', 'Strawberry', 'Thyme', 'Tomato', 'Turmeric', 'Turnip', 'Vanilla', 'Walnut', 'Watermelon', 'Zucchini'];
const recipes = [
  { ...recipeBase, id: 'fixture-chicken-rice', title: 'Lemon & herb chicken', description: 'A bright, comforting skillet supper with a silky lemon sauce and fresh garden herbs.', ingredients: ['4 boneless chicken thighs, patted dry', '2 tablespoons extra-virgin olive oil', '1 unwaxed lemon, zested and juiced', '3 garlic cloves, finely chopped', 'A small handful of fresh flat-leaf parsley'], steps: ['Pat the chicken dry and season generously with salt and pepper.', 'Heat the olive oil in a wide skillet over medium-high heat.', 'Sear the chicken for 6 minutes on each side until golden.', 'Lower the heat. Add the garlic and stir for 30 seconds.', 'Pour in the lemon juice and a splash of water. Simmer gently until the chicken is cooked through.', 'Scatter with parsley and lemon zest. Spoon the pan sauce over the chicken and serve.'] },
  { ...recipeBase, id: 'fixture-long', title: 'Long instruction test', ingredients: ['2 tablespoons of finely chopped herbs with an intentionally long description that must wrap without touching the checkbox', ...pantry], steps: ['Prepare the pan.', 'Keep stirring gently and scraping the bottom of the pan. '.repeat(16), 'Rest for five minutes.', 'Serve warm.'] }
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
    await page.screenshot({path:resolve(output,`library-${size.width}.png`)});
    await page.getByRole('button',{name:'Cooking mode',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.cooking-steps-viewport > .cooking-steps')?.children.length>1);
    console.log('Cooking layout ready '+size.width);
    const seen=[];
    for(let p=0;p<10;p++){
      const geometry=await page.evaluate(()=>{
        const v=document.querySelector('.cooking-steps-viewport');
        const labels=[...document.querySelectorAll('.cooking-content label')].map(l=>{const i=l.querySelector('input').getBoundingClientRect(),s=l.querySelector('span').getBoundingClientRect();return{inputRight:i.right,textLeft:s.left,textRight:s.right,containerRight:l.getBoundingClientRect().right}});
        const cards=[...v.querySelector(':scope > ol').children].map(n=>({number:Number(n.value),bottom:n.getBoundingClientRect().bottom}));
        const f=document.querySelector('.cooking-footer').getBoundingClientRect();
        return{labels,cards,viewportBottom:v.getBoundingClientRect().bottom,scrollHeight:v.scrollHeight,height:v.clientHeight,footer:{left:f.left,right:f.right,bottom:f.bottom},width:innerWidth,heightWindow:innerHeight};
      });
      assert(geometry.labels.every(l=>l.inputRight<=l.textLeft && l.textRight<=l.containerRight+1),'Ingredients must not overlap');
      assert(geometry.footer.left>=0&&geometry.footer.right<=size.width&&geometry.footer.bottom<=size.height,'Footer fits screen');
      assert(geometry.cards.every(c=>c.bottom<=geometry.viewportBottom+1),'Short steps fit fully');
      assert(geometry.scrollHeight<=geometry.height+2,'Hidden measurements must not create blank scroll space');
      seen.push(...geometry.cards.map(c=>c.number));result.geometry.push({size,...geometry});
      if(p===0)await page.screenshot({path:resolve(output,`cooking-${size.width}.png`)});
      if(await page.getByRole('button',{name:'Finish cooking',exact:true}).count())break;
      await page.getByRole('button',{name:'Next page',exact:true}).click();
    }
    assert.deepEqual(seen,[1,2,3,4,5,6]);
    const checkbox=page.getByRole('checkbox',{name:'4 boneless chicken thighs, patted dry',exact:true});
    await checkbox.check();assert(await checkbox.isChecked());
    await page.getByRole('button',{name:'Finish cooking',exact:true}).click();
  }
  await page.locator('.recipe-list button').filter({hasText:'Long instruction test'}).click();
  await page.setViewportSize({width:720,height:1280});
  await page.getByRole('button',{name:'Cooking mode',exact:true}).click();
  await page.getByRole('button',{name:'Next page',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.cooking-steps-viewport > ol li')?.value===2);
  assert.equal(await page.locator('.cooking-steps-viewport > ol > li').count(),1);
  const viewport=page.getByRole('region',{name:'Cooking instructions',exact:true});
  assert(await viewport.evaluate(n=>n.scrollHeight>n.clientHeight));
  await viewport.evaluate(n=>n.scrollTop=n.scrollHeight);
  await page.getByRole('button',{name:'Next page',exact:true}).click();
  assert.equal(await viewport.evaluate(n=>n.scrollTop),0);
  await page.screenshot({path:resolve(output,'long-recipe-final.png')});
  assert.deepEqual(result.errors,[]);result.verdict='PASS';
} catch(error) { result.error=String(error.stack??error);process.exitCode=1;
  const p=application?.windows()[0];if(p){await p.screenshot({path:resolve(output,'failure.png')});await writeFile(resolve(output,'failure.txt'),await p.locator('body').innerText());}
} finally {await application?.close();await server.close();await writeFile(resolve(output,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({verdict:result.verdict,error:result.error,cases:result.geometry.length}));}
