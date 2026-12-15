import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";

// Isolated renderer check: no user profile, credentials, provider calls, or installed-app restart.
const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "artifacts/motion-preview");
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><style>*{box-sizing:border-box}html,body,#root{margin:0;min-height:100%;}#root{height:100vh;}button,input{font:inherit}</style></head><body><div id="root"></div><script type="module">
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';
import '/src/renderer/shell/design/portrait.css';
import { todayCompositionRegistry } from '/src/renderer/shell/today/compositions/compositionRegistry.ts';
import { buildTodayViewModel } from '/src/renderer/shell/today/TodayViewModel.ts';
import { todayProofNow, todayProofSnapshot } from '/src/renderer/shell/today/TodayProofFixture.ts';
import { todayMotionState } from '/src/renderer/shell/today/todayMotionState.ts';
const theme = new URLSearchParams(location.search).get('theme');
document.body.style.background = "url('/src/renderer/assets/themes/" + theme + "/base.webp') center/cover fixed";
// Explicit synthetic allocation: the shared fixture has no historical prices or asset balances.
const snapshot = structuredClone(todayProofSnapshot);
snapshot.today.portfolio.assetClassValues = [{assetClass:'Stocks',value:60000},{assetClass:'Cash',value:40000}];
const baseModel = buildTodayViewModel({now:todayProofNow,snapshot,photoAssetOverride:'/src/renderer/assets/themes/open-house/family-photo.webp'});
const model = baseModel;
const interactions = {openRoute(){},selectCalendarItem(){},selectTaskItem(){},selectHeadline(){},toggleTask(){}};
const motion = todayMotionState({weather:todayProofSnapshot.today.weather.category,spotify:{hasCurrentItem:false,playbackState:'stopped'},refresh:'idle'});
const composition = React.createElement(todayCompositionRegistry[theme].Component,{model,interactions,motion});
const scrollCheck = new URLSearchParams(location.search).has('scroll');
createRoot(document.getElementById('root')).render(scrollCheck ? React.createElement('div',{'data-interface-version':'2',style:{height:'100%'}},React.createElement('section',{className:'today-canvas'},composition)) : composition);
</script></body></html>`;
const server = await createServer({
  root, configFile: false, plugins: [react()],
  optimizeDeps: { include: ["react", "react-dom/client"] },
  server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
  appType: "custom"
});
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith("/__motion-preview")) return next();
  response.setHeader("Content-Type", "text/html");
  response.end(await server.transformIndexHtml(request.url, html));
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 720, height: 1280 }, reducedMotion: "no-preference" });
  await mkdir(output, { recursive: true });
  const errors = [];
  page.on("pageerror", (error) => { errors.push(error.message); console.error(error.message); });
  page.on("console", (message) => { if (message.type() === "error") console.error(message.text()); });
  page.setDefaultTimeout(15000);
  const results = [];
  const layers = { 'open-house':'.gallery-daylight-layer', colorful:'.prism-light-violet', 'deep-space':'.starfall-trail-a', techno:'.forge-conduit', 'signal-lattice':'.lattice-packet', 'deep-sea':'.abyssal-current i', bathysphere:'.bathysphere-sonar i', fantasy:'.skykeep-cloud-layer', 'moonlit-archive':'.archive-astrolabe-layer', nature:'.wildheart-mist', 'living-canopy':'.canopy-foliage' };
  const selectedThemes = process.argv[2]?.split(',');
  for (const [theme, layer] of Object.entries(layers).filter(([theme])=>!selectedThemes || selectedThemes.includes(theme))) {
    const selector = layer;
    await page.setViewportSize({width:720,height:1280});
    await page.goto(`${server.resolvedUrls.local[0]}__motion-preview?theme=${theme}`);
    await page.locator(selector).first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    const before = await page.locator(selector).first().evaluate((element) => ({ transform: getComputedStyle(element).transform, time: element.getAnimations()[0]?.currentTime }));
    await page.waitForTimeout(900);
    const after = await page.locator(selector).first().evaluate((element) => ({ transform: getComputedStyle(element).transform, time: element.getAnimations()[0]?.currentTime, pointerEvents: getComputedStyle(element).pointerEvents }));
    assert.notEqual(before.transform, after.transform, `${theme}: rendered transform must advance`);
    assert(after.time > before.time, `${theme}: animation clock must advance`);
    assert.equal(after.pointerEvents, "none");
    const layouts = [];
    for (const width of [720,1440]) {
      await page.setViewportSize({width,height:width*16/9});
      layouts.push(await page.locator('.today-composition').evaluate((element) => ({width:innerWidth,height:innerHeight,contentHeight:Math.round(element.getBoundingClientRect().height),horizontalOverflow:document.documentElement.scrollWidth>innerWidth,buttons:[...element.querySelectorAll('button')].length})));
      await page.screenshot({ path: resolve(output, `${theme}-${width}.png`),fullPage:true });
      if (theme === 'colorful') {
        const prism = await page.locator('.prism-daybook').evaluate(element => {
          const status = element.querySelector('.prism-horizon-cell-later .today-compact-state').getBoundingClientRect();
          const entry = element.querySelector('.prism-horizon-cell-later .today-entry-copy').getBoundingClientRect();
          const visual = element.querySelector('.today-portfolio-visual');
          const allocation = visual?.querySelector('.today-portfolio-allocation-bar');
          return {
            statusOverlapsEntry: status.top < entry.bottom && status.bottom > entry.top,
            chartHeight: visual?.getBoundingClientRect().height ?? null,
            allocationLabel: allocation?.getAttribute('aria-label'),
            allocationWidths: allocation ? [...allocation.children].map(segment => segment.style.width) : [],
            stockCharts: element.querySelectorAll('.portfolio-sparkline').length
          };
        });
        assert.equal(prism.statusOverlapsEntry, false, `Prism ${width}: connection status must not overlap the appointment`);
        assert.equal(prism.allocationLabel, 'Asset allocation: Stocks 60%, Cash 40%');
        assert.deepEqual(prism.allocationWidths, ['60%', '40%']);
        assert.equal(prism.stockCharts, 0, 'Balance-only fixture must not invent stock-price history');
        assert(prism.chartHeight > 0 && prism.chartHeight <= width * 16 / 9 * .1, `Prism ${width}: portfolio visual must be visible and must not expand into a tall panel`);
      }
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await page.locator(selector).first().evaluate((element) => element.getAnimations().length), 0, `${theme}: reduced motion stops ambient layer`);
    assert.equal(await page.locator(".today-weather-condition svg").evaluate((element) => element.getAnimations().length), 0, `${theme}: reduced motion stops weather symbol`);
    await page.emulateMedia({ reducedMotion: "no-preference", forcedColors: "active" });
    assert.equal(await page.locator(selector).first().evaluate((element) => element.getAnimations().length), 0, `${theme}: forced colors stops ambient layer`);
    await page.emulateMedia({ forcedColors: "none" });
    assert(layouts.every(layout=>!layout.horizontalOverflow), `${theme}: no horizontal overflow`);
    results.push({ theme, animated: true, reducedMotion: "static", forcedColors: "static", layouts });
    console.log(JSON.stringify(results.at(-1)));
  }
  assert.deepEqual(errors, [], "renderer errors");
  await page.setViewportSize({width:720,height:1280});
  await page.goto(`${server.resolvedUrls.local[0]}__motion-preview?theme=colorful&scroll=1`);
  await page.locator('.today-canvas .today-composition').waitFor();
  await page.locator('.today-canvas').hover();
  await page.mouse.wheel(0,600);
  await page.waitForTimeout(250);
  const scroll = await page.locator('.today-canvas').evaluate(element=>({top:element.scrollTop,touchAction:getComputedStyle(element).touchAction,overflowY:getComputedStyle(element).overflowY}));
  assert(scroll.top>0,'populated Home must remain scrollable instead of clipping lower controls');
  assert.equal(scroll.touchAction,'pan-y');
  assert.equal(scroll.overflowY,'auto');
  await writeFile(resolve(output,'results.json'),JSON.stringify({results,scroll},null,2));
  console.log(JSON.stringify({scroll,rendererErrors:errors.length}));
} finally {
  await browser?.close();
  await server.close();
}
