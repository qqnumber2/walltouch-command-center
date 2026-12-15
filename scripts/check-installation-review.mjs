import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { chromium } from "playwright-core";

// Synthetic settings content, real review/components/styles; no desktop or provider access.
const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "artifacts/installation-review");
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shell/styles.css';import '/src/renderer/shell/design/typography.css';
import {InstallationReview} from '/src/renderer/shell/settings/InstallationReview.tsx';
import {ProvisioningView} from '/src/renderer/shell/setup/ProvisioningView.tsx';
import {GoogleConnectionTile} from '/src/renderer/shell/settings/GoogleConnectionTile.tsx';
import {ThemeRouteSurface} from '/src/renderer/shell/design/ThemeRouteSurface.tsx';
import {themeDefinitions} from '/src/renderer/shell/design/themeDefinitions.ts';
import {applyTheme} from '/src/renderer/shell/design/applyTheme.ts';
import {createProvisioningState} from '/src/shared/provisioning.ts';
const theme=new URLSearchParams(location.search).get('theme');
applyTheme(document.documentElement,themeDefinitions.find(entry=>entry.id===theme).palettes.day);
window.setupCalls=0;const noop=async()=>{};
const state={...createProvisioningState('test','2026-09-09T16:00:00Z'),resumeStepId:'preflight',ready:false};
const check=async()=>{window.setupCalls++;return state;};
const api={runProvisioningStep:check,repairProvisioning:check,retryProvisioningStep:check,searchWeatherLocations:async()=>[],openProvisioningSettings:noop,exportProvisioningReport:async()=>({status:'canceled'})};
const connection={account:{state:'connected',accountLabel:'Sample account',updatedAt:null},calendar:{state:'live',updatedAt:'2026-09-09T16:00:00Z'},tasks:{state:'live',updatedAt:'2026-09-09T16:00:00Z'},selectedCalendarIds:[],selectedTaskListIds:[]};
const actions={configureClientId:noop,importCredentials:noop,connect:noop,cancel:noop,refresh:noop,disconnect:noop,setCalendarSelection:noop,setTaskListSelection:noop};
function Probe(){const [open,setOpen]=React.useState(false);return React.createElement('main',{className:'shell','data-interface-version':'2','data-visual-theme':theme,style:{overflowY:'auto',padding:24}},
React.createElement(ThemeRouteSurface,{theme,route:'settings',label:'Settings'},
React.createElement(GoogleConnectionTile,{snapshot:connection,actions}),
open&&React.createElement(InstallationReview,{recoveryActive:false,onClose:()=>setOpen(false)},React.createElement(ProvisioningView,{initialState:state,api,mode:'repair',onLaunch:()=>setOpen(false)})),
React.createElement('button',{className:'secondary-button',onClick:()=>setOpen(true)},'Check installation')));}
createRoot(document.getElementById('root')).render(React.createElement(Probe));
</script></body></html>`;
const server = await createServer({ root, configFile: false, plugins: [react()], server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, appType: "custom" });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith("/__installation-review")) return next();
  response.setHeader("Content-Type", "text/html");
  response.end(await server.transformIndexHtml(request.url, html));
});
let browser;
const cases = [], errors = [];
try {
  await mkdir(output, { recursive: true });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === "data:") return route.continue();
    errors.push("Unexpected external request");
    return route.abort();
  });
  for (const theme of ["open-house", "colorful"]) for (const width of [720, 1440]) {
    await page.setViewportSize({ width, height: 1280 });
    await page.goto(origin + "/__installation-review?theme=" + theme);
    const check = page.getByRole("button", { name: "Check installation", exact: true });
    await check.waitFor();
    assert.equal(await page.getByRole("heading", { name: "Installation check", exact: true }).count(), 0);
    const closedHeight = await page.locator("main.shell").first().evaluate(element => element.scrollHeight);
    await check.click();
    const review = page.getByRole("region", { name: "Installation review", exact: true });
    await review.waitFor();
    assert(await review.evaluate(element => document.activeElement === element), "Review did not receive focus");
    const close = page.getByRole("button", { name: "Close installation check", exact: true });
    const bounds = await close.boundingBox();
    assert(bounds.y >= 0 && bounds.y + bounds.height <= 1280 && bounds.height >= 72, "Close control is hidden or undersized: " + JSON.stringify(bounds));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Horizontal overflow");
    await page.screenshot({ path: resolve(output, theme + "-" + width + "-open.png") });
    await close.click();
    assert(await check.evaluate(element => document.activeElement === element), "Focus did not return to trigger");
    assert.equal(await page.locator("main.shell").first().evaluate(element => element.scrollHeight), closedHeight);
    assert.equal(await page.evaluate(() => window.setupCalls), 0, "Review ran checks without an explicit action");
    cases.push({ theme, width, closedHeight, closeControl: bounds, verdict: "PASS" });
  }
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, "results.json"), JSON.stringify({ cases, errors }, null, 2));
  console.log(JSON.stringify({ verdict: "PASS", cases: cases.length, errors }));
} finally {
  await browser?.close();
  await server.close();
}
