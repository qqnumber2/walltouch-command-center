import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

// Small real-browser CSS check; no provider data, app launch or screenshot.
const base = new URL('../src/renderer/shell/today/compositions/open-house/', import.meta.url);
const css = (await Promise.all(['open-house.css', 'gallery-two.css'].map(file => readFile(new URL(file, base), 'utf8')))).join('\n');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  for (const [width, height, heroMin, clockMin] of [[720, 1280, 260, 110], [1440, 2560, 580, 210]]) {
    await page.setViewportSize({ width, height });
    await page.setContent('<style>body{margin:0}</style><section class="gallery-dashboard gallery-two-dashboard"><header class="gallery-hero"><div class="today-hero-clock"><time>6:20</time></div></header></section>');
    await page.addStyleTag({ content: css });
    const size = await page.evaluate(() => ({
      hero: document.querySelector('.gallery-hero').getBoundingClientRect().height,
      clock: parseFloat(getComputedStyle(document.querySelector('time')).fontSize)
    }));
    assert(size.hero >= heroMin, `${width}×${height}: Gallery 2 hero collapsed to ${size.hero}px`);
    assert(size.clock >= clockMin, `${width}×${height}: Gallery 2 clock shrank to ${size.clock}px`);
  }
  console.log('Gallery 2 compact and wall-display sizing passed.');
} finally {
  await browser.close();
}
