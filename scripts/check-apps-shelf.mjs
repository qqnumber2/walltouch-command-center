import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { chromium } from "playwright-core";

// Real source components/catalog; only preferences and launch callbacks are synthetic.
// No shell bridge, accounts, remote providers, or launch capabilities enter this preview.
const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "artifacts/apps-shelf");
const themes = ["open-house", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"];
const screenshotThemes = new Set(["open-house", "colorful", "deep-space"]);
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head>
<body><div id="root"></div><script type="module">
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
// App imports DockBar/Pressable then PortraitShell then AppsShelf; main imports global styles last.
import '/src/renderer/shared/interaction/interaction.css';
import {ThemeRouteSurface} from '/src/renderer/shell/design/ThemeRouteSurface.tsx';
import '/src/renderer/shell/design/typography.css';
import '/src/renderer/shell/design/portrait.css';
import {AppsShelf} from '/src/renderer/shell/destinations/AppsShelf.tsx';
import '/src/renderer/shell/styles.css';
import {applicationCatalog} from '/src/shared/applications.ts';
import {themeDefinitions} from '/src/renderer/shell/design/themeDefinitions.ts';
import {applyTheme} from '/src/renderer/shell/design/applyTheme.ts';
const theme = new URLSearchParams(location.search).get('theme') || 'open-house';
const definition = themeDefinitions.find(entry => entry.id === theme);
applyTheme(document.documentElement, definition.palettes[theme === 'colorful' ? 'day' : 'night']);
window.appsShelfProbe = {saved:[],navigations:[],launches:[]};
window.appsShelfEvents = [];
for (const type of ['pointerdown','pointerup','pointercancel','click','blur','lostpointercapture']) window.addEventListener(type,event=>{ const button=event.target.closest?.('button'); const entry={type,target:event.target===window?'window':event.target.tagName,label:button?.getAttribute('aria-label')||button?.textContent,detail:event.detail,x:event.clientX,y:event.clientY,pointerId:event.pointerId,prevented:event.defaultPrevented,owner:button?.dataset.wtContactOwner,disabled:button?.disabled}; window.appsShelfEvents.push(entry); setTimeout(()=>{entry.afterState=button?.dataset.pointerState;},0); },true);
function Preview() {
  const [preferences,setPreferences] = useState({pinnedIds:[],hiddenIds:[]});
  return React.createElement('main',{className:'shell','data-interface-version':'2','data-visual-theme':theme,'data-portrait-layout':'grid',style:{padding:'18px','--wt-portrait-control-band':'84px','--wt-portrait-gap':'12px',background:"url('/src/renderer/assets/themes/"+theme+"/base.webp') center/cover fixed"}},
    React.createElement(ThemeRouteSurface,{theme,route:'apps',label:'Apps'},
      React.createElement(AppsShelf,{catalog:{applications:applicationCatalog},preferences,
        onUpdatePreferences:async next=>{window.appsShelfProbe.saved.push(next);setPreferences(next);},
        onNavigate:id=>window.appsShelfProbe.navigations.push(id),
        onLaunchApplication:id=>window.appsShelfProbe.launches.push(id)})));
}
createRoot(document.getElementById('root')).render(React.createElement(Preview));
</script></body></html>`;

const server = await createServer({ root, configFile: false, plugins: [react()], optimizeDeps: { include: ["react", "react-dom/client"] }, server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, appType: "custom" });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith("/__apps-shelf")) return next();
  response.setHeader("Content-Type", "text/html");
  response.end(await server.transformIndexHtml(request.url, html));
});

async function inspectLayout(page, state) {
  return page.locator(".apps-shelf").evaluate((panel, state) => {
    const route = panel.closest(".theme-route-surface");
    const describe = node => {
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return { width: rect.width, height: rect.height, background: style.backgroundColor, borderRadius: style.borderRadius, padding: style.padding, display: style.display };
    };
    return {
      state,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
      panelOverflow: panel.scrollWidth > panel.clientWidth,
      routeOverflow: route.scrollWidth > route.clientWidth,
      shelf: describe(panel), card: describe(panel.querySelector(".apps-shelf-item")), route: describe(route),
      controls: [...panel.querySelectorAll("button")].map(control => ({ label: control.getAttribute("aria-label") || control.textContent.trim(), ...describe(control) })),
      stylesheetOrder: [...document.querySelectorAll("style[data-vite-dev-id]")].map(style => style.dataset.viteDevId.replaceAll("\\\\", "/").split("/src/").at(-1))
    };
  }, state);
}

function assertLayout(theme, layout) {
  for (const key of ["horizontalOverflow", "panelOverflow", "routeOverflow"]) assert.equal(layout[key], false, `${theme}/${layout.state}: ${key}`);
  assert.equal(layout.shelf.display, "grid", `${theme}: production portrait layout must be active`);
  for (const control of layout.controls) assert(control.width >= 72 && control.height >= 72, `${theme}/${layout.state}: ${control.label} is ${control.width}x${control.height}; expected >=72x72`);
}

let browser;
const results = [];
const errors = [];
const blockedRequests = [];
const failures = [];
try {
  await mkdir(output, { recursive: true });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: { width: 720, height: 1280 }, serviceWorkers: "block" });
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === "data:") return route.continue();
    blockedRequests.push(url.origin + url.pathname);
    await route.abort("blockedbyclient");
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  for (const theme of themes) {
    const result = { theme, states: [], behavior: null };
    results.push(result);
    try {
      await page.goto(`${origin}/__apps-shelf?theme=${theme}`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Customize apps", exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      result.states.push(await inspectLayout(page, "normal"));
      assertLayout(theme, result.states.at(-1));
      if (screenshotThemes.has(theme)) await page.screenshot({ path: resolve(output, `${theme}-normal.png`), fullPage: true });

      await page.getByRole("button", { name: "Customize apps", exact: true }).click();
      result.states.push(await inspectLayout(page, "customize"));
      assertLayout(theme, result.states.at(-1));
      assert.equal(await page.locator(".apps-shelf-launch").count(), 0, "Customization exposes no launch controls");
      if (screenshotThemes.has(theme)) await page.screenshot({ path: resolve(output, `${theme}-customize.png`), fullPage: true });
      await page.getByRole("button", { name: "Hide Recipes", exact: true }).click();
      await page.getByRole("button", { name: "Show Recipes", exact: true }).waitFor();
      await page.getByRole("button", { name: "Done", exact: true }).click();
      assert.equal(await page.getByRole("button", { name: "Recipes", exact: true }).count(), 0, "Hidden recipe launch removed");
      await page.getByRole("button", { name: "Customize apps", exact: true }).click();
      await page.getByRole("button", { name: "Show Recipes", exact: true }).click();
      await page.getByRole("button", { name: "Hide Recipes", exact: true }).waitFor();
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await page.getByRole("button", { name: "Recipes", exact: true }).waitFor();
      await page.getByRole("button", { name: "Customize apps", exact: true }).click();
      await page.getByRole("button", { name: "Pin Recipes", exact: true }).click();
      await page.getByRole("button", { name: "Unpin Recipes", exact: true }).waitFor();
      await page.getByRole("button", { name: "Done", exact: true }).click();
      assert.equal(await page.locator(".apps-shelf-launch").first().innerText(), "Recipes", "Pinned Recipes is first");
      const beforeLaunch = await page.evaluate(() => window.appsShelfProbe);
      assert.deepEqual(beforeLaunch.launches, [], "Customization must not launch applications");
      assert.deepEqual(beforeLaunch.navigations, [], "Customization must not navigate");
      assert.equal(beforeLaunch.saved.length, 3, "Hide, show, and pin save once each");
      await page.getByRole("button", { name: "Google Calendar website", exact: true }).click();
      assert.deepEqual(await page.evaluate(() => window.appsShelfProbe.launches), ["google-calendar-web"], "Only explicit website tap requests a launch");
      result.behavior = { hideRemovedLaunch: true, showRestoredLaunch: true, pinMovedRecipesFirst: true, customizationNeverLaunched: true, explicitWebsiteLaunchCount: 1 };
    } catch (error) {
      failures.push({ theme, message: error.message, probe: await page.evaluate(() => window.appsShelfProbe), events: await page.evaluate(() => window.appsShelfEvents) });
      console.error(JSON.stringify(failures.at(-1)));
      await page.screenshot({ path: resolve(output, `${theme}-failure.png`), fullPage: true }).catch(() => undefined);
      break;
    }
  }
  const verdict = failures.length || errors.length || blockedRequests.length ? "FAIL" : "PASS";
  await writeFile(resolve(output, "results.json"), JSON.stringify({ viewport: { width: 720, height: 1280 }, results, rendererErrors: errors, blockedRequests, failures, verdict }, null, 2));
  console.log(JSON.stringify({ themes: themes.length, states: results.reduce((count, result) => count + result.states.length, 0), failures, rendererErrors: errors, blockedRequests, verdict }));
  assert.deepEqual(failures, [], "Apps shelf visual or behavior failures");
  assert.deepEqual(errors, [], "Renderer errors");
  assert.deepEqual(blockedRequests, [], "Unexpected external requests");
} finally {
  await browser?.close();
  await server.close();
}
