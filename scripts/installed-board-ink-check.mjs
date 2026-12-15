import assert from 'node:assert/strict';

// Disposable installed-app diagnostics only. Pixel readback adds overhead and
// observes the canvas bitmap, not Windows presentation or physical pen latency.
export async function armInkProbe(page, region, suppressInput = false) {
  await page.evaluate(({ region, suppressInput }) => {
    const samples = [...document.querySelectorAll('.excalidraw canvas')].flatMap(canvas => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return [];
      const left = Math.max(rect.left, region.x), top = Math.max(rect.top, region.y);
      const right = Math.min(rect.right, region.x + region.width), bottom = Math.min(rect.bottom, region.y + region.height);
      if (right <= left || bottom <= top) return [];
      const x = Math.floor((left - rect.left) * canvas.width / rect.width);
      const y = Math.floor((top - rect.top) * canvas.height / rect.height);
      const width = Math.min(canvas.width - x, Math.ceil((right - left) * canvas.width / rect.width));
      const height = Math.min(canvas.height - y, Math.ceil((bottom - top) * canvas.height / rect.height));
      const context = canvas.getContext('2d');
      if (!context) return [];
      const read = () => context.getImageData(x, y, width, height).data;
      return [{ read, before: read() }];
    });
    if (!samples.length) throw new Error('No drawing canvas pixels available to probe');
    const probe = window.__installedInkProbe = { startedAt: null, done: false, changed: false, elapsedMs: null, held: true };
    const move = event => {
      if (!event.buttons || !event.target.closest?.('.excalidraw')) return;
      // Start at the input that actually reaches the sampled pixels, excluding
      // CDP travel time through earlier points outside this small region.
      if (event.clientX >= region.x && event.clientX < region.x + region.width
        && event.clientY >= region.y && event.clientY < region.y + region.height) {
        probe.startedAt ??= performance.now();
      }
      if (suppressInput) event.stopImmediatePropagation();
    };
    const release = () => { probe.held = false; };
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', release, true);
    document.addEventListener('pointercancel', release, true);
    let frame;
    const tick = () => {
      if (probe.startedAt !== null) {
        probe.changed = samples.some(({ read, before }) => read().some((byte, index) => byte !== before[index]));
        probe.elapsedMs = performance.now() - probe.startedAt;
        if (probe.changed || probe.elapsedMs >= 300) { probe.done = true; return; }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    window.__stopInstalledInkProbe = () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', release, true);
      document.removeEventListener('pointercancel', release, true);
    };
  }, { region, suppressInput });
}

export async function finishInkProbe(page, pointerType) {
  try {
    await page.waitForFunction(() => window.__installedInkProbe.done, undefined, { timeout: 2_000 });
    const result = await page.evaluate(() => window.__installedInkProbe);
    assert(result.changed, `${pointerType}: no changed drawing pixels while the pointer was held`);
    assert(result.held, `${pointerType}: drawing appeared only after pointer release`);
    assert(result.elapsedMs < 250, `${pointerType}: canvas ink took ${result.elapsedMs}ms (250ms diagnostic limit)`);
    return { pointerType, bitmapChangeMs: result.elapsedMs, beforePointerUp: result.held };
  } finally {
    await page.evaluate(() => window.__stopInstalledInkProbe?.());
  }
}
