import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const root = resolve(import.meta.dirname, '..');
const themeArg = process.argv.find(arg => arg.startsWith('--themes='))?.slice(9);
const themes = themeArg ? themeArg.split(',') : ['open-house','gallery-two','colorful','techno','deep-space','deep-sea','fantasy','nature','signal-lattice','bathysphere','moonlit-archive','living-canopy'];
const phase = process.argv.includes('--before') ? 'before' : 'after';
const output = resolve(root, 'artifacts/home-compositing-0115', phase);
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';import '/src/renderer/shell/styles.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {createRuntimeThemeAssetLoader} from '/src/renderer/shell/design/runtimeThemeAssets.ts';
import {parseRuntimeThemeComposition,packageForTheme} from '/src/renderer/shell/design/runtimeThemeComposition.ts';
import manifest from '/src/renderer/assets/themes/manifest.json';import composition from '/src/renderer/assets/themes/composition.json';
const theme=new URLSearchParams(location.search).get('theme'),snapshot=structuredClone(todayProofSnapshot);
snapshot.settings.visualTheme=theme;snapshot.settings.motionLevel='still';snapshot.media.currentItem=null;snapshot.today.photo=null;snapshot.today.recipe=null;
const handle=await createRuntimeThemeAssetLoader().load(theme),themeComposition=packageForTheme(parseRuntimeThemeComposition(composition,manifest.assets),theme);
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'today',themeSurfaces:handle.surfaces,themeComposition,news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,onNavigate:async()=>{}}));
</script></body></html>`;
const server = await createServer({root,configFile:false,plugins:[react()],optimizeDeps:{include:['react','react-dom/client']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async(req,res,next)=>{if(!req.url?.startsWith('/__home-compositing'))return next();res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml(req.url,html));});
let browser, verdict='FAIL';
const cases=[], errors=[];
try {
  await mkdir(output,{recursive:true});await server.listen();const origin=new URL(server.resolvedUrls.local[0]).origin;
  browser=await chromium.launch({channel:'msedge',headless:true});const context=await browser.newContext({serviceWorkers:'block'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin||route.request().url().startsWith('data:')?route.continue():route.abort());
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  for (const theme of themes) for (const width of [720,1440]) {
    await page.setViewportSize({width,height:width===1440?2512:1280});
    await page.goto(origin+'/__home-compositing?theme='+theme,{waitUntil:'networkidle'});
    await page.getByRole('button',{name:'Edit Home',exact:true}).and(page.locator(':enabled')).waitFor();
    await page.evaluate(()=>document.fonts.ready);
    const metrics=await page.evaluate(()=>{
      const rect=node=>{const r=node.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
      const host=document.querySelector('.home-widgets-host'),composition=host.querySelector('.today-composition'),entry=host.querySelector('.home-edit-entry button');
      const entryBounds=rect(entry), content=[...composition.querySelectorAll('.today-hero-clock,.today-weather-scene')].map(rect);
      const overlaps=r=>r.x<entryBounds.right&&r.right>entryBounds.x&&r.y<entryBounds.bottom&&r.bottom>entryBounds.y;
      const hit=document.elementFromPoint(entryBounds.x+entryBounds.width/2,entryBounds.y+entryBounds.height/2);
      return{host:rect(host),composition:rect(composition),entry:entryBounds,clockWeather:content,overlaps:content.some(overlaps),entryReachable:entry.contains(hit),headerCopies:document.querySelectorAll('.theme-stage-header-surface [data-decoded-theme-surface]').length,horizontalOverflow:document.documentElement.scrollWidth>innerWidth};
    });
    await page.screenshot({path:resolve(output,`${theme}-${width}.png`)});
    const failures=[];
    if(Math.abs(metrics.composition.y-metrics.host.y)>1)failures.push('Artwork starts below a separate toolbar strip');
    if(metrics.composition.height<(width===1440?2512:1280)-1)failures.push('Artwork ends before the bottom of the viewport');
    if(metrics.headerCopies!==0)failures.push('Legacy header is painted behind an authored Home');
    if(metrics.overlaps)failures.push('Edit Home overlaps the clock/weather');
    if(!metrics.entryReachable)failures.push('Edit Home is not hit-test reachable');
    if(metrics.entry.height<72)failures.push('Edit Home touch target is too short');
    if(metrics.horizontalOverflow)failures.push('Viewport has horizontal overflow');
    await page.getByRole('button',{name:'Edit Home',exact:true}).click();
    await page.getByRole('region',{name:'Edit Home widgets',exact:true}).waitFor();
    await page.getByRole('button',{name:'Cancel editing',exact:true}).click();
    await page.getByRole('button',{name:'Edit Home',exact:true}).waitFor();
    assert.equal(await page.locator('[data-home-widget]').count(),0,'Cancel must retain the theme arrangement');
    cases.push({theme,width,...metrics,failures});console.log(JSON.stringify({theme,width,failures}));
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(cases.flatMap(item=>item.failures.map(failure=>`${item.theme}/${item.width}: ${failure}`)),[]);
  verdict='PASS';
} finally {
  await writeFile(resolve(output,'results.json'),JSON.stringify({verdict,cases,errors},null,2));
  await browser?.close();await server.close();
  console.log(JSON.stringify({verdict,cases:cases.length,output}));
}
