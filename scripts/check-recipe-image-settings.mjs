import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { chromium } from "playwright-core";

// Isolated synthetic API and a fresh headless context: no accounts or provider traffic.
const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "artifacts/recipe-image-settings");
const themes = ["open-house", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"];
const screenshotThemes = new Set(["open-house", "colorful", "deep-space"]);
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head>
<body><div id="root"></div><script type="module">
import React from 'react';
import {createRoot} from 'react-dom/client';
import '/src/renderer/shell/styles.css';
import '/src/renderer/shell/design/typography.css';
import {ThemeRouteSurface} from '/src/renderer/shell/design/ThemeRouteSurface.tsx';
import {RecipeImageSettings} from '/src/renderer/shell/settings/RecipeImageSettings.tsx';
import {themeDefinitions} from '/src/renderer/shell/design/themeDefinitions.ts';
import {applyTheme} from '/src/renderer/shell/design/applyTheme.ts';
const theme = new URLSearchParams(location.search).get('theme') || 'open-house';
const route = new URLSearchParams(location.search).get('route') === 'recipes' ? 'recipes' : 'settings';
const definition = themeDefinitions.find(entry => entry.id === theme);
applyTheme(document.documentElement, definition.palettes[theme === 'colorful' ? 'day' : 'night']);
window.recipeImageProbe = {reads:0,savedKeys:[],setupClicks:0,changes:0};
const api = {
  getRecipeImageSettings: async () => { window.recipeImageProbe.reads++; return {configured:false,source:'none'}; },
  configureRecipeImageKey: async key => { window.recipeImageProbe.savedKeys.push(key); return {configured:key!==null,source:key===null?'none':'saved'}; },
  openRecipeImageSetup: async () => { window.recipeImageProbe.setupClicks++; }
};
createRoot(document.getElementById('root')).render(
  React.createElement('main',{className:'shell','data-interface-version':'2','data-visual-theme':theme,style:{padding:'24px',overflowY:'auto',background:"url('/src/renderer/assets/themes/"+theme+"/base.webp') center/cover fixed"}},
    React.createElement(ThemeRouteSurface,{theme,route,label:route === 'recipes' ? 'Recipes' : 'Settings'},
      React.createElement('div',{className:route === 'recipes' ? 'recipes-page' : 'settings-scroll-stack'},
        React.createElement(RecipeImageSettings,{api,onChanged:()=>{window.recipeImageProbe.changes++;}})))));
</script></body></html>`;

const server = await createServer({
  root,
  configFile: false,
  plugins: [react()],
  optimizeDeps: { include: ["react", "react-dom/client"] },
  server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
  appType: "custom"
});
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith("/__recipe-image-settings")) return next();
  response.setHeader("Content-Type", "text/html");
  response.end(await server.transformIndexHtml(request.url, html));
});

async function inspectLayout(page, state) {
  return page.locator(".recipe-image-settings").evaluate((panel, panelState) => {
    const box = panel.getBoundingClientRect();
    const controls = [...panel.querySelectorAll("button, input")].map(control => {
      const rect = control.getBoundingClientRect();
      return { kind: control.tagName.toLowerCase(), label: control.tagName === "INPUT" ? "SerpApi key" : control.textContent.trim(), width: rect.width, height: rect.height };
    });
    return {
      state: panelState,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
      panelOverflow: panel.scrollWidth > panel.clientWidth,
      panelBounds: { x: box.x, y: box.y, width: box.width, height: box.height },
      controls
    };
  }, state);
}

function assertLayout(theme, layout) {
  assert.equal(layout.horizontalOverflow, false, `${theme}/${layout.state}: document horizontal overflow`);
  assert.equal(layout.panelOverflow, false, `${theme}/${layout.state}: panel horizontal overflow`);
  for (const control of layout.controls) {
    assert(control.height >= 72 && control.width >= 72, `${theme}/${layout.state}: ${control.label} is ${control.width}x${control.height}; expected at least 72x72`);
  }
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
  for (const route of ["settings", "recipes"]) {
  for (const theme of themes) {
    const contextLabel = `${theme}/${route}`;
    const result = { theme, route, states: [], behavior: null };
    results.push(result);
    try {
      await page.goto(`${origin}/__recipe-image-settings?theme=${theme}&route=${route}`, { waitUntil: "networkidle" });
      await page.getByText("Add a SerpApi key once to find an image for each recipe title.", { exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.locator(".recipe-image-settings input").count(), 0, `${theme}: initial setup is collapsed`);
      assert.equal(await page.evaluate(() => window.recipeImageProbe.setupClicks), 0, `${theme}: mounting must not open an external page`);
      result.states.push(await inspectLayout(page, "collapsed"));
      assertLayout(contextLabel, result.states.at(-1));

      await page.getByRole("button", { name: "Set up recipe images", exact: true }).click();
      const keyInput = page.getByLabel("SerpApi key", { exact: true });
      await keyInput.waitFor();
      assert.equal(await keyInput.getAttribute("type"), "password");
      assert.equal(await page.evaluate(() => window.recipeImageProbe.setupClicks), 0, `${theme}: expanding must not open an external page`);
      result.states.push(await inspectLayout(page, "expanded"));
      assertLayout(contextLabel, result.states.at(-1));
      if (screenshotThemes.has(theme)) await page.screenshot({ path: resolve(output, `${theme}${route === "recipes" ? "-recipes" : ""}-expanded.png`), fullPage: true });

      const syntheticKey = `synthetic-recipe-key-${theme}`;
      await keyInput.fill(syntheticKey);
      assert.equal(await page.evaluate(() => window.recipeImageProbe.setupClicks), 0, `${theme}: filling must not open an external page`);
      await page.getByRole("button", { name: "Save recipe image key", exact: true }).click();
      await page.getByText("Key saved on this PC. The next image lookup will verify access.", { exact: true }).waitFor();
      assert.equal(await keyInput.inputValue(), "", `${theme}: saving clears the key field`);
      const saved = await page.evaluate(() => window.recipeImageProbe);
      assert.deepEqual(saved.savedKeys, [syntheticKey], `${theme}: save calls the synthetic API with the exact entered key`);
      assert.equal(saved.changes, 1, `${theme}: save notifies the parent once`);
      assert.equal(saved.setupClicks, 0, `${theme}: saving must not open an external page`);
      result.states.push(await inspectLayout(page, "saved"));
      assertLayout(contextLabel, result.states.at(-1));

      await page.getByRole("button", { name: "Get SerpApi key — opens browser", exact: true }).click();
      await page.waitForFunction(() => window.recipeImageProbe.setupClicks === 1);
      await page.getByRole("button", { name: "Hide recipe image setup", exact: true }).click();
      assert.equal(await keyInput.count(), 0, `${theme}: closing setup removes the key input`);
      assert.equal(await page.getByRole("button", { name: "Manage recipe images", exact: true }).count(), 1);
      result.behavior = { exactKeySaved: true, keyCleared: true, changedOnce: true, setupOnlyAfterExplicitClick: true, collapseRestored: true };
    } catch (error) {
      failures.push({ theme, route, message: error.message });
      await page.screenshot({ path: resolve(output, `${theme}-${route}-failure.png`), fullPage: true }).catch(() => undefined);
    }
  }
  }
  const verdict = failures.length || errors.length || blockedRequests.length ? "FAIL" : "PASS";
  await writeFile(resolve(output, "results.json"), JSON.stringify({ viewport: { width: 720, height: 1280 }, results, rendererErrors: errors, blockedRequests, failures, verdict }, null, 2));
  console.log(JSON.stringify({ themes: themes.length, routeContexts: results.length, states: results.reduce((count, result) => count + result.states.length, 0), failures, rendererErrors: errors, blockedRequests, verdict }));
  assert.deepEqual(failures, [], "Recipe image settings visual or behavior failures");
  assert.deepEqual(errors, [], "Renderer errors");
  assert.deepEqual(blockedRequests, [], "Unexpected external requests");
} finally {
  await browser?.close();
  await server.close();
}
