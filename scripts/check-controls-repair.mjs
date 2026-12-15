import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { _electron as electron } from 'playwright-core';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';

// Real App with the purpose fixture's complete fake desktop boundary.
// Theme and layout changes exist only in this isolated Vite origin.
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/controls-repair-20261005/controls');
const result={verdict:'FAIL',cases:[],errors:[]};
const server = await createServer({
  root, cacheDir: resolve(output, '.vite'), configFile: false,
  plugins: [react()],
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
  const controls=page.locator('.home-control-view');
  for (const width of [900,720]) {
    await page.setViewportSize({width,height:roundHeight(width)});
    await page.goto(origin+'/__recipe-ingredients?theme=stillwater&motion=still&controls=1');
    await page.locator('.home-widgets-host .today-composition').waitFor();
    await page.locator('[data-portrait-dock] .dock-home-control').click();
    await controls.waitFor();
    await controls.getByLabel('Control room or zone',{exact:true}).selectOption('sample-bedroom');
    assert.equal(await controls.getByLabel('Mood room or zone',{exact:true}).inputValue(),'sample-bedroom');
    assert.equal(await controls.getByRole('button',{name:'Turn Reading lamp off',exact:true}).count(),0);
    await controls.getByRole('button',{name:'Turn Bedside lamp on',exact:true}).waitFor();
    await controls.getByRole('button',{name:'Activate Bedtime',exact:true}).waitFor();
    await controls.getByRole('button',{name:'New mood',exact:true}).click();
    await controls.getByLabel('Mood name',{exact:true}).fill('Cinema '+width);
    await controls.getByRole('button',{name:'Mood color violet',exact:true}).click();
    await controls.getByRole('button',{name:'Save & apply',exact:true}).click();
    await controls.getByRole('status').filter({hasText:'Applied Cinema '+width}).waitFor();
    const commands=await page.evaluate(()=>window.purposeThemeProbe.hueCommands);
    assert.equal(commands.length,1);assert.equal(commands[0].groupId,'sample-bedroom');assert.equal(commands[0].color.x,.26);
    await page.screenshot({path:resolve(output,'mood-'+width+'.png')});
    await controls.getByRole('button',{name:'New mood',exact:true}).click();
    await controls.getByLabel('Mood name',{exact:true}).fill('Reading '+width);
    await controls.getByRole('button',{name:'Save mood',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.purposeThemeProbe.hueCommands.length),1,'Save alone does not apply');
    await page.reload();await page.locator('.home-widgets-host .today-composition').waitFor();
    await page.locator('[data-portrait-dock] .dock-home-control').click();
    await controls.getByRole('button',{name:'Cinema '+width,exact:true}).click();
    assert.equal(await controls.getByLabel('Control room or zone',{exact:true}).inputValue(),'sample-bedroom');
    await controls.getByRole('button',{name:'Reading '+width,exact:true}).waitFor();
    await controls.getByLabel('Find a light',{exact:true}).fill('not a light');
    await controls.getByText('No lights match that name in this selection.').waitFor();
    await controls.getByLabel('Find a light',{exact:true}).fill('');
    const overflow=await controls.evaluate(n=>n.scrollWidth>n.clientWidth+2);assert.equal(overflow,false);
    const hide=page.getByRole('button',{name:'Hide keyboard',exact:true});if(await hide.isVisible())await hide.click();
    await controls.locator('.home-control-header').scrollIntoViewIfNeeded();
    await page.screenshot({path:resolve(output,'overview-'+width+'.png')});
    result.cases.push({width,commands,overflow,savedAcrossReload:true});
  }
  assert.deepEqual(result.errors,[]);result.verdict='PASS';
} catch(error) { result.error=String(error.stack??error);process.exitCode=1;
  const p=application?.windows()[0];if(p){await p.screenshot({path:resolve(output,'failure.png')});await writeFile(resolve(output,'failure.txt'),await p.locator('body').innerText());}
} finally {await application?.close();await server.close();await writeFile(resolve(output,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({verdict:result.verdict,error:result.error,cases:result.cases.length}));}
function roundHeight(width){return Math.round(width*16/9);}
