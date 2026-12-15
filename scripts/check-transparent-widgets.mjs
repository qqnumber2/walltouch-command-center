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
const output = resolve(root, 'artifacts/transparent-widgets-20260923',process.argv.includes('--before')?'before':process.argv.includes('--custom')?'custom':'after');
const baseline=process.argv.includes('--before');
const custom=process.argv.includes('--custom');
const themes=(process.argv.find(a=>a.startsWith('--themes='))?.slice(9)??'jarvis,stillwater,playhouse,deep-sea').split(',');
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
  for(const theme of themes){
    await page.setViewportSize({width:900,height:1600});
    await page.evaluate(()=>localStorage.removeItem('purpose-fixture-layout-v1'));
    await page.goto(origin+'/__recipe-ingredients?theme='+theme+'&motion=still',{waitUntil:'domcontentloaded'});
    await page.locator('.home-widgets-host .today-composition').waitFor({timeout:60000});
    if(custom){
      await page.evaluate(theme=>{const current=window.purposeThemeProbe.layout();current.customized=true;if(['jarvis','solstice','orbital','studio','voltage','stillwater','playhouse','regatta','rainwild','edition','spellbound','mixtape','patchwork'].includes(theme))current.themeLayouts={...current.themeLayouts,[theme]:{customized:true,widgets:current.widgets}};localStorage.setItem('purpose-fixture-layout-v1',JSON.stringify(current));},theme);
      await page.reload({waitUntil:'domcontentloaded'});await page.locator('.home-widget-grid').waitFor();
    }
    await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));});
    const surfaces=await page.locator('.home-widgets-host :is(.today-composition, .widget-home) *').evaluateAll(nodes=>nodes.filter(n=>!n.closest('svg,canvas,dialog')&&n.getBoundingClientRect().width>0).map(n=>{
      const s=getComputedStyle(n),c=document.createElement('canvas').getContext('2d');c.fillStyle=s.backgroundColor;c.fillRect(0,0,1,1);
      return{tag:n.tagName,cls:n.className,alpha:c.getImageData(0,0,1,1).data[3]/255,image:s.backgroundImage,color:s.color};
    }).filter(n=>n.alpha>.02||n.image!=='none'));
    const controlMaterials=await page.locator('.home-widgets-host :is(.today-composition, .widget-home) button').evaluateAll(nodes=>nodes.filter(n=>!n.closest('dialog,.studio-home-board__note,.excalidraw')).map(n=>{
      const s=getComputedStyle(n),c=document.createElement('canvas').getContext('2d');c.fillStyle=s.backgroundColor;c.fillRect(0,0,1,1);return{cls:n.className,alpha:c.getImageData(0,0,1,1).data[3]/255,opacity:s.opacity};
    }));
    await page.screenshot({path:resolve(output,theme+'-900.png')});
    if(theme==='jarvis'&&!custom){
      await page.locator('.jarvis-board').scrollIntoViewIfNeeded();
      await page.screenshot({path:resolve(output,'jarvis-lower-900.png')});
      await page.setViewportSize({width:720,height:1280});
      await page.locator('.jarvis-masthead').scrollIntoViewIfNeeded();
      await page.screenshot({path:resolve(output,'jarvis-720.png')});
    }
    result.cases.push({theme,surfaces,controlMaterials});
    if(custom&&!baseline)assert(surfaces.filter(s=>s.cls.includes('home-widget-card')).every(s=>s.alpha<=.2),'Customized cards remain mostly clear');
    console.log('Checked '+theme);
  }
  if(!baseline){
    await page.getByRole('button',{name:'Open quick settings',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Quick settings',exact:true});await dialog.waitFor();
    assert(await dialog.evaluate(n=>getComputedStyle(n).backgroundColor!=='rgba(0, 0, 0, 0)'),'Quick settings retains its readable sheet');
    await page.getByRole('button',{name:'Close quick settings',exact:true}).click();
    await page.getByRole('button',{name:'Edit Home',exact:true}).click();
    await page.getByRole('region',{name:'Edit Home widgets',exact:true}).waitFor();
    if(custom){
      assert.equal(await page.locator('.home-widget-select').first().evaluate(n=>getComputedStyle(n).color),'rgba(0, 0, 0, 0)','Selection hit area keeps its label invisible');
      assert(await page.locator('.home-widget-editor').evaluate(n=>getComputedStyle(n).backgroundColor!=='rgba(0, 0, 0, 0)'),'Editor keeps its reading surface');
    }
    await page.getByRole('button',{name:'Cancel editing',exact:true}).click();
    await page.emulateMedia({forcedColors:'active'});
    assert.equal(await page.locator('.home-widgets-host').evaluate(n=>getComputedStyle(n).getPropertyValue('--home-reading-wash').trim()),'','System contrast skips transparent material overrides');
  }
  assert.deepEqual(result.errors,[]);
  if(!baseline)assert(result.cases.every(c=>c.controlMaterials.every(m=>m.alpha<=.22)),JSON.stringify(result.cases.map(c=>({theme:c.theme,opaque:c.controlMaterials.filter(m=>m.alpha>.22)})).filter(c=>c.opaque.length)));
  result.verdict='PASS';
} catch(error) { result.error=String(error.stack??error);process.exitCode=1;
  const p=application?.windows()[0];if(p){await p.screenshot({path:resolve(output,'failure.png')});await writeFile(resolve(output,'failure.txt'),await p.locator('body').innerText());}
} finally {await application?.close();await server.close();await writeFile(resolve(output,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({verdict:result.verdict,error:result.error,cases:result.cases.length}));}
