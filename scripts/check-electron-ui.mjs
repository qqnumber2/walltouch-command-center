import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, cp, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { _electron as electron } from 'playwright-core';

// Real release renderer, preload and main process. Never opens the user's profile.
// No persistent debug server or test API is added to the shipping application.
const root = resolve(import.meta.dirname, '..');
const visible = process.argv.includes('--visible');
const personalData = process.argv.includes('--personal-data');
const visualOnly = process.argv.includes('--visual-only');
const allThemes = process.argv.includes('--all-themes');
const themeSelection = process.argv.find(argument => argument.startsWith('--themes='))?.slice('--themes='.length).split(',');
const surveyThemes = allThemes || Boolean(themeSelection);
const output = resolve(root, 'artifacts/electron-ui', personalData ? 'private-connected' : allThemes ? 'all-themes' : themeSelection ? 'selected-themes' : '.', visible ? 'visible' : '.');
await mkdir(output, { recursive: true });
const profile = await mkdtemp(join(root, 'artifacts/electron-ui/test-profile-'));
if (personalData) {
  assert(process.env.APPDATA, 'APPDATA is required to locate the installed profile');
  const source = join(process.env.APPDATA, 'walltouch-command-center');
  // Explicit opt-in only. Never copy Chromium locks/caches, and never write back.
  for (const name of ['Local State', 'settings.json', 'home-layout.json', 'auth', 'cache', 'data', 'weather']) {
    const path = join(source, name);
    if (await stat(path).catch(() => null)) await cp(path, join(profile, name), { recursive: true, errorOnExist: true });
  }
}
let themes = surveyThemes
  ? [...(await readFile(join(root, 'src/renderer/shell/design/themeDefinitions.ts'), 'utf8')).matchAll(/\{ id: "([a-z-]+)", label: "([^"]+)", collection:/g)].map(match => [match[1], match[2]])
  : [['colorful', 'Prism'], ['deep-space', 'Starfall'], ['open-house', 'Gallery']];
if (allThemes) assert.equal(themes.length, 12, 'Expected all twelve registered themes');
if (themeSelection) {
  assert(themeSelection.every(id => themes.some(([theme]) => id === theme)), 'Unknown theme selection');
  themes = themes.filter(([theme]) => themeSelection.includes(theme));
}
const started = performance.now();
const result = { verdict: 'FAIL', profile, personalData, screenshotEvidence: visible ? 'visible-renderer' : 'hidden-diagnostic-only', screenshots: [], steps: [], rendererErrors: [], drawing: null };
let app, page;
async function launchProfile() {
  page = undefined;
  const env = { ...process.env, WALLTOUCH_ALLOW_MULTI_INSTANCE: '1', WALLTOUCH_UI_VISIBLE: visible ? '1' : '0' };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  app = await electron.launch({ executablePath: join(root, 'node_modules/electron/dist/electron.exe'), args: [join(root, 'scripts/electron-ui-bootstrap.mjs'), `--user-data-dir=${profile}`], env, timeout: 30000 });
  // The audio renderer may be created before the shell.
  const deadline = Date.now() + 30000;
  while (!page && Date.now() < deadline) {
    for (const candidate of app.windows()) {
      if (await candidate.evaluate(() => typeof window.wallTouch?.updateSettings === 'function').catch(() => false)) { page = candidate; break; }
    }
    if (!page) await new Promise(resolveWait => setTimeout(resolveWait, 100));
  }
  assert(page, 'Shell preload was not exposed');
  assert(page.url().startsWith('file:') && page.url().includes('/dist-release/renderer/shell.html'), 'Expected built release renderer');
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => result.rendererErrors.push(error.message));
  const identity = await app.evaluate(({ app }) => ({ profile: app.getPath('userData'), version: app.getVersion() }));
  assert.equal(resolve(identity.profile), resolve(profile), 'Refusing to operate on a different profile');
  if (visible) await app.evaluate(({ powerSaveBlocker }) => powerSaveBlocker.start('prevent-display-sleep'));
  result.version = identity.version;
  result.initialState = await page.evaluate(async () => { const snapshot = await window.wallTouch.getSnapshot(); return { recovery: snapshot.recovery, activeRoute: snapshot.activeRoute }; });
  const windowHandle = await app.browserWindow(page);
  await windowHandle.evaluate(window => { window.setFullScreen(false); window.setContentSize(720, 1280); window.show(); window.focus(); });
  if (visible) await page.waitForFunction(() => document.hasFocus() && document.visibilityState === 'visible');
  else assert.equal(await windowHandle.evaluate(window => window.__wallTouchNativeIsVisible()), false, 'Routine check must stay hidden');
  result.windowReadiness = await page.evaluate(() => ({ focused: document.hasFocus(), visible: document.visibilityState, dpr: devicePixelRatio }));
  await page.getByRole('button', { name: 'Settings', exact: true }).waitFor();
  // A sleeping physical display consumes the first contact as a wake gesture.
  if (visible) await page.locator('.today-hero-clock time').click();
  if (process.argv.includes('--forecast-check')) {
    await page.waitForFunction(() => document.querySelectorAll('.today-forecast-day').length === 3, undefined, { timeout: 30000 });
    result.forecast = await page.locator('.today-weather-forecast').innerText();
  }
}
try {
  await launchProfile();
  if (process.argv.includes('--portfolio-check')) {
    await page.waitForFunction(async () => {
      const snapshot = await window.wallTouch.getSnapshot();
      return snapshot.today.portfolio !== null || ['error', 'needs-action', 'offline'].includes(snapshot.connections.portfolio.state);
    }, undefined, { timeout: 45000 });
    result.portfolio = await page.evaluate(async () => {
      const snapshot = await window.wallTouch.getSnapshot();
      const connection = await window.wallTouch.getRobinhoodConnection();
      return { present: snapshot.today.portfolio !== null, provider: snapshot.connections.portfolio,
        connection: { state: connection.state, reason: connection.reason }, spotify: snapshot.connections.spotify.state };
    });
    assert(result.portfolio.present, 'Saved portfolio connection must deliver a Home summary');
  }
  async function activate(locator) {
    if (visible) await locator.click();
    else { await locator.waitFor(); await locator.press('Enter'); }
  }
  async function waitForRoute(route) {
    await page.locator(`[data-active-module="${route}"]`).waitFor();
    await page.waitForFunction(async expected => (await window.wallTouch.getSnapshot()).activeRoute === expected, route);
    assert.equal(await page.getByText(/Error invoking remote method|Provider return was cancelled/).count(), 0, 'Navigation must not leave an IPC error notice');
  }
  await page.evaluate(() => {
    window.__routeTrace = [];
    window.__hostTrace = [];
    window.wallTouch.onNavigate(route => window.__hostTrace.push({ kind: 'navigate', at: performance.now(), route }));
    window.wallTouch.onSnapshot(snapshot => window.__hostTrace.push({ kind: 'snapshot', at: performance.now(), route: snapshot.activeRoute, recovery: snapshot.recovery }));
    new MutationObserver(records => {
      for (const record of records) if (record.attributeName === 'data-active-module') window.__routeTrace.push({ at: performance.now(), route: record.target.getAttribute('data-active-module') });
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-active-module'] });
  });
  async function capture(name) {
    assert.equal(await page.getByText(/Error invoking remote method|Provider return was cancelled/).count(), 0, 'Screenshot must not hide a navigation failure');
    // Wait for finite UI transitions, not the theme's intentionally endless
    // ambient motion. Hidden captures can still have stale compositor pixels;
    // use --visible for visual acceptance, even when DOM state is correct.
    await page.waitForFunction(() => document.getAnimations().every(animation =>
      !Number.isFinite(animation.effect?.getComputedTiming().endTime)
      || animation.playState === 'finished' || animation.playState === 'idle'), undefined, { timeout: 8000 });
    // Display-change recovery may restore the real monitor work area after the
    // initial sizing. Re-establish our comparison viewport, not OS display mode.
    const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    if (before.width !== 720 || before.height !== 1280) {
      const handle = await app.browserWindow(page);
      const host = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
      (result.viewportCorrections ??= []).push({ name, before, monitorWorkArea: host });
      await handle.evaluate(window => window.setContentSize(720, 1280));
    }
    await page.waitForFunction(() => innerWidth === 720 && innerHeight === 1280);
    if (process.argv.includes('--forecast-check') && await page.locator('[data-active-module="today"]').count()) {
      assert.equal(await page.locator('.today-forecast-day').count(), 3);
      const geometry = await page.locator('.today-weather-forecast').evaluate(element => {
        const forecast = element.getBoundingClientRect();
        const hero = element.closest('.gallery-hero')?.getBoundingClientRect();
        return { bottom: forecast.bottom, heroBottom: hero?.bottom, left: forecast.left, right: forecast.right, width: innerWidth };
      });
      assert(!geometry.heroBottom || geometry.bottom <= geometry.heroBottom + 1, 'Forecast must not overlap Gallery cards');
      assert(geometry.left >= 0 && geometry.right <= geometry.width, 'Forecast must fit viewport');
    }
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio }));
    (result.captureViewports ??= []).push({ name, ...viewport });
    assert.deepEqual({ width: viewport.width, height: viewport.height }, { width: 720, height: 1280 }, 'Reference comparison requires a real 720×1280 CSS viewport');
    const filename = name + '.png';
    if (visible) await page.screenshot({ path: join(output, filename) });
    else {
      const handle = await app.browserWindow(page);
      await handle.evaluate(window => window.webContents.invalidate());
      // A DOM/route commit can precede its painted frame in a hidden window.
      await page.evaluate(() => new Promise((resolveFrame, reject) => {
        const deadline = setTimeout(() => reject(new Error('No fresh frame before capture')), 8000);
        requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(deadline); resolveFrame(); }));
      }));
      const png = await handle.evaluate(async window => {
        const image = await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true });
        if (image.isEmpty()) throw new Error('Hidden screenshot was empty');
        return image.toPNG().toString('base64');
      });
      await writeFile(join(output, filename), Buffer.from(png, 'base64'));
    }
    result.screenshots.push(filename);
  }
  if (process.argv.includes('--verify-capture-resize')) {
    const handle = await app.browserWindow(page);
    await handle.evaluate(window => window.setContentSize(1000, 800));
    await page.waitForFunction(() => innerWidth === 1000 && innerHeight === 800);
  }
  await capture('01-today');
  if (personalData) result.connectedData = await page.evaluate(async () => {
    const snapshot = await window.wallTouch.getSnapshot();
    const google = await window.wallTouch.getGoogleConnection();
    return { googleAccountState: google.account.state, googleAccountReason: google.account.reason, calendar: google.calendar, tasks: google.tasks, calendarItems: snapshot.today.calendar.length, taskItems: snapshot.today.tasks.length, weatherPresent: Boolean(snapshot.today.weather), recipePresent: Boolean(snapshot.today.recipe) };
  });
  await activate(page.getByRole('button', { name: 'Settings', exact: true }));
  await waitForRoute('settings');
  await activate(page.getByRole('button', { name: 'Themes', exact: true }));
  await capture('02-settings-themes');
  const currentDockLabels = await page.locator('.portrait-dock-shell [aria-current="page"]').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')));
  assert.deepEqual(currentDockLabels, ['Settings'], 'Settings must be the only selected dock destination after navigation');
  result.steps.push('Settings and Themes jump reached through actual UI buttons');
  // Theme application includes asset loading and renderer state, so exercise its
  // real UI transaction rather than updating only the persisted setting via IPC.
  for (const [theme, label] of themes) {
    await activate(page.getByRole('button', { name: 'Settings', exact: true }));
    await waitForRoute('settings');
    await activate(page.getByRole('button', { name: 'Themes', exact: true }));
    await page.locator('.theme-picker[aria-busy="false"]').waitFor();
    await activate(page.getByRole('button', { name: label, exact: true }));
    await page.getByRole('button', { name: label, exact: true, pressed: true }).waitFor();
    await page.locator('.theme-picker[aria-busy="false"]').waitFor();
    await page.getByRole('button', { name: 'Apply theme', exact: true }).and(page.locator(':enabled')).waitFor();
    await activate(page.getByRole('button', { name: 'Apply theme', exact: true }));
    await page.waitForFunction(expected => document.querySelector(`[data-visual-theme="${expected}"][data-active-module="settings"]`), theme);
    await activate(page.getByRole('navigation', { name: 'WallTouch apps', exact: true }).getByRole('button', { name: 'Home', exact: true }));
    await page.locator(`[data-visual-theme="${theme}"][data-active-module="today"]`).waitFor();
    await waitForRoute('today');
    if (surveyThemes) {
      // Observe actual animation clocks rather than treating a motion attribute
      // as proof that an animation is running. This is not pixel-motion proof.
      const motion = await page.evaluate(async () => {
        const sample = () => document.getAnimations().map(animation => ({
          name: animation.animationName ?? animation.constructor.name,
          state: animation.playState,
          time: Number(animation.currentTime),
          target: animation.effect?.target?.className?.toString() ?? '',
        }));
        const before = sample();
        await new Promise(resolveWait => setTimeout(resolveWait, 6000));
        const unavailable = document.querySelector('.today-weather-unavailable');
        const label = unavailable?.querySelector('span')?.getBoundingClientRect();
        const button = unavailable?.querySelector('button')?.getBoundingClientRect();
        return {
          before, after: sample(),
          weatherEmptyLayout: label && button ? { labelWidth: label.width, buttonLeft: button.left, buttonRight: button.right, viewportWidth: innerWidth } : null,
          retryVisible: [...document.querySelectorAll('button')].some(button => button.getAttribute('aria-label') === 'Retry motion' && button.getBoundingClientRect().height > 0),
          horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
          scrollRegions: [...document.querySelectorAll('*')].filter(element => element.clientHeight > 100 && element.scrollHeight > element.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(element).overflowY)).map(element => ({ className: element.className, height: element.clientHeight, contentHeight: element.scrollHeight, touchAction: getComputedStyle(element).touchAction })),
        };
      });
      (result.themeObservations ??= []).push({ theme, label, ...motion });
    }
    // Keyboard is the hidden driver's activation method, not the reference's
    // touch resting state. Keep focus testing separate from the design capture.
    if (!visible) await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.evaluate(() => document.fonts.ready);
    await capture('today-' + theme);
    if (theme === 'open-house' || theme === 'gallery-two') {
      const appearance = await page.evaluate(() => ({
        background: getComputedStyle(document.querySelector('.gallery-dashboard')).backgroundImage,
        clockWeight: Number(getComputedStyle(document.querySelector('.gallery-hero time')).fontWeight),
        composition: document.querySelector('.gallery-dashboard').getAttribute('data-composition'),
      }));
      (result.galleryVariants ??= {})[theme] = appearance;
      assert.equal(appearance.clockWeight, theme === 'open-house' ? 400 : 200, 'Original and redesigned Gallery typography must stay separate');
      assert.equal(appearance.composition, theme === 'open-house' ? 'gallery-dashboard' : 'gallery-two-dashboard');
      if (result.galleryVariants['open-house'] && result.galleryVariants['gallery-two']) {
        assert.notEqual(result.galleryVariants['open-house'].background, result.galleryVariants['gallery-two'].background, 'Gallery 2 must not replace the original Gallery wallpaper');
      }
    }
    if (theme === 'gallery-two') {
      result.galleryMaterials = await page.evaluate(async () => {
        const style = selector => getComputedStyle(document.querySelector(selector));
        const dock = document.querySelector('.portrait-dock-shell').getBoundingClientRect();
        const faces = await document.fonts.load('200 115px "WallTouch Barlow Condensed"', '0123456789:');
        return {
          lightFaceLoaded: faces.some(face => face.weight === '200' && face.status === 'loaded'),
          clockWeight: Number(style('.gallery-hero time').fontWeight),
          selectedBackground: style('.portrait-dock-shell .dock-button.selected').backgroundColor,
          dock: { top: dock.top, bottom: dock.bottom, height: dock.height },
        };
      });
      assert.equal(result.galleryMaterials.selectedBackground, 'rgba(0, 0, 0, 0)', 'Gallery navigation selection should use a light indicator, not a solid block');
      assert(result.galleryMaterials.clockWeight <= 300, 'Gallery clock needs a genuine light display weight');
      assert(result.galleryMaterials.lightFaceLoaded, 'Gallery clock font asset must load, not silently fall back');
      assert(result.galleryMaterials.dock.top >= 0 && result.galleryMaterials.dock.bottom <= 1280, 'Gallery dock must remain on screen');
    }
    console.log('Captured ' + label);
    if (surveyThemes) {
      const layout = result.themeObservations.at(-1).weatherEmptyLayout;
      assert(!layout || (layout.labelWidth >= 80 && layout.buttonLeft >= 0 && layout.buttonRight <= layout.viewportWidth), `${label}: weather setup text or button is squeezed/clipped`);
    }
    if (theme === 'techno' || theme === 'signal-lattice') {
      await page.getByText(/^Network (available|offline)$/, { exact: true }).waitFor();
      const newsLive = await page.evaluate(async () => {
        const snapshot = await window.wallTouch.getSnapshot();
        return snapshot.connections.news.state === 'live' && snapshot.today.headlines.length > 0;
      });
      if (newsLive) {
        await page.getByText(/^News live(?: · Updated .+)?$/).waitFor();
        result.steps.push(label + ' labels live news independently of portfolio setup');
      }
      const hueState = await page.evaluate(async () => (await window.wallTouch.getSnapshot()).connections.hue.state);
      if (hueState === 'disconnected' || hueState === 'needs-action') {
      assert.equal(await page.getByRole('button', { name: 'Set up Philips Hue', exact: true }).count(), 1, 'Expected one Hue setup action');
      assert.equal(await page.getByText(/0 home.*0 lights on/).count(), 0, 'Placeholder household readings must not appear');
      await activate(page.getByRole('button', { name: 'Set up Philips Hue', exact: true }));
      await waitForRoute('settings');
      await page.locator('#settings-hue').waitFor();
      await page.waitForFunction(() => document.activeElement?.id === 'settings-hue' && document.activeElement.getAttribute('aria-busy') !== 'true');
      const hueBounds = await page.locator('#settings-hue').boundingBox();
      assert(hueBounds && hueBounds.y >= 0 && hueBounds.y < 300, 'Hue setup must open at its section, not the top of unrelated Settings');
      await capture('hue-setup-' + theme);
      result.steps.push(label + ' separates network availability from Hue and opens setup');
      await activate(page.getByRole('navigation', { name: 'WallTouch apps', exact: true }).getByRole('button', { name: 'Home', exact: true }));
      await waitForRoute('today');
      } else {
        result.steps.push(label + ' retains actual Hue state: ' + hueState);
      }
    }
    result.steps.push('Rendered theme ' + theme);
    if (theme === 'colorful') {
      await activate(page.getByRole('button', { name: /^Open calendar, / }));
      await waitForRoute('calendar');
      result.steps.push('Prism mini-month opens the in-app Calendar');
      await activate(page.getByRole('navigation', { name: 'WallTouch apps', exact: true }).getByRole('button', { name: 'Home', exact: true }));
      await waitForRoute('today');
    }
  }
  if (!visualOnly) {
  await page.getByRole('button', { name: 'Board', exact: true }).press('Enter');
  await waitForRoute('board');
  await page.getByRole('group', { name: 'Board mode', exact: true }).getByRole('button', { name: 'Draw', exact: true }).press('Enter');
  await page.locator('.excalidraw canvas.interactive').waitFor();
  await page.getByRole('group', { name: 'Drawing mode', exact: true }).getByRole('button', { name: 'Draw', exact: true }).click();
  const canvas = page.locator('.excalidraw canvas.interactive');
  const box = await canvas.boundingBox();
  assert(box, 'Drawing canvas bounds unavailable');
  // Timing is renderer-side event-to-next-frame, NOT physical finger-to-photon.
  await page.evaluate(() => {
    window.__drawingTiming = { frames: [], events: 0, longTasks: [] };
    const probe = window.__drawingTiming;
    document.addEventListener('pointermove', event => {
      if (!event.buttons || !event.target.closest?.('.excalidraw')) return;
      const start = performance.now();
      probe.events++;
      requestAnimationFrame(() => probe.frames.push(performance.now() - start));
    }, { capture: true });
    new PerformanceObserver(list => { for (const entry of list.getEntries()) probe.longTasks.push(entry.duration); }).observe({ type: 'longtask', buffered: false });
  });
  const x = box.x + box.width * .3, y = box.y + box.height * .4;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let index = 1; index <= 45; index++) await page.mouse.move(x + index * 5, y + Math.sin(index / 5) * 60);
  await page.mouse.up();
  await page.getByText('Drawing saved.', { exact: true }).waitFor();
  result.drawing = await page.evaluate(() => window.__drawingTiming);
  assert(result.drawing.events > 0, 'No drawing input was observed');
  result.persistedDrawing = await page.evaluate(async () => {
    const snapshot = await window.wallTouch.getSnapshot();
    const item = snapshot.board.document.items.find(item => item.kind === 'drawing-region');
    if (!item) return null;
    const loaded = await window.wallTouch.getBoardScene(item.sceneId);
    return loaded.status === 'loaded' ? { sceneId: item.sceneId, strokes: loaded.scene.elements.filter(element => element.type === 'freedraw').map(element => element.points.length) } : null;
  });
  assert(result.persistedDrawing?.strokes.some(count => count >= 20), 'Stroke was not saved through the real main-process API');
  await capture('03-drawing-saved');
  await activate(page.getByRole('button', { name: 'Done', exact: true }));
  await activate(page.getByRole('navigation', { name: 'WallTouch apps', exact: true }).getByRole('button', { name: 'Home', exact: true }));
  await waitForRoute('today');
  await activate(page.getByRole('button', { name: 'Board', exact: true }));
  await waitForRoute('board');
  await page.getByRole('group', { name: 'Board mode', exact: true }).getByRole('button', { name: 'Draw', exact: true }).press('Enter');
  await page.locator('.excalidraw canvas.interactive').waitFor();
  await capture('04-board-return');
  result.steps.push('Stroke, real autosave API, Done, and reopened drawing');
  }
  const beforeRestart = await page.evaluate(async () => {
    const snapshot = await window.wallTouch.getSnapshot();
    return { settings: snapshot.settings, location: snapshot.today.weather?.locationLabel ?? null };
  });
  await app.close();
  app = undefined;
  await launchProfile();
  await page.locator(`[data-visual-theme="${beforeRestart.settings.visualTheme}"][data-active-module="today"]`).waitFor();
  const restored = await page.evaluate(async sceneId => {
    const snapshot = await window.wallTouch.getSnapshot();
    const scene = sceneId ? await window.wallTouch.getBoardScene(sceneId) : null;
    const google = await window.wallTouch.getGoogleConnection();
    return { settings: snapshot.settings, googleAccountState: google.account.state, location: snapshot.today.weather?.locationLabel ?? null, strokes: scene?.status === 'loaded' ? scene.scene.elements.filter(element => element.type === 'freedraw').map(element => element.points.length) : null };
  }, result.persistedDrawing?.sceneId ?? null);
  assert.deepEqual(restored.settings, beforeRestart.settings, 'Settings must survive a real process restart');
  if (!visualOnly) assert.deepEqual(restored.strokes, result.persistedDrawing.strokes, 'Saved drawing must survive a real process restart');
  assert.equal(restored.location, beforeRestart.location, 'Weather location must survive a real process restart');
  result.restart = { settingsRetained: true, drawingRetained: visualOnly ? null : true, locationRetained: true };
  if (personalData) {
    assert.equal(restored.googleAccountState, result.connectedData.googleAccountState, 'Saved Google account state must survive process restart');
    result.restart.googleAccountState = restored.googleAccountState;
  }
  await capture('05-after-process-restart');
  if (themeSelection?.includes('open-house') && themeSelection.includes('gallery-two')) {
    await activate(page.getByRole('button', { name: 'Settings', exact: true }));
    await waitForRoute('settings');
    await activate(page.getByRole('button', { name: 'Themes', exact: true }));
    await page.locator('.theme-picker[aria-busy="false"]').waitFor();
    await capture('gallery-two-settings');
    await activate(page.getByRole('button', { name: 'Gallery', exact: true }));
    await page.getByRole('button', { name: 'Gallery', exact: true, pressed: true }).waitFor();
    await page.locator('.theme-picker[aria-busy="false"]').waitFor();
    await page.getByRole('button', { name: 'Apply theme', exact: true }).and(page.locator(':enabled')).waitFor();
    await activate(page.getByRole('button', { name: 'Apply theme', exact: true }));
    await page.waitForFunction(async () => (await window.wallTouch.getSnapshot()).settings.visualTheme === 'open-house');
    await activate(page.getByRole('navigation', { name: 'WallTouch apps', exact: true }).getByRole('button', { name: 'Home', exact: true }));
    await waitForRoute('today');
    await page.locator('[data-visual-theme="open-house"][data-active-module="today"]').waitFor();
    await capture('06-original-gallery-restored');
    result.steps.push('Returned from persisted Gallery 2 to original Gallery through Settings');
  }
  result.steps.push('Closed process and reopened the same profile: settings, theme and weather location retained' + (visualOnly ? '' : ', drawing retained'));
  assert.deepEqual(result.rendererErrors, [], 'Renderer exceptions');
  result.verdict = 'PASS';
} catch (error) {
  result.error = error.message;
  if (page) {
    result.routeTrace = await page.evaluate(() => window.__routeTrace).catch(() => []);
    result.hostTrace = await page.evaluate(() => window.__hostTrace).catch(() => []);
    await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {});
    await writeFile(join(output, 'failure-dom.txt'), await page.locator('body').innerText().catch(() => 'unavailable'));
  }
  process.exitCode = 1;
} finally {
  result.elapsedSeconds = Math.round((performance.now() - started) / 100) / 10;
  await writeFile(join(output, 'results.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  await app?.close();
}
