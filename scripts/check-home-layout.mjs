import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const root = resolve(import.meta.dirname, '..');
const baseline = process.argv.includes('--baseline');
const output = resolve(root, 'artifacts/home-materials', baseline ? 'before' : 'after');
const themes = process.argv.includes('--all-themes')
  ? ['open-house','gallery-two','colorful','techno','deep-space','deep-sea','fantasy','nature','signal-lattice','bathysphere','moonlit-archive','living-canopy']
  : ['open-house','colorful','bathysphere'];
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';import '/src/renderer/shell/styles.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import {HomeControlView} from '/src/renderer/shell/destinations/HomeControlView.tsx';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {smartHomeSnapshotSchema} from '/src/shared/contracts.ts';
import {createRuntimeThemeAssetLoader} from '/src/renderer/shell/design/runtimeThemeAssets.ts';
import {parseRuntimeThemeComposition,packageForTheme} from '/src/renderer/shell/design/runtimeThemeComposition.ts';
import manifest from '/src/renderer/assets/themes/manifest.json';import composition from '/src/renderer/assets/themes/composition.json';
const params=new URLSearchParams(location.search),snapshot=structuredClone(todayProofSnapshot),connected=params.get('state')==='connected';
snapshot.settings.visualTheme=params.get('theme');snapshot.settings.motionLevel='ambient';snapshot.activeRoute='home-control';snapshot.media.currentItem=null;
snapshot.connections.hue={state:connected?'live':'disconnected',updatedAt:connected?'2026-09-02T18:00:00.000Z':null};
snapshot.smartHome=smartHomeSnapshotSchema.parse(connected?{
 bridges:[{id:'bridge-one',name:'Home bridge',reachable:true}],
 rooms:[{id:'room-kitchen',name:'Kitchen',lightIds:['light-pendant','light-counter'],reachable:true,on:true,brightnessPercent:48,groupedLightId:'grouped-kitchen'}],
 zones:[{id:'zone-downstairs',name:'Downstairs',lightIds:['light-pendant','light-counter'],reachable:true,on:true,brightnessPercent:48,groupedLightId:'grouped-downstairs'}],
 lights:[{id:'light-pendant',name:'Pendant',reachable:true,on:false,brightnessPercent:48,colorTemperatureMirek:275,minimumColorTemperatureMirek:153,maximumColorTemperatureMirek:500,color:{x:.31,y:.33}},{id:'light-counter',name:'Counter',reachable:false,on:true,brightnessPercent:52}],
 scenes:[{id:'scene-dinner',name:'Dinner glow',roomId:'room-kitchen',groupId:'room-kitchen',groupKind:'room'},{id:'scene-evening',name:'Evening calm',roomId:null,groupId:'zone-downstairs',groupKind:'zone'},{id:'scene-bright',name:'Bright morning',roomId:'room-kitchen',groupId:'room-kitchen',groupKind:'room'}],recentCommands:[]
}:{bridges:[],rooms:[],zones:[],lights:[],scenes:[],recentCommands:[]});
const handle=await createRuntimeThemeAssetLoader().load(snapshot.settings.visualTheme),themeComposition=packageForTheme(parseRuntimeThemeComposition(composition,manifest.assets),snapshot.settings.visualTheme);
window.homeProbe={commands:[],navigations:[]};
const onNavigate=async id=>{window.homeProbe.navigations.push(id);};
const moduleContent=React.createElement(HomeControlView,{snapshot:snapshot.smartHome,connection:snapshot.connections.hue,onNavigate,onCommand:async command=>{window.homeProbe.commands.push(command);}});
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'home-control',moduleContent,themeSurfaces:handle.surfaces,themeComposition,news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,onNavigate}));
</script></body></html>`;
const server = await createServer({root,configFile:false,plugins:[react()],optimizeDeps:{include:['react','react-dom/client']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async(req,res,next)=>{if(!req.url?.startsWith('/__home-layout'))return next();res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml(req.url,html));});
let browser, verdict='FAIL';
const results=[],failures=[],errors=[],blockedRequests=[];
try {
  await mkdir(output,{recursive:true});await server.listen();const origin=new URL(server.resolvedUrls.local[0]).origin;
  browser=await chromium.launch({channel:'msedge',headless:true});const context=await browser.newContext({serviceWorkers:'block'});
  await context.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin===origin||url.protocol==='data:')return route.continue();blockedRequests.push(url.origin+url.pathname);await route.abort();});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  for(const theme of themes)for(const width of [720,1440])for(const state of ['disconnected','connected']) {
    await page.setViewportSize({width,height:width*16/9});
    await page.goto(origin+'/__home-layout?theme='+theme+'&state='+state,{waitUntil:'networkidle'});
    await page.locator('.home-control-view').waitFor();await page.evaluate(()=>document.fonts.ready);
    const metrics=await page.evaluate(()=>{
      const home=document.querySelector('.home-control-view'),route=home.closest('[data-route-surface]');
      const bounds=n=>{if(!n)return null;const r=n.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
      const alpha=color=>{const slash=color.match(/\/\s*([\d.]+)(%)?\s*\)/);if(slash)return Number(slash[1])/(slash[2]?100:1);if(color.startsWith('rgba('))return Number(color.slice(5,-1).split(',').at(-1));return color==='transparent'?0:1;};
      const style=n=>{if(!n)return null;const s=getComputedStyle(n);return{...bounds(n),backgroundColor:s.backgroundColor,backgroundAlpha:alpha(s.backgroundColor),backgroundImage:s.backgroundImage,backdropFilter:s.backdropFilter,opacity:s.opacity,minHeight:s.minHeight,heightStyle:s.height,overflowX:s.overflowX,overflowY:s.overflowY,color:s.color,fontSize:s.fontSize};};
      const text=[...home.querySelectorAll('strong,small,p,.kicker,.home-range-row > span,.home-control-copy > span,.home-control-summary > span,.home-color-controls > span,h1,h2')].map(n=>({tag:n.tagName,className:n.className,text:n.textContent,fontSize:parseFloat(getComputedStyle(n).fontSize),...bounds(n)}));
      const controls=[...home.querySelectorAll('button,input')].map(n=>({label:n.getAttribute('aria-label')||n.textContent,kind:n.type,disabled:n.disabled,...bounds(n)}));
      const clipping=[...home.querySelectorAll('article,button,strong,small,p,label,.home-color-controls > span')].filter(n=>n.clientWidth>0&&n.scrollWidth>n.clientWidth+1).map(n=>({className:n.className,text:n.textContent,width:n.clientWidth,scrollWidth:n.scrollWidth}));
      return{home:style(home),route:style(route),stage:style(document.querySelector('.theme-stage')),dock:style(document.querySelector('.portrait-dock-shell')),scene:bounds(home.querySelector('.home-scene-list')),scrollHeight:route.scrollHeight,clientHeight:route.clientHeight,overflow:document.documentElement.scrollWidth>innerWidth||home.scrollWidth>home.clientWidth+1,clipping,text,controls,panels:[...home.querySelectorAll('.home-group-tile,.home-light-row,.home-scene-action')].map(n=>({className:n.className,...style(n)})),surfaces:[...document.querySelectorAll('[data-decoded-theme-surface]')].map(n=>n.getAttribute('data-decoded-theme-surface'))};
    });
    await page.screenshot({path:resolve(output,theme+'-'+width+'-'+state+'.png')});
    await page.locator('[data-route-surface="home-control"]').evaluate(n=>{n.scrollTop=n.scrollHeight;});
    const bottom=await page.evaluate(()=>{
      const home=document.querySelector('.home-control-view'),last=home.querySelector('.home-scene-action:last-child')||home.querySelector('.primary-button'),r=last.getBoundingClientRect(),dock=document.querySelector('.portrait-dock-shell').getBoundingClientRect();
      const owner=home.closest('[data-route-surface]').getBoundingClientRect();
      const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return{lastControl:{x:r.x,y:r.y,right:r.right,bottom:r.bottom},dockTop:dock.y,lastReachable:r.y>=owner.y-1&&r.bottom<=Math.min(owner.bottom,dock.y)+1&&!!hit&&last.contains(hit)};
    });
    await page.screenshot({path:resolve(output,theme+'-'+width+'-'+state+'-bottom.png')});
    const caseFailures=[];const check=(condition,message)=>{if(!condition)caseFailures.push(message);};
    check(!metrics.overflow,'Horizontal overflow');check(!metrics.clipping.length,'Clipped control text');check(bottom.lastReachable,'Last control hidden below dock/scroll boundary');
    check(metrics.controls.every(c=>c.width>=72&&c.height>=72),'Control target smaller than 72px');
    check(metrics.route.backgroundImage==='none'&&metrics.route.backgroundAlpha===0,'Route wrapper paints a redundant background');
    if(state==='disconnected')check(metrics.home.height<600,'Disconnected panel must be content-sized under 600px');
    else {
      check(metrics.home.backgroundImage==='none'&&metrics.home.backgroundAlpha===0,'Connected Home container paints a full-height background');
      check(metrics.panels.every(p=>p.backgroundAlpha>0&&p.backgroundAlpha<1),'Reading panels must be translucent');
      if(width===1440){check(metrics.text.filter(t=>t.tag==='STRONG').every(t=>t.fontSize>=26),'Wall control titles smaller than 26px');check(metrics.text.filter(t=>t.tag!=='STRONG'&&t.tag!=='H1'&&t.tag!=='H2'&&!t.className.includes('kicker')).every(t=>t.fontSize>=22),'Wall reading text smaller than 22px');}
    }
    try {
      if(state==='disconnected') {await page.getByRole('button',{name:'Set up Home controls',exact:true}).click();assert.deepEqual(await page.evaluate(()=>window.homeProbe.navigations),['settings']);}
      else {
        assert(await page.getByRole('button',{name:'Turn Counter off',exact:true}).isDisabled());
        await page.getByRole('button',{name:'Turn Kitchen off',exact:true}).click();
        await page.getByRole('slider',{name:'Kitchen brightness',exact:true}).press('ArrowRight');
        await page.getByRole('button',{name:'Turn Pendant on',exact:true}).click();
        await page.getByRole('slider',{name:'Pendant brightness',exact:true}).press('ArrowRight');
        await page.getByRole('slider',{name:'Pendant color temperature',exact:true}).press('ArrowRight');
        await page.getByRole('button',{name:'Set Pendant color to coral',exact:true}).click();
        await page.getByRole('button',{name:'Activate Dinner glow',exact:true}).click();
        await page.getByRole('button',{name:'Turn every room off',exact:true}).click();
        assert.deepEqual(await page.evaluate(()=>window.homeProbe.commands),[{kind:'set-group',groupId:'room-kitchen',on:false},{kind:'set-group',groupId:'room-kitchen',brightnessPercent:49},{kind:'set-light',lightId:'light-pendant',on:true},{kind:'set-light',lightId:'light-pendant',brightnessPercent:49},{kind:'set-light',lightId:'light-pendant',colorTemperatureMirek:276},{kind:'set-light',lightId:'light-pendant',color:{x:.56,y:.38}},{kind:'activate-scene',sceneId:'scene-dinner'},{kind:'all-off'}]);
      }
    } catch(error) {caseFailures.push('Semantic callback failure: '+error.message);}
    const callbacks=await page.evaluate(()=>window.homeProbe);
    results.push({theme,width,state,...metrics,...bottom,callbacks});
    failures.push(...caseFailures.map(message=>({theme,width,state,message})));
    console.log(JSON.stringify({theme,width,state,height:metrics.home.height,failures:caseFailures}));
  }
  assert.deepEqual(errors,[]);assert.deepEqual(blockedRequests,[]);
  if(!baseline)assert.deepEqual(failures,[],'Home layout checks failed');
  verdict=baseline?'BASELINE':'PASS';
} finally {
  await writeFile(resolve(output,'results.json'),JSON.stringify({verdict,results,failures,errors,blockedRequests},null,2));
  console.log(JSON.stringify({verdict,cases:results.length,failures:failures.length,errors,blockedRequests,output}));
  await browser?.close();await server.close();
}
