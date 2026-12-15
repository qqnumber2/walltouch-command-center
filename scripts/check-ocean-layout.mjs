import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import react from '@vitejs/plugin-react';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';

const root=resolve(import.meta.dirname,'..'),baseline=process.argv.includes('--baseline'),surfacesOnly=process.argv.includes('--surfaces'),forestSky=process.argv.includes('--forest-sky'),remaining=process.argv.includes('--remaining'),canopyOnly=process.argv.includes('--canopy');
const archiveOnly=process.argv.includes('--archive');
const bathysphereOnly=process.argv.includes('--bathysphere');
const anchorsOnly=process.argv.includes('--anchors');
const clocksOnly=process.argv.includes('--clocks');
const staleWeather=process.argv.includes('--stale-weather');
const portfoliosOnly=process.argv.includes('--portfolios');
const galleryBalance=process.argv.includes('--gallery-balance');
const output=resolve(root,bathysphereOnly?'artifacts/bathysphere-v2/source-layout':galleryBalance?'artifacts/gallery-balance':staleWeather?'artifacts/weather-freshness':portfoliosOnly?'artifacts/portfolio-context':clocksOnly?'artifacts/theme-clock-hierarchy':anchorsOnly?'artifacts/anchor-density':archiveOnly?'artifacts/archive-reading-order':surfacesOnly?'artifacts/theme-surface-fit':canopyOnly?'artifacts/canopy-v2/source-layout':remaining?'artifacts/remaining-theme-layout':forestSky?'artifacts/forest-sky-layout':'artifacts/ocean-layout',baseline?'before':'after');
const themes=bathysphereOnly?['bathysphere']:galleryBalance?['open-house']:anchorsOnly?['open-house','colorful']:archiveOnly?['moonlit-archive']:canopyOnly?['living-canopy']:surfacesOnly||clocksOnly||portfoliosOnly?['open-house','colorful','techno','deep-space','deep-sea','fantasy','nature','signal-lattice','bathysphere','moonlit-archive','living-canopy']:remaining?['techno','signal-lattice','moonlit-archive','living-canopy']:forestSky?['nature','fantasy']:['deep-sea','bathysphere'];

async function archiveKeyboardOrder(page, reverse=false) {
 const buttons=page.locator('.archive-content button:not(:disabled)');
 await (reverse?buttons.last():buttons.first()).focus();
 const order=[];
 for(let step=0;step<=await buttons.count();step++){
  const module=await page.evaluate(()=>document.activeElement?.closest('.archive-content .today-module')?.getAttribute('data-testid'));
  if(!module)break;
  if(order.at(-1)!==module)order.push(module);
  await page.keyboard.press(reverse?'Shift+Tab':'Tab');
 }
 return order;
}
const html=`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';import '/src/renderer/shell/styles.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {createRuntimeThemeAssetLoader} from '/src/renderer/shell/design/runtimeThemeAssets.ts';
import {parseRuntimeThemeComposition,packageForTheme} from '/src/renderer/shell/design/runtimeThemeComposition.ts';
import manifest from '/src/renderer/assets/themes/manifest.json';import composition from '/src/renderer/assets/themes/composition.json';
const params=new URLSearchParams(location.search),state=params.get('state'),snapshot=structuredClone(todayProofSnapshot);
snapshot.settings.visualTheme=params.get('theme');snapshot.settings.motionLevel='ambient';snapshot.today.weather.category='partly-cloudy';
snapshot.today.weather.stale=${staleWeather};
if(${canopyOnly || archiveOnly || bathysphereOnly})snapshot.today.weather.dailyForecast=[
 {date:'2026-09-01',weatherCode:1,highF:79,lowF:62,precipitationProbability:5},
 {date:'2026-09-02',weatherCode:2,highF:76,lowF:60,precipitationProbability:15},
 {date:'2026-09-03',weatherCode:61,highF:71,lowF:58,precipitationProbability:45}
];
if(params.get('decoder')==='image')window.createImageBitmap=undefined;
const handle=await createRuntimeThemeAssetLoader().load(snapshot.settings.visualTheme),themeComposition=packageForTheme(parseRuntimeThemeComposition(composition,manifest.assets),snapshot.settings.visualTheme);
snapshot.media.currentItem=null;snapshot.connections.spotify.state='disconnected';snapshot.today.photo.assetUrl='/src/renderer/assets/themes/open-house/family-photo.webp';
if(state==='sparse'||state==='two-tasks'||state==='empty'){snapshot.today.portfolio=null;snapshot.today.photo=null;}
if(state==='two-tasks')snapshot.today.tasks=snapshot.today.tasks.slice(0,2);
// Synthetic provider-shaped data keeps portfolio checks independent of personal accounts.
if(${portfoliosOnly}){
 snapshot.today.portfolio.assetClassValues=[{assetClass:'Stocks',value:60000},{assetClass:'Cash',value:40000}];
 snapshot.today.portfolio.holdings=[{symbol:'PROOF',name:'Preview holding',quantity:10,price:110,value:1100,dayChange:null,dayChangePercent:null,totalChange:null,totalChangePercent:null,
  priceHistoryState:'available',priceHistory:[{at:'2026-08-03T20:00:00Z',value:100},{at:'2026-08-14T20:00:00Z',value:105},{at:'2026-08-24T20:00:00Z',value:98},{at:'2026-08-31T20:00:00Z',value:110}]}];
 if(state.includes('allocation'))snapshot.today.portfolio.holdings[0].priceHistory=[];
 if(snapshot.settings.visualTheme==='living-canopy')snapshot.today.portfolio.holdings.push(
  {...snapshot.today.portfolio.holdings[0],symbol:'SECOND',value:900,priceHistory:[]},
  {...snapshot.today.portfolio.holdings[0],symbol:'THIRD',value:800,priceHistory:[]}
 );
}
if(state==='unknown-change'||state==='unknown-allocation'){snapshot.today.portfolio.change=null;snapshot.today.portfolio.changePercent=null;snapshot.connections.portfolio.state='stale';}
if(state==='empty'){snapshot.today.calendar=[];snapshot.today.tasks=[];snapshot.today.reminders=[];snapshot.today.headlines=[];snapshot.today.recipe=null;}
window.oceanProbe={navigations:[],headerId:themeComposition.layers.header};
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'today',themeSurfaces:handle.surfaces,themeComposition,news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,
recipeImage:state==='full'?{status:'ready',assetUrl:'/src/renderer/assets/themes/open-house/recipe.webp'}:{status:'missing-key'},onNavigate:async id=>window.oceanProbe.navigations.push(id)}));
</script></body></html>`;
const server=await createServer({root,configFile:false,plugins:[react()],optimizeDeps:{include:['react','react-dom/client']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async(req,res,next)=>{if(!req.url?.startsWith('/__ocean-layout'))return next();res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml(req.url,html));});
let browser,verdict='FAIL';const results=[],failures=[],errors=[],blockedRequests=[];
try{
 await mkdir(output,{recursive:true});await server.listen();const origin=new URL(server.resolvedUrls.local[0]).origin;
 if(process.argv.includes('--serve')){console.log(origin+'/__ocean-layout?theme=open-house&state=full');await new Promise(()=>{});}
 browser=await chromium.launch({channel:'msedge',headless:true});const context=await browser.newContext({serviceWorkers:'block'});
 await context.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin===origin||url.protocol==='data:')return route.continue();blockedRequests.push(url.origin+url.pathname);await route.abort();});
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 for(const theme of themes)for(const width of surfacesOnly?[720]:[720,1440])for(const state of portfoliosOnly?['full','unknown-change','allocation','unknown-allocation']:surfacesOnly||clocksOnly?['full']:galleryBalance?['full','sparse','two-tasks','empty']:['full','sparse','empty'])for(const decoder of surfacesOnly?['bitmap','image']:['bitmap']){
  await page.setViewportSize({width,height:width*16/9});await page.goto(origin+'/__ocean-layout?theme='+theme+'&state='+state+'&decoder='+decoder,{waitUntil:'networkidle'});await page.locator('.today-composition').waitFor();await page.evaluate(()=>document.fonts.ready);
  const layout=await page.evaluate(()=>{
   const root=document.querySelector('.today-composition'),canvas=document.querySelector('.today-canvas');
   const motionRoot=root.closest('.theme-stage-living-canopy,.theme-stage-moonlit-archive,.theme-stage-bathysphere')??root;
   const rect=n=>{if(!n)return null;const r=n.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,right:r.right};};
   const size=s=>{const n=root.querySelector(s);return n?parseFloat(getComputedStyle(n).fontSize):null;};
   const clock=root.querySelector('.today-hero-clock time'),clockRange=document.createRange();clockRange.selectNodeContents(clock);
   const portfolioOpen=root.querySelector('.archive-portfolio .today-module-open,.bathysphere-readouts .today-module-open');
   const portfolioOpenRange=document.createRange();if(portfolioOpen)portfolioOpenRange.selectNodeContents(portfolioOpen);
   const modules=[...root.querySelectorAll('.today-module')];
   const painted=[...document.querySelectorAll('canvas.theme-retained-surface,img.theme-retained-image')];
   const headerHost=document.querySelector('[data-decoded-theme-surface="'+window.oceanProbe.headerId+'"]'),header=headerHost?.tagName==='CANVAS'?headerHost:headerHost?.querySelector('img');
   const ambient=motionRoot.getAnimations({subtree:true}).find(a=>/gallery-daylight-drift|prism-color-drift|abyssal-bubble-current|bathysphere-jellyfish-drift|wildheart-mist|skykeep-cloud|starfall-orbit|forge-conduit-flow|lattice-packet-travel|archive-instrument-turn|canopy-stage-foliage-sway/.test(a.animationName));
   let motionMoves=null;
   if(ambient){const initial=ambient.currentTime;ambient.currentTime=0;const start=getComputedStyle(ambient.effect.target).transform;ambient.currentTime=Number(ambient.effect.getTiming().duration)/2;motionMoves=start!==getComputedStyle(ambient.effect.target).transform;ambient.currentTime=initial;}
   return{scrollHeight:canvas.scrollHeight,overflow:document.documentElement.scrollWidth>innerWidth||canvas.scrollWidth>canvas.clientWidth,
    titleSize:size('.today-entry-copy strong'),detailSize:size('.today-entry-copy small'),dateSize:size('.today-hero-date'),
    clockLines:rect(root.querySelector('.today-hero-clock time')).height/size('.today-hero-clock time'),
    clockBounds:rect(clock),clockInk:rect(clockRange),dayPeriodSize:size('.today-clock-day-period'),clockSize:size('.today-hero-clock time'),
    weatherBounds:rect(root.querySelector('.today-weather-scene')),weatherFreshness:rect(root.querySelector('.today-weather-freshness')),weatherFreshnessText:root.querySelector('.today-weather-freshness')?.textContent,weatherFreshnessSize:size('.today-weather-freshness'),
    recipe:rect(root.querySelector('.today-recipe-moment')),photo:rect(root.querySelector('.today-photo-moment')),portfolio:rect(root.querySelector('.today-portfolio-panel')),
    portfolioContext:rect(root.querySelector('.today-portfolio-context')),portfolioContextText:root.querySelector('.today-portfolio-context')?.textContent,portfolioContextSize:size('.today-portfolio-context'),portfolioChart:rect(root.querySelector('.portfolio-sparkline')),
    portfolioVisual:rect(root.querySelector('.today-portfolio-visual')),portfolioVisualKind:root.querySelector('.today-portfolio-panel')?.getAttribute('data-portfolio-visual'),portfolioCaption:root.querySelector('.today-portfolio-visual figcaption')?.textContent,
    portfolioChartLabel:root.querySelector('.portfolio-sparkline')?.getAttribute('aria-label'),portfolioPointCount:Number(root.querySelector('.portfolio-sparkline')?.getAttribute('data-point-count')),portfolioChartPath:root.querySelector('.portfolio-sparkline .portfolio-price-line')?.getAttribute('d'),
    portfolioAllocationLabel:root.querySelector('.today-portfolio-allocation-bar')?.getAttribute('aria-label'),portfolioAllocationWidths:[...root.querySelectorAll('.today-portfolio-allocation-bar > span')].map(n=>n.style.width),
    portfolioHoldings:[...root.querySelectorAll('.today-portfolio-holdings > div')].map(n=>({bounds:rect(n),parts:[...n.children].map(part=>{const range=document.createRange();range.selectNodeContents(part);return {text:part.textContent,bounds:rect(part),ink:rect(range),size:parseFloat(getComputedStyle(part).fontSize)};})})),
    archiveReadingGap:root.querySelector('.archive-briefing')?rect(root.querySelector('.archive-briefing')).y-rect(root.querySelector('.archive-agenda')).bottom:null,
    archivePortfolioOpenLines:portfolioOpen?rect(portfolioOpenRange).height/parseFloat(getComputedStyle(portfolioOpen).fontSize):null,
    jellyfishBounds:rect(motionRoot.querySelector('[data-decoded-theme-surface="bathysphere-jellyfish-v2"]')),
    jellyfishMotion:(()=>{
     const n=motionRoot.querySelector('[data-decoded-theme-surface="bathysphere-jellyfish-v2"]'),animation=n?.getAnimations()[0];
     if(!animation)return null;
     const initial=animation.currentTime;
     const bounds=[0,5500,8000,11000,16500,22000].map(time=>{animation.currentTime=time;return rect(n);});
     animation.currentTime=initial;
     return {bounds,distanceAtEightSeconds:Math.hypot(bounds[2].x-bounds[0].x,bounds[2].y-bounds[0].y)};
    })(),
    archiveColumns:root.querySelector('.archive-content')?['.archive-planning-column','.archive-action-column','.archive-ledger'].map(selector=>rect(root.querySelector(selector))):null,
    galleryReadingGap:root.querySelector('.gallery-investments')?rect(root.querySelector('.gallery-investments')).y-rect(root.querySelector('.gallery-calendar')).bottom:null,
    galleryHero:rect(root.querySelector('.gallery-hero')),galleryHouse:rect(root.querySelector('.gallery-house-dock')),dock:rect(document.querySelector('.portrait-dock-shell')),
    galleryLivingGap:root.querySelector('.gallery-side-stack')?rect(root.querySelector('.gallery-side-stack')).y-rect(root.querySelector('.gallery-tasks')).bottom:null,
    taskRowHeights:[...root.querySelectorAll('.today-task-row')].map(n=>rect(n).height),
    galleryReadingRowHeights:[...root.querySelectorAll('.gallery-reading-column .today-dense-action')].map(n=>rect(n).height),
    tasks:rect(root.querySelector('.today-task-list')),taskCount:root.querySelectorAll('.today-task-row').length,
    photoImageFits:[...root.querySelectorAll('.today-photo-action img')].every(n=>{const image=n.getBoundingClientRect(),button=n.parentElement;return Math.abs(image.width-button.clientWidth)<=1&&Math.abs(image.height-button.clientHeight)<=1;}),
    clipped:modules.filter(n=>n.matches('.gallery-panel,.gallery-house-dock')
     ? [...n.querySelectorAll('*')].some(child=>{const c=child.getBoundingClientRect(),r=n.getBoundingClientRect();return c.right>r.right+1||c.left<r.left-1||(child instanceof HTMLElement&&child.clientWidth>0&&child.scrollWidth>child.clientWidth+1);})
     : n.scrollWidth>n.clientWidth+1).map(n=>n.className),
    surfaceCount:painted.length,decoder:painted.every(n=>n.tagName==='CANVAS')?'bitmap':painted.every(n=>n.tagName==='IMG')?'image':'mixed',
    legacyDecorations:document.querySelectorAll('[data-scene-runtime] [data-decoded-theme-surface]').length,
    legacySceneRuntimes:document.querySelectorAll('[data-scene-runtime]').length,
    motionMoves,
    archiveMotion:[...motionRoot.querySelectorAll('.archive-stage-ornaments .theme-retained-surface')].map(n=>{
     const animation=n.getAnimations()[0];if(!animation)return{seconds:null,distance:0};
     const initial=animation.currentTime;
     animation.currentTime=0;const start=new DOMMatrix(getComputedStyle(n).transform);
     animation.currentTime=8000;const end=new DOMMatrix(getComputedStyle(n).transform);
     animation.currentTime=initial;
     const edge=new DOMPoint(n.clientWidth/2,0),a=edge.matrixTransform(start),b=edge.matrixTransform(end);
     return{seconds:8,distance:Math.hypot(b.x-a.x,b.y-a.y)};
    }),
    ownedRasterDecorations:[...motionRoot.querySelectorAll('.skykeep-world img,.skykeep-world span,.wildheart-mist,.canopy-stage-foliage .theme-retained-surface')].filter(n=>n.tagName==='CANVAS'||n.tagName==='IMG'||getComputedStyle(n).backgroundImage.includes('url(')).length,
    canopyAssetIds:[...new Set([...document.querySelectorAll('.theme-stage-living-canopy [data-decoded-theme-surface]')].map(n=>n.getAttribute('data-decoded-theme-surface')))].sort(),
    bathysphereAssetIds:[...new Set([...document.querySelectorAll('.theme-stage-bathysphere [data-decoded-theme-surface]')].map(n=>n.getAttribute('data-decoded-theme-surface')))].sort(),
    headerFit:header?{fit:getComputedStyle(header).objectFit,position:getComputedStyle(header).objectPosition}:null,
    baseFit:getComputedStyle(document.querySelector('[data-theme-layer="base-plate"] canvas,[data-theme-layer="base-plate"] img')).objectFit,
    stretchedSurfaces:painted.filter(n=>{const r=n.getBoundingClientRect();return getComputedStyle(n).objectFit==='fill'&&Math.abs(r.width/r.height-(n.naturalWidth||n.width)/(n.naturalHeight||n.height))>.01;}).map(n=>n.dataset.decodedThemeSurface||n.parentElement.dataset.decodedThemeSurface),
    emptyBriefing:!!root.querySelector('.today-briefing-panel')&&!root.querySelector('.today-briefing-panel .today-dense-action'),
    controls:[...root.querySelectorAll('button')].map(n=>({label:n.getAttribute('aria-label')||n.textContent,...rect(n)})),
    overlaps:[...root.querySelectorAll('.today-task-row')].filter(row=>{const[a,b]=row.querySelectorAll('button');return a.getBoundingClientRect().right>b.getBoundingClientRect().left;}).length,
    motion:motionRoot.getAnimations({subtree:true}).filter(a=>/gallery|prism|abyssal|bathysphere|wildheart|skykeep|forge|lattice|archive|canopy/.test(a.animationName)).map(a=>({name:a.animationName,state:a.playState}))};
  });
  await page.screenshot({path:resolve(output,theme+'-'+width+'-'+state+(surfacesOnly?'-'+decoder:'')+'.png')});
  const contentAboveDock=root=>{
   const bounds=[...root.querySelectorAll('.today-module'),...root.children]
    .filter(n=>!n.hasAttribute('aria-hidden')&&getComputedStyle(n).display!=='contents')
    .map(n=>n.getBoundingClientRect()).filter(r=>r.width>0&&r.height>0);
   return bounds.length>0&&Math.max(...bounds.map(r=>r.bottom))<=document.querySelector('.portrait-dock-shell').getBoundingClientRect().top+1;
  };
  const initialLastReachable=await page.locator('.today-composition').evaluate(contentAboveDock);
  await page.locator('.today-canvas').evaluate(n=>{n.scrollTop=n.scrollHeight;});
  const lastReachable=await page.locator('.today-composition').evaluate(contentAboveDock);
  if(state==='full'&&!surfacesOnly)await page.screenshot({path:resolve(output,theme+'-'+width+'-'+state+'-bottom.png')});
  results.push({theme,width,state,...layout,initialLastReachable,lastReachable});
  try{
   assert(theme==='moonlit-archive'?layout.surfaceCount===3:['living-canopy','bathysphere'].includes(theme)?layout.surfaceCount===2:layout.surfaceCount>1,'Missing theme art or duplicate authored backdrop');assert.equal(layout.decoder,decoder,'Wrong decoder exercised');
   assert.deepEqual(layout.stretchedSurfaces,[],'Theme artwork stretched out of its source proportions');
   assert.deepEqual(layout.headerFit,['moonlit-archive','living-canopy','bathysphere'].includes(theme)?null:{fit:'contain',position:'50% 0%'},'Header artwork must stay proportional; full-scene authored bases must not duplicate it');assert.equal(layout.baseFit,'cover','Background must fill the stage');
   if(theme==='bathysphere')assert.deepEqual(layout.bathysphereAssetIds,['bathysphere-environment-v2','bathysphere-jellyfish-v2'],'Bathysphere must paint exactly its two loader-owned v2 assets');
   if(theme==='deep-sea')assert.equal(layout.legacyDecorations,0,'Abyssal Today must use its authored currents, not rectangular background-copy sprites');
   if(theme==='deep-space')assert.equal(layout.legacyDecorations,0,'Starfall Today must use its isolated authored orbit');
   if(theme==='living-canopy'){assert.deepEqual(layout.canopyAssetIds,['canopy-environment-v2','canopy-foliage-v2'],'Canopy must paint exactly its two loader-owned v2 assets');assert.equal(layout.legacyDecorations,0,'Canopy Today must not overlay legacy branch sprites');assert.equal(layout.ownedRasterDecorations,1,'Canopy Today must retain its owned foliage layer');}
   if(['nature','fantasy'].includes(theme)){assert.equal(layout.legacyDecorations,0,'Today must not overlay background-copy sprites');assert.equal(layout.ownedRasterDecorations,0,'Authored mist/clouds must not paint wallpaper copies');}
   assert.equal(layout.legacySceneRuntimes,0,'Today must not mount a second scene renderer behind its authored animation');
   if(theme==='living-canopy'){
    for(const holding of layout.portfolioHoldings)for(const part of holding.parts){
     assert(part.bounds.width>0&&part.bounds.height>0,'Canopy must not hide reported holding text');
     assert(part.size>=14,'Canopy holding text must remain readable');
     if(width===1440)assert(part.size>=20,'Canopy holdings need wall-readable text at the target display size');
     assert(part.ink.x>=part.bounds.x-1&&part.ink.right<=part.bounds.right+1&&part.ink.height<=part.size*1.6,'Canopy holding symbol/value wraps or interleaves in a narrow column');
    }
    assert.equal(initialLastReachable,true,'Canopy content begins behind the dock instead of fitting the portrait canvas');
    for(const control of layout.controls)assert(control.width>=72&&control.height>=72,'Small Canopy touch target: '+control.label);
    if(portfoliosOnly){
     assert.equal(layout.taskCount,5,'Compact Canopy must retain every task preview');
     assert.equal(layout.portfolioHoldings.length,3,'Compact Canopy must retain all three reported holdings');
     if(layout.portfolioChart)assert(layout.portfolioChart.width>=240&&layout.portfolioChart.height>=56,'Canopy history needs a legible plot area');
    }
   }
   if(theme==='living-canopy'&&layout.portfolio&&layout.recipe)assert(layout.portfolio.bottom<=layout.recipe.y+1,'Canopy visual reading order must keep portfolio before recipe/photos');
   assert.equal(layout.motionMoves,true,'Authored ambient layer must actually move');
   if(staleWeather){
    assert.match(layout.weatherFreshnessText,/Cached ·/);
    assert(layout.weatherFreshnessSize>=14,'Cached-weather notice is too small');
    assert(layout.weatherFreshness.x>=layout.weatherBounds.x-1&&layout.weatherFreshness.right<=layout.weatherBounds.right+1&&layout.weatherFreshness.bottom<=layout.weatherBounds.bottom+1,'Cached-weather notice escapes its weather region');
    assert(!layout.overflow,'Cached-weather notice creates horizontal overflow');
    assert(!layout.clipped.some(name=>name.includes('today-weather-scene')),'Cached-weather notice clips');
   }
   if(portfoliosOnly){
    assert(!layout.overflow,'Portfolio context creates horizontal overflow');
    assert(layout.portfolioContextSize>=14,'Portfolio context is too small');
    assert(layout.portfolioContext.x>=layout.portfolio.x&&layout.portfolioContext.right<=layout.portfolio.right&&layout.portfolioContext.bottom<=layout.portfolio.bottom,'Portfolio context escapes its panel');
    assert.match(layout.portfolioContextText,state.startsWith('unknown-')?/^Cached ·/:/^Updated ·/);
    assert(layout.portfolioVisual?.width>0&&layout.portfolioVisual.height>0,'Portfolio visual is missing or collapsed');
    assert(layout.portfolioVisual.x>=layout.portfolio.x-1&&layout.portfolioVisual.right<=layout.portfolio.right+1&&layout.portfolioVisual.bottom<=layout.portfolio.bottom+1,'Portfolio visual escapes its panel');
    assert(layout.portfolioContext.y>=layout.portfolioVisual.bottom-1,'Portfolio context overlaps its visual');
    if(state.includes('allocation')){
     assert.equal(layout.portfolioVisualKind,'allocation');
     assert.equal(layout.portfolioChart,null,'Missing historical prices must not invent a stock chart');
     assert.equal(layout.portfolioCaption,'Asset allocation');
     assert.equal(layout.portfolioAllocationLabel,'Asset allocation: Stocks 60%, Cash 40%');
     assert.deepEqual(layout.portfolioAllocationWidths,['60%','40%']);
    }else{
     assert.equal(layout.portfolioVisualKind,'history');
     assert(layout.portfolioChart?.width>0&&layout.portfolioChart.height>0,'Reported stock history must remain visible even without daily account change');
     assert.equal(layout.portfolioChartLabel,'PROOF · Stock price · 1M');
     assert.match(layout.portfolioCaption,/PROOF · Stock price · 1M.*Through .*2026/);
     assert.equal(layout.portfolioPointCount,4,'All four reported prices must be plotted');
     assert.match(layout.portfolioChartPath,/^M0\.00,[\d.]+(?: L[\d.]+,[\d.]+){2} L1000\.00,[\d.]+$/,'Stock history must form a finite four-point path across the plot');
     assert(new Set(layout.portfolioChartPath.split(' ').map(point=>point.split(',')[1])).size>1,'Varying stock prices must not produce a flat line');
     assert.equal(layout.portfolioAllocationLabel,undefined,'History must take precedence over allocation fallback');
    }
    await page.getByRole('button',{name:'Open portfolio',exact:true}).click();assert.deepEqual(await page.evaluate(()=>window.oceanProbe.navigations),['robinhood']);
    continue;
   }
   if(clocksOnly){
    assert(layout.clockLines<=1.2,'Clock wraps onto multiple lines');
    assert(layout.clockInk.x>=layout.clockBounds.x-1&&layout.clockInk.right<=layout.clockBounds.right+1,'Clock text overflows its available width');
    assert(layout.dayPeriodSize>=14&&layout.dayPeriodSize<=layout.clockSize*0.35,'Day period must be readable and subordinate to the numerals');
    assert(!layout.overflow,'Clock change creates horizontal overflow');
    continue;
   }
   if(surfacesOnly)continue;
   assert(layout.clockLines<=1.2,'Time wraps onto multiple lines');
   assert(!layout.overflow,'Horizontal overflow');assert.deepEqual(layout.clipped,[],'Clipped modules');assert.equal(layout.overlaps,0,'Overlapping task controls');assert(lastReachable,'Last content hidden under dock');
   assert.deepEqual(layout.stretchedSurfaces,[],'Theme artwork stretched out of its source proportions');
   if(layout.titleSize!==null)assert(layout.titleSize>=16,'Reading titles smaller than 16px');if(layout.detailSize!==null)assert(layout.detailSize>=14,'Reading details smaller than 14px');assert(layout.dateSize>=16,'Date smaller than 16px');
   assert(!layout.emptyBriefing,'Empty news heading occupies a panel');
   if(['moonlit-archive','living-canopy'].includes(theme)&&layout.portfolio)assert(layout.portfolio.height<=240,'Portfolio panel is oversized');
   if(theme==='moonlit-archive'&&layout.archiveReadingGap!==null)assert(layout.archiveReadingGap>=0&&layout.archiveReadingGap<=32,'Archive reading column leaves an oversized gap');
   if(theme==='moonlit-archive'&&layout.portfolio)assert(layout.archivePortfolioOpenLines<=1.5,'Portfolio Open label wraps across lines');
   if(theme==='bathysphere'&&layout.portfolio)assert(layout.archivePortfolioOpenLines<=1.5,'Bathysphere portfolio Open label wraps across lines');
   if(theme==='bathysphere')assert(layout.jellyfishMotion?.distanceAtEightSeconds>=12,'Bathysphere jellyfish motion must be perceptible within eight seconds');
   if(theme==='bathysphere'&&width===1440&&layout.photo)assert(layout.jellyfishMotion.bounds.every(bounds=>bounds.y>=layout.photo.bottom&&bounds.bottom<=layout.dock.y),'Bathysphere jellyfish must remain visible between the photo and dock throughout its drift');
   if(theme==='open-house'&&layout.portfolio){if(width<1000)assert(layout.portfolio.height<=240,'Compact Gallery portfolio is oversized');assert(layout.galleryReadingGap<=24,'Gallery leaves a vacant row gap below Agenda');}
   if(galleryBalance&&width===1440){
    assert(layout.galleryHero.height>=500,'Gallery hero loses the approved upper-quarter proportion');
    assert(layout.clockInk.right<=layout.clockBounds.right+1,'Gallery clock overflows into weather');
    if(state==='empty')assert(layout.tasks.height<300,'Empty Gallery task panel must not fill the screen');
    if(state==='full')assert.equal(layout.taskCount,5,'Gallery balance must retain all five task previews');
    if(state==='two-tasks'){
     assert.equal(layout.taskCount,2,'Sparse Gallery must retain both task previews');
     assert(layout.taskRowHeights.every(height=>height<=180),'Short Gallery task list stretches rows into empty panels');
     assert(layout.galleryReadingRowHeights.every(height=>height<=180),'Short Gallery agenda and briefing stretch rows into empty panels');
    }
    if(layout.galleryLivingGap!==null)assert(layout.galleryLivingGap<=24,'Gallery separates related task and recipe cards with an oversized empty gap');
    if(state!=='empty'){
     assert(layout.titleSize>=26&&layout.detailSize>=22,'Gallery reading text is undersized for the wall display');
     assert(layout.dock.y-layout.galleryHouse.bottom<=190,'Gallery leaves an unused half-screen below household controls');
     assert(layout.scrollHeight<=2560,'Gallery populated dashboard must fit the target portrait viewport');
    }
   }
   if(theme==='colorful'&&state==='full')assert(layout.tasks.height<=340,'Prism tasks occupy an unnecessarily tall single column');
   if(anchorsOnly&&state==='full')assert.equal(layout.taskCount,5,'Density must not hide task previews');
   if(theme==='moonlit-archive'){assert.equal(layout.archiveMotion.length,2,'Archive astrolabe/page motion is missing');for(const movement of layout.archiveMotion){assert(movement.seconds<=12,'Archive motion takes too long to become visible');assert(movement.distance>=12,'Archive decoration movement is imperceptibly small');}}
   if(theme==='fantasy'&&layout.recipe)assert(layout.recipe.height<=300,'Recipe panel is oversized');
   assert(layout.photoImageFits,'Photo does not fill its intended image box');
   for(const c of layout.controls)assert(c.width>=72&&c.height>=72,'Small touch target: '+c.label);
   assert(layout.motion.some(a=>a.state==='running'),'Theme animation missing');
   if(state==='full'){
    if(theme==='moonlit-archive'){
     const [planning,action,ledger]=layout.archiveColumns;
     assert(planning.width>0&&action.width>0&&planning.right<=action.x,'Archive reading columns must be side by side without overlap');
     if(ledger)assert(ledger.y>=Math.max(planning.bottom,action.bottom),'Evening ledger must follow both reading columns');
     const expected=['archive-agenda','archive-briefing','archive-tasks','archive-portfolio','archive-recipe','archive-photo'];
     const forward=await archiveKeyboardOrder(page),backward=await archiveKeyboardOrder(page,true);
     const visual=await page.locator('.archive-content .today-module').evaluateAll(modules=>modules.sort((a,b)=>{
      const x=a.getBoundingClientRect(),y=b.getBoundingClientRect();
      // Both sizes: each newspaper-style column, then the evening ledger.
      const group=n=>n.closest('.archive-planning-column')?0:n.closest('.archive-action-column')?1:2;
      return group(a)-group(b)||(group(a)<2?x.top-y.top:x.left-y.left);
     }).map(n=>n.getAttribute('data-testid')));
     results.at(-1).keyboard={forward,backward,visual};
     assert.deepEqual(visual,expected,'Archive visual reading layout must match the card sequence');
     assert.deepEqual(forward,expected,'Archive Tab order must follow its visible reading layout');
     assert.deepEqual(backward,[...expected].reverse(),'Archive Shift+Tab must reverse the reading layout');
    }
    await page.getByRole('button',{name:'Open recipe Weeknight lemon chicken',exact:true}).click();await page.getByRole('button',{name:theme==='colorful'?'Open Photos for Sunday at the lake':'Open photo Sunday at the lake',exact:true}).click();await page.getByRole('button',{name:'Open portfolio',exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>window.oceanProbe.navigations),['recipes','photos','robinhood']);
    if(['moonlit-archive','bathysphere'].includes(theme)){
     for(const media of [{reducedMotion:'reduce'},{reducedMotion:'no-preference',forcedColors:'active'}]){
      await page.emulateMedia(media);
      assert.equal(await page.locator(theme==='bathysphere'?'.bathysphere-stage-life':'.archive-stage-ornaments').evaluate(n=>n.getAnimations({subtree:true}).filter(a=>a.playState==='running').length),0,'Ambient motion must stop for reduced motion / forced colors');
     }
     await page.emulateMedia({reducedMotion:'no-preference',forcedColors:'none'});
    }
   }
  }catch(e){failures.push({theme,width,state,decoder,message:e.message});}
 }
 if(anchorsOnly){
  await page.setViewportSize({width:480,height:854});await page.goto(origin+'/__ocean-layout?theme=open-house&state=full',{waitUntil:'networkidle'});
  const weather=await page.locator('.gallery-hero .today-weather-scene').evaluate(n=>({columns:getComputedStyle(n).gridTemplateColumns.split(' ').length,overflow:n.scrollWidth>n.clientWidth+1}));
  results.push({theme:'open-house',width:480,state:'weather-breakpoint',weather});
  await page.screenshot({path:resolve(output,'open-house-480-weather.png')});
  if(weather.columns!==1||weather.overflow)failures.push({theme:'open-house',width:480,state:'weather-breakpoint',message:'Compact weather must stack in one column without overflow'});
 }
 if(!baseline)assert.deepEqual(failures,[],'Authored theme layout failures');assert.deepEqual(errors,[]);assert.deepEqual(blockedRequests,[]);verdict=baseline?'BASELINE':'PASS';
}finally{await writeFile(resolve(output,'results.json'),JSON.stringify({verdict,results,failures,errors,blockedRequests},null,2));console.log(JSON.stringify({verdict,cases:results.length,failures,errors,blockedRequests}));await browser?.close();await server.close();}
