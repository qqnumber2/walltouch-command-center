import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

// Real source shell with synthetic portfolio values in an isolated browser.
// Never opens an account, reads a personal profile, or contacts a provider.
const root = resolve(import.meta.dirname, '..');
const option = name => process.argv.find(arg => arg.startsWith(`--${name}=`))?.split('=')[1];
const output = resolve(root, option('output') || 'artifacts/portfolio-actions');
const themes = (option('themes') || 'open-house,gallery-two,colorful,techno,deep-space,deep-sea,fantasy,nature,signal-lattice,bathysphere,moonlit-archive,living-canopy').split(',');
const widths = (option('widths') || '1440,720').split(',').map(Number);
const modes = (option('modes') || 'summary,chart,allocation,empty').split(',');
const layout = option('layout') || 'authored';
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import '/src/renderer/shell/styles.css';
import '/src/renderer/shell/destinations/PortfolioRoute.css';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {defaultHomeWidgets} from '/src/shared/homeWidgets.ts';
const params=new URLSearchParams(location.search);const snapshot=structuredClone(todayProofSnapshot);
const layout=structuredClone(defaultHomeWidgets);
layout.customized=params.get('layout')!=='authored';
layout.widgets=layout.widgets.map(widget=>({...widget,visible:widget.id==='portfolio',...(widget.id==='portfolio'?{width:params.get('layout')==='half'?2:4,height:3}:{})}));
localStorage.setItem('walltouch-home-widgets',JSON.stringify(layout));
snapshot.settings.visualTheme=params.get('theme');snapshot.settings.motionLevel='still';
snapshot.media.currentItem=null;snapshot.connections.spotify.state='disconnected';snapshot.today.photo=null;snapshot.today.recipe=null;
if(['chart','allocation'].includes(params.get('mode'))){
snapshot.today.portfolio.holdingsState='available';
snapshot.today.portfolio.holdings=[
{symbol:'VOO',name:'Example index fund',quantity:20,price:429.87,value:8597.4,dayChange:71.23,dayChangePercent:.84,totalChange:597.4,totalChangePercent:7.47},
{symbol:'QQQ',name:'Example technology fund',quantity:20,price:379.895,value:7597.9,dayChange:65.47,dayChangePercent:.87,totalChange:597.9,totalChangePercent:8.54},
{symbol:'AMZN',name:'Example company',quantity:35,price:171.69,value:6009.15,dayChange:114.85,dayChangePercent:1.95,totalChange:1009.15,totalChangePercent:20.18}
];
if(params.get('mode')==='chart') { snapshot.today.portfolio.holdings[0].priceHistory=[{at:'2026-08-01T20:00:00Z',value:410},{at:'2026-08-10T20:00:00Z',value:423},{at:'2026-08-20T20:00:00Z',value:415},{at:'2026-08-31T20:00:00Z',value:429.87}];snapshot.today.portfolio.holdings[1].priceHistory=[{at:'2026-08-01T20:00:00Z',value:350},{at:'2026-08-31T20:00:00Z',value:379.895}]; }
}
if(params.get('mode')==='summary'){snapshot.today.portfolio.change=null;snapshot.today.portfolio.changePercent=null;}
if(params.get('mode')==='empty'){snapshot.today.portfolio=null;snapshot.connections.portfolio={state:'error',updatedAt:null};}
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'today',news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,onNavigate:async route=>{window.__portfolioActionRoute=route;}}));
</script></body></html>`;
const server = await createServer({ root, configFile: false, plugins: [react()], optimizeDeps: { include: ['react', 'react-dom/client'] }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith('/__portfolio-actions')) return next();
  response.setHeader('Content-Type', 'text/html');
  response.end(await server.transformIndexHtml(request.url, html));
});
const results = [], failures = [], errors = [], blockedRequests = [];
let browser, verdict = 'FAIL';
try {
  await mkdir(output, { recursive: true });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'data:') return route.continue();
    blockedRequests.push(url.origin + url.pathname);
    await route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  for (const width of widths) for (const theme of themes) for (const mode of modes) {
    const height = width === 1440 ? 2512 : 1280;
    await page.setViewportSize({ width, height });
    await page.goto(origin + '/__portfolio-actions?' + new URLSearchParams({ theme, mode, layout }), { waitUntil: 'networkidle' });
    const button = page.getByRole('button', { name: 'Open portfolio', exact: true });
    await button.waitFor();
    await page.evaluate(() => document.fonts.ready);
    if (mode === 'chart') {
      const picker = page.getByRole('combobox', { name: 'Home portfolio graph' });
      await picker.selectOption('QQQ');
      await page.getByRole('img', { name: 'QQQ · Stock price · 1M', exact: true }).waitFor();
      await picker.selectOption('allocation');
      await page.getByRole('img', { name: /^Asset allocation:/ }).waitFor();
      await picker.selectOption('VOO');
      await page.getByRole('img', { name: 'VOO · Stock price · 1M', exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.__portfolioActionRoute), undefined, 'Graph choices must stay on Home');
    }
    await button.scrollIntoViewIfNeeded();
    const geometry = await button.evaluate(node => {
      const bounds = rect => ({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height });
      const range = document.createRange();range.selectNodeContents(node);
      const text = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0).map(bounds);
      const box = bounds(node.getBoundingClientRect());
      const panel = node.closest('.today-portfolio-panel');
      const panelBox = bounds(panel.getBoundingClientRect());
      const copy = bounds(panel.querySelector('.today-portfolio-copy').getBoundingClientRect());
      const amount = panel.querySelector('.today-portfolio-copy > strong');
      const amountRange = document.createRange();
      if (amount) amountRange.selectNodeContents(amount);
      const amountLines = amount ? new Set([...amountRange.getClientRects()].filter(rect => rect.width > 0).map(rect => Math.round(rect.top))).size : 0;
      const style = getComputedStyle(node);
      const panelStyle = getComputedStyle(panel);
      const financialText = [...panel.querySelectorAll('.today-portfolio-holdings :is(strong,span,small), .today-portfolio-visual figcaption, .today-portfolio-visual small, .today-portfolio-allocation-legend li')].map(element => ({
        text: element.textContent, fontSize: parseFloat(getComputedStyle(element).fontSize)
      }));
      const holdingRows = [...panel.querySelectorAll('.today-portfolio-holdings > div')].map(row => {
        const cells = [...row.children].map(child => bounds(child.getBoundingClientRect()));
        return { cells, dailyChangeVisible: !row.querySelector('small') || cells[2].height > 0,
          dailyChangeBelowValue: cells.length < 3 || cells[2].top >= Math.max(cells[0].bottom, cells[1].bottom) - 1,
          overlap: cells.some((a, index) => cells.slice(index + 1).some(b => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1)) };
      });
      const holdingsWidth = panel.querySelector('.today-portfolio-holdings')?.clientWidth ?? 0;
      const contentWidth = panel.clientWidth - parseFloat(panelStyle.paddingLeft) - parseFloat(panelStyle.paddingRight);
      const picker = panel.querySelector('.today-portfolio-graph-picker');
      const pickerBox = picker?.getBoundingClientRect();
      const graphLabelBox = panel.querySelector('.today-portfolio-visual figcaption > div')?.getBoundingClientRect();
      const pickerSeparateRow = !pickerBox || (pickerBox.top >= graphLabelBox.bottom - 1 && pickerBox.width >= contentWidth - 2);
      // Gallery's clipped frost pseudo-element intentionally extends 44px past
      // the panel and inflates scrollWidth. Measure real content separately.
      const contentFits = [...panel.children].every(child => {
        const rect = child.getBoundingClientRect();
        return rect.left >= panelBox.left - 1 && rect.left + Math.max(rect.width, child.scrollWidth) <= panelBox.right + 1;
      });
      const content = panel.closest('.home-widget-content');
      const clip = content?.getBoundingClientRect();
      const widgetScrollable = Boolean(content && getComputedStyle(content).overflowY === 'auto' && content.scrollHeight > content.clientHeight);
      const visibleElements = [...panel.querySelectorAll('.today-portfolio-visual,.today-portfolio-context,.today-portfolio-graph-picker')];
      const graphFits = !clip || visibleElements.every(child => {
        const r = child.getBoundingClientRect();
        return widgetScrollable
          ? r.top - clip.top + content.scrollTop >= -1 && r.bottom - clip.top + content.scrollTop <= content.scrollHeight + 1
          : r.top >= clip.top - 1 && r.bottom <= clip.bottom + 1;
      });
      const holdingTextFits = [...panel.querySelectorAll('.today-portfolio-holdings :is(strong,span,small)')].every(child => {
        const range = document.createRange();range.selectNodeContents(child);
        return [...range.getClientRects()].every(r => r.width === 0 || (r.left >= panelBox.left - 1 && r.right <= panelBox.right + 1));
      });
      const plot = panel.querySelector('.portfolio-sparkline')?.getBoundingClientRect();
      const dates = panel.querySelector('.today-portfolio-history-dates')?.getBoundingClientRect();
      const datesAligned = !plot || !dates || Math.abs(plot.right - dates.right) < 2;
      return { button: box, text, copy, amountLines, chartHeight: panel.querySelector('.portfolio-sparkline')?.getBoundingClientRect().height ?? 0, panel: panelBox, financialText, holdingRows, holdingsWidth, contentWidth, pickerSeparateRow, visual: panel.dataset.portfolioVisual, lines: new Set(text.map(rect => Math.round(rect.top))).size,
        fontSize: parseFloat(style.fontSize), padding: [style.paddingLeft, style.paddingRight], tracks: panelStyle.gridTemplateColumns,
        panelOverflow: panel.scrollWidth - panel.clientWidth, contentFits, graphFits, widgetScrollable, widgetHorizontalOverflow: content ? content.scrollWidth - content.clientWidth : 0, holdingTextFits, datesAligned, viewportWidth: innerWidth, viewportOverflow: document.documentElement.scrollWidth - innerWidth,
        textFits: text.every(rect => rect.left >= box.left - 1 && rect.right <= box.right + 1 && rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1),
        copyOverlap: copy.left < box.right - 1 && copy.right > box.left + 1 && copy.top < box.bottom - 1 && copy.bottom > box.top + 1 };
    });
    results.push({ theme, width, height, mode, ...geometry });
    const name = `${theme}-${width}-${mode}`;
    if (mode === 'chart' && geometry.widgetScrollable) {
      const scrollOwner = page.locator('[data-home-widget="portfolio"] .home-widget-content');
      const scrollSelector = '[data-home-widget="portfolio"] .home-widget-content';
      await scrollOwner.scrollIntoViewIfNeeded();
      await scrollOwner.evaluate(node => node.scrollTo({ top: 0, behavior: 'instant' }));
      const box = await scrollOwner.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 600);
      await page.waitForFunction(selector => document.querySelector(selector).scrollTop > 0, scrollSelector);
      const controlsVisible = async selector => page.locator(selector).evaluate(node => {
        const box = node.getBoundingClientRect(), owner = node.closest('.home-widget-content').getBoundingClientRect();
        return box.top >= owner.top - 1 && box.bottom <= owner.bottom + 1;
      });
      assert(await controlsVisible('.today-portfolio-graph-picker'), name + ': wheel must reveal the graph selector');
      await page.locator('[data-home-widget="portfolio"]').screenshot({ path: resolve(output, name + '-wheel-graph.png') });
      await page.mouse.wheel(0, -600);
      await page.waitForFunction(selector => document.querySelector(selector).scrollTop === 0, scrollSelector);
      assert(await controlsVisible('.today-portfolio-panel > .today-module-open'), name + ': wheel return must reveal Charts');
      const session = await context.newCDPSession(page);
      await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
      try {
        const swipe = async direction => {
          const touch = distance => ({ x: box.x + box.width * .2, y: box.y + box.height * (direction < 0 ? .75 : .25) + distance * direction, id: 0, radiusX: 5, radiusY: 5, force: .7 });
          await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touch(0)] });
          for (const ratio of [.05, .12, .25, .4, .55]) {
            await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [touch(box.height * ratio)] });
            await page.evaluate(() => new Promise(resolveFrame => requestAnimationFrame(resolveFrame)));
          }
          await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        };
        await swipe(-1);
        await page.waitForFunction(selector => document.querySelector(selector).scrollTop > 0, scrollSelector);
        assert(await controlsVisible('.today-portfolio-graph-picker'), name + ': touch scroll must reveal the graph selector');
        await page.locator('[data-home-widget="portfolio"]').screenshot({ path: resolve(output, name + '-touch-graph.png') });
        await swipe(1);
        await page.waitForFunction(selector => document.querySelector(selector).scrollTop === 0, scrollSelector);
        assert(await controlsVisible('.today-portfolio-panel > .today-module-open'), name + ': touch return must reveal Charts');
      } finally {
        await session.send('Emulation.setTouchEmulationEnabled', { enabled: false });
        await session.detach();
      }
      assert.equal(await page.evaluate(() => window.__portfolioActionRoute), undefined, name + ': scrolling must not activate the outer portfolio surface');
      results.at(-1).scrollCheck = { wheel: true, touch: true, graphSelectorReachable: true, chartsReachable: true, stayedOnHome: true };
      await button.scrollIntoViewIfNeeded();
    }
    if (mode === 'chart' || ['techno', 'deep-sea', 'fantasy'].includes(theme)) {
      const frame = page.locator(layout === 'authored' ? '.today-portfolio-panel' : '[data-home-widget="portfolio"]');
      if (layout === 'authored' && await page.locator('.today-portfolio-context').count()) {
        await page.locator('.today-portfolio-context').evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
        results.at(-1).footerAboveDock = await page.locator('.today-portfolio-context').evaluate(node => node.getBoundingClientRect().bottom <= document.querySelector('[data-portrait-dock]').getBoundingClientRect().top + 1);
        if (!results.at(-1).footerAboveDock) failures.push(`${name}: Portfolio footer must be reachable above the dock`);
      }
      await frame.screenshot({ path: resolve(output, name + '.png') });
    }
    const checks = {
      'Open must remain on one line': geometry.lines === 1,
      'Open must fit inside its touch target': geometry.textFits,
      'Touch target must stay at least 72px': geometry.button.width >= 72 && geometry.button.height >= 72,
      'Portfolio action must fit its panel': geometry.button.left >= geometry.panel.left - 1 && geometry.button.right <= geometry.panel.right + 1,
      'Portfolio must stay within viewport width': geometry.panel.left >= -1 && geometry.panel.right <= width + 1,
      'Portfolio must not introduce viewport horizontal overflow': geometry.viewportOverflow <= 0,
      'Custom portfolio must not require horizontal scrolling': geometry.widgetHorizontalOverflow <= 1,
      'Portfolio content must not overflow horizontally': geometry.contentFits,
      'Graph and controls must not be clipped by a resized widget': geometry.graphFits,
      'Holding text must stay inside the widget': geometry.holdingTextFits,
      'Date scale must align with the plotted series': geometry.datesAligned,
      'Action must not overlap portfolio copy': !geometry.copyOverlap,
      'Portfolio balance must remain one readable amount': mode === 'empty' ? geometry.amountLines === 0 : geometry.amountLines === 1,
      'Holdings values must not overlap': geometry.holdingRows.every(row => !row.overlap),
      'Daily changes must remain visible at narrow widths': geometry.holdingRows.every(row => row.dailyChangeVisible),
      'Narrow holdings must put each daily change below its value': geometry.holdingsWidth > 480 || geometry.holdingRows.every(row => row.dailyChangeBelowValue),
      'Narrow graph selector must have its own full-width row': geometry.contentWidth > 480 || geometry.pickerSeparateRow,
      'Wall portfolio labels must be readable': layout !== 'authored' || width < 1000 || geometry.financialText.every(item => item.fontSize >= 18),
      'Populated data must render holdings': !['chart', 'allocation'].includes(mode) || geometry.holdingRows.length === 3,
      'Reported history must render a graph': mode !== 'chart' || geometry.visual === 'history',
      'Wall graph must retain its reading height': layout !== 'authored' || width < 1000 || mode !== 'chart' || geometry.chartHeight >= 111.5,
      'Allocation must remain visible without history': mode !== 'allocation' || geometry.visual === 'allocation'
    };
    for (const [message, pass] of Object.entries(checks)) if (!pass) failures.push(`${name}: ${message}`);
    await button.click();
    assert.equal(await page.evaluate(() => window.__portfolioActionRoute), 'robinhood', name + ': action must navigate to native portfolio');
  }
  assert.deepEqual(errors, [], 'Renderer errors');
  assert.deepEqual(blockedRequests, [], 'Unexpected external traffic');
  assert.deepEqual(failures, [], 'Portfolio action geometry');
  verdict = 'PASS';
} finally {
  await writeFile(resolve(output, 'results.json'), JSON.stringify({ verdict, results, failures, errors, blockedRequests }, null, 2));
  console.log(JSON.stringify({ verdict, cases: results.length, failures, errors, blockedRequests }));
  await browser?.close();
  await server.close();
}
