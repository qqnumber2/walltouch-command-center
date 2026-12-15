import assert from "node:assert/strict";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { chromium } from "playwright-core";

// Real PhotoMoment and production CSS, synthetic local SVGs only. Never opens
// the installed app, owner profile, personal photos, or a provider connection.
const root = resolve(import.meta.dirname, "..");
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head>
<body><div id="root"></div><script type="module">
import React from 'react';
import {createRoot} from 'react-dom/client';
import {PhotoMoment} from '/src/renderer/shell/today/modules/TodayModules.tsx';
import '/src/renderer/shell/today/compositions/living-canopy/living-canopy.css';
import '/src/renderer/shell/today/compositions/deep-space/deep-space.css';
import '/src/renderer/shell/today/compositions/fantasy/fantasy.css';
import '/src/renderer/shell/today/compositions/moonlit-archive/moonlit-archive.css';
import '/src/renderer/shell/home/home-widgets.css';
import '/src/renderer/shell/styles.css';
const svg = (w,h) => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><rect width="100%" height="100%" fill="#efd095"/><rect width="100%" height="30" fill="#dc4545"/><rect y="'+(h-30)+'" width="100%" height="30" fill="#337ab7"/></svg>');
const photo = {title:'Synthetic edge-to-edge photo',assetUrl:svg(400,600)};
const landscape = {...photo,assetUrl:svg(640,360)};
window.photoFitOpens = 0;
const moment = (className, image=photo) => React.createElement(PhotoMoment,{className,variant:'glass',photo:image,onOpen:()=>window.photoFitOpens++});
const custom = (height) => React.createElement('article',{className:'home-widget-card','data-home-widget':'photos','data-widget-height':height,id:'custom-'+height,style:{gridColumn:'span 2',gridRow:'span '+height}},React.createElement('div',{className:'home-widget-content'},moment('')));
createRoot(document.getElementById('root')).render(React.createElement('main',{style:{padding:'24px',background:'#294531','--wt-surface':'#294531','--wt-surfaceText':'#faf8eb','--wt-border':'#abb798'}},
  React.createElement('div',{id:'canopy',style:{width:'460px'}},moment('canopy-paper canopy-photo')),
  React.createElement('div',{id:'starfall',style:{width:'600px'}},moment('starfall-photo')),
  React.createElement('div',{id:'fantasy',style:{width:'460px'}},moment('skykeep-photo',landscape)),
  React.createElement('div',{id:'archive',style:{width:'460px'}},moment('archive-photo',landscape)),
  React.createElement('div',{className:'home-widgets-host'},React.createElement('div',{className:'home-widget-grid'},custom(2),custom(5)))));
</script></body></html>`;
const server = await createServer({ root, configFile: false, plugins: [react()], optimizeDeps: { include: ["react", "react-dom/client"] }, server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, appType: "custom" });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith("/__photo-fit")) return next();
  response.setHeader("Content-Type", "text/html");
  response.end(await server.transformIndexHtml(request.url, html));
});
let browser;
const results = [];
const failures = [];
try {
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: { width: 1080, height: 1920 }, serviceWorkers: "block" });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.origin === origin || url.protocol === "data:" ? route.continue() : route.abort("blockedbyclient");
  });
  const page = await context.newPage();
  page.on("pageerror", error => failures.push(error.message));
  await page.goto(`${origin}/__photo-fit`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.querySelectorAll('.today-photo-action img').length === 6 && [...document.querySelectorAll('.today-photo-action img')].every(image => image.complete && image.naturalWidth > 0));
  for (const id of ["canopy", "starfall", "fantasy", "archive", "custom-2", "custom-5"]) {
    const measurement = await page.locator(`#${id}`).evaluate(host => {
      const image = host.querySelector("img"), action = host.querySelector(".today-photo-action"), content = host.querySelector(".home-widget-content");
      const imageBounds = image.getBoundingClientRect(), actionBounds = action.getBoundingClientRect();
      return { id: host.id, fit: getComputedStyle(image).objectFit, width: imageBounds.width, height: imageBounds.height, actionHeight: actionBounds.height, contentHeight: content ? content.clientHeight - parseFloat(getComputedStyle(content).paddingTop) - parseFloat(getComputedStyle(content).paddingBottom) : null, clipped: imageBounds.top < actionBounds.top - 1 || imageBounds.bottom > actionBounds.bottom + 1, overflow: host.scrollWidth > host.clientWidth };
    });
    results.push(measurement);
    if (measurement.fit !== "contain") failures.push(`${id}: whole photo cropped by ${measurement.fit}`);
    if (measurement.clipped || measurement.overflow || measurement.height < 72) failures.push(`${id}: photo geometry clipped/too small`);
    if (measurement.contentHeight !== null && Math.abs(measurement.height - measurement.contentHeight) > 2) failures.push(`${id}: image height ${measurement.height} does not fill resized content ${measurement.contentHeight}`);
  }
  await page.locator("#custom-5 .today-photo-action").click();
  assert.equal(await page.evaluate(() => window.photoFitOpens), 1, "Photo still opens once when tapped");
  console.log(JSON.stringify({ results, failures }, null, 2));
  assert.deepEqual(failures, [], "Home photos must fit completely and follow resized cards");
} finally {
  await browser?.close();
  await server.close();
}
