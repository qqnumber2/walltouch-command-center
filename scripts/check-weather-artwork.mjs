import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import react from '@vitejs/plugin-react';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';
import {inspectDockContrast} from './dock-contrast-check.mjs';

// Real source shell, synthetic data, isolated browser. No user profile or provider traffic.
const root=resolve(import.meta.dirname,'..');
const output=resolve(root,'artifacts/weather-artwork');
const themes=['open-house','colorful','techno','deep-space','deep-sea','fantasy','nature','signal-lattice','bathysphere','moonlit-archive','living-canopy'];
const conditions=['clear','partly-cloudy','cloudy','rain','snow','fog','storm','unknown'];
const html=`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import '/src/renderer/shell/styles.css';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
const params=new URLSearchParams(location.search);const snapshot=structuredClone(todayProofSnapshot);
const clockCheck=params.get('clockCheck')==='true';
if(clockCheck)snapshot.today.timeZone='UTC';
snapshot.settings.visualTheme=params.get('theme');snapshot.settings.motionLevel=params.get('motion')||'ambient';
if(params.has('scheme'))snapshot.settings.colorScheme=params.get('scheme');
snapshot.today.weather.category=params.get('condition');
snapshot.today.weather.isDay=params.get('daylight')!=='night';
if(params.get('readingCheck')==='true')snapshot.today.weather.dailyForecast=['2026-09-01','2026-09-02','2026-09-03'].map(date=>({date,weatherCode:61,highF:81,lowF:64,precipitationProbability:70}));
if(params.get('condition')==='unavailable')snapshot.today.weather=null;
snapshot.media.currentItem=null;snapshot.connections.spotify.state='disconnected';snapshot.today.photo=null;
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:clockCheck?new Date('2026-09-10T22:35:00Z'):todayProofNow,snapshot,active:'today',news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,onNavigate:async()=>{}}));
</script></body></html>`;
const server=await createServer({root,configFile:false,plugins:[react()],optimizeDeps:{include:['react','react-dom/client']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async(request,response,next)=>{
  if(!request.url?.startsWith('/__weather-artwork'))return next();
  response.setHeader('Content-Type','text/html');response.end(await server.transformIndexHtml(request.url,html));
});
let browser,verdict='FAIL';
const results=[],errors=[],blockedRequests=[];
try{
  await mkdir(output,{recursive:true});await server.listen();
  const origin=new URL(server.resolvedUrls.local[0]).origin;
  browser=await chromium.launch({channel:'msedge',headless:true});
  const context=await browser.newContext({serviceWorkers:'block'});
  await context.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin===origin||url.protocol==='data:')return route.continue();blockedRequests.push(url.origin+url.pathname);await route.abort();});
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  async function inspect(theme,condition,width=720,mode='ambient',daylight='day',height=Math.round(width*16/9)){
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:mode==='reduced'?'reduce':'no-preference',forcedColors:mode==='forced'?'active':'none'});
    await page.goto(origin+'/__weather-artwork?'+new URLSearchParams({theme,condition,daylight,clockCheck:String(process.argv.includes('--canopy-clock-layout')),readingCheck:String(process.argv.includes('--lattice-reading')),motion:mode==='still'?'still':'ambient'}),{waitUntil:'networkidle'});
    await page.locator('.today-weather-scene').waitFor();await page.evaluate(()=>document.fonts.ready);
    const state=await page.locator('.today-weather-scene').evaluate(node=>{
      const svg=node.querySelector('.today-weather-artwork');const r=node.getBoundingClientRect();
      const colorProbe=document.createElement('span');colorProbe.style.color='CanvasText';document.body.append(colorProbe);
      const systemTextColor=getComputedStyle(colorProbe).color;colorProbe.remove();
      return {label:node.querySelector('[role="img"]')?.getAttribute('aria-label'),width:r.width,height:r.height,
        svgSize:svg?.getBoundingClientRect().width,insideViewport:r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight,
        clipped:node.scrollWidth>node.clientWidth+1,
        color:svg?getComputedStyle(svg).color:null,systemTextColor,
        moonColor:svg?.querySelector('[data-weather-part="moon"]')?getComputedStyle(svg.querySelector('[data-weather-part="moon"]')).color:null,
        parts:svg?[...svg.querySelectorAll('[data-weather-part]')].map(n=>n.dataset.weatherPart):[],
        animations:svg?svg.getAnimations({subtree:true}).map(a=>({name:a.animationName,state:a.playState,time:a.currentTime})):[],
        symbolAnimation:svg?getComputedStyle(svg).animationName:null,
        unavailable:!!node.querySelector('.today-weather-unavailable')};
    });
    results.push({theme,condition,daylight,viewportWidth:width,viewportHeight:height,mode,...state});
    if(process.argv.includes('--lattice-reading')){
      const surfaces=await page.locator('.lattice-hero .today-weather-scene,.lattice-recipe').evaluateAll(nodes=>nodes.map(node=>{
        const rect=node.getBoundingClientRect();const style=getComputedStyle(node);
        return {name:node.className,blur:style.backdropFilter,width:rect.width,height:rect.height,
          fits:rect.left>=0&&rect.right<=innerWidth&&node.scrollWidth<=node.clientWidth+1};
      }));
      results.at(-1).readingSurfaces=surfaces;
      await page.locator('.lattice-hero').screenshot({path:resolve(output,`lattice-hero-${width}-${mode}.png`)});
      await page.locator('.lattice-recipe').screenshot({path:resolve(output,`lattice-recipe-${width}-${mode}.png`)});
      assert(surfaces.length===2&&surfaces.every(surface=>surface.fits&&surface.width>0&&surface.height>0),'Both Lattice reading areas must fit');
      assert(surfaces.every(surface=>mode==='forced'?surface.blur==='none':Number(surface.blur.match(/blur\(([\d.]+)px\)/)?.[1])>=8),'Weather and recipe need softened glass behind their text, with a plain forced-color fallback');
      assert.equal(await page.locator('.today-forecast-day').count(),3,'Keep all three forecast days');
      const forecastFits=await page.locator('.today-forecast-day').evaluateAll(days=>days.every(day=>{
        const bounds=day.getBoundingClientRect();return [...day.querySelectorAll('time,strong,small')].every(part=>{
          const rect=part.getBoundingClientRect();return rect.left>=bounds.left-1&&rect.right<=bounds.right+1;
        });
      }));
      assert(forecastFits,'Forecast labels must fit within their own columns');
    }
    if(process.argv.includes('--canopy-clock-layout')){
      const geometry=await page.locator('.today-hero-clock').evaluate(clock=>{
        const time=clock.querySelector('time');const date=clock.querySelector('.today-hero-date');
        const textBounds=node=>{const range=document.createRange();range.selectNodeContents(node);return range.getBoundingClientRect();};
        return {time:time.textContent,timeBottom:textBounds(time).bottom,dateTop:textBounds(date).top};
      });
      results.at(-1).clockGeometry=geometry;
      await page.locator('.canopy-hero').screenshot({path:resolve(output,`canopy-clock-${width}.png`)});
      assert(geometry.timeBottom<=geometry.dateTop,'Living Canopy clock text must not overlap its date');
    }
    if(process.argv.includes('--wildheart-layout')){
      const geometry=await page.evaluate(()=>{
        const atmosphere=document.querySelector('.wildheart-atmosphere');
        const panels=[...document.querySelectorAll('.wildheart-glass,.wildheart-house')];
        return {bottom:atmosphere?.getBoundingClientRect().bottom,clip:atmosphere?getComputedStyle(atmosphere).overflow:null,
          firstPanelTop:Math.min(...panels.map(node=>node.getBoundingClientRect().top)),blur:panels.map(node=>getComputedStyle(node).backdropFilter)};
      });
      results.at(-1).geometry=geometry;
      assert(geometry.bottom<=geometry.firstPanelTop&&geometry.clip==='clip'&&geometry.blur.every(value=>value.includes('blur(')),'Mist must be clipped above the retained blurred panels');
    }
    assert(state.insideViewport&&!state.clipped,`${theme}/${condition}: clipped weather`);
    if(condition==='unavailable')assert(state.unavailable,'missing choose-location state');
    else{
      assert(state.svgSize>=40,`${theme}: illegibly small artwork`);
      if(mode==='forced')assert.equal(state.color,state.systemTextColor,'high-contrast artwork should use system text color');
      if(daylight==='night'&&['clear','partly-cloudy'].includes(condition)){
        assert(state.parts.includes('moon')&&!state.parts.includes('sun'),'Night must show moon, not sun');
        assert(state.label.endsWith('at night'),'Accessible weather label should identify night');
        if(mode==='forced')assert.equal(state.moonColor,state.systemTextColor,'Moon should honor high contrast');
      }
      assert.equal(state.symbolAnimation,'none','whole symbol should stay anchored');
      if(mode==='ambient'&&condition!=='unknown'){
        assert(state.animations.some(a=>a.state==='running'),`${theme}/${condition}: no active weather animation`);
        await page.waitForFunction(before=>document.querySelector('.today-weather-artwork').getAnimations({subtree:true})
          .some((animation,index)=>typeof animation.currentTime==='number'&&animation.currentTime>before[index]?.time),state.animations,{timeout:3000});
        const times=await page.locator('.today-weather-condition .today-weather-artwork').evaluate(svg=>svg.getAnimations({subtree:true}).map(a=>a.currentTime));
        assert(times.some((time,index)=>time>state.animations[index]?.time),`${theme}/${condition}: animation clock not advancing`);
      }else assert.equal(state.animations.length,0,`${mode}/${condition}: weather animation should be stopped`);
    }
    await page.locator('.today-weather-scene').screenshot({path:resolve(output,`${theme}-${condition}-${width}${process.argv.includes('--wildheart-layout')?`x${height}`:''}-${mode}-${daylight}.png`)});
    if(['open-house','colorful','deep-space'].includes(theme)&&condition==='partly-cloudy'&&mode==='ambient')await page.screenshot({path:resolve(output,`${theme}-${width}-page.png`)});
  }
  if(process.argv.includes('--lattice-reading')){
    for(const width of [560,640,641,720,1440])await inspect('signal-lattice','partly-cloudy',width);
    await inspect('signal-lattice','partly-cloudy',720,'forced');
  }
  else if(process.argv.includes('--dock-contrast')){
    for(const width of [720,1440])for(const theme of [...themes,'gallery-two'])for(const scheme of ['day','night']){
      await page.setViewportSize({width,height:Math.round(width*16/9)});
      await page.goto(origin+'/__weather-artwork?'+new URLSearchParams({theme,scheme,condition:'partly-cloudy',motion:'still'}),{waitUntil:'networkidle'});
      await page.evaluate(()=>document.fonts.ready);
      const controls=await inspectDockContrast(page);
      results.push({theme,scheme,width,controls});
      await page.locator('.portrait-dock-shell').screenshot({path:resolve(output,`dock-${theme}-${scheme}-${width}.png`)});
    }
    const failures=results.flatMap(result=>result.controls.filter(control=>control.minimumContrast<4.5).map(control=>({...result,controls:undefined,...control})));
    assert.deepEqual(failures,[],'Dock labels must retain readable contrast against the rendered glass');
  }
  else if(process.argv.includes('--canopy-clock-layout')){
    for(const width of [720,1440])await inspect('living-canopy','partly-cloudy',width,'ambient','night');
  }
  else if(process.argv.includes('--wildheart-layout')){
    for(const [width,height] of [[720,1280],[720,2560],[1440,2560],[1440,3400]])await inspect('nature','partly-cloudy',width,'ambient','night',height);
  }
  else if(process.argv.includes('--night-only')){
    for(const width of [720,1440])for(const theme of ['open-house','colorful','deep-space'])for(const condition of ['clear','partly-cloudy'])await inspect(theme,condition,width,'ambient','night');
    for(const mode of ['still','reduced','forced'])await inspect('colorful','clear',720,mode,'night');
  }
  else if(process.argv.includes('--contrast-only'))await inspect('colorful','partly-cloudy',720,'forced');
  else{
    for(const width of [720,1440])for(const theme of themes)await inspect(theme,'partly-cloudy',width);
    for(const condition of conditions.filter(c=>c!=='partly-cloudy'))await inspect('colorful',condition,1440);
    for(const mode of ['still','reduced','forced'])await inspect('colorful','partly-cloudy',720,mode);
    await inspect('colorful','unavailable');
  }
  assert.deepEqual(errors,[],'Renderer errors');assert.deepEqual(blockedRequests,[],'Unexpected external traffic');
  verdict='PASS';
}finally{
  await writeFile(resolve(output,'results.json'),JSON.stringify({verdict,results,errors,blockedRequests},null,2));
  console.log(JSON.stringify({verdict,cases:results.length,errors,blockedRequests}));
  await browser?.close();await server.close();
}
