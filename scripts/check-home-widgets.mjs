import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { checkHomeWidgets } from './home-widget-check.mjs';

const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/home-widgets-0111');
const themes = (process.argv.find(arg => arg.startsWith('--themes='))?.slice(9) || 'open-house,colorful,bathysphere,living-canopy').split(',');
const widths = (process.argv.find(arg => arg.startsWith('--widths='))?.slice(9) || '1440,600').split(',').map(Number);
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';import '/src/renderer/shell/styles.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
const snapshot=structuredClone(todayProofSnapshot);snapshot.settings.visualTheme=new URLSearchParams(location.search).get('theme');snapshot.settings.motionLevel='still';snapshot.media.currentItem=null;snapshot.connections.spotify.state='disconnected';snapshot.today.photo=null;snapshot.today.recipe=null;
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'today',news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,onNavigate:async()=>{}}));
</script></body></html>`;
const server = await createServer({ root, configFile: false, plugins: [react()], optimizeDeps: { include: ['react', 'react-dom/client'] }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith('/__home-widgets')) return next();
  response.setHeader('Content-Type', 'text/html');response.end(await server.transformIndexHtml(request.url, html));
});
const results = [], errors = [];
let browser, verdict = 'FAIL';
try {
  await mkdir(output, { recursive: true });await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const width of widths) for (const theme of themes) {
    const context = await browser.newContext({ viewport: { width, height: width === 1440 ? 2512 : 1280 }, serviceWorkers: 'block' });
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === origin || url.protocol === 'data:') return route.continue();
      errors.push('Unexpected external request: ' + url.origin);await route.abort();
    });
    const page = await context.newPage();page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/__home-widgets?theme=' + theme);
    await page.locator('.today-hero-clock').waitFor();await page.evaluate(() => document.fonts.ready);
    const result = await checkHomeWidgets(page, name => page.screenshot({ path: resolve(output, name) }), { narrow: width <= 620, prefix: theme + '-' + width });
    results.push({ theme, width, ...result });console.log(JSON.stringify(results.at(-1)));
    await context.close();
  }
  assert.deepEqual(errors, []);verdict = 'PASS';
} finally {
  await writeFile(resolve(output, 'results.json'), JSON.stringify({ verdict, results, errors }, null, 2));
  console.log(JSON.stringify({ verdict, cases: results.length, errors }));
  await browser?.close();await server.close();
}
