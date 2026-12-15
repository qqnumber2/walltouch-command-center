// Runs only inside check-installed-app's disposable copy of the personal profile.
// CDP touch events exercise Chromium scrolling; physical touchscreen hardware is
// outside this check. Only section navigation buttons are activated.
export async function checkInstalledSettings(page, capture) {
  // Observe actual overflow ownership; the installed build scrolls the stack.
  const routeSelector = '.settings-scroll-stack';
  const route = page.locator(routeSelector);
  const sections = [
    ['Google', 'settings-google'], ['Spotify', 'settings-spotify'],
    ['Hue lights', 'settings-hue'], ['Portfolio', 'settings-portfolio'],
    ['Recipes', 'settings-recipes'], ['Themes', 'settings-theme'], ['Device', 'settings-device']
  ];
  const result = { input: 'Chromium CDP touch, not physical hardware', failures: [], jumps: [], gestures: [] };
  if (!await page.locator('[data-active-module="settings"]').count()) {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
  }
  await page.locator('[data-active-module="settings"]').waitFor();
  await page.waitForFunction(async () => (await window.wallTouch.getSnapshot()).activeRoute === 'settings');
  await page.waitForFunction(ids => ids.every(id => {
    const panel = document.getElementById(id);
    return panel && panel.getAttribute('aria-busy') !== 'true';
  }), sections.map(([, id]) => id));
  const beforeSettings = await page.evaluate(async () => (await window.wallTouch.getSnapshot()).settings);
  const settle = () => route.evaluate(node => new Promise(resolve => {
    let last = node.scrollTop, stableFrames = 0;
    const tick = () => {
      stableFrames = Math.abs(node.scrollTop - last) < .1 ? stableFrames + 1 : 0;
      last = node.scrollTop;
      if (stableFrames >= 6) resolve(); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
  const resetTop = async () => {
    await route.evaluate(node => node.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForFunction(selector => document.querySelector(selector).scrollTop === 0, routeSelector);
    await settle();
  };
  await resetTop();
  result.geometry = await page.evaluate(() => {
    const stack = document.querySelector('.settings-scroll-stack');
    const rect = node => node.getBoundingClientRect().toJSON();
    const chain = node => {
      const ancestors = [];
      for (let current = node; current; current = current.parentElement) {
        const css = getComputedStyle(current);
        if (/(auto|scroll)/.test(css.overflowY) && current.scrollHeight > current.clientHeight + 1)
          ancestors.push({ tag: current.tagName, className: current.className, route: current.dataset.routeSurface ?? null, overflowY: css.overflowY, touchAction: css.touchAction, clientHeight: current.clientHeight, scrollHeight: current.scrollHeight, bounds: rect(current) });
      }
      return ancestors;
    };
    return { viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      dock: rect(document.querySelector('.portrait-dock-shell')), page: rect(stack),
      scrollAncestors: chain(stack),
      containers: [stack, stack.closest('[data-route-surface]')].map(node => ({ className: node.className, clientHeight: node.clientHeight, scrollHeight: node.scrollHeight, overflowY: getComputedStyle(node).overflowY, touchAction: getComputedStyle(node).touchAction, background: getComputedStyle(node).backgroundColor, backgroundImage: getComputedStyle(node).backgroundImage, backdropFilter: getComputedStyle(node).backdropFilter })),
      sectionScrollAncestors: [...stack.querySelectorAll('section[id]')].map(node => ({ id: node.id, ancestors: chain(node) })),
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
      clippedContainers: [stack, ...stack.querySelectorAll('.settings-group, .settings-control')]
        .filter(node => node.scrollWidth > node.clientWidth + 1)
        .map(node => ({ className: node.className, id: node.id, clientWidth: node.clientWidth, scrollWidth: node.scrollWidth })) };
  });
  result.typography = await page.locator('.settings-scroll-stack').evaluate(stack => {
    const summarize = selector => [...stack.querySelectorAll(selector)].filter(node => !node.closest('.theme-preview') && node.getClientRects().length && getComputedStyle(node).visibility === 'visible').map(node => {
      const css = getComputedStyle(node);
      return { tag: node.tagName, className: node.className, section: node.closest('section[id]')?.id ?? null,
        // Do not capture input values, account names, paths, or provider payloads.
        label: node.matches('button') ? node.getAttribute('aria-label') || node.textContent.trim() : null,
        fontSize: parseFloat(css.fontSize), lineHeight: css.lineHeight, fontFamily: css.fontFamily };
    });
    return { labels: summarize('label'), inputs: summarize('input:not([type="checkbox"]):not([type="radio"]),select'), buttons: summarize('button'), providerDescriptions: summarize('#settings-google p, #settings-google small, #settings-spotify p, #settings-hue p, #settings-portfolio p, #settings-recipes p'), headings: summarize('h1,h2,h3,h4') };
  });
  await capture('installed-settings-top.png');
  if (result.geometry.scrollAncestors.length !== 1) result.failures.push('Settings page must have exactly one scrolling ancestor');
  if (result.geometry.sectionScrollAncestors.some(section => section.ancestors.length !== 1)) result.failures.push('A Settings section has nested or missing scroll ownership');
  if (result.geometry.horizontalOverflow) result.failures.push('Settings overflows horizontally');
  if (result.geometry.clippedContainers.length) result.failures.push(`Settings content clips horizontally: ${JSON.stringify(result.geometry.clippedContainers)}`);
  const surface = result.geometry.containers[1];
  if (surface.background !== 'rgba(0, 0, 0, 0)' || surface.backgroundImage !== 'none' || surface.backdropFilter !== 'none') result.failures.push('Settings route must not paint a full-route background or blur');
  {
    const wall = result.geometry.viewport.width >= 1400;
    const minimum = wall ? 22 : 16, secondaryMinimum = wall ? 18 : 14;
    for (const category of ['labels', 'inputs', 'buttons', 'providerDescriptions']) {
      // Secondary metadata can be smaller; normal provider paragraphs are core copy.
      const core = result.typography[category].filter(item => item.tag !== 'SMALL' && !item.className.includes('kicker'));
      if (core.some(item => item.fontSize < minimum)) result.failures.push(`${wall ? 'Wall' : 'Compact'} ${category} must be at least ${minimum}px (minimum ${Math.min(...core.map(item => item.fontSize))}px)`);
    }
    if (result.typography.providerDescriptions.some(item => item.tag === 'SMALL' && item.fontSize < secondaryMinimum)) result.failures.push(`${wall ? 'Wall' : 'Compact'} secondary provider descriptions must be at least ${secondaryMinimum}px`);
  }
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await page.evaluate(() => {
    window.__settingsGestureEvents = [];
    for (const type of ['pointerdown', 'pointercancel', 'pointerup', 'click']) document.addEventListener(type, event => {
      if (event.target.closest?.('.settings-scroll-stack')) window.__settingsGestureEvents.push({ type, pointerType: event.pointerType, tag: event.target.tagName, className: event.target.className });
    }, { capture: true });
  });
  try {
    for (const [label, selector] of [['content', '#settings-google h2'], ['section-button', '.settings-jump-links button']]) {
      await resetTop();
      const target = page.locator(selector).first();
      const bounds = await target.boundingBox();
      const before = await route.evaluate(node => node.scrollTop);
      await page.evaluate(() => { window.__settingsGestureEvents = []; });
      const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
      const distance = Math.min(180, y - 12);
      const touch = dy => ({ x, y: y - dy, id: 0, radiusX: 5, radiusY: 5, force: .7 });
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touch(0)] });
      for (const fraction of [.05, .15, .35, .6, .8, 1]) {
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [touch(distance * fraction)] });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
      }
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      let scrolled = true;
      await page.waitForFunction(({ selector: owner, before }) => document.querySelector(owner).scrollTop > before + 20, { selector: routeSelector, before }, { timeout: 3000 }).catch(() => { scrolled = false; });
      await settle();
      const gesture = { label, start: { x, y }, distance, before, after: await route.evaluate(node => node.scrollTop), scrolled,
        events: await page.evaluate(() => window.__settingsGestureEvents) };
      result.gestures.push(gesture);
      if (!scrolled || !gesture.events.some(event => event.type === 'pointercancel' && event.pointerType === 'touch')) result.failures.push(`${label}: finger gesture did not hand scrolling to Chromium`);
      if (gesture.events.some(event => event.type === 'click')) result.failures.push(`${label}: scrolling synthesized a click`);
    }
  } finally {
    await session.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await session.detach();
  }
  for (const [label, id] of sections) {
    await resetTop();
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: label, exact: true }).click();
    await page.waitForFunction(expected => document.activeElement?.id === expected, id);
    await settle();
    const geometry = await page.locator(`#${id}`).evaluate(node => ({ top: node.getBoundingClientRect().top, bottom: node.getBoundingClientRect().bottom,
      dockTop: document.querySelector('.portrait-dock-shell').getBoundingClientRect().top,
      routeTop: document.querySelector('[data-route-surface="settings"]').getBoundingClientRect().top }));
    result.jumps.push({ label, id, focused: true, ...geometry });
    if (geometry.top < geometry.routeTop - 1 || geometry.top >= geometry.dockTop) result.failures.push(`${label}: section heading is not reachable above the dock`);
  }
  await route.evaluate(node => node.scrollTo({ top: node.scrollHeight, behavior: 'instant' }));
  await settle();
  result.bottom = await route.evaluate(node => {
    const dockTop = document.querySelector('.portrait-dock-shell').getBoundingClientRect().top;
    const selectors = ['#settings-device button', '#settings-device input', '.settings-grid > .settings-group:last-child button'];
    const controls = [...new Set(selectors.flatMap(selector => [...node.querySelectorAll(selector)]))].filter(control => control.getClientRects().length).map(control => {
      const bounds = control.getBoundingClientRect();
      const front = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      return { label: control.getAttribute('aria-label') || control.textContent.trim(), bounds: bounds.toJSON(), aboveDock: bounds.bottom <= dockTop, unobscured: Boolean(front && control.contains(front)) };
    });
    return { scrollTop: node.scrollTop, maxScrollTop: node.scrollHeight - node.clientHeight, dockTop, controls };
  });
  await capture('installed-settings-bottom.png');
  if (!result.bottom.controls.length || result.bottom.controls.some(control => !control.aboveDock || !control.unobscured)) result.failures.push('Bottom Settings controls must be reachable and unobscured above the dock');
  result.settingsUnchanged = JSON.stringify(beforeSettings) === JSON.stringify(await page.evaluate(async () => (await window.wallTouch.getSnapshot()).settings));
  if (!result.settingsUnchanged) result.failures.push('Settings changed during read-only scrolling/navigation checks');
  console.log(`Settings check: ${result.geometry.viewport.width}px, ${result.jumps.length} section jumps, ${result.gestures.filter(gesture => gesture.scrolled).length} native scroll gestures; failures=${JSON.stringify(result.failures)}`);
  return result;
}
