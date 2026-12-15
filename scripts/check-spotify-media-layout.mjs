import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const root = resolve(import.meta.dirname, '..'), output = resolve(root, 'artifacts/spotify-media-layout');
const requestRecovery = process.argv.includes('--request-recovery');
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shell/styles.css';import '/src/renderer/shell/design/typography.css';import '/src/renderer/shared/interaction/interaction.css';
import {ThemeRouteSurface} from '/src/renderer/shell/design/ThemeRouteSurface.tsx';
import {SpotifyMediaView} from '/src/renderer/shell/destinations/SpotifyMediaView.tsx';
import {themeDefinitions} from '/src/renderer/shell/design/themeDefinitions.ts';import {applyTheme} from '/src/renderer/shell/design/applyTheme.ts';
const params=new URLSearchParams(location.search),theme=params.get('theme'),state=params.get('state');
const definition=themeDefinitions.find(t=>t.id===theme);applyTheme(document.documentElement,definition.palettes.day);
const runtime={connection:{state:state==='disconnected'?'unconfigured':state==='denied'||state==='cached'?'access-denied':'connected',clientIdConfigured:true,account:null,authorizationExpiresAt:null,message:state==='denied'||state==='cached'?'Spotify denied API access. Review setup and try again.':null,updatedAt:null},media:{currentItem:null,playbackState:'stopped',progressSeconds:0,volumePercent:40,queuePreview:[],selectedDevice:null,savedContent:[],devices:[],shuffle:false,repeat:'off',restrictions:[],confirmedAt:new Date().toISOString(),stale:state==='denied'||state==='cached'},devices:[],playlists:[],search:null,commands:[]};
const device={id:'speaker',name:'Kitchen speaker',available:true,active:true,kind:'speaker',restricted:false,supportsVolume:true,volumePercent:40};
if(['ready','playing','cached'].includes(state)){runtime.devices=[device];runtime.media.selectedDevice=device;runtime.media.devices=[device];runtime.playlists=[{id:'mix',uri:'spotify:playlist:0123456789ABCDEFGHIJKL',title:'Kitchen mix',subtitle:'Sample playlist',artworkUrl:null,itemCount:12}];}
if(state==='playing'){runtime.media.currentItem={id:'track',title:'Sample song',subtitle:'Sample artist',artworkUrl:'/src/renderer/assets/themes/open-house/family-photo.webp',durationSeconds:240,kind:'track',uri:'spotify:track:4uLU6hMCjMI75M1A2tKUQC'};runtime.media.playbackState='playing';}
window.mediaProbe={commands:[],settings:0,external:0,searches:[]};
window.mediaProbe.refreshes=0;
const refreshPlaylists=()=>{window.mediaProbe.refreshes++;if(!params.has('recovery'))return Promise.resolve(runtime);return new Promise((resolve,reject)=>{window.mediaProbe.finishRefresh=()=>resolve(runtime);window.mediaProbe.failRefresh=()=>reject(new Error('Synthetic connection interruption'));});};
createRoot(document.getElementById('root')).render(React.createElement('main',{className:'shell','data-interface-version':'2','data-visual-theme':theme,style:{padding:'18px',overflowY:'auto',height:'100vh',background:"url('/src/renderer/assets/themes/"+theme+"/base.webp') center/cover fixed"}},React.createElement(ThemeRouteSurface,{theme,route:'media',label:'Media'},React.createElement(SpotifyMediaView,{runtime,onOpenSettings:()=>{window.mediaProbe.settings++},onCommand:async command=>{window.mediaProbe.commands.push(command);return runtime;},onSearch:async request=>{window.mediaProbe.searches.push(request);return runtime;},onLoadPlaylists:refreshPlaylists,onSetSurface:async()=>{},onOpenSpotify:async()=>{window.mediaProbe.external++}}))));
</script></body></html>`;
const server = await createServer({ root, configFile: false, plugins: [react()], optimizeDeps: { include: ['react', 'react-dom/client'] }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (req, res, next) => { if (!req.url?.startsWith('/__media-layout')) return next(); res.setHeader('Content-Type', 'text/html'); res.end(await server.transformIndexHtml(req.url, html)); });
let browser, verdict = 'FAIL'; const results = [], errors = [], externalRequests = [];
try {
  await mkdir(output, { recursive: true }); await server.listen(); const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true }); const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', async route => { const url = new URL(route.request().url()); if (url.origin === origin || url.protocol === 'data:') return route.continue(); externalRequests.push(url.origin + url.pathname); await route.abort(); });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const themes = ['open-house','colorful','deep-space','deep-sea','fantasy','nature','techno','signal-lattice','bathysphere','moonlit-archive','living-canopy'];
  const cases = themes.map(theme => ({ theme, width: 720, state: 'denied' }));
  for (const theme of themes.slice(3)) cases.push({ theme, width: 720, state: 'playing' });
  cases.push({ theme: 'open-house', width: 360, state: 'playing' });
  for (const theme of themes.slice(0, 3)) {
    for (const state of ['disconnected','idle','ready','playing','cached']) cases.push({ theme, width: 720, state });
    for (const state of ['ready','playing']) cases.push({ theme, width: 1440, state });
  }
  if (requestRecovery) cases.splice(0, cases.length, ...[360,720,1440].map(width => ({theme:'open-house',width,state:'ready'})));
  for (const { theme, width, state } of cases) {
    await page.setViewportSize({ width, height: width * 16 / 9 });
    await page.goto(origin + '/__media-layout?theme=' + theme + '&state=' + state + (requestRecovery ? '&recovery=1' : ''), { waitUntil: 'networkidle' });
    await page.locator('.spotify-media').waitFor(); await page.evaluate(() => document.fonts.ready);
    const metrics = await page.locator('.spotify-media').evaluate(root => {
      const panel = root.querySelector('.spotify-media-now'), image = root.querySelector('.spotify-media-artwork-shell');
      const searchInput = root.querySelector('.spotify-search input')?.getBoundingClientRect();
      const searchIcon = root.querySelector('.spotify-search label > svg')?.getBoundingClientRect();
      return { panelHeight: panel?.getBoundingClientRect().height ?? null, artworkWidth: image?.getBoundingClientRect().width ?? null,
        overflow: document.documentElement.scrollWidth > innerWidth || root.scrollWidth > root.clientWidth,
        clippedText: [...root.querySelectorAll('[data-has-track="false"] h2,[data-has-track="false"] .spotify-media-details > p')].some(n => n.scrollWidth > n.clientWidth + 1),
        undersized: [...root.querySelectorAll('button')].filter(n => { const r=n.getBoundingClientRect(); return r.width < 72 || r.height < 72; }).map(n => n.textContent),
        searchAligned: !searchInput || (searchInput.width >= 180 && Math.abs(searchInput.y + searchInput.height / 2 - searchIcon.y - searchIcon.height / 2) < 2),
        transportRows: new Set([...root.querySelectorAll('.spotify-transport button')].map(n => Math.round(n.getBoundingClientRect().top))).size,
        metadataWidth: root.querySelector('.spotify-media-details')?.getBoundingClientRect().width ?? null,
        controls: root.querySelectorAll('.spotify-transport button').length, seek: !!root.querySelector('[aria-label="Playback position"]') };
    });
    assert(!metrics.overflow, theme + '/' + state + ' overflow'); assert(!metrics.clippedText); assert.deepEqual(metrics.undersized, []);
    assert(metrics.searchAligned, theme + '/' + state + ' search input must share the icon row and have usable typing width');
    if (state !== 'playing' && state !== 'disconnected') { if(width >= 720) assert(metrics.panelHeight <= 340, 'Empty player oversized: ' + metrics.panelHeight); assert(metrics.artworkWidth <= 96); assert(!metrics.seek); assert.equal(metrics.controls, 0); }
    if (state === 'playing') { assert(metrics.seek); assert.equal(metrics.controls, 5); if (width >= 720) assert.equal(metrics.transportRows, 1, 'Playback controls should fit one row'); assert(metrics.metadataWidth >= 180, 'Track details need usable width'); if (width === 720) assert(metrics.panelHeight <= 430, 'Portrait player pushes the library down: ' + metrics.panelHeight); await page.getByRole('button', { name: 'Pause', exact: true }).click(); assert.deepEqual(await page.evaluate(() => window.mediaProbe.commands), [{ kind: 'pause' }]); }
    if (state === 'ready') { await page.getByRole('button', { name: 'Resume playback', exact: true }).click(); assert.deepEqual(await page.evaluate(() => window.mediaProbe.commands), [{ kind: 'play' }]); }
    if (state === 'denied') { assert.equal(await page.getByRole('slider').count(), 0); await page.getByRole('button', { name: 'Review Spotify connection' }).click(); assert.equal(await page.evaluate(() => window.mediaProbe.settings), 1); }
    if (state === 'cached') { assert(await page.getByRole('button', { name: 'Play playlist: Kitchen mix', exact: true }).isDisabled()); assert(await page.getByRole('textbox', { name: 'Search Spotify' }).isDisabled()); }
    if (state === 'idle' || state === 'ready') { await page.getByRole('textbox', { name: 'Search Spotify' }).fill('home'); await page.getByRole('button', { name: 'Search', exact: true }).click(); assert.equal((await page.evaluate(() => window.mediaProbe.searches)).length, 1); }
    if (requestRecovery) {
      await page.getByRole('button', {name:'Refresh playlists',exact:true}).click();
      assert(await page.getByRole('button', {name:'Refreshing playlists…',exact:true}).isDisabled());
      assert(await page.getByRole('button', {name:'Play playlist: Kitchen mix',exact:true}).isDisabled());
      await page.evaluate(()=>window.mediaProbe.failRefresh());
      await page.getByRole('alert').waitFor();
      assert(await page.getByRole('button', {name:'Play playlist: Kitchen mix',exact:true}).isEnabled());
      await page.getByRole('alert').scrollIntoViewIfNeeded();
      assert(await page.getByRole('alert').evaluate(n=>n.scrollWidth<=n.clientWidth+1),'Recovery message clips');
      await page.screenshot({path:resolve(output,'recovery-'+width+'.png')});
      await page.getByRole('button', {name:'Refresh playlists',exact:true}).click();
      await page.evaluate(()=>window.mediaProbe.finishRefresh());
      await page.waitForFunction(()=>!document.querySelector('[role="alert"]')&&!document.querySelector('.spotify-library header button').disabled);
      assert.equal(await page.evaluate(()=>window.mediaProbe.refreshes),2);
    }
    assert.equal(await page.evaluate(() => window.mediaProbe.external), 0);
    await page.locator('[data-route-surface]').evaluate(n => { n.scrollTop = 0; });
    await page.screenshot({ path: resolve(output, theme + '-' + width + '-' + state + '.png') });
    results.push({ theme, width, state, ...metrics });
  }
  assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []); verdict = 'PASS';
} finally {
  await writeFile(resolve(output, 'results.json'), JSON.stringify({ verdict, results, errors, externalRequests }, null, 2));
  console.log(JSON.stringify({ verdict, cases: results.length, errors, externalRequests }));
  await browser?.close(); await server.close();
}
