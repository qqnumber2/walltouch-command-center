import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import react from '@vitejs/plugin-react';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';

// Real shell/composition/dock with synthetic data; never loads a user profile.
const root = resolve(import.meta.dirname,'..');
const output = resolve(root,'artifacts/prism-layout');
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';
import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import '/src/renderer/shell/styles.css';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
const state=new URLSearchParams(location.search).get('state');
const snapshot=structuredClone(todayProofSnapshot);
snapshot.settings.visualTheme='colorful'; snapshot.settings.motionLevel='ambient';
snapshot.media.currentItem=null; snapshot.connections.spotify.state='disconnected';
snapshot.today.photo.assetUrl='/src/renderer/assets/themes/open-house/family-photo.webp';
if(state!=='full'){snapshot.today.portfolio=null;snapshot.today.photo=null;}
if(state==='empty'){snapshot.today.calendar=[];snapshot.today.tasks=[];snapshot.today.reminders=[];snapshot.today.headlines=[];snapshot.today.recipe=null;snapshot.connections.calendar={state:'disconnected',updatedAt:null};}
window.prismProbe={navigations:[]};
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'today',news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,
recipeImage:state==='full'?{status:'ready',assetUrl:'/src/renderer/assets/themes/open-house/recipe.webp'}:{status:'missing-key'},onNavigate:async id=>window.prismProbe.navigations.push(id)}));
</script></body></html>`;
const server=await createServer({root,configFile:false,plugins:[react()],optimizeDeps:{include:['react','react-dom/client']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async (request,response,next)=>{
  if(!request.url?.startsWith('/__prism-layout'))return next();
  response.setHeader('Content-Type','text/html');response.end(await server.transformIndexHtml(request.url,html));
});
let browser,verdict='FAIL';
const results=[],failures=[],errors=[],blockedRequests=[];
try{
  await mkdir(output,{recursive:true});await server.listen();
  const origin=new URL(server.resolvedUrls.local[0]).origin;
  browser=await chromium.launch({channel:'msedge',headless:true});
  const context=await browser.newContext({serviceWorkers:'block'});
  await context.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin===origin||url.protocol==='data:')return route.continue();blockedRequests.push(url.origin+url.pathname);await route.abort();});
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  for(const viewport of [{width:720,height:1280},{width:1440,height:2560}]){
    await page.setViewportSize(viewport);
    for(const state of ['full','sparse','empty']){
      await page.goto(origin+'/__prism-layout?state='+state,{waitUntil:'networkidle'});
      await page.getByTestId('prism-daybook').waitFor();await page.evaluate(()=>document.fonts.ready);
      const layout=await page.evaluate(()=>{
        const root=document.querySelector('.prism-daybook');const canvas=document.querySelector('.today-canvas');
        const measure=node=>{const r=node.getBoundingClientRect();return{width:r.width,height:r.height,x:r.x,y:r.y,right:r.right,bottom:r.bottom};};
        const reading=[...root.querySelectorAll('.prism-horizon,.prism-horizon-cell,.prism-daybook-body,.prism-daybook-section,.prism-investments,.prism-photo-filmstrip,.prism-house-cells')];
        return {canvas:{...measure(canvas),scrollWidth:canvas.scrollWidth,clientWidth:canvas.clientWidth,scrollHeight:canvas.scrollHeight},root:measure(root),
          recipe:root.querySelector('.prism-recipe')?measure(root.querySelector('.prism-recipe')):null,
          hero:measure(root.querySelector('.prism-hero')),
          overflow:canvas.scrollWidth>canvas.clientWidth||document.documentElement.scrollWidth>innerWidth,
          clipped:reading.filter(node=>node.scrollWidth>node.clientWidth+1).map(node=>({class:node.className,...measure(node),scrollWidth:node.scrollWidth,clientWidth:node.clientWidth})),
          controls:[...root.querySelectorAll('button')].map(node=>({label:node.getAttribute('aria-label')||node.textContent,...measure(node)})),
          overlap:[...root.querySelectorAll('.today-task-row')].filter(row=>{const[a,b]=row.querySelectorAll('button');return a.getBoundingClientRect().right>b.getBoundingClientRect().left;}).length,
          motion:root.querySelector('.prism-color-layer').getAnimations().map(a=>({name:a.animationName,state:a.playState}))};
      });
      await page.screenshot({path:resolve(output,`${viewport.width}-${state}.png`)});
      await page.locator('.today-canvas').evaluate(node=>{node.scrollTop=node.scrollHeight;});
      const houseReachable=await page.getByTestId('prism-house-cells').evaluate(node=>{const r=node.getBoundingClientRect();const dock=document.querySelector('.portrait-dock-shell').getBoundingClientRect();return r.y>=0&&r.bottom<=dock.top;});
      if(state==='full')await page.screenshot({path:resolve(output,`${viewport.width}-${state}-bottom.png`)});
      results.push({viewport,state,...layout,houseReachable});
      try{
        assert.equal(layout.overflow,false,'horizontal page/canvas overflow');
        assert.deepEqual(layout.clipped,[],'clipped reading sections');
        assert.equal(layout.overlap,0,'overlapping task targets');
        assert(houseReachable,'house controls covered by dock');
        if(state==='full')assert(layout.recipe.height<=150,'Recipe preview should be a compact thumbnail row');
        if(viewport.width===720){assert(layout.hero.height<=240,'Oversized compact header');if(state==='full')assert(layout.canvas.scrollHeight<=1900,'Full compact daybook exceeds content budget');}
        for(const c of layout.controls)assert(c.width>=72&&c.height>=72,`${c.label}: target ${c.width}x${c.height}`);
        assert(layout.motion.some(a=>a.name==='prism-color-drift'&&a.state==='running'),'Prism animation inactive');
        if(state==='full'){
          await page.getByRole('button',{name:'Open recipe Weeknight lemon chicken',exact:true}).click();
          await page.getByRole('button',{name:'Open Photos for Sunday at the lake',exact:true}).click();
          assert.deepEqual(await page.evaluate(()=>window.prismProbe.navigations),['recipes','photos'],'Native recipe/photo navigation callbacks');
        }
      }catch(error){failures.push({viewport,state,message:error.message});}
    }
  }
  assert.deepEqual(failures,[],'Prism layout failures');assert.deepEqual(errors,[],'Renderer errors');assert.deepEqual(blockedRequests,[],'Unexpected requests');
  verdict='PASS';
}finally{
  await writeFile(resolve(output,'results.json'),JSON.stringify({verdict,results,failures,errors,blockedRequests},null,2));
  console.log(JSON.stringify({verdict,cases:results.length,failures,errors,blockedRequests}));
  await browser?.close();await server.close();
}
