import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "artifacts/theme-picker-layout");
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shell/styles.css';import '/src/renderer/shell/design/typography.css';
import {ThemePicker} from '/src/renderer/shell/settings/ThemePicker.tsx';
import {ThemeRouteSurface} from '/src/renderer/shell/design/ThemeRouteSurface.tsx';
import {themeDefinitions} from '/src/renderer/shell/design/themeDefinitions.ts';
import {themeCatalog} from '/src/shared/themeContracts.ts';
import {applyTheme} from '/src/renderer/shell/design/applyTheme.ts';
const theme=new URLSearchParams(location.search).get('theme');
applyTheme(document.documentElement,themeDefinitions.find(entry=>entry.id===theme).palettes.day);
window.catalog=themeCatalog.map(({id,label})=>({id,label}));window.requests=[];
function Probe(){const [candidate,setCandidate]=React.useState({status:'ready',theme,generation:1});return React.createElement('main',{className:'shell','data-interface-version':'2',style:{padding:24,overflow:'auto'}},
React.createElement(ThemeRouteSurface,{theme,route:'settings',label:'Settings'},
React.createElement('div',{className:'settings-grid'},
React.createElement('section',{className:'settings-group'},React.createElement('div',null,React.createElement('h2',null,'Theme'),React.createElement('p',null,'Preview before applying.')),
React.createElement('div',{className:'settings-control'},React.createElement(ThemePicker,{persisted:{visualTheme:theme,colorScheme:'day',motionLevel:'ambient'},candidateState:candidate,onRequestCandidate:id=>{window.requests.push(id);setCandidate({status:'ready',theme:id,generation:1});},onApply:()=>{},onCancel:()=>{},onRetry:()=>{}}))),
React.createElement('section',{className:'settings-group'},React.createElement('h2',null,'Calendar')))));}
createRoot(document.getElementById('root')).render(React.createElement(Probe));
</script></body></html>`;
const server = await createServer({ root, configFile: false, plugins: [react()], server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, appType: "custom" });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith("/__theme-picker")) return next();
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
  await page.route("**/*", route => { const url=new URL(route.request().url()); return url.origin===origin || url.protocol==='data:' ? route.continue():route.abort(); });
  for (const theme of ["open-house", "colorful", "deep-space"]) for (const width of [1440,720,390]) {
    await page.setViewportSize({width,height:1800}); await page.goto(origin+'/__theme-picker?theme='+theme);
    const picker=page.getByRole('region',{name:'Theme selection'}); await picker.waitFor();
    const bounds=await picker.boundingBox();
    if(width===1440) assert(bounds.height<850, 'Desktop theme picker remains too tall: '+bounds.height);
    const catalog=await page.evaluate(()=>window.catalog);
    assert.equal(catalog.length,11);
    for(const entry of catalog){
      const button=picker.getByRole('button',{name:entry.label,exact:true});
      const box=await button.boundingBox(); assert(box.width>=72&&box.height>=72,'Undersized '+entry.label);
      assert(await button.evaluate(e=>e.scrollWidth<=e.clientWidth),'Clipped theme label '+entry.label);
      await button.click(); assert.equal(await button.getAttribute('aria-pressed'),'true');
    }
    await picker.getByRole('button',{name:catalog[0].label,exact:true}).click();
    assert.equal(await picker.getByRole('button',{name:catalog[0].label,exact:true}).getAttribute('aria-pressed'),'true');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Horizontal overflow');
    await page.screenshot({path:resolve(output,theme+'-'+width+'.png'),fullPage:true});
    console.log(JSON.stringify({theme,width,pickerHeight:bounds.height,allElevenSelectable:true}));
  }
  assert.deepEqual(errors,[]);
} finally { await browser?.close(); await server.close(); }
