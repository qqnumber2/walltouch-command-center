import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import react from '@vitejs/plugin-react';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';

// Actual source shell with synthetic data; never reads the installed app profile.
const root=resolve(import.meta.dirname,'..');
const output=resolve(root,'artifacts/starfall-layout');
const html=`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import '/src/renderer/shell/styles.css';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
const state=new URLSearchParams(location.search).get('state');const snapshot=structuredClone(todayProofSnapshot);
snapshot.settings.visualTheme='deep-space';snapshot.settings.motionLevel='ambient';snapshot.today.weather.category='partly-cloudy';
snapshot.media.currentItem=null;snapshot.connections.spotify.state='disconnected';
snapshot.today.photo.assetUrl='/src/renderer/assets/themes/open-house/family-photo.webp';
if(state!=='full'){snapshot.today.portfolio=null;snapshot.today.photo=null;}
if(state==='empty'){snapshot.today.calendar=[];snapshot.today.tasks=[];snapshot.today.reminders=[];snapshot.today.headlines=[];snapshot.today.recipe=null;}
if(state==='recipe-only')snapshot.today.headlines=[];
window.starfallProbe={navigations:[]};
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'today',news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,
recipeImage:state==='full'?{status:'ready',assetUrl:'/src/renderer/assets/themes/open-house/recipe.webp'}:{status:'missing-key'},onNavigate:async id=>window.starfallProbe.navigations.push(id)}));
</script></body></html>`;
const server=await createServer({root,configFile:false,plugins:[react()],optimizeDeps:{include:['react','react-dom/client']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async(request,response,next)=>{
  if(!request.url?.startsWith('/__starfall-layout'))return next();
  response.setHeader('Content-Type','text/html');response.end(await server.transformIndexHtml(request.url,html));
});
let browser,verdict='FAIL';const results=[],failures=[],errors=[],blockedRequests=[];
try{
  await mkdir(output,{recursive:true});await server.listen();const origin=new URL(server.resolvedUrls.local[0]).origin;
  browser=await chromium.launch({channel:'msedge',headless:true});const context=await browser.newContext({serviceWorkers:'block'});
  await context.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin===origin||url.protocol==='data:')return route.continue();blockedRequests.push(url.origin+url.pathname);await route.abort();});
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  for(const viewport of [{width:720,height:1280},{width:1440,height:2560}]){
    await page.setViewportSize(viewport);
    for(const state of ['full','sparse','empty','recipe-only']){
      await page.goto(origin+'/__starfall-layout?state='+state,{waitUntil:'networkidle'});await page.getByTestId('starfall-command').waitFor();await page.evaluate(()=>document.fonts.ready);
      const layout=await page.evaluate(()=>{
        const root=document.querySelector('.starfall-command'),canvas=document.querySelector('.today-canvas');
        const rect=node=>{if(!node)return null;const r=node.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
        const timeline=root.querySelector('.starfall-luminous-timeline'),first=timeline.querySelector('.today-dense-action');
        const panels=[...root.querySelectorAll('.starfall-status-rail,.starfall-agenda-band,.starfall-portfolio,.starfall-command-row')];
        const band=root.querySelector('.starfall-briefing-band');
        return {scrollHeight:canvas.scrollHeight,overflow:document.documentElement.scrollWidth>innerWidth||canvas.scrollWidth>canvas.clientWidth,
          hero:rect(root.querySelector('.starfall-hero')),agenda:rect(root.querySelector('.starfall-agenda-band')),recipe:rect(root.querySelector('.starfall-recipe')),photo:rect(root.querySelector('.starfall-photo')),band:rect(band),
          agendaTopGap:first?first.getBoundingClientRect().top-timeline.querySelector('h2').getBoundingClientRect().bottom:0,
          bandLastChildGap:band?band.getBoundingClientRect().bottom-band.lastElementChild.getBoundingClientRect().bottom:0,
          emptyBriefing:!!root.querySelector('.starfall-briefing')&&!root.querySelector('.starfall-briefing .today-dense-action'),
          clipped:panels.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className),
          overlaps:[...root.querySelectorAll('.today-task-row')].filter(row=>{const[a,b]=row.querySelectorAll('button');return a.getBoundingClientRect().right>b.getBoundingClientRect().left;}).length,
          controls:[...root.querySelectorAll('button')].map(n=>({label:n.getAttribute('aria-label')||n.textContent,...rect(n)})),
          motion:root.querySelector('.starfall-orbit-layer').getAnimations().map(a=>({name:a.animationName,state:a.playState}))};
      });
      await page.screenshot({path:resolve(output,`${viewport.width}-${state}.png`)});
      await page.locator('.today-canvas').evaluate(n=>{n.scrollTop=n.scrollHeight;});
      const lastReachable=await page.locator('.starfall-command').evaluate(root=>{const last=[...root.children].filter(n=>n.tagName!=='SPAN').at(-1).getBoundingClientRect();const dock=document.querySelector('.portrait-dock-shell').getBoundingClientRect();return last.bottom<=dock.top+1;});
      if(state==='full')await page.screenshot({path:resolve(output,`${viewport.width}-${state}-bottom.png`)});
      results.push({viewport,state,...layout,lastReachable});
      try{
        assert(!layout.overflow,'Horizontal overflow');assert.deepEqual(layout.clipped,[],'Clipped panels');assert.equal(layout.overlaps,0,'Task targets overlap');
        assert(lastReachable,'Final content hidden under dock');assert(!layout.emptyBriefing,'Empty briefing heading');
        assert(layout.agendaTopGap<=24,'Agenda rows stretch away from their heading');assert(layout.bandLastChildGap<=2,'Briefing reserves a vacant trailing row');
        if(state==='empty')assert.equal(layout.band,null,'Empty household band');
        if(layout.recipe)assert(layout.recipe.height<=180,'Oversized recipe row');
        if(layout.photo)assert(layout.photo.height<=180,'Oversized photo row');
        if(viewport.width===720){assert(layout.hero.height<=240,'Oversized header');if(state==='full')assert(layout.scrollHeight<=1800,'Full compact composition too tall');}
        for(const c of layout.controls)assert(c.width>=72&&c.height>=72,`${c.label}: target ${c.width}x${c.height}`);
        assert(layout.motion.some(a=>a.name==='starfall-orbit-drift'&&a.state==='running'),'Orbit is not animated');
        if(state==='full'){
          await page.getByRole('button',{name:'Open recipe Weeknight lemon chicken',exact:true}).click();
          await page.getByRole('button',{name:'Open photo Sunday at the lake',exact:true}).click();
          await page.getByRole('button',{name:'Open portfolio',exact:true}).click();
          assert.deepEqual(await page.evaluate(()=>window.starfallProbe.navigations),['recipes','photos','robinhood'],'Native detail callbacks');
        }
      }catch(error){failures.push({viewport,state,message:error.message});}
    }
  }
  assert.deepEqual(failures,[],'Starfall layout failures');assert.deepEqual(errors,[],'Renderer errors');assert.deepEqual(blockedRequests,[],'Unexpected requests');verdict='PASS';
}finally{
  await writeFile(resolve(output,'results.json'),JSON.stringify({verdict,results,failures,errors,blockedRequests},null,2));console.log(JSON.stringify({verdict,cases:results.length,failures,errors,blockedRequests}));await browser?.close();await server.close();
}
