import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import react from '@vitejs/plugin-react';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';

// Real BoardView + shell, synthetic in-memory API boundary. No user files/providers.
const root=resolve(import.meta.dirname,'..'),output=resolve(root,'artifacts/board-gestures');
const html=`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';import {BoardView} from '/src/renderer/shell/board/BoardView.tsx';
import '/src/renderer/shell/styles.css';import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {themeDefinitions} from '/src/renderer/shell/design/themeDefinitions.ts';import {applyTheme} from '/src/renderer/shell/design/applyTheme.ts';
const visualTheme=new URLSearchParams(location.search).get('theme')||'colorful';
applyTheme(document.documentElement,themeDefinitions.find(theme=>theme.id===visualTheme).palettes[visualTheme==='colorful'?'day':'night']);
const timestamp='2026-09-08T12:00:00.000Z';
let saved={document:{version:1,pages:[{id:'page-one',title:'Family',createdAt:timestamp,updatedAt:timestamp}],items:[{id:'note-one',pageId:'page-one',kind:'note',title:'Weekend',body:'Pick up soil',rect:{x:40,y:40,width:480,height:320},zIndex:1,createdAt:timestamp,updatedAt:timestamp}]},dirty:false,recovery:'none',resolvedItems:[]};
window.boardProbe={requests:[],failNext:false,saved:()=>structuredClone(saved)};
const api={mutateBoard:async request=>{window.boardProbe.requests.push(structuredClone(request));if(window.boardProbe.failNext){window.boardProbe.failNext=false;return{status:'rejected',reason:'write-failed',snapshot:structuredClone(saved)};}
if(request.kind!=='item.update')throw new Error('Unexpected probe mutation '+request.kind);saved={...saved,document:{...saved.document,items:saved.document.items.map(item=>item.id===request.item.id?request.item:item)}};return{status:'committed',snapshot:structuredClone(saved)};},
retryBoard:async()=>({status:'flushed',snapshot:structuredClone(saved)}),exportBoardBundle:async()=>({status:'canceled'}),getBoardScene:async()=>({status:'rejected',reason:'not-found',sceneId:'scene-one'}),saveBoardScene:async()=>{throw new Error('Drawing is outside this gesture check')},flushBoard:async()=>({status:'flushed',snapshot:structuredClone(saved)}),exportBoardImage:async()=>({status:'canceled'})};
const snapshot=structuredClone(todayProofSnapshot);snapshot.settings.visualTheme=visualTheme;snapshot.today.photo=null;snapshot.media.currentItem=null;snapshot.connections.spotify.state='disconnected';
function App(){const[active,setActive]=React.useState('board');return React.createElement(PortraitShell,{now:todayProofNow,snapshot,active,news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,onNavigate:async id=>setActive(id),moduleContent:active==='board'?React.createElement(BoardView,{snapshot:saved,api}):null});}
createRoot(document.getElementById('root')).render(React.createElement(App));
</script></body></html>`;
const server=await createServer({root,configFile:false,plugins:[react()],optimizeDeps:{include:['react','react-dom/client']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async(request,response,next)=>{if(!request.url?.startsWith('/__board-gestures'))return next();response.setHeader('Content-Type','text/html');response.end(await server.transformIndexHtml(request.url,html));});
let browser,verdict='FAIL';const results=[],errors=[],blockedRequests=[];
try{
  await mkdir(output,{recursive:true});await server.listen();const origin=new URL(server.resolvedUrls.local[0]).origin;
  browser=await chromium.launch({channel:'msedge',headless:true});const context=await browser.newContext({serviceWorkers:'block'});
  await context.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin===origin||url.protocol==='data:')return route.continue();blockedRequests.push(url.origin+url.pathname);await route.abort();});
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  const themes=process.argv.includes('--all-themes')?['open-house','colorful','techno','deep-space','deep-sea','fantasy','nature','signal-lattice','bathysphere','moonlit-archive','living-canopy']:['colorful'];
  for(const theme of themes)for(const width of [720,1440]){
    await page.setViewportSize({width,height:width*16/9});await page.goto(origin+'/__board-gestures?theme='+theme,{waitUntil:'networkidle'});await page.getByRole('textbox',{name:'Note body'}).waitFor();
    const body=page.getByRole('textbox',{name:'Note body'});
    await body.fill('First autosaved draft');
    await page.waitForFunction(()=>window.boardProbe.saved().document.items[0].body==='First autosaved draft');
    assert(await body.evaluate(element=>element===document.activeElement),'Autosave must retain typing focus');
    await page.evaluate(()=>{window.boardProbe.failNext=true;});
    await body.fill('Plan the herb garden');await page.getByRole('alert').waitFor();
    assert.equal(await body.inputValue(),'Plan the herb garden','Failed autosave must retain visible text');
    await page.getByRole('button',{name:'Retry save',exact:true}).click();
    await page.waitForFunction(()=>window.boardProbe.saved().document.items[0].body==='Plan the herb garden');
    const geometryRequestStart=await page.evaluate(()=>window.boardProbe.requests.length);
    await page.evaluate(()=>{window.boardProbe.failNext=true;});
    async function drag(name,dx,dy){const handle=page.getByRole('button',{name,exact:true});await handle.scrollIntoViewIfNeeded();const box=await handle.boundingBox();assert(box,'missing handle');const x=box.x+box.width/2,y=box.y+box.height/2;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:8});await page.mouse.up();}
    await drag('Move Weekend',100,100);await page.getByRole('alert').waitFor();
    const card=page.getByRole('article',{name:'Weekend',exact:true});
    const failed=await card.evaluate(n=>({x:parseFloat(n.style.left),y:parseFloat(n.style.top)}));
    assert.deepEqual(failed,{x:140,y:140},'Failed move must remain visible');assert.equal(await page.getByRole('textbox',{name:'Note body'}).inputValue(),'Plan the herb garden','Focused draft lost');
    await page.screenshot({path:resolve(output,`${theme}-${width}-failed-save.png`)});
    await page.getByRole('button',{name:'Retry save',exact:true}).click();await page.getByRole('alert').waitFor({state:'detached'});
    const retried=await page.evaluate(()=>({saved:window.boardProbe.saved(),requests:window.boardProbe.requests}));
    assert.deepEqual(retried.requests[geometryRequestStart+1],retried.requests[geometryRequestStart],'Retry should replay exact geometry');assert.equal(retried.saved.document.items[0].body,'Plan the herb garden');
    await drag('Resize Weekend',60,80);
    await page.waitForFunction(()=>window.boardProbe.saved().document.items[0].rect.width===540);
    const final=await page.evaluate(()=>window.boardProbe.saved().document.items[0]);
    assert.deepEqual(final.rect,{x:140,y:140,width:540,height:400},'Resize committed wrong geometry');
    await page.getByRole('navigation',{name:'WallTouch apps',exact:true}).getByRole('button',{name:'Home',exact:true}).click();await page.locator('[data-active-module="today"]').waitFor();await page.getByRole('button',{name:'Board',exact:true}).click();await page.getByRole('textbox',{name:'Note body'}).waitFor();
    const remounted=await page.getByRole('article',{name:'Weekend',exact:true}).evaluate(n=>({x:parseFloat(n.style.left),y:parseFloat(n.style.top),width:parseFloat(n.style.width),height:parseFloat(n.style.height)}));
    assert.deepEqual(remounted,final.rect,'Returning to Board lost saved geometry');
    await body.fill('Initial draft');
    const moveBox=await page.getByRole('button',{name:'Move Weekend',exact:true}).boundingBox();assert(moveBox);
    const start={x:moveBox.x+moveBox.width/2,y:moveBox.y+moveBox.height/2};
    await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(start.x+40,start.y+40,{steps:4});
    await page.keyboard.press('End');await page.keyboard.type(' plus newer typing');await page.keyboard.press('Tab');await page.mouse.up();
    await page.waitForFunction(()=>window.boardProbe.saved().document.items[0].rect.x===180);
    const edited=await page.evaluate(()=>window.boardProbe.saved().document.items[0]);
    assert.equal(edited.body,'Initial draft plus newer typing','Dropping a note overwrote text published during its drag');
    assert.equal(await body.inputValue(),edited.body);
    const layout=await page.evaluate(()=>{
      const bounds=selector=>{const rect=document.querySelector(selector).getBoundingClientRect();return{top:rect.top,bottom:rect.bottom,height:rect.height,width:rect.width};};
      return{inspector:bounds('.board-inspector'),workspace:bounds('.board-workspace-scroll'),dock:bounds('[data-portrait-dock]'),header:bounds('.board-view__header')};
    });
    assert(layout.inspector.bottom<=layout.dock.top-8,'Item actions must remain above the dock with breathing room: '+JSON.stringify(layout));
    assert(layout.header.height<=100,'Board header must stay compact at portrait widths');
    assert(layout.inspector.height<=132,'Item controls must not consume a large canvas band');
    const actions=page.getByRole('region',{name:'Item actions'});
    await actions.getByRole('button',{name:'Delete item',exact:true}).scrollIntoViewIfNeeded();
    const deleteBox=await actions.getByRole('button',{name:'Delete item',exact:true}).boundingBox();assert(deleteBox&&deleteBox.x>=0&&deleteBox.x+deleteBox.width<=width,'End of action strip must scroll into view');
    await actions.getByRole('button',{name:'Move left',exact:true}).scrollIntoViewIfNeeded();
    const targets=await page.locator('.board-view button').evaluateAll(buttons=>buttons.filter(button=>!button.closest('.board-workspace')).map(button=>{const r=button.getBoundingClientRect();return{width:r.width,height:r.height};}));
    assert(targets.every(target=>target.width>=72&&target.height>=72),'Board controls must retain touch target size');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Page must not overflow sideways');
    await page.screenshot({path:resolve(output,`${theme}-${width}-saved.png`)});results.push({theme,viewport:{width,height:width*16/9},failed,final:final.rect,remounted,layout});
  }
  assert.deepEqual(errors,[],'Renderer errors');assert.deepEqual(blockedRequests,[],'Unexpected external traffic');verdict='PASS';
}finally{await writeFile(resolve(output,'results.json'),JSON.stringify({verdict,results,errors,blockedRequests},null,2));console.log(JSON.stringify({verdict,cases:results.length,errors,blockedRequests}));await browser?.close();await server.close();}
