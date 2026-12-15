import { chromium } from "playwright-core";

// Local own-app diagnostic only: no navigation, controls, IPC or provider data.
console.log('Connecting to local WallTouch renderer');
const browser = await chromium.connectOverCDP("http://127.0.0.1:9337", { timeout: 10000 });
try {
  const pages = browser.contexts().flatMap(context => context.pages());
  const matches = pages.filter(page => page.url().startsWith('file:') && page.url().endsWith('/dist-release/renderer/shell.html'));
  if (matches.length !== 1) throw new Error("Expected exactly one WallTouch page");
  const page = matches[0];
  console.log('Selected installed shell');
  const mode = process.argv[2] ?? "sample";
  if (mode === 'layout') {
    console.log(JSON.stringify(await page.evaluate(() => {
      const box = element => {
        const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
        return { tag: element.tagName, class: element.getAttribute('class'), width: rect.width, height: rect.height, top: rect.top, bottom: rect.bottom, scrollHeight: element.scrollHeight, filter: style.filter, backdrop: style.backdropFilter };
      };
      return { viewport: [innerWidth, innerHeight], focus: document.hasFocus(), masks: [...document.querySelectorAll('[data-scene-protection="masked"]')].map(element=>({ ...box(element), pieces: (element.style.maskImage.match(/linear-gradient/g)||[]).length, bytes: element.style.maskImage.length + element.style.maskPosition.length + element.style.maskSize.length })), layout: [...document.querySelectorAll('.theme-stage, [data-theme-layer], [data-route-surface], .theme-preview')].map(box), animations: document.getAnimations().map(animation => ({ state: animation.playState, target: animation.effect?.target instanceof Element ? box(animation.effect.target) : null })) };
    }), null, 2));
  } else if (["prism-lights-over-glass", "no-prism-ribbon", "gallery-static-frost", "promote-interface", "no-scene-mask", "no-preview", "no-stage-scenery", "controls-only", "promote-scene", "no-card-blur", "no-live-blur", "no-card-or-scene-mask", "no-route-blur", "static-blur", "raster-blur", "restore"].includes(mode)) {
    console.log(await page.evaluate(mode => {
      document.getElementById("wt-settings-perf-probe")?.remove();
      for (const { canvas, original } of window.wtBlurOriginals ?? []) canvas.getContext('2d').putImageData(original, 0, 0);
      window.wtBlurOriginals = [];
      if (mode !== "restore") {
        const style = document.createElement("style");
        style.id = "wt-settings-perf-probe";
        style.textContent = ["prism-lights-over-glass", "no-prism-ribbon", "promote-interface", "no-scene-mask", "no-preview", "no-stage-scenery", "controls-only", "promote-scene"].includes(mode) ? "" : ["no-card-blur", "no-live-blur", "no-card-or-scene-mask"].includes(mode)
          ? '[data-route-surface="settings"] * {backdrop-filter:none!important}'
          : '[data-route-surface="settings"] {backdrop-filter:none!important}';
        if (["no-scene-mask", "no-card-or-scene-mask"].includes(mode)) style.textContent += '[data-scene-protection="masked"] {mask-image:none!important;-webkit-mask-image:none!important}';
        if (mode === "no-live-blur") style.textContent += '[data-route-surface="settings"], .portrait-dock-shell {backdrop-filter:none!important}';
        if (mode === "gallery-static-frost") style.textContent += '[data-route-surface="settings"] *, .portrait-dock-shell {backdrop-filter:none!important} .theme-stage > [data-theme-layer="midground"] .scenery-gallery-room {filter:blur(18px);transform:scale(1.045)}';
        if (mode === "promote-scene") style.textContent += '[data-scene-animation="animated"] {will-change:transform,opacity}';
        if (mode === "no-prism-ribbon") style.textContent += '.theme-stage > [data-theme-layer="midground"] [data-scene-id="ribbon-a"] {display:none!important}';
        if (mode === "prism-lights-over-glass") style.textContent += '.prism-daybook > .prism-light-effects {z-index:3!important}';
        if (mode === "promote-interface") style.textContent += '.theme-stage > [data-theme-layer="interface"] {will-change:transform}';
        // Scene instances explicitly set visibility:visible, so hiding only an
        // ancestor with visibility:hidden does not isolate their painting.
        if (mode === "no-preview") style.textContent += '.theme-preview > :is([data-scene-runtime], [data-authored-scenery]) {display:none!important}';
        if (mode === "no-stage-scenery") style.textContent += '.theme-stage > [data-theme-layer="midground"] > :is([data-scene-runtime], [data-authored-scenery]) {display:none!important}';
        // Bring the existing Retry control into view without scrolling during a sample.
        // It is still activated natively; the performance guard is never bypassed.
        style.textContent += '.theme-motion-recovery {position:fixed;top:16px;left:16px;width:240px;z-index:10000}';
        if (mode === "static-blur") style.textContent += '[data-route-family="settings"] .theme-stage > [data-theme-layer="base-plate"] > .theme-surface-layer, [data-route-family="settings"] .theme-stage > [data-theme-layer="midground"] > .theme-surface-layer {filter:blur(18px)}';
        document.head.append(style);
        if (mode === "raster-blur") for (const canvas of document.querySelectorAll('.theme-stage > [data-theme-layer="base-plate"] > .theme-surface-layer canvas, .theme-stage > [data-theme-layer="midground"] > .theme-surface-layer canvas')) {
          const context = canvas.getContext('2d');
          window.wtBlurOriginals.push({canvas,original:context.getImageData(0,0,canvas.width,canvas.height)});
          const copy = document.createElement('canvas'); copy.width = canvas.width; copy.height = canvas.height;
          copy.getContext('2d').drawImage(canvas,0,0);
          context.clearRect(0,0,canvas.width,canvas.height); context.filter = 'blur(18px)'; context.drawImage(copy,0,0); context.filter='none';
        }
      }
      return { mode, temporaryStyles: !!document.getElementById("wt-settings-perf-probe") };
    }, mode));
  } else {
    console.log(JSON.stringify(await page.evaluate(() => new Promise((resolve, reject) => {
      if (!document.hasFocus() || document.visibilityState === 'hidden') { reject(new Error('Bring WallTouch to the foreground before sampling')); return; }
      const animations = document.getAnimations().filter(animation => animation.playState === "running");
      const initial = animations.map(animation => Number(animation.currentTime));
      const isBackdrop = animation => animation.effect?.target instanceof Element && !!animation.effect.target.closest('.theme-stage > [data-theme-layer="midground"], .starfall-command > .starfall-light-effects, .prism-daybook > .prism-light-effects');
      const isAdvancing = (animation, index) => animation.playState === "running" && Number(animation.currentTime) > initial[index];
      const started = performance.now(); let last = started, count = 0, longest = 0;
      let frame;
      const deadline = setTimeout(() => { cancelAnimationFrame(frame); reject(new Error('Frame sample did not finish within 12 seconds')); }, 12000);
      const tick = now => {
        count++; longest = Math.max(longest, now - last); last = now;
        if (now - started < 5000) { frame = requestAnimationFrame(tick); return; }
        clearTimeout(deadline);
        resolve({ callbacks: count, windowMs: now - started, longestGapMs: longest,
          focused: document.hasFocus(), route: document.querySelector('[data-route-surface]')?.getAttribute('data-route-surface'),
          routeBlur: document.querySelector('[data-route-surface]') ? getComputedStyle(document.querySelector('[data-route-surface]')).backdropFilter : null,
          runningAtStart: animations.length,
          advancingAtEnd: animations.filter(isAdvancing).length,
          backdropAtStart: animations.filter(isBackdrop).length,
          backdropAdvancingAtEnd: animations.filter((animation, index) => isBackdrop(animation) && isAdvancing(animation, index)).length,
          previewSuppressed: document.querySelector('.theme-preview')?.getAttribute('data-preview-suppressed') });
      }; frame = requestAnimationFrame(tick);
    })), null, 2));
  }
} finally { await browser.close(); }
