import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import react from '@vitejs/plugin-react';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';

// Real Board + portrait shell, synthetic library only. Never accesses personal data.
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/board-recipe-reader');
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';import '/src/renderer/shell/styles.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import {BoardView} from '/src/renderer/shell/board/BoardView.tsx';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
const timestamp='2026-09-09T12:00:00Z';
const recipe={id:'soup',title:'Tomato soup',description:'A warming lunch',minutes:35,servings:2,ingredients:['4 tomatoes','1 onion'],steps:Array.from({length:24},(_,i)=>'Step '+(i+1)+': Chop the vegetables, stir gently, and simmer until tender. Taste before serving.'),sourceUrl:'',updatedAt:timestamp};
const board={document:{version:1,pages:[{id:'family',title:'Family',createdAt:timestamp,updatedAt:timestamp},{id:'ideas',title:'Ideas',createdAt:timestamp,updatedAt:timestamp}],items:[{id:'recipe-pin',pageId:'ideas',kind:'recipe',reference:{kind:'recipe',id:'soup'},rect:{x:40,y:40,width:480,height:300},zIndex:1,createdAt:timestamp,updatedAt:timestamp}]},dirty:false,recovery:'none',resolvedItems:[{itemId:'recipe-pin',kind:'recipe',status:'available',title:'Tomato soup',detail:'35 min'}]};
window.boardReaderWrites=[];
const api={mutateBoard:async r=>{window.boardReaderWrites.push(r);return{status:'committed',snapshot:board}}};
const snapshot=structuredClone(todayProofSnapshot);snapshot.settings.visualTheme=new URLSearchParams(location.search).get('theme');snapshot.settings.colorScheme=snapshot.settings.visualTheme==='colorful'?'day':'night';snapshot.today.photo=null;snapshot.media.currentItem=null;
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'board',news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,onNavigate:async()=>{},moduleContent:React.createElement(BoardView,{snapshot:board,api,recipes:[{...recipe,id:'other',title:'Different recipe'},recipe]})}));
</script></body></html>`;
const server = await createServer({root,configFile:false,plugins:[react()],optimizeDeps:{include:['react','react-dom/client']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async (request,response,next) => {
  if (!request.url?.startsWith('/__board-reader')) return next();
  response.setHeader('Content-Type','text/html');response.end(await server.transformIndexHtml(request.url,html));
});
let browser, verdict='FAIL';
const results=[], errors=[], blockedRequests=[];
try {
  await mkdir(output,{recursive:true});await server.listen();
  const origin=new URL(server.resolvedUrls.local[0]).origin;
  browser=await chromium.launch({channel:'msedge',headless:true});
  const context=await browser.newContext({hasTouch:true,serviceWorkers:'block'});
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===origin||url.protocol==='data:')return route.continue();
    blockedRequests.push(url.origin+url.pathname);await route.abort();
  });
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  for(const width of [720,1440])for(const theme of ['open-house','colorful','deep-space']) {
    await page.setViewportSize({width,height:Math.round(width*16/9)});
    await page.goto(origin+'/__board-reader?theme='+theme,{waitUntil:'networkidle'});
    await page.getByRole('button',{name:'Ideas',exact:true}).tap();
    await page.getByRole('button',{name:'Read Tomato soup',exact:true}).tap();
    const dialog=page.getByRole('dialog',{name:'Tomato soup',exact:true});
    await dialog.waitFor();
    const scroller=page.getByLabel('Recipe instructions', {exact:true});
    const dimensions=await scroller.evaluate(n=>({height:n.clientHeight,scrollHeight:n.scrollHeight,overflow:getComputedStyle(n).overflowY,touchAction:getComputedStyle(n).touchAction}));
    assert(dimensions.height>100 && dimensions.scrollHeight>dimensions.height,'Long recipe must have a real scroll viewport');
    assert.equal(dimensions.overflow,'auto');assert.equal(dimensions.touchAction,'pan-y');
    const close=page.getByRole('button',{name:'Close recipe',exact:true});
    const before=await close.boundingBox();
    const box=await scroller.boundingBox();assert(box);
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.wheel(0,10000);
    await page.waitForFunction(()=>{const n=document.querySelector('.board-recipe-reader__content');return n.scrollTop+n.clientHeight>=n.scrollHeight-2});
    const after=await close.boundingBox();
    assert.deepEqual(after,before,'Close must not scroll away with instructions');
    const layout=await page.evaluate(()=>{
      const d=document.querySelector('.board-recipe-reader').getBoundingClientRect();
      const c=document.querySelector('[aria-label="Close recipe"]').getBoundingClientRect();
      return{dialog:{x:d.x,y:d.y,right:d.right,bottom:d.bottom},close:{width:c.width,height:c.height,bottom:c.bottom},width:innerWidth,height:innerHeight,horizontalOverflow:document.documentElement.scrollWidth>innerWidth};
    });
    assert(layout.dialog.x>=0&&layout.dialog.right<=width&&layout.dialog.y>=0&&layout.close.bottom<=layout.height);
    assert(layout.close.width>=72&&layout.close.height>=72);assert.equal(layout.horizontalOverflow,false);
    await page.screenshot({path:resolve(output,theme+'-'+width+'.png')});
    await close.tap();await dialog.waitFor({state:'detached'});
    assert.equal(await page.getByRole('button',{name:'Ideas',exact:true}).getAttribute('aria-pressed'),'true');
    assert.deepEqual(await page.evaluate(()=>window.boardReaderWrites),[],'Reading must not mutate Board');
    assert.equal(context.pages().length,1,'Reading must not open another window');
    results.push({theme,width,dimensions,layout});
  }
  assert.deepEqual(errors,[]);assert.deepEqual(blockedRequests,[]);verdict='PASS';
} finally {
  await writeFile(resolve(output,'results.json'),JSON.stringify({verdict,results,errors,blockedRequests},null,2));
  console.log(JSON.stringify({verdict,cases:results.length,errors,blockedRequests}));
  await browser?.close();await server.close();
}
