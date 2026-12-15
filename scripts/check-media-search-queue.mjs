import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/media-search-queue');
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React,{useRef,useState} from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shell/styles.css';import '/src/renderer/shell/design/typography.css';import '/src/renderer/shared/interaction/interaction.css';
import {ThemeRouteSurface} from '/src/renderer/shell/design/ThemeRouteSurface.tsx';
import {SpotifyMediaView} from '/src/renderer/shell/destinations/SpotifyMediaView.tsx';
import {themeDefinitions} from '/src/renderer/shell/design/themeDefinitions.ts';import {applyTheme} from '/src/renderer/shell/design/applyTheme.ts';
const theme=new URLSearchParams(location.search).get('theme');
const definition=themeDefinitions.find(item=>item.id===theme);applyTheme(document.documentElement,definition.palettes.day);
const timestamp='2026-09-12T12:00:00.000Z';
const device={id:'kitchen',name:'Kitchen speaker',available:true,active:true,kind:'speaker',restricted:false,supportsVolume:true,volumePercent:40};
const secondDevice={...device,id:'living-room',name:'Living room speaker',active:false};
const initialTrack={id:'current-song',title:'Slow afternoon',subtitle:'Sunday Sessions',artworkUrl:'/src/renderer/assets/themes/open-house/family-photo.webp',durationSeconds:240,kind:'track',uri:'spotify:track:0123456789ABCDEFGHIJKL'};
const result={id:'evening-song',kind:'track',uri:'spotify:track:4uLU6hMCjMI75M1A2tKUQC',title:'Evening song',subtitle:'The Night Garden',artworkUrl:'/src/renderer/assets/themes/open-house/family-photo.webp'};
const initial={connection:{state:'connected',clientIdConfigured:true,account:{id:'demo-account',displayName:'Media preview'},authorizationExpiresAt:null,message:null,updatedAt:timestamp},media:{currentItem:initialTrack,playbackState:'playing',progressSeconds:48,volumePercent:40,queuePreview:[],selectedDevice:device,savedContent:[],devices:[device,secondDevice],shuffle:false,repeat:'off',restrictions:[],confirmedAt:timestamp,stale:false},devices:[device,secondDevice],playlists:Array.from({length:24},(_,index)=>({id:'playlist-'+index,uri:'spotify:playlist:0123456789ABCDEFGHIJKL',title:['Kitchen favorites','Late night jazz','Weekend mornings','Around the house'][index%4]+' '+(index+1),subtitle:'A playlist for everyday moments',artworkUrl:null,itemCount:18+index})),playlistPage:{offset:0,total:24,nextOffset:null,previousOffset:null},search:null,commands:[]};
window.mediaProbe={commands:[],searches:[],settings:0,external:0};
function Preview(){
  const [runtime,setRuntime]=useState(initial),latest=useRef(initial);
  const publish=next=>{latest.current=next;setRuntime(next);return next;};
  const search=async request=>{window.mediaProbe.searches.push(request);return publish({...latest.current,search:{query:request.query,request,updatedAt:timestamp,items:[result]}});};
  const command=async value=>{
    window.mediaProbe.commands.push(value);
    const current=latest.current;
    const status={id:'command-'+window.mediaProbe.commands.length,kind:value.kind,status:'succeeded',issuedAt:timestamp,message:null};
    let media=current.media;
    if(value.kind==='add-to-queue')media={...media,queuePreview:[...media.queuePreview,{...result,durationSeconds:218}]};
    if(value.kind==='play'&&value.uris)media={...media,currentItem:{...result,durationSeconds:218},progressSeconds:0,playbackState:'playing'};
    return publish({...current,media,commands:[...current.commands,status]});
  };
  return React.createElement('main',{className:'shell','data-interface-version':'2','data-visual-theme':theme,style:{padding:'18px',overflowY:'auto',height:'100vh',background:"url('/src/renderer/assets/themes/"+theme+"/base.webp') center/cover fixed"}},React.createElement(ThemeRouteSurface,{theme,route:'media',label:'Media'},React.createElement(SpotifyMediaView,{runtime,onOpenSettings:()=>{window.mediaProbe.settings++},onCommand:command,onSearch:search,onLoadPlaylists:async()=>latest.current,onSetSurface:async()=>{},onOpenSpotify:async()=>{window.mediaProbe.external++}})));
}
createRoot(document.getElementById('root')).render(React.createElement(Preview));
</script></body></html>`;

const server = await createServer({
  root, configFile: false, plugins: [react()], optimizeDeps: { include: ['react', 'react-dom/client'] },
  server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom'
});
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith('/__media-search-queue')) return next();
  response.setHeader('Content-Type', 'text/html');
  response.end(await server.transformIndexHtml(request.url, html));
});

const cases = ['bathysphere', 'colorful', 'living-canopy'].flatMap(theme => [
  { theme, width: 720, height: 1280 }, { theme, width: 1440, height: 2512 }
]);
cases.push({ theme: 'bathysphere', width: 360, height: 800 });
const results = [], errors = [], externalRequests = [];
let browser, verdict = 'FAIL';
try {
  await mkdir(output, { recursive: true });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ serviceWorkers: 'block', hasTouch: true });
  context.setDefaultTimeout(5000);
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'data:') return route.continue();
    externalRequests.push(url.origin + url.pathname);
    await route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  for (const item of cases) {
    const result = { ...item, verdict: 'FAIL' };
    const imagePath = resolve(output, item.theme + '-' + item.width + '.png');
    try {
      await page.setViewportSize({ width: item.width, height: item.height });
      await page.goto(origin + '/__media-search-queue?theme=' + item.theme, { waitUntil: 'networkidle' });
      await page.locator('.spotify-media').waitFor();
      await page.evaluate(() => document.fonts.ready);
      result.layout = await page.locator('.spotify-media').evaluate(media => {
        const search = media.querySelector('.spotify-search');
        const library = media.querySelector('.spotify-playlist-rail');
        const box = search.getBoundingClientRect();
        return {
          searchTop: Math.round(box.top), searchBottom: Math.round(box.bottom),
          searchBeforeLibrary: Boolean(search.compareDocumentPosition(library) & Node.DOCUMENT_POSITION_FOLLOWING),
          playlistCount: library.querySelectorAll('[role="listitem"]').length,
          overflow: document.documentElement.scrollWidth > innerWidth + 1 || media.scrollWidth > media.clientWidth + 1
        };
      });
      assert.equal(result.layout.playlistCount, 24, 'Use a populated library to exercise discovery placement');
      assert(result.layout.searchBeforeLibrary, 'Search must precede the long playlist library');
      if (item.width >= 720) {
        assert(result.layout.searchTop <= Math.min(420, item.height * .45), 'Search must be near the page top: ' + result.layout.searchTop);
        assert(result.layout.searchBottom <= item.height, 'Search must be initially visible');
      }
      assert(!result.layout.overflow, item.theme + '/' + item.width + ' horizontal overflow');

      await page.getByRole('textbox', { name: 'Search Spotify', exact: true }).tap();
      const keyboard = page.getByRole('region', { name: 'Spotify search keyboard', exact: true });
      await keyboard.waitFor();
      let typed = '';
      for (const character of 'evening song') {
        await keyboard.getByRole('button', { name: character === ' ' ? 'Space' : `Type ${character}`, exact: true }).tap();
        typed += character;
        await page.waitForFunction(value => document.querySelector('.spotify-search input').value === value, typed);
      }
      assert.equal(await page.getByRole('textbox', { name: 'Search Spotify', exact: true }).inputValue(), 'evening song');
      assert.equal(await keyboard.evaluate(element => element.scrollWidth > element.clientWidth + 1), false, 'Keyboard must fit the screen');
      assert(await keyboard.locator('button').evaluateAll(buttons => buttons.every(button => { const box = button.getBoundingClientRect(); return box.width >= 72 && box.height >= 72; })), 'Touch keyboard keys must remain 72px');
      await keyboard.scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(output, item.theme + '-' + item.width + '-keyboard.png') });
      await keyboard.getByRole('button', { name: 'Search music', exact: true }).tap();
      await keyboard.waitFor({ state: 'hidden' });
      const add = page.getByRole('button', { name: 'Add to queue: Evening song', exact: true });
      await add.waitFor();
      assert.deepEqual(await page.evaluate(() => window.mediaProbe.searches), [{ query: 'evening song', types: ['track'], limit: 10, offset: 0 }]);
      assert.deepEqual(await page.evaluate(() => window.mediaProbe.commands), []);
      await add.click();
      await page.getByText('Added to queue: Evening song', { exact: true }).waitFor();
      const feedback = await page.locator('.spotify-queue-feedback').boundingBox();
      assert(feedback.y >= 0 && feedback.y + feedback.height <= item.height, 'Queue confirmation must be visible after a scrolled result is tapped');
      assert.deepEqual(await page.evaluate(() => window.mediaProbe.commands), [{ kind: 'add-to-queue', uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC' }]);
      const queue = page.getByRole('region', { name: 'Up next', exact: true });
      await queue.getByText('Evening song', { exact: true }).waitFor();
      assert.equal(await queue.getByText('Evening song', { exact: true }).count(), 1);
      assert(await page.getByRole('heading', { name: 'Slow afternoon', exact: true }).isVisible(), 'Queue must preserve the current track');
      result.resultLayout = await page.locator('.spotify-media').evaluate(media => ({
        overflow: document.documentElement.scrollWidth > innerWidth + 1 || media.scrollWidth > media.clientWidth + 1,
        undersizedActions: [...media.querySelectorAll('.spotify-search-results button')].filter(button => {
          const box = button.getBoundingClientRect();
          return box.width < 72 || box.height < 72;
        }).map(button => button.getAttribute('aria-label') || button.textContent)
      }));
      assert(!result.resultLayout.overflow, 'Populated search and queue must not overflow horizontally');
      assert.deepEqual(result.resultLayout.undersizedActions, [], 'Search result actions need touch targets');
      await page.locator('[data-route-surface="media"]').evaluate(surface => { surface.scrollTop = 0; });
      await page.screenshot({ path: imagePath });
      if (item.width === 360) {
        await page.getByRole('list', { name: 'Spotify search results', exact: true }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: resolve(output, item.theme + '-' + item.width + '-results.png') });
      }

      await page.getByRole('button', { name: 'View queue', exact: true }).click();
      await page.waitForFunction(() => document.activeElement?.id === 'spotify-queue-heading');
      result.queueFocus = true;
      await page.getByRole('button', { name: 'Play track: Evening song', exact: true }).click();
      await page.getByRole('heading', { name: 'Evening song', exact: true }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.mediaProbe.commands), [
        { kind: 'add-to-queue', uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC' },
        { kind: 'play', uris: ['spotify:track:4uLU6hMCjMI75M1A2tKUQC'] }
      ]);
      const chooseDevice = page.getByRole('button', { name: 'Choose device', exact: true });
      await chooseDevice.click();
      assert(await page.getByRole('button', { name: /Living room speaker/ }).isVisible(), 'Choose device must reveal the inline device picker');
      assert.equal(await page.evaluate(() => window.mediaProbe.external), 0);
      assert.equal(await page.evaluate(() => window.mediaProbe.settings), 0);
      result.verdict = 'PASS';
    } catch (error) {
      result.error = error.message;
      await page.screenshot({ path: imagePath }).catch(() => undefined);
    }
    results.push(result);
    console.log(JSON.stringify({ theme: item.theme, width: item.width, verdict: result.verdict, ...(result.error ? { error: result.error } : {}) }));
  }
  assert.deepEqual(errors, [], 'Browser errors');
  assert.deepEqual(externalRequests, [], 'Only local fixture requests are allowed');
  assert(results.every(result => result.verdict === 'PASS'), 'Media search/queue cases failed; inspect artifacts/media-search-queue/results.json');
  verdict = 'PASS';
} finally {
  await writeFile(resolve(output, 'results.json'), JSON.stringify({ verdict, results, errors, externalRequests }, null, 2));
  console.log(JSON.stringify({ verdict, cases: results.length, errors, externalRequests }));
  await browser?.close();
  await server.close();
}
