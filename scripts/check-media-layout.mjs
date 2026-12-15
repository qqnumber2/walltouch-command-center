import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const root = resolve(import.meta.dirname, '..');
const baseline = process.argv.includes('--baseline');
const gestureCheck = process.argv.includes('--gesture-check');
const output = resolve(root, 'artifacts/media-materials', gestureCheck ? 'gestures' : baseline ? 'before' : 'after');
const themes = gestureCheck ? ['open-house'] : process.argv.includes('--all-themes')
  ? ['open-house','gallery-two','colorful','techno','deep-space','deep-sea','fantasy','nature','signal-lattice','bathysphere','moonlit-archive','living-canopy']
  : ['open-house', 'colorful', 'bathysphere'];
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';import '/src/renderer/shell/styles.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import {SpotifyMediaView} from '/src/renderer/shell/destinations/SpotifyMediaView.tsx';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {createRuntimeThemeAssetLoader} from '/src/renderer/shell/design/runtimeThemeAssets.ts';
import {parseRuntimeThemeComposition,packageForTheme} from '/src/renderer/shell/design/runtimeThemeComposition.ts';
import manifest from '/src/renderer/assets/themes/manifest.json';import composition from '/src/renderer/assets/themes/composition.json';
const params=new URLSearchParams(location.search),snapshot=structuredClone(todayProofSnapshot),connected=params.get('state')==='connected';
snapshot.settings.visualTheme=params.get('theme');snapshot.settings.motionLevel='ambient';snapshot.activeRoute='media';snapshot.media.currentItem=null;
const artwork='/src/renderer/assets/themes/fantasy/halo-a.webp';
const track=(id,title)=>({id,title,subtitle:'The Midnight Ensemble · Live at the Observatory',artworkUrl:artwork,durationSeconds:240,kind:'track',uri:'spotify:track:4uLU6hMCjMI75M1A2tKUQC'});
const device=(id,name,active)=>({id,name,available:true,active,kind:'speaker',restricted:false,supportsVolume:true,volumePercent:42});
const devices=connected?[device('kitchen','Kitchen speakers',true),device('living','Living room stereo',false),device('office','Office display',false)]:[];
const runtime={connection:{state:connected?'connected':'unconfigured',clientIdConfigured:connected,account:connected?{id:'owner',displayName:'Quincy'}:null,authorizationExpiresAt:null,message:null,updatedAt:null},
media:{currentItem:connected?track('track','A Very Long Evening Under the Northern Lights — Live at the Observatory'):null,playbackState:connected?'playing':'stopped',progressSeconds:60,volumePercent:42,queuePreview:connected?[track('q1','After the Rain'),track('q2','The Long Road Home Beneath a Sky Full of Stars'),track('q3','Moonlight on the Water')]:[],selectedDevice:devices[0]??null,savedContent:[],devices,shuffle:false,repeat:'off',restrictions:[],confirmedAt:new Date().toISOString(),stale:false},
devices,playlists:connected?['Kitchen Mix','Slow Evenings and Other Small Adventures','Weekend Favorites'].map((title,i)=>({id:'p'+i,uri:'spotify:playlist:0123456789ABCDEFGHIJKL',title,subtitle:'Dinner',artworkUrl:artwork,itemCount:12+i})):[],search:connected?{query:'evening',updatedAt:new Date().toISOString(),items:[track('result1','Evening Light'),track('result2','A Song for the Long Way Home'),{...track('long-playlist','Every Song from the Weekend and Other Small Adventures'),kind:'playlist',subtitle:'The full description remains available on demand. '.repeat(15)}]}:null,commands:[]};
const handle=await createRuntimeThemeAssetLoader().load(snapshot.settings.visualTheme),themeComposition=packageForTheme(parseRuntimeThemeComposition(composition,manifest.assets),snapshot.settings.visualTheme);
window.mediaProbe={commands:[],navigations:[],searches:[],refreshes:0};
const onNavigate=async id=>{window.mediaProbe.navigations.push(id);};
const moduleContent=React.createElement(SpotifyMediaView,{runtime,onOpenSettings:()=>onNavigate('settings'),onCommand:async command=>{window.mediaProbe.commands.push(command);return runtime;},onSearch:async query=>{window.mediaProbe.searches.push(query);return runtime;},onLoadPlaylists:async()=>{window.mediaProbe.refreshes++;return runtime;},onSetSurface:()=>{},onOpenSpotify:()=>{window.mediaProbe.navigations.push('spotify');}});
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'media',moduleContent,themeSurfaces:handle.surfaces,themeComposition,news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,onNavigate}));
</script></body></html>`;
const server=await createServer({root,configFile:false,plugins:[react()],optimizeDeps:{include:['react','react-dom/client']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async(req,res,next)=>{if(!req.url?.startsWith('/__media-layout'))return next();res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml(req.url,html));});
// Real browser touch routing through CDP; this does not validate physical hardware.
async function checkGestures(page) {
  const session=await page.context().newCDPSession(page),checks=[];
  const touch=(x,y)=>({x,y,id:0,radiusX:4,radiusY:4,force:.7});
  await page.evaluate(()=>{
    window.mediaProbe.gestureEvents=[];
    for(const type of ['pointerdown','pointermove','pointercancel','pointerup','input','change'])document.addEventListener(type,event=>{
      if(event.target.matches?.('.spotify-slider input'))window.mediaProbe.gestureEvents.push({type,label:event.target.getAttribute('aria-label'),value:event.target.value,pointerType:event.pointerType});
    },{capture:true});
  });
  const prepare=async label=>{
    const slider=page.getByRole('slider',{name:label,exact:true});
    await slider.scrollIntoViewIfNeeded();
    await page.evaluate(()=>{window.mediaProbe.commands=[];window.mediaProbe.gestureEvents=[];});
    const box=await slider.boundingBox();assert(box,'Slider must have bounds');
    return {slider,box,value:Number(await slider.inputValue()),startedAt:Date.now(),scrollTop:await page.locator('[data-route-surface="media"]').evaluate(n=>n.scrollTop)};
  };
  const snapshot=()=>page.evaluate(()=>({commands:structuredClone(window.mediaProbe.commands),events:structuredClone(window.mediaProbe.gestureEvents),values:Object.fromEntries([...document.querySelectorAll('.spotify-slider input')].map(n=>[n.getAttribute('aria-label'),Number(n.value)])),scrollTop:document.querySelector('[data-route-surface="media"]').scrollTop}));
  const checkCommit=(result,label,kind)=>{
    assert.equal(result.commands.length,1,label+' completed adjustment must issue exactly one command');assert.equal(result.commands[0].kind,kind);
    const lastInput=result.events.filter(e=>e.type==='input').at(-1);assert(lastInput,label+' adjustment must emit native input');
    assert.equal(kind==='seek'?result.commands[0].positionMs:result.commands[0].volumePercent,Number(lastInput.value)*(kind==='seek'?1000:1),label+' command must match the final native input value');
  };
  try {
    for(const [label,kind] of [['Playback position','seek'],['Volume','volume']]) {
      let probe=await prepare(label);
      const x=probe.box.x+probe.box.width*.65,y=probe.box.y+probe.box.height/2;
      await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[touch(x,y)]});
      for(const dy of [8,24,60,120,180])await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[touch(x,y-dy)]});
      await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await page.waitForFunction(({label,scrollTop})=>window.mediaProbe.gestureEvents.some(e=>e.label===label&&e.type==='pointercancel')&&document.querySelector('[data-route-surface="media"]').scrollTop>scrollTop+20,{label,scrollTop:probe.scrollTop},{timeout:5000});
      const vertical=await snapshot();assert.deepEqual(vertical.commands,[],label+' vertical browser-canceled scroll must not issue a command');
      if(kind==='volume')assert.equal(vertical.values[label],probe.value,'Canceled volume must restore confirmed value');
      else assert(Math.abs(vertical.values[label]-probe.value)<=Math.ceil((Date.now()-probe.startedAt)/1000)+1,'Canceled seek must restore advancing confirmed progress');
      checks.push({label,gesture:'vertical-scroll',startScrollTop:probe.scrollTop,...vertical});

      probe=await prepare(label);
      const dragY=probe.box.y+probe.box.height/2,startX=probe.box.x+probe.box.width*.25,endX=probe.box.x+probe.box.width*.72;
      await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[touch(startX,dragY)]});
      for(const fraction of [.25,.5,.75,1])await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[touch(startX+(endX-startX)*fraction,dragY)]});
      await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await page.waitForFunction(()=>window.mediaProbe.commands.length>0,null,{timeout:5000});
      const horizontal=await snapshot();checkCommit(horizontal,label,kind);assert(!horizontal.events.some(e=>e.type==='pointercancel'),label+' horizontal drag must complete without cancellation');checks.push({label,gesture:'horizontal-drag',...horizontal});

      await prepare(label);await probe.slider.press('ArrowUp');
      await page.waitForFunction(()=>window.mediaProbe.commands.length>0,null,{timeout:5000});
      const keyboard=await snapshot();checkCommit(keyboard,label,kind);checks.push({label,gesture:'keyboard-ArrowUp',...keyboard});
    }
    return checks;
  } catch(error) {
    error.message+='; gesture evidence='+JSON.stringify(await snapshot());throw error;
  } finally { await session.detach(); }
}
let browser,verdict='FAIL';const results=[],failures=[],errors=[],blockedRequests=[];
try {
  await mkdir(output,{recursive:true});await server.listen();const origin=new URL(server.resolvedUrls.local[0]).origin;
  browser=await chromium.launch({channel:'msedge',headless:true});const context=await browser.newContext({serviceWorkers:'block',hasTouch:gestureCheck});
  await context.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin===origin||url.protocol==='data:')return route.continue();blockedRequests.push(url.origin+url.pathname);await route.abort();});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  for(const theme of themes)for(const width of gestureCheck?[720]:[720,1440])for(const state of gestureCheck?['connected']:['unconfigured','connected']) {
    await page.setViewportSize({width,height:width*16/9});await page.goto(origin+'/__media-layout?theme='+theme+'&state='+state,{waitUntil:'networkidle'});
    await page.locator('.spotify-media').waitFor();await page.evaluate(()=>document.fonts.ready);
    const metrics=await page.evaluate(()=>{
      const media=document.querySelector('.spotify-media'),route=media.closest('[data-route-surface]');
      const bounds=n=>{if(!n)return null;const r=n.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
      const style=n=>{if(!n)return null;const s=getComputedStyle(n);return{...bounds(n),backgroundColor:s.backgroundColor,backgroundImage:s.backgroundImage,backdropFilter:s.backdropFilter,minHeight:s.minHeight,overflowX:s.overflowX,overflowY:s.overflowY,color:s.color,fontSize:s.fontSize};};
      const text=[...media.querySelectorAll('h1,h2,p,small,.kicker,.spotify-slider > span,.spotify-device-list button > span,.spotify-queue-list span,.spotify-library-item-title,.spotify-library-item-description,.spotify-library-expand > span,.spotify-media-status')].filter(n=>n.getBoundingClientRect().height>0).map(n=>({tag:n.tagName,className:n.className,text:n.textContent,fontSize:parseFloat(getComputedStyle(n).fontSize),...bounds(n)}));
      const controls=[...media.querySelectorAll('button,input')].map(n=>({label:n.getAttribute('aria-label')||n.textContent,kind:n.type,disabled:n.disabled,...bounds(n),target:bounds(n.type==='text'?n.closest('label')??n:n)}));
      const clipping=[...media.querySelectorAll('button,h1,h2,p,small,li,button > span,.spotify-library-item-title,.spotify-library-item-description')].filter(n=>n.clientWidth>0&&n.scrollWidth>n.clientWidth+1).map(n=>({className:n.className,text:n.textContent,width:n.clientWidth,scrollWidth:n.scrollWidth,ellipsis:getComputedStyle(n).textOverflow==='ellipsis'}));
      return{media:style(media),route:style(route),dock:style(document.querySelector('.portrait-dock-shell')),scrollHeight:route.scrollHeight,clientHeight:route.clientHeight,overflow:document.documentElement.scrollWidth>innerWidth||media.scrollWidth>media.clientWidth+1,clipping,text,controls,panels:[...media.querySelectorAll('.spotify-media-now,.spotify-media-panel,.spotify-library,.spotify-media-empty-card')].map(n=>({className:n.className,...style(n)}))};
    });
    await page.screenshot({path:resolve(output,theme+'-'+width+'-'+state+'.png')});
    await page.locator('[data-route-surface="media"]').evaluate(n=>{n.scrollTop=n.scrollHeight;});
    const bottom=await page.evaluate(()=>{
      const media=document.querySelector('.spotify-media'),last=media.querySelector('.spotify-media-footer button')||media.querySelector('.primary-button'),r=last.getBoundingClientRect(),dock=document.querySelector('.portrait-dock-shell').getBoundingClientRect(),owner=media.closest('[data-route-surface]').getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return{lastControl:{x:r.x,y:r.y,right:r.right,bottom:r.bottom},dockTop:dock.y,lastReachable:r.y>=owner.y-1&&r.bottom<=Math.min(owner.bottom,dock.y)+1&&!!hit&&last.contains(hit)};
    });
    await page.screenshot({path:resolve(output,theme+'-'+width+'-'+state+'-bottom.png')});
    const caseFailures=[];const check=(condition,message)=>{if(!condition)caseFailures.push(message);};
    check(!metrics.overflow,'Horizontal overflow');check(!metrics.clipping.some(n=>!n.ellipsis),'Unintended clipped text');check(bottom.lastReachable,'Last control hidden below dock/scroll boundary');
    check(metrics.controls.every(c=>c.target.width>=72&&c.target.height>=72),'Control target smaller than 72px');
    check(metrics.route.backgroundColor==='rgba(0, 0, 0, 0)'&&metrics.route.backgroundImage==='none','Route wrapper paints a redundant full-screen background');
    if(state==='unconfigured')check(metrics.media.height<600,'Unconfigured container exceeds 600px');
    if(width===1440)check(metrics.text.filter(t=>!t.className.includes('kicker')).every(t=>t.fontSize>=22),'Wall reading text smaller than 22px');
    if(state==='connected') {
      const rows=await page.locator('.spotify-library-item').evaluateAll(items=>items.map(item=>({height:item.getBoundingClientRect().height,width:item.getBoundingClientRect().width})));
      check(rows.length===6&&rows.every(row=>row.height<=132),'Long library descriptions inflate compact rows');
      const expand=page.getByRole('button',{name:'Show details for Every Song from the Weekend and Other Small Adventures',exact:true});
      await expand.click();
      const details=page.getByRole('region',{name:'Details for Every Song from the Weekend and Other Small Adventures',exact:true});
      await details.waitFor();
      assert.equal(await details.locator('p').textContent(),'The full description remains available on demand. '.repeat(15));
      assert.deepEqual(await page.evaluate(()=>window.mediaProbe.commands),[],'Reading details must not issue playback commands');
      await page.getByRole('button',{name:'Hide details for Every Song from the Weekend and Other Small Adventures',exact:true}).click();
      await details.waitFor({state:'hidden'});
    }
    if(state==='unconfigured'){await page.getByRole('button',{name:'Set up Spotify',exact:true}).click();assert.deepEqual(await page.evaluate(()=>window.mediaProbe.navigations),['settings']);}
    let gestures;
    if(gestureCheck) {
      try {gestures=await checkGestures(page);}catch(error){caseFailures.push('Gesture check: '+error.message);}
      await page.screenshot({path:resolve(output,theme+'-'+width+'-'+state+'-gestures.png')});
    }
    results.push({theme,width,state,...metrics,...bottom,gestures});failures.push(...caseFailures.map(message=>({theme,width,state,message})));console.log(JSON.stringify({theme,width,state,height:metrics.media.height,clipping:metrics.clipping,failures:caseFailures,gestures}));
  }
  assert.deepEqual(errors,[]);assert.deepEqual(blockedRequests,[]);if(!baseline)assert.deepEqual(failures,[],'Media layout checks failed');verdict=baseline?'BASELINE':'PASS';
} finally {
  await writeFile(resolve(output,'results.json'),JSON.stringify({verdict,results,failures,errors,blockedRequests},null,2));console.log(JSON.stringify({verdict,cases:results.length,failures:failures.length,errors,blockedRequests,output}));await browser?.close();await server.close();
}
