import assert from "node:assert/strict";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { chromium } from "playwright-core";

// Real canvas pixels and shipped components/CSS. No profile or provider access.
const root = resolve(import.meta.dirname, "..");
const html = `<!doctype html><html><head><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import '/src/renderer/shell/styles.css';import '/src/renderer/shell/design/portrait.css';
import {ThemeSurfaceLayer} from '/src/renderer/shell/design/ThemeSurfaceLayer.tsx';
import {ThemeStage} from '/src/renderer/shell/design/ThemeStage.tsx';
import {ThemeRouteSurface} from '/src/renderer/shell/design/ThemeRouteSurface.tsx';
const source=document.createElement('canvas');source.width=256;source.height=256;
const ctx=source.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,256,256);ctx.fillStyle='black';ctx.fillRect(128,0,128,256);
const bitmap=await createImageBitmap(source);const image=new Image();image.src=source.toDataURL();await image.decode();
const root=createRoot(document.getElementById('root'));
const pixel=canvas=>canvas.getContext('2d').getImageData(120,128,1,1).data[0];
window.checkSurface=kind=>{
 const surface={id:'base',role:'basePlate',sha256:'a'.repeat(64),width:256,height:256,kind,...(kind==='image'?{image}:{bitmap})};
 flushSync(()=>root.render(React.createElement(ThemeSurfaceLayer,{surfaces:[surface],blurPx:18})));
 const blurred=pixel(document.querySelector('canvas.theme-retained-surface'));
 const cornerAlpha=document.querySelector('canvas.theme-retained-surface').getContext('2d').getImageData(0,0,1,1).data[3];
 flushSync(()=>root.render(React.createElement(ThemeSurfaceLayer,{surfaces:[surface]})));
 const restored=kind==='image'?document.querySelector('img')===image:pixel(document.querySelector('canvas.theme-retained-surface'))===255;
 return {blurred,cornerAlpha,restored,sourceUnchanged:pixel(source)===255};
};
window.checkStage=(theme,softenBackdrop)=>{
 const ids=['base','header','frame'];
 const surfaces=ids.map((id,index)=>({id,role:['basePlate','header','frame'][index],sha256:'a'.repeat(64),width:256,height:256,kind:'bitmap',bitmap}));
 const composition={layers:{basePlate:'base',header:'header',frame:'frame',midground:[],foreground:[]},frame:{capInsets:{top:0,right:0,bottom:0,left:0}},bindings:[]};
 flushSync(()=>root.render(React.createElement('main',{'data-interface-version':'2','data-route-family':'settings',className:'portrait-shell'},React.createElement(ThemeStage,{visualTheme:theme,softenBackdrop,surfaces,composition,sceneMotionOwner:'content'},React.createElement(ThemeRouteSurface,{theme,route:'settings',label:'Settings'},React.createElement('button',null,'Connect service'))))));
 const route=document.querySelector('[data-route-surface]');const canvas=document.querySelector('[data-theme-layer="base-plate"] canvas');
 const button=document.querySelector('button');const r=button.getBoundingClientRect();
 return {backdrop:getComputedStyle(route).backdropFilter,pixel:pixel(canvas),buttonOnTop:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===button,interfaceFilter:getComputedStyle(document.querySelector('[data-theme-layer="interface"]')).filter};
};window.ready=true;
</script></body></html>`;
const server = await createServer({root, configFile:false, plugins:[react()],server:{host:"127.0.0.1",port:0,watch:null,hmr:false},appType:"custom"});
server.middlewares.use(async(request,response,next)=>{
  if(!request.url?.startsWith('/__frost'))return next();
  response.setHeader('Content-Type','text/html');response.end(await server.transformIndexHtml(request.url,html));
});
let browser;
try {
  await server.listen();const origin=new URL(server.resolvedUrls.local[0]).origin;
  browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:720,height:1280}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.goto(origin+'/__frost');await page.waitForFunction(()=>window.ready);
  for(const kind of ['bitmap','image']) {
    const result=await page.evaluate(kind=>window.checkSurface(kind),kind);
    assert.ok(result.blurred>100&&result.blurred<240,`${kind}: expected softened edge, got ${JSON.stringify(result)}`);
    assert.equal(result.cornerAlpha,255,`${kind}: opaque wallpaper must not gain transparent fringes`);
    assert.ok(result.restored&&result.sourceUnchanged);console.log(kind,result);
  }
  for(const theme of ['open-house','colorful','techno','deep-space','deep-sea','fantasy','nature','signal-lattice','bathysphere','moonlit-archive','living-canopy']) {
    const softened=await page.evaluate(theme=>window.checkStage(theme,true),theme);
    assert.equal(softened.backdrop,'none',theme);assert.ok(softened.pixel<250,theme);assert.ok(softened.buttonOnTop,theme);assert.equal(softened.interfaceFilter,'none');
    const ordinary=await page.evaluate(theme=>window.checkStage(theme,false),theme);
    assert.notEqual(ordinary.backdrop,'none',theme);assert.equal(ordinary.pixel,255,theme);
    console.log(theme,'softened and restored PASS');
  }
  assert.deepEqual(errors,[]);
} finally { await browser?.close();await server.close(); }
