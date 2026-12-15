import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import react from '@vitejs/plugin-react';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';

// Exercise the real shell's theme scope, never set a palette on documentElement.
// This catches inherited Board colors frozen to the root's fallback palette.
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/board-palette');
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';
import '/src/renderer/shell/styles.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import {BoardView} from '/src/renderer/shell/board/BoardView.tsx';
import {BoardCanvas} from '/src/renderer/shell/board/BoardCanvas.tsx';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {themeDefinitions} from '/src/renderer/shell/design/themeDefinitions.ts';
const board={document:{version:1,pages:[{id:'page-one',title:'Board',createdAt:'2026-09-09T12:00:00Z',updatedAt:'2026-09-09T12:00:00Z'}],items:[]},dirty:false,recovery:'none',resolvedItems:[]};
// Rejected scene exercises the real toolbar and recovery notice without loading a drawing library.
const api={getBoardScene:async()=>({status:'rejected',reason:'not-found',sceneId:'scene-one'}),flushBoard:async()=>({status:'flushed',snapshot:board}),retryBoard:async()=>({status:'flushed',snapshot:board})};
window.boardPaletteThemes=themeDefinitions.map(t=>t.id);
function App(){
 const [choice,setChoice]=React.useState({theme:'open-house',scheme:'day',view:'board'});
 window.setBoardPalette=setChoice;
 const snapshot=structuredClone(todayProofSnapshot);snapshot.settings.visualTheme=choice.theme;snapshot.settings.colorScheme=choice.scheme;snapshot.today.photo=null;snapshot.media.currentItem=null;
 window.boardPaletteExpected=themeDefinitions.find(t=>t.id===choice.theme).palettes[choice.scheme];
 return React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'board',news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,onNavigate:async()=>{},moduleContent:choice.view==='board'?React.createElement(BoardView,{snapshot:board,api}):React.createElement(BoardCanvas,{sceneId:'scene-one',api,onDone:async()=>{}})});
}
createRoot(document.getElementById('root')).render(React.createElement(App));
</script></body></html>`;
const server = await createServer({root, configFile:false, plugins:[react()], optimizeDeps:{include:['react','react-dom/client']}, server:{host:'127.0.0.1',port:0,watch:null,hmr:false}, appType:'custom'});
server.middlewares.use(async (request,response,next) => {
  if (!request.url?.startsWith('/__board-palette')) return next();
  response.setHeader('Content-Type','text/html');response.end(await server.transformIndexHtml(request.url,html));
});
let browser, verdict = 'FAIL';
const results = [], errors = [], blockedRequests = [];
try {
  await mkdir(output,{recursive:true});await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({channel:'msedge',headless:true});
  const context = await browser.newContext({viewport:{width:720,height:1280},serviceWorkers:'block'});
  await context.route('**/*',async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'data:') return route.continue();
    blockedRequests.push(url.origin+url.pathname);await route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.goto(origin+'/__board-palette',{waitUntil:'networkidle'});
  await page.locator('.board-workspace__empty').waitFor();
  const themes = await page.evaluate(()=>window.boardPaletteThemes);
  for (const theme of themes) for (const scheme of ['day','night']) for (const view of ['board','drawing']) {
    await page.evaluate(choice=>window.setBoardPalette(choice),{theme,scheme,view});
    await page.locator('[data-visual-theme="'+theme+'"][data-theme="'+scheme+'"] '+(view==='board'?'.board-workspace__empty':'.board-canvas__notice')).waitFor();
    const colors = await page.evaluate(view => {
      const palette = window.boardPaletteExpected;
      const ctx = document.createElement('canvas').getContext('2d',{willReadFrequently:true});
      const rgba = color => {ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data];};
      const read = (selector,property) => rgba(getComputedStyle(document.querySelector(selector))[property]);
      const expected = (color,alpha=1) => [...rgba(color).slice(0,3),Math.round(alpha*255)];
      return view==='board'
        ? {workspace:[read('.board-workspace-scroll','backgroundColor'),expected(palette.surface,0.54)],empty:[read('.board-workspace__empty','backgroundColor'),expected(palette.surface,0.88)]}
        : {pan:[read('.board-canvas__modes button:last-child','backgroundColor'),expected(palette.surface,0.88)],notice:[read('.board-canvas__notice','backgroundColor'),expected(palette.surface,0.88)],doneBackground:[read('.board-canvas__done','backgroundColor'),expected(palette.primary)],doneText:[read('.board-canvas__done','color'),expected(palette.onPrimary)]};
    },view);
    await page.screenshot({path:resolve(output,`${theme}-${scheme}-${view}.png`)});
    for (const [control,[actual,expected]] of Object.entries(colors)) {
      assert(actual.every((channel,index)=>Math.abs(channel-expected[index])<=1),`${theme}/${scheme}/${view} ${control}: ${actual} should follow selected palette ${expected}`);
    }
    results.push({theme,scheme,view,colors});
  }
  assert.deepEqual(errors,[],'Renderer errors');assert.deepEqual(blockedRequests,[],'Unexpected external requests');
  verdict = 'PASS';
} finally {
  await writeFile(resolve(output,'results.json'),JSON.stringify({verdict,results,errors,blockedRequests},null,2));
  console.log(JSON.stringify({verdict,cases:results.length,errors,blockedRequests}));
  await browser?.close();await server.close();
}
