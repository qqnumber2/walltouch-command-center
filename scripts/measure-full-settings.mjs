import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

// Diagnostic fixture: actual App and Settings layout, synthetic read-only API.
// No installed profile, provider requests or production behavior changes.
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/full-settings-motion');
const positionalArguments = process.argv.slice(2).filter(argument => argument !== '--require-bounded-motion');
const theme = positionalArguments[0] ?? 'deep-space';
const previewTop = positionalArguments[1] === undefined ? null : Number(positionalArguments[1]);
assert(['open-house', 'colorful', 'deep-space'].includes(theme));
assert(previewTop === null || (Number.isFinite(previewTop) && previewTop >= 0 && previewTop <= 2000));
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react'; import {createRoot} from 'react-dom/client';
import {App} from '/src/renderer/shell/App.tsx';
import '/src/renderer/shell/styles.css';
import {todayProofSnapshot} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {canonicalHomeLayout} from '/src/shared/homeLayout.ts';
import {createProvisioningState} from '/src/shared/provisioning.ts';
import {createRuntimeThemeAssetLoader,installedRuntimeThemeIds} from '/src/renderer/shell/design/runtimeThemeAssets.ts';
import {parseRuntimeThemeComposition} from '/src/renderer/shell/design/runtimeThemeComposition.ts';
import {performanceLatch} from '/src/renderer/shell/design/performanceLatch.ts';
import manifest from '/src/renderer/assets/themes/manifest.json'; import composition from '/src/renderer/assets/themes/composition.json';
const theme=new URLSearchParams(location.search).get('theme');
const snapshot=structuredClone(todayProofSnapshot);
snapshot.activeRoute='settings'; snapshot.settings={...snapshot.settings,visualTheme:theme,colorScheme:'night',motionLevel:'cinematic',soundFeedback:'off'};
snapshot.today.photo=null; snapshot.today.recipe=null;
snapshot.services={displayWatcher:'ok',audioHost:'ok'};
snapshot.smartHome={bridges:[],rooms:[],zones:[],lights:[],scenes:[],recentCommands:[]};
snapshot.media={currentItem:null,playbackState:'stopped',progressSeconds:0,volumePercent:0,queuePreview:[],selectedDevice:null,savedContent:[]};
const provisioning={...createProvisioningState('0.4.62','2026-09-09T21:00:00Z'),ready:true,resumeStepId:null};
const google={account:{state:'connected',accountLabel:'Sample account',updatedAt:null},calendar:{state:'live',updatedAt:'2026-09-09T21:00:00Z'},tasks:{state:'live',updatedAt:'2026-09-09T21:00:00Z'},selectedCalendarIds:['calendar'],selectedTaskListIds:['tasks']};
const spotify={connection:{state:'unconfigured',clientIdConfigured:false,account:null,authorizationExpiresAt:null,message:null,updatedAt:null},media:{...snapshot.media,devices:[],shuffle:false,repeat:'off',restrictions:[],confirmedAt:'2026-09-09T21:00:00Z',stale:false},devices:[],playlists:[],search:null,commands:[]};
const reads={
 getSnapshot:()=>snapshot,getProvisioning:()=>provisioning,
 getHomeLayout:()=>({status:'ok',state:{layout:canonicalHomeLayout,layoutVersion:0,undoAvailableUntilMs:null,recovery:'none'}}),
 getDisplayMetrics:()=>({displayId:1,scaleFactor:1,workArea:{x:0,y:0,width:1440,height:2512},layoutVersion:1}),
 getNews:()=>({items:[],updatedAt:null,stale:false}),listPhotos:()=>[],listRecipes:()=>[],
 getGoogleConnection:()=>google,
 getCalendarDetail:()=>({generatedAt:'2026-09-09T21:00:00Z',events:[],calendars:[{id:'calendar',source:'google',title:'Sample calendar',selected:true}],total:0}),
 getTasksDetail:()=>({generatedAt:'2026-09-09T21:00:00Z',tasks:[],reminders:[],taskLists:[{id:'tasks',source:'google',title:'Sample list',selected:true}],checklists:[],checklistItems:[],total:0}),
 getHueConnection:()=>({connection:{state:'unconfigured',bridge:null,candidates:[],linkButtonDeadline:null,message:null,updatedAt:null},smartHome:snapshot.smartHome}),
 getSpotifyConnection:()=>spotify,getRobinhoodConnection:()=>({state:'disconnected',accountLabel:null,updatedAt:null}),
 getRecipeImageSettings:()=>({configured:false,source:'none'})
};
window.fixtureReads=[];
window.wallTouch=Object.fromEntries(Object.entries(reads).map(([name,read])=>[name,async()=>{window.fixtureReads.push(name);return structuredClone(read());}]));
for(const name of ['onNavigate','onSnapshot','onBoardSnapshot','onDisplayMetrics','onProviderTransitionPrepare','onInteractionCancellation','onWakeGeneration']) window.wallTouch[name]=()=>()=>{};
window.wallTouch.activity=()=>{};
window.wallTouch.setSpotifySurface=async surface=>{window.fixtureReads.push('setSpotifySurface:'+surface);};
window.readMotionDiagnostic=()=>({paused:performanceLatch.isLatched,reason:performanceLatch.pauseDiagnostic});
createRoot(document.getElementById('root')).render(React.createElement(App,{themeAssetLoader:createRuntimeThemeAssetLoader(),runtimeThemeComposition:parseRuntimeThemeComposition(composition,manifest.assets),installedRuntimeThemes:installedRuntimeThemeIds}));
</script></body></html>`;
const server = await createServer({ root, configFile: false, plugins: [react()], define: { __WALLTOUCH_BUILD_PROFILE__: JSON.stringify('release') }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith('/__full-settings')) return next();
  response.setHeader('Content-Type', 'text/html'); response.end(await server.transformIndexHtml(request.url, html));
});
let browser;
const errors = [], externalRequests = [];
try {
  await mkdir(output, { recursive: true }); await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 2512 }, serviceWorkers: 'block' });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
    externalRequests.push(url.origin + url.pathname); return route.abort();
  });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(origin + '/__full-settings?theme=' + theme);
  await page.locator('.theme-preview[data-preview-status="ready"]').waitFor({ timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  for (const id of ['settings-google', 'settings-spotify', 'settings-hue', 'settings-portfolio', 'settings-recipes', 'settings-theme', 'settings-device']) assert.equal(await page.locator('#' + id).count(), 1, id + ' missing');
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Themes', exact: true }).click();
  await page.locator('.theme-preview').scrollIntoViewIfNeeded();
  if (previewTop !== null) {
    await page.locator('.theme-preview').evaluate((preview, top) => {
      for (let owner = preview.parentElement; owner; owner = owner.parentElement) {
        if (owner.scrollHeight > owner.clientHeight && /auto|scroll/.test(getComputedStyle(owner).overflowY)) {
          owner.scrollTop += preview.getBoundingClientRect().top - top; return;
        }
      }
      throw new Error('No Settings scroll owner');
    }, previewTop);
    await page.waitForFunction(top => Math.abs(document.querySelector('.theme-preview').getBoundingClientRect().top - top) < 2, previewTop);
  }
  const result = await page.evaluate(() => new Promise((resolve, reject) => {
    const scene = document.querySelector('.theme-stage > [data-theme-layer="midground"] > [data-authored-scenery], .theme-stage > [data-theme-layer="midground"] > [data-scene-runtime]');
    const running = () => scene?.getAnimations({ subtree: true }).filter(animation => animation.playState === 'running').length ?? 0;
    const largeAnimatedLayers = () => (scene?.getAnimations({ subtree: true }) ?? []).filter(animation => {
      if (animation.playState !== 'running') return false;
      const target = animation.effect?.target;
      return target instanceof Element && target.getBoundingClientRect().width * target.getBoundingClientRect().height > innerWidth * innerHeight * .2;
    }).length;
    const start = performance.now(), stageAtStart = running(); let last = start, count = 0, longest = 0;
    let frame;
    const deadline = setTimeout(() => { cancelAnimationFrame(frame); reject(new Error('Settings sample exceeded 15 seconds')); }, 15000);
    const tick = now => {
      count++; longest = Math.max(longest, now - last); last = now;
      if (now - start < 10000) { frame = requestAnimationFrame(tick); return; }
      clearTimeout(deadline);
      resolve({callbacks:count,windowMs:now-start,longestGapMs:longest,focused:document.hasFocus(),stageAtStart,stageAtEnd:running(),largeAnimatedLayers:largeAnimatedLayers(),...window.readMotionDiagnostic(),previewTop:document.querySelector('.theme-preview').getBoundingClientRect().top,previewSuppressed:document.querySelector('.theme-preview').dataset.previewSuppressed,settingsHeight:document.querySelector('[data-testid="settings-scroll-stack"]').scrollHeight,reads:[...new Set(window.fixtureReads)]});
    }; frame = requestAnimationFrame(tick);
  }));
  const capture = theme + (previewTop === null ? '' : '-' + previewTop);
  await page.screenshot({ path: resolve(output, capture + '.png') });
  assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []);
  await writeFile(resolve(output, capture + '.json'), JSON.stringify({ verdict:'MEASURED',theme,result,errors,externalRequests },null,2));
  console.log(JSON.stringify({ verdict:'MEASURED',theme,result,errors,externalRequests },null,2));
  if (process.argv.includes('--require-bounded-motion')) {
    assert(result.stageAtStart > 0 && result.stageAtEnd > 0, 'Full Settings stage must keep live animation, independently of its preview');
    assert.equal(result.paused, false, 'Scene guard paused the Settings background');
    assert.equal(result.largeAnimatedLayers, 0, 'Full-screen animated layers exceed the bounded-effects area budget');
  }
} finally { if(errors.length)console.error(errors); await browser?.close(); await server.close(); }
