import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { chromium } from "playwright-core";

// Actual PortraitShell, Gallery composition, and dock. Synthetic account data only;
// fixture images never become production fallbacks. No Electron bridge or providers.
const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "artifacts/gallery-layout");
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';
import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import '/src/renderer/shell/styles.css';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
const state = new URLSearchParams(location.search).get('state');
const snapshot = structuredClone(todayProofSnapshot);
snapshot.settings.motionLevel = 'ambient';
snapshot.media.currentItem = null;
snapshot.connections.spotify.state = 'disconnected';
snapshot.today.photo.assetUrl = '/src/renderer/assets/themes/open-house/family-photo.webp';
if (state !== 'full') { snapshot.today.portfolio = null; snapshot.today.photo = null; }
if (state === 'empty') { snapshot.today.recipe = null; snapshot.today.headlines = []; snapshot.today.calendar = []; snapshot.today.reminders = []; snapshot.today.tasks = []; }
if (state === 'briefing-only') snapshot.today.recipe = null;
if (state === 'portfolio-only') { snapshot.today.portfolio = todayProofSnapshot.today.portfolio; snapshot.today.recipe = null; snapshot.today.headlines = []; }
window.galleryProbe = {navigations:[]};
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{
 now:todayProofNow,snapshot,active:'today',news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,
 recipeImage:state==='full'?{status:'ready',assetUrl:'/src/renderer/assets/themes/open-house/recipe.webp'}:{status:'missing-key'},
 onNavigate:async id=>window.galleryProbe.navigations.push(id)
}));
</script></body></html>`;
const server = await createServer({root,configFile:false,plugins:[react()], optimizeDeps:{include:['react','react-dom/client']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async (request,response,next)=>{
  if (!request.url?.startsWith('/__gallery-layout')) return next();
  response.setHeader('Content-Type','text/html');
  response.end(await server.transformIndexHtml(request.url,html));
});
let browser;
let verdict = 'FAIL';
const results = [], errors = [], blockedRequests = [];
try {
  await mkdir(output,{recursive:true});
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({channel:'msedge',headless:true});
  const context = await browser.newContext({serviceWorkers:'block'});
  await context.route('**/*',async route=>{
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'data:') return route.continue();
    blockedRequests.push(url.origin + url.pathname);
    await route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error') errors.push(message.text());});
  for (const viewport of [{width:720,height:1280},{width:1440,height:2560}]) {
    await page.setViewportSize(viewport);
    for (const state of ['full','sparse','empty','briefing-only','portfolio-only']) {
      await page.goto(origin+'/__gallery-layout?state='+state,{waitUntil:'networkidle'});
      await page.getByTestId('gallery-dashboard').waitFor();
      await page.evaluate(()=>document.fonts.ready);
      const measurement = await page.evaluate(()=>{
        const rect = selector=>{const node=document.querySelector(selector);if(!node)return null;const r=node.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,right:r.right};};
        const panel=document.querySelector('.gallery-dashboard');
        const canvas=document.querySelector('.today-canvas');
        const controls=[...panel.querySelectorAll('button')].map(node=>{const r=node.getBoundingClientRect();return {label:node.getAttribute('aria-label')||node.textContent,width:r.width,height:r.height};});
        return {grid:rect('.gallery-grid'),calendar:rect('.gallery-calendar'),tasks:rect('.gallery-tasks'),side:rect('.gallery-side-stack'),portfolio:rect('.gallery-investments'),house:rect('.gallery-house-dock'),dock:rect('.portrait-dock-shell'),controls,
          overflow:document.documentElement.scrollWidth>innerWidth || canvas.scrollWidth>canvas.clientWidth,
          widths:{document:document.documentElement.scrollWidth,viewport:innerWidth,panel:panel.scrollWidth,panelClient:panel.clientWidth,canvas:canvas.scrollWidth,canvasClient:canvas.clientWidth},
          taskGrid:getComputedStyle(panel.querySelector('.today-task-row')||panel).gridTemplateColumns,
          overlappingTaskControls:[...panel.querySelectorAll('.today-task-row')].filter(row=>{const [toggle,action]=row.querySelectorAll('button');return toggle.getBoundingClientRect().right>action.getBoundingClientRect().left;}).length,
          blankCards:[...panel.querySelectorAll('.gallery-panel')].filter(node=>!node.textContent.trim()&&!node.querySelector('img')).length,
          overflowingPanels:[...panel.querySelectorAll('.gallery-panel')].filter(node=>node.scrollWidth>node.clientWidth+1).map(node=>node.className),
          motion:panel.querySelector('.gallery-daylight-layer').getAnimations().map(animation=>({name:animation.animationName,state:animation.playState})),
          scrollHeight:canvas.scrollHeight,clientHeight:canvas.clientHeight};
      });
      if (['full','sparse'].includes(state)) await page.screenshot({path:resolve(output,`${viewport.width}-${state}.png`),fullPage:true});
      await page.locator('.today-canvas').evaluate(node=>{node.scrollTop=node.scrollHeight;});
      const houseReachable = await page.getByTestId('gallery-house-strip').evaluate(node=>{
        const house=node.getBoundingClientRect();const dock=document.querySelector('.portrait-dock-shell').getBoundingClientRect();
        return house.bottom <= dock.top && house.y >= 0;
      });
      results.push({viewport,state,...measurement,houseReachable});
      assert.equal(measurement.overflow,false,`${state}/${viewport.width} horizontal overflow`);
      assert.equal(measurement.blankCards,0,`${state} empty card`);
      assert.equal(measurement.overlappingTaskControls,0,`${state} task toggle overlaps its text button`);
      assert.deepEqual(measurement.overflowingPanels,[],`${state} clipped panel contents`);
      assert(houseReachable,`${state}/${viewport.width} house controls covered by dock`);
      for (const c of measurement.controls) assert(c.width>=72&&c.height>=72,`${c.label} touch target ${c.width}x${c.height}`);
      if (['sparse','briefing-only'].includes(state)) assert(Math.abs(measurement.side.width-measurement.grid.width)<1,`${state} leaves vacant portfolio column`);
      if (state==='empty') assert.equal(measurement.side,null,'Empty living section');
      if (state==='portfolio-only') assert(Math.abs(measurement.portfolio.width-measurement.grid.width)<1,'Portfolio leaves vacant living column');
      assert(measurement.motion.some(animation=>animation.name==='gallery-daylight-drift'&&animation.state==='running'),'Gallery animation inactive');
    }
  }
  assert.deepEqual(errors,[],'Renderer errors');
  assert.deepEqual(blockedRequests,[],'Unexpected external requests');
  verdict = 'PASS';
  console.log(JSON.stringify({cases:results.length,errors,blockedRequests,verdict:'PASS'}));
} finally {
  await writeFile(resolve(output,'results.json'),JSON.stringify({verdict,results,errors,blockedRequests},null,2));
  await browser?.close();
  await server.close();
}
