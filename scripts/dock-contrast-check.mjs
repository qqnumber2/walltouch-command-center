import assert from 'node:assert/strict';
import sharp from 'sharp';

const luminance = rgb => rgb.map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
  .reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
const contrast = (left, right) => (Math.max(luminance(left), luminance(right)) + .05) / (Math.min(luminance(left), luminance(right)) + .05);

// Sample the actual composed backdrop under each control, including artwork and
// translucent glass. Hide only glyphs during sampling; retain layout/materials.
export async function inspectDockContrast(page) {
  const dock = page.locator('.portrait-dock-shell');
  await dock.waitFor();
  const bounds = await dock.boundingBox();
  assert(bounds, 'Dock must have bounds');
  const settled = await page.addStyleTag({ content: '.portrait-dock-shell button { transition: none !important; }' });
  let controls, pixels;
  try {
  controls = await dock.locator('button:enabled').evaluateAll(buttons => buttons.map(button => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d');
    const part = (element, rect) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = getComputedStyle(element).color; context.fillRect(0, 0, 1, 1);
      let opacity = 1;
      for (let node = element; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
      const color = [...context.getImageData(0, 0, 1, 1).data];
      color[3] *= opacity;
      return { color, x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    const parts = [...button.querySelectorAll('svg')].map(svg => part(svg, svg.getBoundingClientRect()));
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent.trim() || node.parentElement.closest('svg')) continue;
      const range = document.createRange(); range.selectNodeContents(node);
      parts.push(part(node.parentElement, range.getBoundingClientRect()));
    }
    return { label: button.getAttribute('aria-label') || button.textContent.trim(), parts };
  }));
  assert(controls.length >= 6, 'Expected the five destinations and Settings');
  const hidden = await page.addStyleTag({ content: '.portrait-dock-shell button > * { visibility: hidden !important; }' });
  try { pixels = await sharp(await dock.screenshot({ scale: 'css', animations: 'disabled' })).removeAlpha().raw().toBuffer({ resolveWithObject: true }); }
  finally { await hidden.evaluate(node => node.remove()); }
  } finally { await settled.evaluate(node => node.remove()); }
  return controls.map(control => {
    let minimum = Infinity;
    assert(control.parts.length > 0, `${control.label}: missing visible text or icon`);
    for (const part of control.parts) for (let dx = 1; dx < part.width; dx += 2) for (let dy = 1; dy < part.height; dy += 2) {
      const x = Math.min(pixels.info.width - 1, Math.max(0, Math.round(part.x - bounds.x + dx)));
      const y = Math.min(pixels.info.height - 1, Math.max(0, Math.round(part.y - bounds.y + dy)));
      const offset = (y * pixels.info.width + x) * pixels.info.channels;
      const background = [...pixels.data.subarray(offset, offset + 3)];
      const alpha = part.color[3] / 255;
      const foreground = part.color.slice(0, 3).map((value, index) => value * alpha + background[index] * (1 - alpha));
      minimum = Math.min(minimum, contrast(foreground, background));
    }
    assert(Number.isFinite(minimum), `${control.label}: no measurable glyph bounds`);
    return { label: control.label, minimumContrast: minimum };
  });
}
