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
const output = resolve(root, 'artifacts/controls-repair-20261005/blackout', process.argv.includes('--before')?'before':'after');
const baseline=process.argv.includes('--before');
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
  await page.setViewportSize({width:900,height:1600});
  await page.locator('.home-widgets-host .today-composition').waitFor({timeout:60000});
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  const tap=async locator=>{const b=await locator.boundingBox();await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:b.x+b.width/2,y:b.y+b.height/2}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});};
  for(const mode of ['mouse','touch','keyboard']){
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('.home-widgets-host .today-composition').waitFor({timeout:60000});
    await page.getByRole('button',{name:'Open quick settings',exact:true}).click();
    const button=page.getByRole('button',{name:'Monitor blackout',exact:true});await button.waitFor();
    await page.evaluate(()=>{window.blackoutTrace=[];for(const name of ['pointerdown','pointerup','touchstart','touchend','mousedown','mouseup','click','keydown','keyup','walltouch:blackout'])window.addEventListener(name,e=>window.blackoutTrace.push({type:e.type,target:e.target instanceof Element?e.target.tagName+'.'+e.target.className:'window',detail:e.type==='walltouch:blackout'?e.detail:e.detail,pointerType:e.pointerType,blackout:document.documentElement.dataset.walltouchBlackout}),true);});
    if(mode==='touch')await tap(button);else if(mode==='keyboard'){await button.focus();await page.keyboard.press('Enter');}else await button.click();
    await page.waitForTimeout(800);
    const state=await page.evaluate(()=>({blackout:document.documentElement.dataset.walltouchBlackout,wakeInput:document.documentElement.dataset.walltouchWakeInput,dialog:!!document.querySelector('dialog.screen-blackout[open]'),trace:window.blackoutTrace}));
    result.cases.push({mode,...state});
    await page.screenshot({path:resolve(output,mode+'.png')});
    if(!baseline){
      assert.equal(state.blackout,'true',mode+' activation must remain black');
      assert.equal(state.dialog,true,mode+' activation opens a modal blackout');
      const opener=page.getByRole('button',{name:'Open quick settings',exact:true,includeHidden:true});
      const box=await opener.boundingBox();
      if(mode==='touch')await tap(opener);
      else if(mode==='keyboard')await page.keyboard.press('Escape');
      else await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
      await page.waitForTimeout(700);
      assert.equal(await page.evaluate(()=>document.documentElement.dataset.walltouchBlackout),'false',mode+' wakes');
      assert.equal(await page.getByRole('dialog',{name:'Quick settings',exact:true}).count(),0,mode+' wake does not activate the button beneath');
      await page.screenshot({path:resolve(output,mode+'-awake.png')});
      if(mode==='touch')await tap(opener);else await opener.click();
      await page.getByRole('dialog',{name:'Quick settings',exact:true}).waitFor();
      result.cases.at(-1).wakeConsumed=true;
      result.cases.at(-1).nextContactWorks=true;
    }
    console.log(mode+': '+JSON.stringify(state));
  }
  assert.deepEqual(result.errors,[]);
  result.verdict='PASS';
} catch(error) { result.error=String(error.stack??error);process.exitCode=1;
  const p=application?.windows()[0];if(p){await p.screenshot({path:resolve(output,'failure.png')});await writeFile(resolve(output,'failure.txt'),await p.locator('body').innerText());}
} finally {await application?.close();await server.close();await writeFile(resolve(output,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({verdict:result.verdict,error:result.error,cases:result.cases.length}));}
