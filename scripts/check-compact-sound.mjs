import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { chromium } from "playwright-core";

// Real preference component/styles, synthetic settings, no account or desktop access.
const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "artifacts/compact-sound");
const html = `<!doctype html><html><head><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shell/styles.css';import '/src/renderer/shell/design/typography.css';
import {SoundSettingsControl} from '/src/renderer/shell/App.tsx';
import {ThemeRouteSurface} from '/src/renderer/shell/design/ThemeRouteSurface.tsx';
import {themeDefinitions} from '/src/renderer/shell/design/themeDefinitions.ts';
import {applyTheme} from '/src/renderer/shell/design/applyTheme.ts';
import {defaultSettings} from '/src/shared/contracts.ts';
const theme=new URLSearchParams(location.search).get('theme');
applyTheme(document.documentElement,themeDefinitions.find(entry=>entry.id===theme).palettes.day);
window.saved=[];window.failNext=true;
const update=async(patch)=>{if(window.failNext){window.failNext=false;throw Error('test write failure');}window.saved.push(patch);};
createRoot(document.getElementById('root')).render(React.createElement('main',{className:'shell','data-interface-version':'2',style:{padding:24}},
React.createElement(ThemeRouteSurface,{theme,route:'settings',label:'Settings'},
React.createElement(SoundSettingsControl,{settings:{...defaultSettings,soundFeedback:'subtle'},onUpdate:update}))));
</script></body></html>`;
const server = await createServer({ root, configFile: false, plugins: [react()], server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, appType: "custom" });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith("/__compact-sound")) return next();
  response.setHeader("Content-Type", "text/html");
  response.end(await server.transformIndexHtml(request.url, html));
});
let browser;
try {
  await mkdir(output, { recursive: true });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.origin === origin || url.protocol === "data:" ? route.continue() : route.abort();
  });
  for (const theme of ["open-house", "colorful", "deep-space"]) for (const width of [720, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(origin + "/__compact-sound?theme=" + theme);
    const group = page.getByRole("radiogroup", { name: "Sound feedback" });
    await group.waitFor();
    const card = page.getByRole("heading", { name: "Sound feedback" }).locator("xpath=../..");
    const bounds = await card.boundingBox();
    assert(bounds.height <= 110, "Sound row too tall: " + JSON.stringify(bounds));
    assert(await group.getByRole("radio", { name: "Subtle" }).isChecked(), "Saved preference was lost");
    for (const option of await group.locator("label").all()) assert((await option.boundingBox()).height >= 72, "Touch target shrank");
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Horizontal overflow");
    await page.screenshot({ path: resolve(output, `${theme}-${width}.png`) });
    await group.getByRole("radio", { name: "Off" }).check();
    await page.getByRole("alert").waitFor();
    await page.getByRole("button", { name: "Retry sound setting" }).click();
    await page.getByRole("alert").waitFor({ state: "detached" });
    assert.deepEqual(await page.evaluate(() => window.saved), [{ soundFeedback: "off" }]);
    console.log(JSON.stringify({ theme, width, height: bounds.height, savedPreferenceAndRetry: "PASS" }));
  }
  assert.deepEqual(errors, []);
} finally { await browser?.close(); await server.close(); }
