import assert from 'node:assert/strict';

// Invoked only by the installed harness after its disposable-profile checks.
export async function checkInstalledRecipeRoute(page, capture, { noBlurProbe = false, diagnostic = false } = {}) {
  await page.evaluate(() => window.wallTouch.navigate('recipes'));
  await page.locator('[data-active-module="recipes"]').waitFor();
  await page.locator('.recipe-detail h2').waitFor();
  await page.evaluate(() => document.fonts.ready);
  if (noBlurProbe) {
    await page.addStyleTag({ content: '.theme-route-surface[data-route-surface="recipes"] { backdrop-filter: none !important; }' });
    const retry = page.getByRole('button', { name: 'Retry motion', exact: true });
    if (await retry.isVisible()) await retry.click();
  }
  await page.waitForFunction(() => document.hasFocus());
  const observation = await page.evaluate(async () => {
    const started = performance.now();
    const animations = () => document.getAnimations().filter(item => !Number.isFinite(item.effect?.getComputedTiming().endTime));
    const initial = animations().map(item => ({ item, time: Number(item.currentTime) }));
    const samples = [];
    const longTasks = [];
    const interruptions = [];
    const recordInterruption = () => {
      if (!document.hasFocus() || document.visibilityState === 'hidden') interruptions.push(performance.now() - started);
    };
    window.addEventListener('blur', recordInterruption);
    document.addEventListener('visibilitychange', recordInterruption);
    const observer = PerformanceObserver.supportedEntryTypes.includes('longtask') ? new PerformanceObserver(list => {
      longTasks.push(...list.getEntries().map(item => ({ at: item.startTime - started, duration: item.duration })));
    }) : null;
    observer?.observe({ type: 'longtask' });
    let frame, last = started, windowStart = started, count = 0, gap = 0;
    const tick = now => {
      count++; gap = Math.max(gap, now - last); last = now;
      if (now - windowStart >= 1000) {
        samples.push({ at: now - started, duration: now - windowStart, count, gap, focused: document.hasFocus(), paused: !!document.querySelector('[data-portrait-dock][data-motion-paused="true"]') });
        windowStart = now; count = 0; gap = 0;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    // Explicit observation interval, separate from readiness waits.
    await new Promise(resolve => setTimeout(resolve, 20000));
    cancelAnimationFrame(frame); observer?.disconnect();
    window.removeEventListener('blur', recordInterruption);
    document.removeEventListener('visibilitychange', recordInterruption);
    const surface = document.querySelector('[data-route-surface="recipes"]');
    const textGeometry = [...document.querySelectorAll('.recipe-actions button')].map(button => {
      const box = button.getBoundingClientRect();
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      const textRects = [];
      while (walker.nextNode()) {
        if (!walker.currentNode.textContent.trim() || walker.currentNode.parentElement.closest('svg')) continue;
        const range = document.createRange(); range.selectNodeContents(walker.currentNode);
        textRects.push(...[...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0));
      }
      return { label: button.textContent.trim(), width: box.width, height: box.height,
        textLines: new Set(textRects.map(rect => Math.round(rect.top))).size,
        fits: textRects.every(rect => rect.left >= box.left - 1 && rect.right <= box.right + 1) };
    });
    return { samples, longTasks, interruptions, animations: initial.map(({ item, time }) => ({ name: item.animationName, advancing: Number(item.currentTime) > time, state: item.playState })),
      focused: document.hasFocus(), paused: !!document.querySelector('[data-portrait-dock][data-motion-paused="true"]'),
      surfaceBlur: getComputedStyle(surface).backdropFilter, textGeometry,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth };
  });
  await capture(`recipe-route-${noBlurProbe ? 'no-blur-probe' : 'baseline'}.png`);
  assert(observation.focused && observation.interruptions.length === 0 && observation.samples.every(sample => sample.focused), 'Recipe motion observation must remain foreground');
  if (!diagnostic) {
    assert(!observation.paused && observation.animations.length > 0 && observation.animations.every(animation => animation.advancing && animation.state === 'running'), 'Recipe scenery must continue animating without a performance pause');
    assert(!observation.horizontalOverflow && observation.textGeometry.every(button => button.textLines === 1 && button.fits && button.width >= 72 && button.height >= 72), 'Recipe action labels must fit one line in touch-sized buttons');
  }
  return observation;
}
