import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { chromium } from "playwright-core";

// Real settings component and theme materials; synthetic bridge responses only.
const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "artifacts/hue-setup-recovery");
const themes = ["open-house", "colorful", "deep-space", "techno", "deep-sea", "fantasy", "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"];
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head>
<body><div id="root"></div><script type="module">
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import '/src/renderer/shell/styles.css';
import '/src/renderer/shell/design/typography.css';
import {ThemeRouteSurface} from '/src/renderer/shell/design/ThemeRouteSurface.tsx';
import {HueSettings} from '/src/renderer/shell/settings/HueSettings.tsx';
import {themeDefinitions} from '/src/renderer/shell/design/themeDefinitions.ts';
import {applyTheme} from '/src/renderer/shell/design/applyTheme.ts';
const theme = new URLSearchParams(location.search).get('theme');
const definition = themeDefinitions.find(entry => entry.id === theme);
applyTheme(document.documentElement, definition.palettes[theme === 'colorful' ? 'day' : 'night']);
const oldBridge = {id:'old',name:'Kitchen Bridge',address:'192.168.1.20',port:443};
const newBridge = {id:'new',name:'Studio Bridge',address:'192.168.1.21',port:443};
const emptyHome = {bridges:[],rooms:[],zones:[],lights:[],scenes:[],recentCommands:[]};
const makeState = (state, bridge, candidates = [], message = null) => ({connection:{state,bridge,candidates,message,linkButtonDeadline:state==='link-button-required'?'2026-09-02T18:00:30.000Z':null,updatedAt:'2026-09-08T18:00:00.000Z'},smartHome:emptyHome});
window.hueProbe = {discover:[],pair:[]};
function Preview() {
 const [snapshot,setSnapshot] = useState(makeState('error',oldBridge,[oldBridge],'The bridge could not be reached.'));
 const actions = {
  discover: async request => {
   window.hueProbe.discover.push(request ?? null);
   if(window.hueProbe.discover.length === 1) {
    setSnapshot(makeState('error',null,[],'Hue discovery failed.'));
    throw new Error('Synthetic discovery failure');
   }
   setSnapshot(makeState('unconfigured',null,[newBridge]));
  },
  pair: async request => {
   window.hueProbe.pair.push(request);
   setSnapshot(makeState(snapshot.connection.state === 'link-button-required' ? 'connected' : 'link-button-required',newBridge,[newBridge]));
  },
  refresh: async () => {}, disconnect: async () => {}
 };
 return React.createElement('main',{className:'shell','data-interface-version':'2','data-visual-theme':theme,style:{padding:'24px',overflowY:'auto',background:"url('/src/renderer/assets/themes/"+theme+"/base.webp') center/cover fixed"}},
  React.createElement(ThemeRouteSurface,{theme,route:'settings',label:'Settings'},
   React.createElement('div',{className:'settings-scroll-stack'},React.createElement(HueSettings,{snapshot,actions}))));
}
createRoot(document.getElementById('root')).render(React.createElement(Preview));
</script></body></html>`;
const server = await createServer({root, configFile:false, plugins:[react()], optimizeDeps:{include:["react","react-dom/client"]}, server:{host:"127.0.0.1",port:0,watch:null,hmr:false}, appType:"custom"});
server.middlewares.use(async (request,response,next) => {
  if (!request.url?.startsWith("/__hue-setup")) return next();
  response.setHeader("Content-Type","text/html");
  response.end(await server.transformIndexHtml(request.url,html));
});
let browser;
const errors = [];
const results = [];
async function checkLayout(page, state) {
  const layout = await page.locator(".hue-settings").evaluate(panel => ({
    overflow: panel.scrollWidth > panel.clientWidth || document.documentElement.scrollWidth > innerWidth,
    controls: [...panel.querySelectorAll("button,input")].map(control => {
      const box = control.getBoundingClientRect();
      return {label:control.textContent.trim() || "IP address",width:box.width,height:box.height,clipped:control.scrollWidth > control.clientWidth + 1};
    })
  }));
  assert.equal(layout.overflow,false,`${state}: horizontal overflow`);
  for (const control of layout.controls) {
    assert(control.width >= 72 && control.height >= 72,`${state}: small control ${control.label}`);
    assert.equal(control.clipped,false,`${state}: clipped control ${control.label}`);
  }
  return {state,...layout};
}
try {
  await mkdir(output,{recursive:true});
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({channel:"msedge",headless:true});
  const context = await browser.newContext({serviceWorkers:"block"});
  await context.route("**/*",async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === "data:") return route.continue();
    errors.push(`Unexpected external request: ${url.origin}`);
    return route.abort("blockedbyclient");
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console",message => {if(message.type()==="error") errors.push(message.text());});
  for (const width of [720,1440]) {
    await page.setViewportSize({width,height:1280});
    for (const theme of themes) {
      await page.goto(origin+"/__hue-setup?theme="+theme,{waitUntil:"networkidle"});
      await page.getByRole("button",{name:"Find bridges again",exact:true}).waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.deepEqual(await page.evaluate(() => window.hueProbe),{discover:[],pair:[]});
      const states = [await checkLayout(page,"pairing-error")];
      await page.getByRole("button",{name:"Find bridges again",exact:true}).click();
      await page.getByRole("alert").waitFor();
      states.push(await checkLayout(page,"discovery-error"));
      await page.getByLabel("Bridge IP address",{exact:true}).fill("192.168.1.21");
      await page.getByRole("button",{name:"Use this address",exact:true}).click();
      await page.getByRole("button",{name:"Continue with Studio Bridge",exact:true}).click();
      await page.getByRole("button",{name:"Pair",exact:true}).waitFor();
      states.push(await checkLayout(page,"physical-button"));
      assert.equal(await page.getByText(/Pairing window:/).count(),0);
      if(width===720 && themes.indexOf(theme)<3) await page.screenshot({path:resolve(output,theme+"-pairing.png"),fullPage:true});
      await page.getByRole("button",{name:"Find bridges again",exact:true}).click();
      await page.getByRole("button",{name:"Continue with Studio Bridge",exact:true}).click();
      await page.getByRole("button",{name:"Pair",exact:true}).click();
      await page.getByText("Connected",{exact:true}).waitFor();
      states.push(await checkLayout(page,"connected"));
      assert.deepEqual(await page.evaluate(() => window.hueProbe),{discover:[null,{manualAddress:"192.168.1.21"},null],pair:[{bridgeId:"new"},{bridgeId:"new"},{bridgeId:"new"}]});
      results.push({theme,width,states});
    }
  }
  assert.deepEqual(errors,[]);
  await writeFile(resolve(output,"results.json"),JSON.stringify({verdict:"PASS",results,errors},null,2));
  console.log(JSON.stringify({verdict:"PASS",cases:results.length,states:results.reduce((n,result)=>n+result.states.length,0),errors}));
} finally {
  await browser?.close();
  await server.close();
}
