import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/home-task-modes-0120');
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';import '/src/renderer/shell/styles.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {defaultHomeWidgets} from '/src/shared/homeWidgets.ts';
const query=new URLSearchParams(location.search),snapshot=structuredClone(todayProofSnapshot);
snapshot.settings.visualTheme=query.get('theme');snapshot.settings.motionLevel='still';snapshot.media.currentItem=null;snapshot.connections.spotify.state='disconnected';snapshot.today.photo=null;snapshot.today.recipe=null;
let saved=JSON.parse(localStorage.getItem('home-task-fixture')||'null')||{...structuredClone(defaultHomeWidgets),customized:query.get('custom')==='true'};
if(saved.customized)saved.widgets=saved.widgets.map(item=>item.id==='tasks'?{...item,height:3}:item);
window.openedTasks=[];
window.wallTouch={getHomeWidgets:async()=>saved,saveHomeWidgets:async next=>{saved={...next,revision:saved.revision+1};localStorage.setItem('home-task-fixture',JSON.stringify(saved));return saved;},getDisplayMetrics:async()=>null,onDisplayMetrics:()=>()=>{},onInteractionCancellation:()=>()=>{},getTasksDetail:async()=>({generatedAt:todayProofNow.toISOString(),tasks:[],taskLists:[],checklistItems:[],total:3,checklists:['Trip packing','Weekend groceries','Garden jobs'].map((title,i)=>({id:'list-'+i,title,itemCount:4,completedItemCount:1,source:'local',notes:'',canEdit:true,canDelete:true,syncState:'local'})),reminders:['Water basil','Call Alex','Take recycling out'].map((title,i)=>({id:'reminder-'+i,title,dueAt:'2026-09-14T17:00:00.000Z',completed:false,source:'local',notes:'',checklistId:null,canEdit:true,canDelete:true,syncState:'local'}))})};
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'today',news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,onNavigate:async()=>{},onOpenTasks:(mode,id)=>window.openedTasks.push({mode,id})}));
</script></body></html>`;
const server = await createServer({root,configFile:false,plugins:[react()],optimizeDeps:{include:['react','react-dom/client']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async(request,response,next)=>{if(!request.url?.startsWith('/__home-task-modes'))return next();response.setHeader('Content-Type','text/html');response.end(await server.transformIndexHtml(request.url,html));});
const cases=[{theme:'open-house',width:1440,custom:false},{theme:'colorful',width:600,custom:false},{theme:'living-canopy',width:600,custom:true}];
const results=[],errors=[];let browser,verdict='FAIL';
try {
  await mkdir(output,{recursive:true});await server.listen();
  const origin=new URL(server.resolvedUrls.local[0]).origin;
  browser=await chromium.launch({channel:'msedge',headless:true});
  for(const item of cases){
    const context=await browser.newContext({viewport:{width:item.width,height:1280},serviceWorkers:'block'});
    await context.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin===origin||url.protocol==='data:')return route.continue();errors.push('Unexpected external request: '+url.origin);await route.abort();});
    const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/__home-task-modes?theme='+item.theme+'&custom='+item.custom,{timeout:60000,waitUntil:'domcontentloaded'});
    const selector=page.getByLabel('Home tasks widget shows');await selector.waitFor();
    await selector.selectOption('lists');await page.getByRole('button',{name:'Open list Trip packing',exact:true}).waitFor();
    assert.equal(await selector.inputValue(),'lists');
    await page.getByRole('button',{name:'Open Lists',exact:true}).click();
    await page.getByRole('button',{name:'Open list Trip packing',exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>window.openedTasks),[{mode:'lists',id:undefined},{mode:'lists',id:'list-0'}]);
    await selector.scrollIntoViewIfNeeded();
    const geometry=await page.locator('.today-task-list').evaluate(element=>{
      const card=element.closest('.home-widget-content')??element,box=card.getBoundingClientRect(),picker=element.querySelector('select').getBoundingClientRect();
      return {pickerHeight:picker.height,boxHeight:box.height,clippedRows:[...element.querySelectorAll('.today-task-row')].filter(row=>row.getBoundingClientRect().bottom>box.bottom+1).length};
    });
    await page.locator('.today-task-list').screenshot({path:resolve(output,item.theme+'-lists.png')});
    assert.ok(geometry.pickerHeight>=72);assert.equal(geometry.clippedRows,0,JSON.stringify({item,geometry}));
    await page.reload();await selector.waitFor();await page.getByRole('button',{name:'Open list Trip packing',exact:true}).waitFor();assert.equal(await selector.inputValue(),'lists');
    await selector.selectOption('reminders');await page.getByRole('button',{name:'Open reminder Water basil',exact:true}).waitFor();
    await page.getByRole('button',{name:'Open Reminders',exact:true}).click();assert.deepEqual(await page.evaluate(()=>window.openedTasks),[{mode:'reminders',id:undefined}]);
    assert.equal(await page.locator('.home-widget-grid').count(),item.custom?1:0);
    results.push({...item,...geometry});console.log(JSON.stringify(results.at(-1)));await context.close();
  }
  assert.deepEqual(errors,[]);verdict='PASS';
}finally{await writeFile(resolve(output,'results.json'),JSON.stringify({verdict,results,errors},null,2));console.log(JSON.stringify({verdict,cases:results.length,errors}));await browser?.close();await server.close();}
