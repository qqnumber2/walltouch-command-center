import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const root = resolve(import.meta.dirname, '..'), output = resolve(root, 'artifacts/portfolio-quotes-0112');
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';import '/src/renderer/shell/styles.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import {PortfolioRoute} from '/src/renderer/shell/destinations/PortfolioRoute.tsx';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
const params=new URLSearchParams(location.search),snapshot=structuredClone(todayProofSnapshot);
snapshot.settings.visualTheme=params.get('theme');snapshot.settings.motionLevel='still';
const portfolio={value:12500,change:null,changePercent:null,currency:'USD',asOf:'2026-09-11T20:00:00Z',holdingsState:'available',holdings:[{symbol:'ABC',name:'Example holding',quantity:10,price:125,value:1250,dayChange:50,dayChangePercent:4.17,totalChange:250,totalChangePercent:25,priceHistoryState:'available',priceHistory:[{at:'2026-09-01T00:00:00Z',value:110},{at:'2026-09-05T00:00:00Z',value:116},{at:'2026-09-10T00:00:00Z',value:120}]}]};
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'robinhood',news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,onNavigate:async()=>{},moduleContent:React.createElement(PortfolioRoute,{portfolio,locale:'en-US',connection:{state:params.get('state'),updatedAt:portfolio.asOf}})}));
</script></body></html>`;
const server = await createServer({ root, configFile: false, plugins: [react()], optimizeDeps: { include: ['react', 'react-dom/client'] }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith('/__portfolio-quotes')) return next();
  response.setHeader('Content-Type', 'text/html');response.end(await server.transformIndexHtml(request.url, html));
});
const results = [], errors = [];
let browser, verdict = 'FAIL';
try {
  await mkdir(output, { recursive: true });await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'data:') return route.continue();
    errors.push('Unexpected external request: ' + url.origin);await route.abort();
  });
  const page = await context.newPage();page.on('pageerror', error => errors.push(error.message));
  for (const width of [1440, 600]) for (const theme of ['open-house', 'colorful', 'bathysphere']) for (const state of ['live', 'stale']) {
    await page.setViewportSize({ width, height: width === 1440 ? 2512 : 1280 });
    await page.goto(origin + '/__portfolio-quotes?' + new URLSearchParams({ theme, state }));
    const chart = page.getByRole('region', { name: 'ABC stock chart' });await chart.waitFor();
    await page.evaluate(() => document.fonts.ready);await chart.evaluate(node => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
    const quote = chart.getByRole('group', { name: state === 'live' ? 'Latest reported quote' : 'Last saved quote' });
    const close = chart.getByRole('group', { name: 'Latest chart close' });
    assert((await quote.innerText()).includes('$125.00'));assert((await close.innerText()).includes('$120.00'));
    assert((await close.innerText()).includes('Sep 10, 2026'));
    const geometry = await chart.evaluate(node => {
      const groups = [...node.querySelectorAll('[role="group"]')];
      const boxes = groups.map(group => group.getBoundingClientRect());
      const card = node.getBoundingClientRect();
      return { cardWidth: node.clientWidth, viewportFits: card.left >= -1 && card.right <= innerWidth + 1, overflow: node.scrollWidth - node.clientWidth,
        overlap: boxes[0].left < boxes[1].right && boxes[0].right > boxes[1].left && boxes[0].top < boxes[1].bottom && boxes[0].bottom > boxes[1].top,
        textFits: groups.every(group => { const box = group.getBoundingClientRect();const range = document.createRange();range.selectNodeContents(group);return [...range.getClientRects()].every(rect => rect.width === 0 || (rect.left >= box.left - 1 && rect.right <= box.right + 1)); }),
        plotWidth: node.querySelector('.portfolio-price-plot').getBoundingClientRect().width,
        quoteFontSize: parseFloat(getComputedStyle(groups[0].querySelector('strong')).fontSize) };
    });
    assert(geometry.viewportFits && geometry.overflow <= 1 && !geometry.overlap && geometry.textFits && geometry.plotWidth >= 200 && geometry.quoteFontSize >= 30, JSON.stringify({ theme, width, state, geometry }));
    await chart.screenshot({ path: resolve(output, `${theme}-${width}-${state}.png`) });
    results.push({ theme, width, state, ...geometry });
  }
  assert.deepEqual(errors, []);verdict = 'PASS';
} finally {
  await writeFile(resolve(output, 'results.json'), JSON.stringify({ verdict, results, errors }, null, 2));
  console.log(JSON.stringify({ verdict, cases: results.length, errors }));await browser?.close();await server.close();
}
