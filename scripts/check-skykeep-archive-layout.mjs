import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const root = resolve(import.meta.dirname, '..');
const baseline = process.argv.includes('--baseline');
const output = resolve(root, 'artifacts/skykeep-archive-layout', baseline ? 'before' : 'after');
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';import '/src/renderer/shell/styles.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {createRuntimeThemeAssetLoader} from '/src/renderer/shell/design/runtimeThemeAssets.ts';
import {parseRuntimeThemeComposition,packageForTheme} from '/src/renderer/shell/design/runtimeThemeComposition.ts';
import manifest from '/src/renderer/assets/themes/manifest.json';import composition from '/src/renderer/assets/themes/composition.json';
const params=new URLSearchParams(location.search),state=params.get('state'),snapshot=structuredClone(todayProofSnapshot);
snapshot.settings.visualTheme=params.get('theme');snapshot.settings.motionLevel='still';
snapshot.today.weather.highF=108;snapshot.today.weather.lowF=96;
snapshot.today.weather.dailyForecast=[
 {date:'2026-09-01',weatherCode:1,highF:108,lowF:96,precipitationProbability:5},
 {date:'2026-09-02',weatherCode:2,highF:106,lowF:94,precipitationProbability:15},
 {date:'2026-09-03',weatherCode:61,highF:101,lowF:88,precipitationProbability:45}
];
snapshot.today.headlines[0].title='Preview headline: community library announces extended evening hours and new reading programs for the coming season';
snapshot.media.currentItem=null;snapshot.connections.spotify.state='disconnected';
snapshot.today.photo.assetUrl='/src/renderer/assets/themes/open-house/family-photo.webp';
if(state==='recipe-only'||state==='recipe-no-image'||state==='empty')snapshot.today.photo=null;
if(state==='photo-only'||state==='empty')snapshot.today.recipe=null;
if(state==='empty'){snapshot.today.headlines=[];snapshot.today.calendar=[];snapshot.today.tasks=[];snapshot.today.reminders=[];snapshot.today.portfolio=null;}
const handle=await createRuntimeThemeAssetLoader().load(snapshot.settings.visualTheme);
const themeComposition=packageForTheme(parseRuntimeThemeComposition(composition,manifest.assets),snapshot.settings.visualTheme);
window.layoutProbe={navigations:[]};
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'today',themeSurfaces:handle.surfaces,themeComposition,news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,
recipeImage:state==='recipe-no-image'?{status:'image-unavailable'}:{status:'ready',assetUrl:'/src/renderer/assets/themes/open-house/recipe.webp'},onNavigate:async id=>window.layoutProbe.navigations.push(id)}));
</script></body></html>`;
const server = await createServer({ root, configFile: false, plugins: [react()], optimizeDeps: { include: ['react', 'react-dom/client'] }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (req, res, next) => {
  if (!req.url?.startsWith('/__skykeep-archive-layout')) return next();
  res.setHeader('Content-Type', 'text/html');
  res.end(await server.transformIndexHtml(req.url, html));
});
const results = [], failures = [], errors = [], blockedRequests = [];
let browser;
try {
  await mkdir(output, { recursive: true });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'data:') return route.continue();
    blockedRequests.push(url.origin + url.pathname); await route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  for (const theme of ['fantasy', 'moonlit-archive']) for (const width of [720, 1440]) for (const state of ['full', 'recipe-only', 'recipe-no-image', 'photo-only', 'empty']) {
    await page.setViewportSize({ width, height: width === 1440 ? 2512 : 1280 });
    await page.goto(`${origin}/__skykeep-archive-layout?theme=${theme}&state=${state}`, { waitUntil: 'networkidle' });
    await page.locator('.today-composition').waitFor(); await page.evaluate(() => document.fonts.ready);
    const layout = await page.evaluate(() => {
      const root = document.querySelector('.today-composition');
      const rect = node => { if (!node) return null; const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; };
      const find = selector => rect(root.querySelector(selector));
      const range = root.querySelector('.today-weather-range');
      const text = document.createRange(); text.selectNodeContents(range);
      const rangeLines = new Set([...text.getClientRects()].map(r => Math.round(r.y))).size;
      const headline = root.querySelector('.today-briefing-panel .today-entry-copy strong');
      const headlineRange = document.createRange(); if (headline) headlineRange.selectNodeContents(headline);
      const living = root.querySelector('.skykeep-living-column,.archive-ledger');
      return {
        rangeLines, rangeText: range.textContent, range: rect(range), weather: find('.today-weather-scene'),
        headlineLines: headline ? new Set([...headlineRange.getClientRects()].map(r => Math.round(r.y))).size : 0,
        briefing: find('.today-briefing-panel'), columns: find('.skykeep-briefing-columns'), living: rect(living),
        recipeImage: find('.today-recipe-image'), recipeAction: find('.today-recipe-action'),
        recipe: find('.today-recipe-moment'), recipeImageState: find('.today-recipe-image-state'),
        recipeDisplay: root.querySelector('.today-recipe-moment') ? getComputedStyle(root.querySelector('.today-recipe-moment')).display : null,
        livingChildren: living ? [...living.children].map(rect) : [],
        moduleOrder: [...root.querySelector('main').querySelectorAll('.today-module')].map(n => n.dataset.testid),
        controls: [...root.querySelectorAll('button')].map(n => ({ label: n.getAttribute('aria-label') || n.textContent, ...rect(n) })),
        overflow: document.documentElement.scrollWidth > innerWidth || [...root.querySelectorAll('.today-module')].some(n => n.scrollWidth > n.clientWidth + 1),
        artIds: [...document.querySelectorAll('[data-decoded-theme-surface]')].map(n => n.dataset.decodedThemeSurface).sort(),
        cards: [...root.querySelectorAll('.carved-glass,.archive-leaf')].map(n => ({ backdrop: getComputedStyle(n).backdropFilter, background: getComputedStyle(n).backgroundImage })),
        motion: root.dataset.ambientMotion,
        forecast: [...root.querySelectorAll('.today-forecast-day')].map(rect)
      };
    });
    await page.screenshot({ path: resolve(output, `${theme}-${width}-${state}.png`) });
    await page.locator('.today-canvas').evaluate(n => { n.scrollTop = n.scrollHeight; });
    layout.lastReachable = await page.locator('.today-composition').evaluate(root => {
      const dock = document.querySelector('.portrait-dock-shell').getBoundingClientRect();
      return [...root.querySelectorAll('.today-module')].every(n => n.getBoundingClientRect().bottom <= dock.top + 1);
    });
    if (state !== 'empty') await page.screenshot({ path: resolve(output, `${theme}-${width}-${state}-bottom.png`) });
    const caseFailures = [];
    const check = (condition, message) => { if (!condition) caseFailures.push(message); };
    check(!layout.overflow, 'No horizontal clipping or overflow');
    check(layout.lastReachable, 'Last content must remain reachable above dock');
    check(layout.controls.every(n => n.width >= 71 && n.height >= 71), 'All actions retain 72px touch targets');
    check(layout.artIds.length > 0 && (theme !== 'moonlit-archive' || layout.artIds.length === 3), 'Retained theme artwork remains');
    check(layout.cards.every(card => card.backdrop.includes('blur(') && card.background.includes('gradient')), 'Translucent glass remains');
    check(layout.motion === 'static', 'Geometry fixtures keep ambient motion still');
    check(layout.forecast.length === 3, 'Three forecast days remain');
    if (theme === 'moonlit-archive') check(layout.rangeLines === 1, 'Archive high/low should occupy one line');
    if (state === 'recipe-only') {
      check(layout.recipeImage.width / layout.recipeImage.height <= 2, 'Sole recipe image retains a readable landscape aspect');
      if (theme === 'moonlit-archive' || width === 1440) check(layout.recipeAction.x >= layout.recipeImage.right, 'Sole recipe copy sits beside the image');
      else check(layout.recipeAction.y >= layout.recipeImage.bottom - 1, 'Compact Skykeep recipe copy stays below the image');
    }
    if (state === 'recipe-no-image') {
      check(layout.recipeImage === null && layout.recipeImageState?.height > 0, 'Unavailable recipe image retains explanatory copy');
      check(layout.recipeDisplay !== 'grid' && layout.recipeAction.y >= layout.recipeImageState.bottom - 1, 'Unavailable recipe preserves the full-width flow without an empty image column');
      check(layout.recipeAction.width >= layout.recipeImageState.width - 1, 'Unavailable recipe action uses the full content width');
    }
    if (theme === 'fantasy' && width === 1440 && state !== 'empty') {
      check(layout.briefing.width >= layout.columns.width * 0.45, 'Wall Briefing receives at least 45% of the reading area');
      check(layout.headlineLines <= 4, 'Long preview headline avoids a narrow text stack');
      check(layout.living.width >= layout.columns.width - 1, 'Living row spans the reading area');
      if (layout.livingChildren.length === 1) check(layout.livingChildren[0].width >= layout.living.width - 1, 'Single living item has no phantom column');
    }
    const expected = theme === 'fantasy'
      ? ['skykeep-agenda', 'skykeep-tasks', 'skykeep-portfolio', ...(state === 'empty' ? [] : ['skykeep-news']), ...(state === 'photo-only' || state === 'empty' ? [] : ['skykeep-recipe']), ...(state === 'recipe-only' || state === 'recipe-no-image' || state === 'empty' ? [] : ['skykeep-photo'])]
      : ['archive-agenda', ...(state === 'empty' ? [] : ['archive-briefing']), 'archive-tasks', 'archive-portfolio', ...(state === 'photo-only' || state === 'empty' ? [] : ['archive-recipe']), ...(state === 'recipe-only' || state === 'recipe-no-image' || state === 'empty' ? [] : ['archive-photo'])];
    check(JSON.stringify(layout.moduleOrder) === JSON.stringify(expected), 'Native DOM reading order remains unchanged');
    results.push({ theme, width, state, ...layout, failures: caseFailures });
    failures.push(...caseFailures.map(message => `${theme}/${width}/${state}: ${message}`));
  }
  assert.equal(errors.length, 0, `Renderer errors: ${errors.join('; ')}`);
  assert.equal(blockedRequests.length, 0, 'Fixtures must not request external services');
  console.log(JSON.stringify({ verdict: baseline ? 'BASELINE' : failures.length ? 'FAIL' : 'PASS', cases: results.length, failures, errors, blockedRequests, output }, null, 2));
  if (!baseline) assert.equal(failures.length, 0, failures.join('\n'));
} finally {
  await writeFile(resolve(output, 'results.json'), JSON.stringify({ baseline, results, failures, errors, blockedRequests }, null, 2));
  await browser?.close(); await server.close();
}
