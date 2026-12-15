import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import react from '@vitejs/plugin-react';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';

const root=resolve(import.meta.dirname,'..'),output=resolve(root,'artifacts/board-drawing-preview');
const html=`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';
import {BoardView} from '/src/renderer/shell/board/BoardView.tsx';import {serializeExcalidrawScene} from '/src/renderer/shell/board/BoardCanvas.tsx';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';import '/src/renderer/shell/styles.css';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {themeDefinitions} from '/src/renderer/shell/design/themeDefinitions.ts';import {applyTheme} from '/src/renderer/shell/design/applyTheme.ts';
import {convertToExcalidrawElements} from '@excalidraw/excalidraw';
const theme=new URLSearchParams(location.search).get('theme')||'colorful';applyTheme(document.documentElement,themeDefinitions.find(t=>t.id===theme).palettes[theme==='colorful'?'day':'night']);
const now='2026-09-08T12:00:00.000Z';
const elements=convertToExcalidrawElements([
 {id:'garden-box',type:'rectangle',x:50,y:50,width:180,height:100,backgroundColor:'#b2f2bb',fillStyle:'solid',strokeColor:'#2b8a3e',roundness:{type:3}},
 {id:'garden-label',type:'text',x:70,y:82,text:'Herb garden',fontSize:24,fontFamily:1,strokeColor:'#2b8a3e'},
 {id:'garden-arrow',type:'arrow',x:245,y:100,width:95,height:0,points:[[0,0],[95,0]],strokeColor:'#6741d9'},
 {id:'garden-pot',type:'ellipse',x:360,y:60,width:120,height:90,backgroundColor:'#d0bfff',fillStyle:'hachure',strokeColor:'#6741d9'}
],{regenerateIds:false});
let scene=serializeExcalidrawScene('scene-one',elements,{viewBackgroundColor:'#ffffff',theme:'light'},{});if(!scene)throw new Error('Invalid preview fixture');
const saved={document:{version:1,pages:[{id:'page-one',title:'Ideas',createdAt:now,updatedAt:now}],items:[{id:'drawing-one',pageId:'page-one',kind:'drawing-region',sceneId:'scene-one',rect:{x:24,y:24,width:620,height:560},zIndex:1,createdAt:now,updatedAt:now}]},dirty:false,recovery:'none',resolvedItems:[]};
window.previewProbe={loads:0,saves:0,scene:()=>scene};
const api={getBoardScene:async()=>{window.previewProbe.loads++;return{status:'loaded',scene:structuredClone(scene)};},saveBoardScene:async next=>{scene=structuredClone(next);window.previewProbe.saves++;return{status:'saved',snapshot:saved};},flushBoard:async()=>({status:'flushed',snapshot:saved}),retryBoard:async()=>({status:'flushed',snapshot:saved}),mutateBoard:async()=>({status:'committed',snapshot:saved}),exportBoardImage:async()=>({status:'canceled'}),exportBoardBundle:async()=>({status:'canceled'})};
const snapshot=structuredClone(todayProofSnapshot);snapshot.settings.visualTheme=theme;snapshot.today.photo=null;snapshot.media.currentItem=null;snapshot.connections.spotify.state='disconnected';
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'board',news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,onNavigate:async()=>{},moduleContent:React.createElement(BoardView,{snapshot:saved,api})}));
</script></body></html>`;
const server=await createServer({root,publicDir:resolve(root,'src/renderer/public'),configFile:false,plugins:[react()],optimizeDeps:{include:['react','react-dom/client','@excalidraw/excalidraw']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async(req,res,next)=>{if(!req.url?.startsWith('/__drawing-preview'))return next();res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml(req.url,html));});
let browser,verdict='FAIL';const errors=[],blockedRequests=[],results=[];
try{
 await mkdir(output,{recursive:true});await server.listen();const origin=new URL(server.resolvedUrls.local[0]).origin;
 browser=await chromium.launch({channel:'msedge',headless:true});const context=await browser.newContext({serviceWorkers:'block'});
 await context.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin===origin||url.protocol==='data:')return route.continue();blockedRequests.push(url.origin+url.pathname);await route.abort();});
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 for(const theme of ['colorful','deep-space'])for(const width of [720,1440]){
  await page.setViewportSize({width,height:width*16/9});await page.goto(origin+'/__drawing-preview?theme='+theme,{waitUntil:'domcontentloaded',timeout:60000});
  const preview=page.getByRole('img',{name:'Saved drawing preview'});await preview.waitFor();
  const first=await preview.getAttribute('src');assert(first.startsWith('data:image/png;base64,'));
  const pixels=await preview.evaluate(async img=>{await img.decode();const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const data=ctx.getImageData(0,0,c.width,c.height).data;let marks=0;for(let i=0;i<data.length;i+=4)if(data[i]<220||data[i+1]<220||data[i+2]<220)marks++;return{width:c.width,height:c.height,marks};});
  assert(pixels.width<=640&&pixels.height<=640&&pixels.marks>100,'Preview must contain bounded rendered drawing pixels');
  await page.screenshot({path:resolve(output,theme+'-'+width+'.png')});
  await page.getByRole('button',{name:'Open drawing',exact:true}).click();await page.locator('.excalidraw canvas').first().waitFor();
  await page.getByRole('button',{name:'Draw',exact:true}).click();
  const editorControls=await page.locator('.excalidraw').evaluate(editor=>({
   wrap:getComputedStyle(editor).overflowWrap,
   tools:[...editor.querySelectorAll('.App-toolbar-container .ToolIcon__icon')].map(icon=>{const r=icon.getBoundingClientRect();return{width:r.width,height:r.height,left:r.left,right:r.right};})
  }));
  await page.screenshot({path:resolve(output,theme+'-'+width+'-editor.png')});
  assert.equal(editorControls.wrap,'normal','Embedded drawing labels must not inherit arbitrary word breaking');
  assert(editorControls.tools.length>=8,'Expected the actual embedded shape toolbar');
  assert(editorControls.tools.every(r=>r.width>=44&&r.height>=44),'Embedded shape toolbar must have 44px touch targets: '+JSON.stringify(editorControls.tools));
  assert(editorControls.tools.every(r=>r.left>=0&&r.right<=width),'Enlarged shape toolbar must fit the viewport');
  const host=await page.getByTestId('board-canvas-host').boundingBox();assert(host);
  await page.mouse.move(host.x+host.width*.45,host.y+host.height*.55);await page.mouse.down();await page.mouse.move(host.x+host.width*.55,host.y+host.height*.6,{steps:8});await page.mouse.up();
  const personalText='https://example.com/soup\nC:\\Recipes\\Soup\nWi-Fi password=sample-only';
  await page.keyboard.press('t');await page.mouse.click(host.x+host.width*.2,host.y+host.height*.75);
  await page.locator('.excalidraw-wysiwyg').fill(personalText);await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Done',exact:true}).click();await preview.waitFor();
  assert((await preview.getAttribute('src'))!==first,'Returning from edited drawing must regenerate its thumbnail');
  const saved=await page.evaluate(()=>({loads:window.previewProbe.loads,saves:window.previewProbe.saves,elements:window.previewProbe.scene().elements.length,texts:window.previewProbe.scene().elements.filter(e=>e.type==='text').map(e=>e.originalText)}));
  assert(saved.saves>0&&saved.elements>5,'Actual drawing and text edits must be saved before returning');
  assert(saved.texts.includes(personalText),'User-authored URLs, paths, and personal notes must survive an actual editor save');
  await page.getByRole('button',{name:'Open drawing',exact:true}).click();await page.locator('.excalidraw canvas').first().waitFor();
  await page.getByRole('button',{name:'Done',exact:true}).click();await preview.waitFor();
  const restoredTexts=await page.evaluate(()=>window.previewProbe.scene().elements.filter(e=>e.type==='text').map(e=>e.originalText));
  assert(restoredTexts.includes(personalText),'Reopening the real editor must not remove personal drawing text');
  results.push({theme,width,pixels,...saved,textRestored:true,editorControls});
 }
 assert.deepEqual(errors,[]);assert.deepEqual(blockedRequests,[]);verdict='PASS';
}finally{await writeFile(resolve(output,'results.json'),JSON.stringify({verdict,results,errors,blockedRequests},null,2));console.log(JSON.stringify({verdict,results,errors,blockedRequests}));await browser?.close();await server.close();}
