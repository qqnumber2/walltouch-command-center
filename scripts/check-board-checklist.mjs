import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

// Real card and theme CSS, synthetic local content; no personal profile or APIs.
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/board-checklist-controls');
const html = `<!doctype html><html><head><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';import '/src/renderer/shell/styles.css';import '/src/renderer/shell/board/board.css';
import {BoardItemCard} from '/src/renderer/shell/board/BoardItemCard.tsx';
import {themeDefinitions} from '/src/renderer/shell/design/themeDefinitions.ts';
import {applyTheme} from '/src/renderer/shell/design/applyTheme.ts';
const query=new URLSearchParams(location.search),palette=themeDefinitions.find(t=>t.id===query.get('theme')).palettes[query.get('scheme')];
applyTheme(document.documentElement,palette);document.body.style.background=palette.canvas;
const timestamp='2026-09-11T12:00:00Z',noop=()=>{};
function App(){const [item,setItem]=React.useState({id:'checklist',pageId:'page',kind:'checklist',title:'Around the house',rect:{x:24,y:24,width:Number(query.get('cardWidth')),height:530},zIndex:1,createdAt:timestamp,updatedAt:timestamp,entries:[{id:'plants',text:'Water the plants',completed:false},{id:'shopping',text:'Pick up groceries',completed:true}]});const [disabled,setDisabled]=React.useState(false);window.setChecklistDisabled=setDisabled;window.checklistState=item;window.checklistWrites??=[];return React.createElement('main',{className:'board-view',style:{height:650}},React.createElement(BoardItemCard,{item,selected:false,interactive:!disabled,onSelect:noop,onComplete:noop,onOpenDrawing:noop,onMovePointerDown:noop,onResizePointerDown:noop,onNudge:noop,onUpdate:next=>{window.checklistWrites.push(next);setItem(next);}}));}
createRoot(document.getElementById('root')).render(React.createElement(App));
</script></body></html>`;
const server = await createServer({ root, configFile: false, plugins: [react()], optimizeDeps: { include: ['react', 'react-dom/client'] }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith('/__checklist')) return next();
  response.setHeader('Content-Type', 'text/html');
  response.end(await server.transformIndexHtml(request.url, html));
});
let browser, verdict = 'FAIL';
const cases = [], errors = [], blockedRequests = [];
try {
  await mkdir(output, { recursive: true }); await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 720, height: 800 }, hasTouch: true, serviceWorkers: 'block' });
  await context.route('**/*', route => { const url = new URL(route.request().url()); if (url.origin === origin || url.protocol === 'data:') return route.continue(); blockedRequests.push(url.origin + url.pathname); return route.abort(); });
  const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
  for (const [theme, scheme] of [['open-house', 'day'], ['colorful', 'day'], ['deep-space', 'night'], ['living-canopy', 'night']]) for (const cardWidth of [280, 360, 540]) {
    await page.goto(`${origin}/__checklist?theme=${theme}&scheme=${scheme}&cardWidth=${cardWidth}`, { waitUntil: 'networkidle' });
    const checkbox = page.getByRole('checkbox', { name: 'Water the plants', exact: true });
    await checkbox.waitFor();
    await page.screenshot({ path: resolve(output, `${theme}-${cardWidth}.png`) });
    const geometry = await checkbox.evaluate(input => {
      const hit = input.getBoundingClientRect(), marker = input.parentElement.querySelector('.board-checklist-mark');
      const visible = marker?.getBoundingClientRect(), card = input.closest('article');
      return { hitWidth: hit.width, hitHeight: hit.height, markerWidth: visible?.width ?? 0, markerHeight: visible?.height ?? 0, overflow: card.scrollWidth > card.clientWidth + 1 };
    });
    assert(geometry.hitWidth >= 72 && geometry.hitHeight >= 72, 'Checklist must keep a 72px touch target');
    assert(geometry.markerWidth >= 28 && geometry.markerWidth <= 40 && geometry.markerHeight === geometry.markerWidth, 'Checklist needs a compact round mark, not a full-size white native block');
    assert.equal(geometry.overflow, false, 'Checklist content must fit the resized card');
    await checkbox.tap(); await page.waitForFunction(() => window.checklistState.entries[0].completed);
    assert.equal(await page.evaluate(() => window.checklistWrites.length), 1, 'One tap must save once');
    await checkbox.focus(); await checkbox.press('Space');
    await page.waitForFunction(() => !window.checklistState.entries[0].completed);
    assert.equal(await page.evaluate(() => window.checklistWrites.length), 2, 'Space must save once');
    await page.evaluate(() => window.setChecklistDisabled(true));
    await page.waitForFunction(() => document.querySelector('input[type=checkbox]').disabled);
    assert.equal(await page.evaluate(() => window.checklistWrites.length), 2);
    cases.push({ theme, scheme, cardWidth, ...geometry });
  }
  assert.deepEqual(errors, []); assert.deepEqual(blockedRequests, []); verdict = 'PASS';
} finally {
  await writeFile(resolve(output, 'results.json'), JSON.stringify({ verdict, cases, errors, blockedRequests }, null, 2));
  console.log(JSON.stringify({ verdict, cases: cases.length, errors, blockedRequests }));
  await browser?.close(); await server.close();
}
