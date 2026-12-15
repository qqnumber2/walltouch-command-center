import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

// Real CSS cascade at wall and compact sizes. Layout/content verification is
// separate: check-installed-app's connected theme tour captures the real DOM.
const base = new URL('../src/renderer/shell/today/', import.meta.url);
const shared = (await readFile(new URL('today-shared.css', base), 'utf8'))
  .replace(/@import "\.\.\/design\/typography.css";/, '');
const wall = await readFile(new URL('wall-reading.css', base), 'utf8');
assert(shared.includes('@import "./wall-reading.css";'), 'Wall scale must be included in the shipping shared stylesheet');
const beforeCss = shared.replace('@import "./wall-reading.css";', '');
const afterCss = shared.replace('@import "./wall-reading.css";', wall);
let themeCss = '';
for (const directory of await readdir(new URL('compositions/', base), { withFileTypes: true })) {
  if (!directory.isDirectory()) continue;
  for (const name of await readdir(new URL(`compositions/${directory.name}/`, base))) {
    if (name.endsWith('.css')) themeCss += await readFile(new URL(`compositions/${directory.name}/${name}`, base), 'utf8');
  }
}
const roots = ['gallery-dashboard', 'gallery-dashboard gallery-two-dashboard', 'prism-daybook', 'forge-operations', 'starfall-command', 'abyssal-observatory', 'skykeep-briefing', 'wildheart-sanctuary', 'lattice-instrument', 'bathysphere-console', 'archive-daybook', 'canopy-atrium'];
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  const measurements = [];
  for (const [width, height] of [[720, 1280], [1440, 2512]]) {
    await page.setViewportSize({ width, height });
    for (const root of roots) {
      const fixture = `<section class="today-composition ${root}"><section class="today-module ${root === 'prism-daybook' ? 'prism-daybook-section' : ''}"><h2 class="today-module-heading">Agenda</h2><div class="today-entry-copy"><strong>Household appointment with a long title</strong><small>Thursday · 11:30 AM</small></div><p class="today-compact-state">Calendar live</p></section><section class="${root === 'bathysphere-console' ? 'bathysphere-readouts' : ''}"><div class="today-portfolio-copy"><span>Total portfolio</span><strong>$12,345</strong><small>+1.2% today</small></div><div class="today-weather-unavailable">Choose your weather location</div></section><button class="today-photo-action"><span>Weekend photos</span></button></section>`;
      const measure = async css => {
        await page.setContent(`<style>${css}${themeCss}</style>${fixture}`);
        return page.evaluate(() => Object.fromEntries(['strong', 'small', '.today-module-heading', '.today-compact-state', '.today-portfolio-copy > span', '.today-portfolio-copy small', '.today-weather-unavailable', '.today-photo-action span'].map(selector => [selector, parseFloat(getComputedStyle(document.querySelector(selector)).fontSize)])));
      };
      const before = await measure(beforeCss);
      const after = await measure(afterCss);
      if (width === 720 || root.startsWith('gallery-dashboard')) assert.deepEqual(after, before, `${root} ${width}: preserved scale changed`);
      else {
        assert(after.strong >= 26 && after.small >= 22 && after['.today-module-heading'] >= 24, `${root}: wall text remains undersized: ${JSON.stringify(after)}`);
        assert(after['.today-compact-state'] >= 22, `${root}: provider status remains undersized`);
        for (const selector of ['.today-portfolio-copy > span', '.today-portfolio-copy small', '.today-weather-unavailable', '.today-photo-action span']) assert(after[selector] >= 22, `${root}: ${selector} remains undersized (${after[selector]}px)`);
      }
      measurements.push({ root, width, ...after });
    }
  }
  console.log(JSON.stringify({ verdict: 'PASS', measurements }));
} finally {
  await browser.close();
}
