import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { chromium } from "playwright-core";

// Real ThemeStage and shipped CSS, synthetic opaque artwork. This isolates
// paint order; App tests separately exercise save/transition/retirement logic.
const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "artifacts/transition-layers");
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shell/styles.css';import '/src/renderer/shell/design/portrait.css';
import {ThemeStage} from '/src/renderer/shell/design/ThemeStage.tsx';
import {themeDefinitions} from '/src/renderer/shell/design/themeDefinitions.ts';
import {applyTheme} from '/src/renderer/shell/design/applyTheme.ts';
const theme=new URLSearchParams(location.search).get('theme');
applyTheme(document.documentElement,themeDefinitions.find(entry=>entry.id===theme).palettes.day);
const transition=React.createElement('div',{className:'appearance-transition','data-appearance-transition':'', 'aria-hidden':true},
React.createElement('div',{className:'appearance-transition-surface appearance-transition-from',style:{background:'#553344'}}),
React.createElement('div',{className:'appearance-transition-surface appearance-transition-to',style:{background:'#225566'}}));
createRoot(document.getElementById('root')).render(React.createElement('main',{className:'portrait-shell', 'data-interface-version':'2','data-route-family':'settings'},
React.createElement(ThemeStage,{visualTheme:theme,appearanceTransition:transition},
React.createElement('section',{style:{padding:32,paddingTop:1800,minHeight:3600}},React.createElement('h1',null,'Settings remain visible'),React.createElement('button',{id:'apply',style:{background:'white',color:'black',width:240,height:80}},'Apply theme')))));
</script></body></html>`;
const server = await createServer({ root, configFile: false, plugins: [react()], server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, appType: "custom" });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith("/__transition")) return next();
  response.setHeader("Content-Type", "text/html");
  response.end(await server.transformIndexHtml(request.url, html));
});
let browser;
try {
  await mkdir(output, { recursive: true }); await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage(); const errors=[];
  page.on("pageerror", error=>errors.push(error.message));
  await page.route("**/*", route => new URL(route.request().url()).origin===origin ? route.continue():route.abort());
  for(const theme of ["open-house","colorful","deep-space"]) for(const width of [1440,720]) {
    await page.setViewportSize({width,height:1280}); await page.goto(origin+'/__transition?theme='+theme);
    await page.locator('#apply').waitFor();
    await page.locator('.theme-stage').evaluate(element=>{element.scrollTop=1600;});
    const result=await page.evaluate(()=>{
      const layer=document.querySelector('[data-appearance-transition]');
      const controls=document.querySelector('[data-theme-layer="interface"]');
      const style=getComputedStyle(layer), button=document.querySelector('#apply'), rect=button.getBoundingClientRect();
      // Pointer-transparent artwork can still obscure pixels. Temporarily make
      // it hit-testable to verify it really paints beneath the controls.
      layer.style.pointerEvents='auto';
      const top=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
      layer.style.removeProperty('pointer-events');
      for(const animation of layer.getAnimations({subtree:true})){animation.pause();animation.currentTime=110;}
      const bounds=layer.getBoundingClientRect();
      return {position:style.position,transitionZ:Number(style.zIndex),interfaceZ:Number(getComputedStyle(controls).zIndex),buttonOnTop:top===button,pointerEvents:style.pointerEvents,backgroundCoversViewport:bounds.top<=0 && bounds.bottom>=innerHeight,scrollTop:layer.parentElement.scrollTop};
    });
    assert(result.scrollTop>=1600); assert.equal(result.backgroundCoversViewport,true,'Crossfade scrolled out of view'); assert(result.transitionZ<result.interfaceZ);
    assert.equal(result.buttonOnTop,true); assert.equal(result.pointerEvents,'none');
    await page.screenshot({path:resolve(output,theme+'-'+width+'.png')});
    console.log(JSON.stringify({theme,width,...result}));
  }
  assert.deepEqual(errors,[]);
} finally { await browser?.close(); await server.close(); }
