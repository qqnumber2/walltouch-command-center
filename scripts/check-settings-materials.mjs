import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";

// Real settings components with synthetic state; never loads a user profile or calls providers.
const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "artifacts/settings-materials");
const spotifyAccessOnly = process.argv.includes("--spotify-access-only");
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head>
<body><div id="root"></div><script type="module">
import React from 'react';
import {createRoot} from 'react-dom/client';
import '/src/renderer/shell/styles.css';
import '/src/renderer/shell/design/typography.css';
import {ThemeRouteSurface} from '/src/renderer/shell/design/ThemeRouteSurface.tsx';
import {GoogleConnectionTile} from '/src/renderer/shell/settings/GoogleConnectionTile.tsx';
import {SpotifySettings} from '/src/renderer/shell/settings/SpotifySettings.tsx';
import {SpotifyMediaView} from '/src/renderer/shell/destinations/SpotifyMediaView.tsx';
import {ProvisioningView} from '/src/renderer/shell/setup/ProvisioningView.tsx';
import {createProvisioningState} from '/src/shared/provisioning.ts';
import {themeDefinitions} from '/src/renderer/shell/design/themeDefinitions.ts';
import {routeSurfaceForTheme} from '/src/renderer/shell/design/routeSurfaceDefinitions.ts';
import {applyTheme} from '/src/renderer/shell/design/applyTheme.ts';
const theme = new URLSearchParams(location.search).get('theme') || 'colorful';
const definition = themeDefinitions.find(entry => entry.id === theme);
applyTheme(document.documentElement, definition.palettes[theme === 'colorful' ? 'day' : 'night']);
window.expectedDisplayFamily = routeSurfaceForTheme(theme).displayFamily;
const state = {...createProvisioningState('0.4.12','2026-09-08T12:00:00.000Z'),resumeStepId:null,ready:true};
for(const step of Object.values(state.steps)) step.status='passed';
state.steps.machine.recommendations=['never-sleep-on-ac','windows-hello'];
const noop = async () => {};
const api = {runProvisioningStep:async()=>state,repairProvisioning:async()=>state,retryProvisioningStep:async()=>state,searchWeatherLocations:async()=>[],openProvisioningSettings:noop,exportProvisioningReport:async()=>({status:'canceled'})};
window.connectClicks = 0;
window.setupPages = [];
window.refreshCalls = [];
const actions = {configureClientId:noop,importCredentials:noop,openSetupPage:async page=>{window.setupPages.push(page)},connect:async()=>{window.connectClicks++},cancel:noop,refresh:async provider=>{window.refreshCalls.push(provider)},disconnect:noop,setCalendarSelection:noop,setTaskListSelection:noop};
const connection = {account:{state:'disconnected',accountLabel:null,updatedAt:null},calendar:{state:'disconnected',updatedAt:null},tasks:{state:'disconnected',updatedAt:null},selectedCalendarIds:[],selectedTaskListIds:[]};
const mode = new URLSearchParams(location.search).get('mode');
if(mode==='guide') connection.account.state='unconfigured';
if(mode==='connected'||mode==='api-disabled') {
  connection.account={state:'connected',accountLabel:'Sample account',updatedAt:'2026-09-08T12:00:00Z'};
  connection.calendar={state:'live',updatedAt:'2026-09-08T12:00:00Z'};
  connection.tasks={state:'live',updatedAt:'2026-09-08T12:00:00Z'};
}
if(mode==='api-disabled') connection.calendar={state:'needs-action',updatedAt:null,reason:'api-not-enabled'};
window.spotifyDashboardClicks=0;
window.spotifySavedIds=[];
const spotify={connection:{state:mode==='spotify-repair'?'error':'unconfigured',clientIdConfigured:mode==='spotify-repair',account:null,authorizationExpiresAt:null,message:null,updatedAt:null},media:{currentItem:null,playbackState:'stopped',progressSeconds:0,volumePercent:0,queuePreview:[],selectedDevice:null,savedContent:[],devices:[],shuffle:false,repeat:'off',restrictions:[],confirmedAt:'2026-09-08T12:00:00Z',stale:false},devices:[],playlists:[],search:null,commands:[]};
if(mode==='spotify-access'||mode==='spotify-media-access') {
  spotify.connection={state:'access-denied',clientIdConfigured:true,account:{id:'sample',displayName:'Sample listener'},authorizationExpiresAt:null,message:'Spotify denied API access. Check app Users Management and permissions, then retry.',updatedAt:'2026-09-08T12:00:00Z'};
  spotify.media.stale=true;
}
window.spotifySettingsClicks=0;
const spotifyActions={openDashboard:async()=>{window.spotifyDashboardClicks++},configureClientId:async id=>{window.spotifySavedIds.push(id)},connect:async()=>{window.connectClicks++},cancel:noop,refresh:async()=>{window.refreshCalls.push('spotify')},disconnect:noop};
createRoot(document.getElementById('root')).render(React.createElement('main',{className:'shell','data-interface-version':'2','data-visual-theme':theme,style:{padding:'24px',overflowY:'auto',background:"url('/src/renderer/assets/themes/"+theme+"/base.webp') center/cover fixed"}},
React.createElement(ThemeRouteSurface,{theme,route:'settings',label:'Settings'},React.createElement('div',{className:'settings-scroll-stack'},
mode==='spotify-media-access' ? React.createElement(SpotifyMediaView,{runtime:spotify,onOpenSettings:()=>{window.spotifySettingsClicks++},onCommand:noop,onSearch:noop,onLoadPlaylists:noop,onSetSurface:noop}) : mode?.startsWith('spotify-') ? React.createElement(SpotifySettings,{snapshot:spotify,actions:spotifyActions}) : React.createElement(React.Fragment,null,
React.createElement(GoogleConnectionTile,{snapshot:connection,actions}),
React.createElement(ProvisioningView,{initialState:state,api,mode:'repair',onLaunch:noop}))))));
</script></body></html>`;
const server = await createServer({root,configFile:false,plugins:[react()],optimizeDeps:{include:["react","react-dom/client"]},server:{host:"127.0.0.1",port:0,watch:null,hmr:false},appType:"custom"});
server.middlewares.use(async (request,response,next)=>{
  if(!request.url?.startsWith("/__settings-materials")) return next();
  response.setHeader("Content-Type","text/html");
  response.end(await server.transformIndexHtml(request.url,html));
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({channel:"msedge",headless:true});
  const page = await browser.newPage({viewport:{width:720,height:1280}});
  const errors = [];
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  await page.route('**/*',route=> {
    const url=new URL(route.request().url());
    if(url.origin===origin||url.protocol==='data:') return route.continue();
    errors.push('Unexpected external request: '+url.origin);
    return route.abort('blockedbyclient');
  });
  page.on("pageerror",error=>errors.push(error.message));
  await mkdir(output,{recursive:true});
  const themes = ["open-house","colorful","techno","deep-space","deep-sea","fantasy","nature","signal-lattice","bathysphere","moonlit-archive","living-canopy"];
  const results = [];
  const setupStates = [];
  if (!spotifyAccessOnly) {
  for(const theme of themes) {
    await page.goto(server.resolvedUrls.local[0]+"__settings-materials?theme="+theme);
    await page.locator(".google-connection-tile").waitFor();
    await page.evaluate(()=>document.fonts.ready);
    const result = await page.evaluate(()=>{
      const alpha = (element) => {
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=1;
        const context=canvas.getContext('2d');
        context.fillStyle=getComputedStyle(element).backgroundColor;
        context.fillRect(0,0,1,1);
        return context.getImageData(0,0,1,1).data[3]/255;
      };
      return {
        cardAlpha:alpha(document.querySelector('.google-connection-tile')),
        setupAlpha:alpha(document.querySelector('.provisioning-shell')),
        sectionAlpha:alpha(document.querySelector('.provisioning-section')),
        rowAlpha:alpha(document.querySelector('.provisioning-row')),
        font:getComputedStyle(document.querySelector('.google-connection-heading h2')).fontFamily,
        expectedFont:window.expectedDisplayFamily,
        horizontalOverflow:document.documentElement.scrollWidth>innerWidth,
        legacyHello:document.body.textContent.includes('Set up Windows Hello')
      };
    });
    await page.screenshot({path:resolve(output,theme+".png")});
    assert(result.cardAlpha < .5, theme+": Google card must be translucent");
    assert.equal(result.setupAlpha,0,theme+": nested setup must not hide the theme");
    assert(result.sectionAlpha < .5,theme+": setup sections must be translucent");
    assert(result.rowAlpha < .5,theme+": nested setup rows must not cover translucent panels");
    assert(result.font.includes(result.expectedFont.replaceAll('"','')),theme+": heading must use authored theme font");
    assert.equal(result.horizontalOverflow,false,theme+": no horizontal overflow");
    assert.equal(result.legacyHello,false,theme+": removed Hello setup remains absent");
    await page.getByRole('button',{name:'Connect Google — opens browser',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.connectClicks),1,theme+": connection control remains functional");
    results.push({theme,...result});
  }
  for (const theme of ['colorful','deep-space']) {
    for (const mode of ['guide','api-disabled','connected']) {
      await page.goto(server.resolvedUrls.local[0]+`__settings-materials?theme=${theme}&mode=${mode}`);
      await page.getByRole('heading',{name:'Google',exact:true}).waitFor();
      await page.evaluate(()=>document.fonts.ready);
      assert.equal(await page.evaluate(()=>window.connectClicks),0,'Mounting setup must not start OAuth');
      assert.deepEqual(await page.evaluate(()=>window.setupPages),[],'Mounting setup must not open Google Cloud');
      if(mode==='guide') {
        await page.getByRole('button',{name:'Guide me through setup'}).click();
        await page.getByRole('button',{name:'Open Google Cloud — opens browser',exact:true}).click();
        assert.deepEqual(await page.evaluate(()=>window.setupPages),['project']);
        await page.getByRole('button',{name:'Next: allow your account'}).click();
        await page.getByRole('button',{name:'Next: download credentials'}).click();
        assert(await page.getByRole('region',{name:'Google setup guide'}).textContent().then(text=>text.includes('Desktop app')));
        await page.getByRole('button',{name:'Back',exact:true}).click();
        assert(await page.getByRole('region',{name:'Google setup guide'}).textContent().then(text=>text.includes('Step 2 of 3')));
      } else if(mode==='api-disabled') {
        await page.getByRole('button',{name:'Fix Calendar setup'}).click();
        await page.getByRole('button',{name:'Open Calendar API setup — opens browser'}).click();
        assert.deepEqual(await page.evaluate(()=>window.setupPages),['calendar-api']);
        await page.getByRole('button',{name:'Check Calendar again'}).click();
        assert.deepEqual(await page.evaluate(()=>window.refreshCalls),['calendar']);
      } else {
        assert.equal(await page.getByRole('button',{name:'Import / repair Google credentials'}).count(),0);
        await page.getByRole('button',{name:'Advanced Google setup'}).click();
        assert.equal(await page.getByRole('button',{name:'Import / repair Google credentials'}).count(),1);
        await page.getByRole('button',{name:'Advanced Google setup'}).click();
      }
      assert.equal(await page.evaluate(()=>window.connectClicks),0,'Guidance and provider checks must not start OAuth');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Setup must not overflow horizontally');
      const panel = page.locator('.google-setup-guide, .google-setup-help');
      if(await panel.count()) {
        assert(await panel.locator('button').evaluateAll(buttons=>buttons.every(button=>button.getBoundingClientRect().height>=72)),'Guide touch targets must remain 72px');
        await panel.scrollIntoViewIfNeeded();
      }
      await page.screenshot({path:resolve(output,`${theme}-${mode}.png`)});
      setupStates.push({theme,mode});
    }
  }
  assert.deepEqual(errors,[]);
  for (const theme of ['colorful','deep-space']) {
    for (const mode of ['spotify-guide','spotify-repair']) {
      await page.goto(server.resolvedUrls.local[0]+`__settings-materials?theme=${theme}&mode=${mode}`);
      await page.getByRole('button',{name:mode==='spotify-guide'?'Guide me through Spotify setup':'Repair Spotify setup',exact:true}).click();
      await page.evaluate(()=>document.fonts.ready);
      assert.equal(await page.evaluate(()=>window.spotifyDashboardClicks),0);
      await page.getByRole('button',{name:'Open Spotify developer dashboard — opens browser',exact:true}).click();
      assert.equal(await page.evaluate(()=>window.spotifyDashboardClicks),1);
      await page.getByRole('textbox',{name:'Spotify client ID',exact:true}).fill('0123456789abcdef0123456789abcdef');
      await page.getByRole('button',{name:'Save client ID',exact:true}).click();
      assert.deepEqual(await page.evaluate(()=>window.spotifySavedIds),['0123456789abcdef0123456789abcdef']);
      assert.equal(await page.evaluate(()=>window.connectClicks),0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      assert(await page.locator('.spotify-settings button').evaluateAll(buttons=>buttons.every(button=>button.getBoundingClientRect().height>=72)));
      await page.locator('.spotify-setup-guide').scrollIntoViewIfNeeded();
      await page.screenshot({path:resolve(output,`${theme}-${mode}.png`)});
      setupStates.push({theme,mode});
    }
  }
  assert.deepEqual(errors,[]);
  }
  for (const width of [720,1440]) {
    await page.setViewportSize({width,height:1280});
    for (const theme of themes) {
      for (const mode of ['spotify-access','spotify-media-access']) {
        await page.goto(origin+`/__settings-materials?theme=${theme}&mode=${mode}`);
        const recovery=page.getByRole('button',{name:mode==='spotify-access'?'Retry Spotify access':'Review Spotify connection',exact:true});
        await recovery.waitFor();
        await page.evaluate(()=>document.fonts.ready);
        const panel=page.locator(mode==='spotify-access'?'.spotify-settings':'.spotify-connection-notice');
        const metrics=await panel.evaluate(element=>({
          horizontalOverflow:document.documentElement.scrollWidth>innerWidth||element.scrollWidth>element.clientWidth,
          controls:[...element.querySelectorAll('button')].map(button=>({label:button.textContent.trim(),height:button.getBoundingClientRect().height,width:button.getBoundingClientRect().width,clipped:button.scrollWidth>button.clientWidth+1}))
        }));
        assert.equal(metrics.horizontalOverflow,false,`${theme}/${width}/${mode}: overflow`);
        assert(metrics.controls.every(control=>control.height>=72&&control.width>=72&&!control.clipped),`${theme}/${width}/${mode}: clipped or undersized controls`);
        assert.equal(await page.evaluate(()=>window.connectClicks+window.spotifyDashboardClicks+window.spotifySettingsClicks),0);
        await recovery.click();
        if(mode==='spotify-access') assert.deepEqual(await page.evaluate(()=>window.refreshCalls),['spotify']);
        else assert.equal(await page.evaluate(()=>window.spotifySettingsClicks),1);
        assert.equal(await page.evaluate(()=>window.connectClicks+window.spotifyDashboardClicks),0);
        if(width===720&&['colorful','deep-space'].includes(theme)) await page.screenshot({path:resolve(output,`${theme}-${mode}.png`)});
        setupStates.push({theme,width,mode,metrics});
      }
    }
  }
  assert.deepEqual(errors,[]);
  if (!spotifyAccessOnly) await writeFile(resolve(output,"results.json"),JSON.stringify(results,null,2));
  await writeFile(resolve(output,"spotify-access-results.json"),JSON.stringify({setupStates:setupStates.filter(({mode})=>mode==='spotify-access'||mode==='spotify-media-access'),errors},null,2));
  console.log(JSON.stringify({themes:themes.length,setupStates:setupStates.length,rendererErrors:errors.length,verdict:"PASS"}));
} finally {
  await browser?.close();
  await server.close();
}
