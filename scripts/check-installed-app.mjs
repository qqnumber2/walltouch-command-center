import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { _electron as electron } from 'playwright-core';
import { checkInstalledBoard, drawingDigest, readDrawingScenes } from './installed-board-check.mjs';
import { captureLocalAppWindow, checkInstalledLocalApps } from './installed-local-apps-check.mjs';
import { checkInstalledSettings } from './installed-settings-check.mjs';
import { inspectDockContrast } from './dock-contrast-check.mjs';
import { checkInstalledUpgrades } from './installed-upgrades-check.mjs';
import { checkHomeWidgets } from './home-widget-check.mjs';
import { checkInstalledWeatherDetails, checkInstalledBoardEditing } from './installed-weather-board-check.mjs';
import { checkInstalledRecipeImage } from './installed-recipe-image-check.mjs';
import { checkInstalledRecipeRoute } from './installed-recipe-route-check.mjs';
import { checkInstalledSpotifyLibrary } from './installed-spotify-library-check.mjs';
import { checkInstalledCustomApps } from './installed-custom-apps-check.mjs';
import { waitForAppState } from './wait-for-app-state.mjs';
import { checkInstalledHueControls } from './installed-hue-controls-check.mjs';
import { checkInstalledSpotifyPages } from './installed-spotify-pages-check.mjs';
import { checkInstalledSpotifySearch } from './installed-spotify-search-check.mjs';
import { checkInstalledSpotifyTouch } from './installed-spotify-touch-check.mjs';
import { checkInstalledGlobalKeyboard } from './installed-global-keyboard-check.mjs';
import { checkInstalledBoardBackup } from './installed-board-backup-check.mjs';
import { checkInstalledHomeCompositing } from './installed-home-compositing-check.mjs';

// Explicit connected verification of the installed ASAR, never the live profile.
assert(process.argv.includes('--personal-data'), 'Installed check requires explicit --personal-data authorization');
assert(process.env.APPDATA && process.env.LOCALAPPDATA, 'Windows profile locations are required');
const root = resolve(import.meta.dirname, '..');
const packagedCandidate = process.argv.includes('--packaged-candidate');
const themeSelection = process.argv.find(argument => argument.startsWith('--themes='))?.slice('--themes='.length);
const cleanMotion = process.argv.includes('--motion-clean');
const motionDurationArgument = process.argv.find(argument => argument.startsWith('--motion-duration-ms='))?.slice('--motion-duration-ms='.length);
const motionDurationMs = motionDurationArgument === undefined ? undefined : Number(motionDurationArgument);
assert(motionDurationMs === undefined || (cleanMotion && Number.isInteger(motionDurationMs) && motionDurationMs >= 8000 && motionDurationMs <= 60000), 'Motion duration requires --motion-clean and 8000–60000 milliseconds');
const cardBlurProbe = process.argv.find(argument => argument.startsWith('--card-blur-probe='))?.slice('--card-blur-probe='.length);
assert(!cardBlurProbe || ['baseline', 'none', '8px'].includes(cardBlurProbe), 'Unknown card blur probe');
assert(!cardBlurProbe || (cleanMotion && themeSelection && themeSelection.split(',').every(id => ['colorful', 'moonlit-archive', 'techno'].includes(id))), 'Card blur probes require a Prism/Archive/Forge clean-motion check');
const cardBlurSelector = '.prism-daybook :is(.prism-horizon,.prism-daybook-body,.prism-investments,.prism-photo-filmstrip,.prism-house-cells),.archive-daybook .archive-leaf,.forge-operations :is(.forge-reactor-band,.forge-panel,.forge-house-conduit)';
const collectMotionFailures = process.argv.includes('--collect-motion-failures');
assert(!collectMotionFailures || cleanMotion, 'Collecting motion failures requires --motion-clean');
const natureProbe = process.argv.find(argument => argument.startsWith('--nature-probe='))?.slice('--nature-probe='.length);
assert(!natureProbe || ['no-blur', 'bounded-mist'].includes(natureProbe), 'Unknown Wildheart probe');
assert(!natureProbe || themeSelection === 'nature', 'Wildheart probe requires --themes=nature');
const candidateWallCss = process.argv.includes('--candidate-wall-css');
const settingsCheck = process.argv.includes('--settings-check');
const candidateSettingsCss = process.argv.includes('--candidate-settings-css');
const settingsCompact = process.argv.includes('--settings-compact');
assert(!candidateSettingsCss || settingsCheck, 'Candidate Settings CSS requires --settings-check');
assert(!settingsCompact || settingsCheck, 'Compact Settings size requires --settings-check');
const prismNavigationMotion = process.argv.includes('--prism-navigation-motion');
assert(!prismNavigationMotion || themeSelection === 'colorful', 'Prism navigation check requires --themes=colorful');
const output = join(root, 'artifacts/installed-app/private-connected', cardBlurProbe ? `card-blur-${cardBlurProbe}` : natureProbe ? `wildheart-${natureProbe}` : settingsCheck ? `settings${candidateSettingsCss ? '-candidate' : ''}${settingsCompact ? '-compact' : ''}` : packagedCandidate ? 'packaged-candidate' : process.argv.includes('--local-apps') ? 'local-apps' : prismNavigationMotion ? 'prism-navigation-motion' : candidateWallCss ? 'wall-reading-candidate' : cleanMotion ? 'motion' : themeSelection ? 'themes' : process.argv.includes('--board') ? 'board' : '.');
await mkdir(output, { recursive: true });
// Chromium's IndexedDB/LevelDB paths can exceed Windows limits when profiles
// live beneath this deep worktree. Keep the disposable profile short and local.
const profile = await mkdtemp(join(tmpdir(), 'wt-check-'));
const source = join(process.env.APPDATA, 'walltouch-command-center');
for (const name of ['Local State', 'settings.json', 'home-layout.json', 'home-widgets.json', 'custom-apps.json', 'ask-ai-history.json', 'auth', 'cache', 'data', 'weather']) {
  const path = join(source, name);
  if (await stat(path).catch(() => null)) await cp(path, join(profile, name), { recursive: true, errorOnExist: true });
}
const executablePath = packagedCandidate ? join(root, 'release/win-unpacked/WallTouch Command Center.exe') : join(process.env.LOCALAPPDATA, 'Programs/walltouch-command-center/WallTouch Command Center.exe');
const expectedVersion = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version;
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_RENDERER_URL;
const result = { verdict: 'FAIL', rendererErrors: [], screenshots: [] };
function assertThemeMotion(condition, message) {
  if (collectMotionFailures) {
    if (!condition) (result.themeMotionFailures ??= []).push(message);
  } else assert(condition, message);
}
let app, page, displaySleepBlocker;
let mainDiagnostics = '';
try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`], env, timeout: 30000 });
  app.process().stderr?.on('data', chunk => { mainDiagnostics = (mainDiagnostics + chunk.toString()).slice(-32000); });
  const identity = await app.evaluate(({ app }) => ({ packaged: app.isPackaged, version: app.getVersion(), exe: app.getPath('exe'), profile: app.getPath('userData'), appPath: app.getAppPath() }));
  assert(identity.packaged && identity.appPath.endsWith('app.asar'), 'Must inspect the actual packaged application');
  assert.equal(identity.version, expectedVersion);
  assert.equal(resolve(identity.exe).toLowerCase(), resolve(executablePath).toLowerCase());
  assert.equal(resolve(identity.profile).toLowerCase(), resolve(profile).toLowerCase(), 'Refusing to test the personal profile');
  displaySleepBlocker = await app.evaluate(({ powerSaveBlocker }) => powerSaveBlocker.start('prevent-display-sleep'));
  result.identity = { version: identity.version, packaged: identity.packaged, appPath: identity.appPath, isolatedProfile: true, installed: !packagedCandidate };
  const deadline = Date.now() + 30000;
  while (!page && Date.now() < deadline) {
    for (const candidate of app.windows()) {
      if (await candidate.evaluate(() => typeof window.wallTouch?.updateSettings === 'function').catch(() => false)) { page = candidate; break; }
    }
    if (!page) await new Promise(resolveWait => setTimeout(resolveWait, 100));
  }
  assert(page, 'Installed shell preload must become ready');
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => result.rendererErrors.push(error.message));
  await page.evaluate(() => {
    window.__installedRouteTrace = [];
    window.wallTouch.onNavigate(route => window.__installedRouteTrace.push({ kind: 'navigate', route, at: performance.now() }));
    window.wallTouch.onInteractionCancellation(event => window.__installedRouteTrace.push({ kind: 'interaction-cancel', ...event, at: performance.now() }));
    for (const kind of ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture', 'click', 'blur', 'focus']) {
      window.addEventListener(kind, event => {
        const button = event.target.closest?.('button');
        window.__installedRouteTrace.push({ kind, label: button?.getAttribute('aria-label') ?? button?.textContent,
          target: event.target.tagName ?? 'window', pointerId: event.pointerId, x: event.clientX, y: event.clientY,
          detail: event.detail, prevented: event.defaultPrevented, focused: document.hasFocus(), at: performance.now() });
      }, { capture: true });
    }
  });
  await page.locator('[data-active-module="today"]').waitFor();
  await page.mouse.click(2, 2); // Deliberate display-wake contact, not a feature action.
  const handle = await app.browserWindow(page);
  if (process.argv.includes('--input-diagnostic')) {
    // Observe the main process's real wake-state publication on renderer reload.
    // The wrapper is local to this disposable test process and changes no payload.
    await handle.evaluate(window => {
      window.__wakeTrace = [];
      const send = window.webContents.send.bind(window.webContents);
      window.webContents.send = (channel, ...args) => {
        if (channel === 'interaction:wake-generation') window.__wakeTrace.push(args[0]);
        return send(channel, ...args);
      };
    });
    await page.reload();
    await page.locator('[data-active-module="today"]').waitFor();
    result.wakePublications = await handle.evaluate(window => window.__wakeTrace);
  }
  result.window = await handle.evaluate(window => ({ bounds: window.getBounds(), fullScreen: window.isFullScreen(), visible: window.isVisible() }));
  result.display = await app.evaluate(({ screen }) => ({ bounds: screen.getPrimaryDisplay().bounds, workArea: screen.getPrimaryDisplay().workArea }));
  assert(result.window.visible, 'Installed window must be visible');
  assert.deepEqual(result.window.bounds, result.display.workArea, 'Installed window must fill its intended monitor work area');
  if (process.argv.includes('--expect-google-connected')) {
    // This expectation comes from the known connected pre-install baseline.
    // Empty calendars/task lists are valid; successful provider reads matter.
    await waitForAppState(page, async () => {
      const google = await window.wallTouch.getGoogleConnection();
      return google.account.state === 'connected' && google.calendar.state === 'live' && google.tasks.state === 'live';
    }, undefined, { polling: 250, timeout: 30000, label: 'live Google calendar and tasks' });
  result.googleBaselinePreserved = true;
  }
  if (process.argv.includes('--forecast-check')) {
    await page.waitForFunction(() => document.querySelectorAll('.today-forecast-day').length === 3, undefined, { timeout: 30000 });
    result.forecast = await page.locator('.today-weather-forecast').innerText();
  }
  if (process.argv.includes('--portfolio-check')) {
    await waitForAppState(page, async () => {
      const snapshot = await window.wallTouch.getSnapshot();
      return snapshot.today.portfolio !== null && snapshot.connections.portfolio.state === 'live';
    }, undefined, { timeout: 45000, label: 'live home portfolio' });
    await page.locator('.today-portfolio-copy strong').waitFor();
    result.portfolioLiveOnHome = true;
    await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).connections.spotify.state === 'live', undefined, { timeout: 30000, label: 'live Spotify' });
    result.spotifyLive = true;
  }
  if (process.argv.includes('--daylight-check')) {
    await waitForAppState(page, async () => typeof (await window.wallTouch.getSnapshot()).today.weather?.isDay === 'boolean', undefined, { timeout: 30000, label: 'provider weather daylight' });
    const weather = await page.evaluate(async () => (await window.wallTouch.getSnapshot()).today.weather);
    const current = page.locator('.today-weather-condition');
    await page.waitForFunction(night => document.querySelector('.today-weather-condition')?.getAttribute('aria-label')?.endsWith('at night') === night, !weather.isDay);
    const celestial = ['clear', 'partly-cloudy'].includes(weather.category);
    assert.equal(await current.locator('[data-weather-part="moon"]').count(), celestial && !weather.isDay ? 1 : 0);
    assert.equal(await current.locator('[data-weather-part="sun"]').count(), celestial && weather.isDay ? 1 : 0);
    const cache = JSON.parse(await readFile(join(profile, 'weather/weather-cache.json'), 'utf8'));
    assert.equal(cache.isDay, weather.isDay, 'Provider daylight must persist on disk');
    result.daylight = { isDay: weather.isDay, category: weather.category, label: await current.getAttribute('aria-label'), cachedFlagRetained: true };
  }
  result.connections = await page.evaluate(async () => {
    const snapshot = await window.wallTouch.getSnapshot();
    const google = await window.wallTouch.getGoogleConnection();
    const [hue, spotify, portfolio] = await Promise.all([window.wallTouch.getHueConnection(), window.wallTouch.getSpotifyConnection(), window.wallTouch.getRobinhoodConnection()]);
    return { theme: snapshot.settings.visualTheme, services: snapshot.services, google: google.account.state, calendar: google.calendar.state, tasks: google.tasks.state, calendarItems: snapshot.today.calendar.length, taskItems: snapshot.today.tasks.length, weatherPresent: Boolean(snapshot.today.weather),
      hue: { state: hue.connection.state, bridgeConfigured: Boolean(hue.connection.bridge), lights: hue.smartHome.lights.length },
      spotify: { state: spotify.connection.state, clientIdConfigured: spotify.connection.clientIdConfigured, message: spotify.connection.message },
      portfolio: { state: portfolio.state, reason: portfolio.reason }, newsItems: snapshot.today.headlines.length };
  });
  if (process.argv.includes('--google-task-lists-check')) {
    await waitForAppState(page, async () => ['live', 'error', 'offline', 'needs-action'].includes((await window.wallTouch.getGoogleConnection()).tasks.state), undefined, { timeout: 45000 });
    result.googleTaskListDiscovery = await page.evaluate(async () => {
      const connection = await window.wallTouch.getGoogleConnection();
      const detail = await window.wallTouch.getTasksDetail({ mode: 'lists', offset: 0, limit: 100 });
      return { state: connection.tasks.state, workPunchPresent: detail.taskLists.some(list => list.source === 'google' && list.title === 'Work (PUNCH)') };
    });
    if (result.googleTaskListDiscovery.state === 'live') assert(result.googleTaskListDiscovery.workPunchPresent, 'Work (PUNCH) must be discovered in Google Tasks list metadata');
  }
  async function capture(name, expectedTheme) {
    const escapedTargets = await page.locator('.today-module-open-surface, .today-module-heading-action').evaluateAll(buttons => buttons.flatMap(button => {
      const owner = button.classList.contains('today-module-heading-action') ? button.closest('.today-module-heading') : button.parentElement;
      const bounds = button.getBoundingClientRect();
      const container = owner?.getBoundingClientRect();
      if (!container || !bounds.width || !bounds.height) return [];
      const inside = bounds.left >= container.left - 1 && bounds.right <= container.right + 1 && bounds.top >= container.top - 1 && bounds.bottom <= container.bottom + 1;
      return inside ? [] : [{ label: button.getAttribute('aria-label'), bounds: bounds.toJSON(), container: container.toJSON() }];
    }));
    assert.deepEqual(escapedTargets, [], `${name}: widget tap targets must stay inside their own card or heading`);
    const assertExpectedScene = async () => {
      if (expectedTheme) assert.equal(await page.locator(`[data-visual-theme="${expectedTheme}"][data-active-module="today"]`).count(), 1,
        `${name}: route or theme changed during the check; reject this capture`);
    };
    await assertExpectedScene();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => document.getAnimations().every(animation => !Number.isFinite(animation.effect?.getComputedTiming().endTime) || animation.playState === 'finished' || animation.playState === 'idle'));
    if (process.argv.includes('--portfolio-reading-check') && await page.locator('[data-active-module="today"]').count()) {
      await page.locator('.today-portfolio-visual .portfolio-sparkline').waitFor();
      const reading = await page.locator('.today-portfolio-panel').evaluate(panel => {
        const labels = [...panel.querySelectorAll('.today-portfolio-holdings :is(strong,span,small), .today-portfolio-visual figcaption, .today-portfolio-visual small')];
        const amount = panel.querySelector('.today-portfolio-copy > strong');
        const range = document.createRange(); range.selectNodeContents(amount);
        return { fonts: labels.map(node => parseFloat(getComputedStyle(node).fontSize)),
          holdings: panel.querySelectorAll('.today-portfolio-holdings > div').length,
          amountLines: new Set([...range.getClientRects()].filter(rect => rect.width > 0).map(rect => Math.round(rect.top))).size,
          chartHeight: panel.querySelector('.portfolio-sparkline').getBoundingClientRect().height };
      });
      (result.portfolioReading ??= []).push({ screenshot: name, ...reading });
      assert(reading.holdings === 3 && reading.fonts.length >= 11 && reading.fonts.every(size => size >= 18), `${name}: connected portfolio text must use the wall reading scale`);
      assert(reading.amountLines === 1 && reading.chartHeight >= 111.5, `${name}: portfolio balance and graph must remain readable`);
    }
    if (process.argv.includes('--portfolio-check') && await page.locator('[data-active-module="today"]').count()) {
      const action = await page.getByRole('button', { name: 'Open portfolio', exact: true }).evaluate(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const text = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
        const box = node.getBoundingClientRect();
        const panel = node.closest('.today-portfolio-panel').getBoundingClientRect();
        return { lines: new Set(text.map(rect => Math.round(rect.top))).size, width: box.width, height: box.height,
          textFits: text.every(rect => rect.left >= box.left - 1 && rect.right <= box.right + 1 && rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1),
          insidePanel: box.left >= panel.left - 1 && box.right <= panel.right + 1 };
      });
      (result.portfolioActionLayouts ??= []).push({ screenshot: name, ...action });
      assert(action.lines === 1 && action.textFits && action.insidePanel && action.width >= 72 && action.height >= 72,
        `${name}: Portfolio Open must fit one line inside its panel and retain its touch target`);
    }
    if (process.argv.includes('--forecast-check') && await page.locator('[data-active-module="today"]').count()) {
      await page.waitForFunction(() => document.querySelectorAll('.today-forecast-day').length === 3);
      const forecast = await page.locator('.today-weather-forecast').evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const hero = element.closest('.gallery-hero')?.getBoundingClientRect();
        const days = [...element.querySelectorAll('.today-forecast-day')].map(day => {
          const rect = day.getBoundingClientRect();
          const inspectPart = part => {
            const partRect = part.getBoundingClientRect();
            const front = document.elementFromPoint(partRect.x + partRect.width / 2, partRect.y + partRect.height / 2);
            return { visible: partRect.width > 0 && partRect.height > 0 && getComputedStyle(part).visibility === 'visible',
              insideDay: partRect.left >= rect.left - 1 && partRect.right <= rect.right + 1 && partRect.top >= rect.top - 1 && partRect.bottom <= rect.bottom + 1,
              pointerEvents: getComputedStyle(part).pointerEvents,
              front: front ? `${front.tagName}.${front.className}` : null,
              unobscured: front !== null && day.contains(front) };
          };
          const text = [...day.querySelectorAll('time, strong, small')].map(inspectPart);
          const artwork = day.querySelector('.today-weather-artwork');
          return { text, icon: artwork ? inspectPart(artwork) : null };
        });
        return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom,
          viewportWidth: innerWidth, viewportHeight: innerHeight, heroBottom: hero?.bottom, days };
      });
      (result.forecastLayouts ??= []).push({ screenshot: name, ...forecast });
      assert(forecast.left >= 0 && forecast.right <= forecast.viewportWidth && forecast.top >= 0 && forecast.bottom <= forecast.viewportHeight, `${name}: forecast must fit the viewport`);
      assert(!forecast.heroBottom || forecast.bottom <= forecast.heroBottom + 1, `${name}: forecast must not overlap Gallery cards`);
      assert(forecast.days.every(day => day.icon && day.text.length >= 2 && [...day.text, day.icon].every(part => part.visible && part.insideDay && part.unobscured)), `${name}: forecast text and icons must remain visible and unobscured`);
    }
    await page.screenshot({ path: join(output, name) });
    await assertExpectedScene();
    result.screenshots.push(name);
    if (process.argv.includes('--dock-contrast')) {
      const controls = await inspectDockContrast(page);
      (result.dockContrast ??= []).push({ screenshot: name, controls });
      assert(controls.every(control => control.minimumContrast >= 4.5), `${name}: dock controls must be legible against rendered glass`);
    }
  }
  async function observePrismRoute(label) {
    const samples = [];
    for (let index = 0; index < 3; index += 1) {
      let sampleDeadline;
      const sample = await Promise.race([page.evaluate(() => new Promise(resolveSample => {
        const lights = () => [...document.querySelectorAll('.theme-stage > [data-theme-layer="midground"] .prism-light-effects, .prism-daybook > .prism-light-effects')].flatMap(element => element.getAnimations({ subtree: true }));
        const initial = lights().map(animation => ({ animation, time: Number(animation.currentTime) }));
        const started = performance.now();
        let callbacks = 0, last = started, longestGapMs = 0;
        const tick = now => {
          callbacks += 1;
          longestGapMs = Math.max(longestGapMs, now - last);
          last = now;
          if (now - started < 10000) { requestAnimationFrame(tick); return; }
          resolveSample({ durationMs: now - started, callbacks, longestGapMs, focused: document.hasFocus(),
            backdropAtStart: initial.length, backdropAdvancingAtEnd: initial.filter(({ animation, time }) => animation.playState === 'running' && Number(animation.currentTime) > time).length,
            retryVisible: [...document.querySelectorAll('button[aria-label="Retry motion"]')].some(button => button.getBoundingClientRect().height > 0),
            route: document.querySelector('[data-active-module]')?.getAttribute('data-active-module') });
        };
        requestAnimationFrame(tick);
      })), new Promise((_, reject) => {
        sampleDeadline = setTimeout(() => reject(new Error(`Prism ${label} frame sample exceeded 15 seconds`)), 15000);
      })]).finally(() => clearTimeout(sampleDeadline));
      samples.push(sample);
      console.log(`Prism ${label} ${index + 1}/3: backdrop=${sample.backdropAdvancingAtEnd}/${sample.backdropAtStart}, retry=${sample.retryVisible}, focus=${sample.focused}`);
    }
    (result.prismNavigationMotion ??= []).push({ label, samples });
    await capture(`prism-${label}.png`);
  }
  await capture('installed-today.png');
  if (process.argv.includes('--portfolio-check')) {
    await page.locator('.today-hero-clock time').click();
    await page.getByRole('button', { name: 'Open portfolio', exact: true }).click();
    await page.locator('[data-active-module="robinhood"]').waitFor();
    await page.locator('.portfolio-route-summary').waitFor();
    await capture('installed-portfolio.png');
    result.portfolioOpensInsideWallTouch = true;
    await page.getByRole('navigation', { name: 'WallTouch apps', exact: true }).getByRole('button', { name: 'Home', exact: true }).click();
    await page.locator('[data-active-module="today"]').waitFor();
  }
  // A cold start while Windows reports the display Off arms consume-next.
  // Wake on the non-interactive clock, never by retrying a command button.
  await page.locator('.today-hero-clock time').click();
  result.neutralWakeContact = true;
  if (process.argv.includes('--home-navigation-check')) {
    // Route-only check: never activate a light, scene, or other provider control.
    const dock = page.getByRole('navigation', { name: 'WallTouch apps', exact: true });
    assert.deepEqual(await dock.getByRole('button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label'))), ['Home', 'Media', 'Home controls', 'Board', 'Apps']);
    const home = dock.getByRole('button', { name: 'Home', exact: true });
    assert.equal(await home.getAttribute('data-primary-return'), 'true', 'Home must be the dashboard return target');
    const waitForHomeGraph = async () => {
      await page.locator('[data-active-module="today"]').waitFor();
      await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).activeRoute === 'today', undefined, { label: 'Home dashboard main route' });
      await page.locator('.today-portfolio-visual .portfolio-sparkline').waitFor({ timeout: 45000 });
      assert.equal(await home.getAttribute('aria-current'), 'page', 'Home must be selected on the dashboard');
    };
    await home.click();
    await waitForHomeGraph();
    const controls = dock.getByRole('button', { name: 'Home controls', exact: true });
    assert.equal(await controls.innerText(), 'Controls');
    await controls.click();
    await page.locator('[data-active-module="home-control"] .home-control-view').waitFor();
    await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).activeRoute === 'home-control', undefined, { label: 'Home controls main route' });
    assert.equal(await controls.getAttribute('aria-current'), 'page', 'Controls must be selected on the device route');
    await capture('installed-home-controls-navigation.png');
    await page.getByRole('button', { name: 'Back to Home', exact: true }).click();
    await waitForHomeGraph();
    await capture('installed-home-navigation-return.png');
    result.homeNavigation = { homeRoute: 'today', graphVisible: true, controlsRoute: 'home-control', backToHome: true, providerWrites: 0 };
  }
  if (process.argv.includes('--home-tools-check')) {
    const returnHome = async () => {
      await page.getByRole('button', { name: 'Back to Home', exact: true }).click();
      await page.locator('[data-active-module="today"]').waitFor();
      await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).activeRoute === 'today', undefined, { label: 'Today main route after editor' });
    };
    await page.getByRole('button', { name: 'Open Calendar', exact: true }).click();
    await page.locator('[data-active-module="calendar"]').waitFor();
    const addEvent = page.getByRole('button', { name: 'Add event', exact: true });
    await addEvent.and(page.locator(':enabled')).waitFor();
    await addEvent.click();
    await page.getByRole('heading', { name: 'New event', exact: true }).waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Event title');
    assert.equal(await page.locator('.calendar-event-record').count(), 0, 'The event list must not bury the editor');
    const titleBounds = await page.getByRole('textbox', { name: 'Event title', exact: true }).boundingBox();
    assert(titleBounds && titleBounds.y >= 0 && titleBounds.y + titleBounds.height < result.window.bounds.height - 150, 'The new event title must open visibly above the dock');
    await capture('installed-calendar-create.png');
    await returnHome();
    await page.getByRole('button', { name: 'Open Tasks', exact: true }).click();
    await page.locator('[data-active-module="tasks"]').waitFor();
    await page.getByRole('heading', { name: 'Tasks & Lists', exact: true }).waitFor();
    await capture('installed-tasks-expanded.png');
    await returnHome();
    result.homeTools = { calendar: true, calendarCreationForm: true, tasks: true, returnHome: true, providerWrites: 0 };
  }
  if (settingsCheck) {
    if (settingsCompact) {
      await handle.evaluate(window => { window.setFullScreen(false); window.setBounds({ x: 0, y: 0, width: 720, height: 1280 }); });
      await page.waitForFunction(() => innerWidth === 720 && innerHeight === 1280);
      result.settingsViewportOverride = '720x1280 isolated BrowserWindow after installed monitor checks';
    }
    if (candidateSettingsCss) {
      await page.addStyleTag({ content: await readFile(join(root, 'src/renderer/shell/settings/connections.css'), 'utf8') });
      result.visualOverride = 'Candidate connections.css on installed renderer; not installed shipping CSS';
    }
    result.settings = await checkInstalledSettings(page, capture);
    assert.deepEqual(result.settings.failures, [], 'Installed Settings regression check failed');
  }
  if (process.argv.includes('--local-apps')) result.localApps = await checkInstalledLocalApps(app, page, output);
  if (process.argv.includes('--setup-navigation-check')) {
    assert.equal(result.connections.spotify.state, 'unconfigured', 'This setup check requires the known unconfigured Spotify baseline');
    await page.getByRole('button', { name: 'Media', exact: true }).click();
    await page.locator('[data-active-module="media"]').waitFor();
    await page.getByRole('button', { name: 'Set up Spotify', exact: true }).click();
    await page.locator('[data-active-module="settings"]').waitFor();
    await page.waitForFunction(() => document.activeElement?.id === 'settings-spotify');
    const bounds = await page.locator('#settings-spotify').boundingBox();
    assert(bounds && bounds.y >= 0 && bounds.y < result.window.bounds.height, 'Spotify setup must scroll into the viewport');
    await page.getByRole('button', { name: 'Save client ID', exact: true }).waitFor();
    result.spotifySetupJump = { focused: true, visible: true };
    await capture('installed-spotify-setup.png');
    const providers = [['Google', 'settings-google'], ['Spotify', 'settings-spotify'], ['Hue lights', 'settings-hue'], ['Portfolio', 'settings-portfolio'], ['Recipes', 'settings-recipes']];
    const ids = providers.map(([, id]) => id);
    await page.waitForFunction(expected => expected.every(id => {
      const panel = document.getElementById(id);
      return panel && panel.getAttribute('aria-busy') !== 'true';
    }), ids);
    assert.deepEqual(await page.locator('.settings-scroll-stack').evaluate((stack, expected) => [...stack.querySelectorAll('section[id]')].map(section => section.id).filter(id => expected.includes(id)), ids), ids, 'Provider panels must follow their shortcut order');
    result.providerShortcuts = [];
    for (const [label, id] of providers) {
      await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: label, exact: true }).click();
      await page.waitForFunction(expected => document.activeElement?.id === expected, id);
      const panel = await page.locator(`#${id}`).boundingBox();
      assert(panel && panel.y >= 0 && panel.y < result.window.bounds.height - 150, `${label} setup must scroll above the dock`);
      result.providerShortcuts.push({ id, focused: true, top: panel.y });
    }
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Google', exact: true }).click();
    await page.waitForFunction(() => document.activeElement?.id === 'settings-google');
    await capture('installed-connections.png');
  }
  result.beforeSettings = await page.getByRole('button', { name: 'Settings', exact: true }).evaluate(button => ({ bounds: button.getBoundingClientRect().toJSON(), owner: button.getAttribute('data-wt-contact-owner'), disabled: button.disabled, focused: document.hasFocus(), dpr: devicePixelRatio }));
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('[data-active-module="settings"]').waitFor();
  await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).activeRoute === 'settings', undefined, { label: 'Settings main route' });
  if (process.argv.includes('--hue-discovery-check')) {
    assert.equal(result.connections.hue.state, 'unconfigured', 'Discovery check requires an unconfigured Hue baseline');
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Hue lights', exact: true }).click();
    await page.waitForFunction(() => document.activeElement?.id === 'settings-hue');
    const panel = page.getByRole('region', { name: 'Philips Hue connection', exact: true });
    await panel.getByRole('button', { name: 'Find bridges', exact: true }).click();
    await waitForAppState(page, async () => {
      const { connection } = await window.wallTouch.getHueConnection();
      return connection.state !== 'discovering' && connection.candidates.length > 0;
    }, undefined, { timeout: 15000, label: 'Hue bridge discovery' });
    const radios = panel.getByRole('radio');
    await radios.first().waitFor({ state: 'visible' });
    await panel.getByRole('button', { name: /^Continue with / }).and(page.locator(':enabled')).waitFor();
    assert(await radios.count() > 0, 'Discovered bridges must appear in the actual Settings UI');
    assert(await panel.getByRole('button', { name: /^Continue with / }).isEnabled(), 'Discovered bridge must be selectable for pairing');
    const { connection, smartHome } = await page.evaluate(() => window.wallTouch.getHueConnection());
    assert.equal(connection.state, 'unconfigured', 'Discovery must not pair automatically');
    assert.equal(smartHome.recentCommands.length, 0, 'Discovery must not send light commands');
    result.hueDiscovery = { candidates: connection.candidates, state: connection.state, paired: false, lightCommands: 0 };
    await capture('installed-hue-discovered.png');
  }
  await page.getByRole('button', { name: 'Themes', exact: true }).click();
  await page.getByRole('button', { name: 'Gallery', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Gallery 2', exact: true }).waitFor();
  await capture('installed-themes.png');
  assert.equal(await page.evaluate(async () => (await window.wallTouch.getSnapshot()).settings.visualTheme), result.connections.theme, 'Inspecting themes must not change the saved theme');
  if (process.argv.includes('--theme-failure-recovery')) {
    assert(themeSelection, 'Failure recovery check requires a replacement --themes selection');
    // Deliberately fail one artwork decode in this disposable renderer only.
    // Exercise the real picker/apply path without corrupting installed assets.
    await page.addInitScript(() => {
      const decode = window.createImageBitmap.bind(window);
      let failOnce = true;
      window.createImageBitmap = (...args) => {
        if (failOnce) { failOnce = false; return Promise.reject(new Error('Injected artwork decode failure')); }
        return decode(...args);
      };
    });
    await page.reload();
    await page.locator('[data-active-module="settings"]').waitFor();
    await page.getByRole('button', { name: 'Themes', exact: true }).click();
    await page.getByText(/Current theme package could not be loaded/).waitFor();
    assert(await page.getByRole('button', { name: 'Apply theme', exact: true }).isDisabled(), 'Failed artwork must not be applied');
    assert(await page.getByRole('button', { name: 'Prism', exact: true }).isEnabled(), 'A failed saved theme must not block other installed themes');
    result.injectedThemeFailure = true;
    await capture('installed-theme-failure-recoverable.png');
  }
  if (themeSelection) {
    if (candidateWallCss) {
      await page.addStyleTag({ content: await readFile(join(root, 'src/renderer/shell/today/wall-reading.css'), 'utf8') });
      result.visualOverride = 'Candidate wall-reading.css on installed renderer; not shipping CSS';
    }
    const registry = [...(await readFile(join(root, 'src/renderer/shell/design/themeDefinitions.ts'), 'utf8')).matchAll(/\{ id: "([a-z-]+)", label: "([^"]+)", collection:/g)].map(match => ({ id: match[1], label: match[2] }));
    const selectedIds = themeSelection === 'all' ? registry.map(theme => theme.id) : themeSelection.split(',');
    assert(selectedIds.length && selectedIds.every(id => registry.some(theme => theme.id === id)), 'Theme selection must use registered theme ids');
    result.themes = [];
    for (const theme of registry.filter(theme => selectedIds.includes(theme.id))) {
      // The initial capture is already in Settings. A redundant navigation can
      // arrive after theme selection and remount the draft; route equality alone
      // cannot establish completion when it was equal before the click.
      if (!await page.locator('[data-active-module="settings"]').count()) {
        await page.getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('[data-active-module="settings"]').waitFor();
        await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).activeRoute === 'settings', undefined, { label: 'Settings main route before theme selection' });
      }
      await page.getByRole('button', { name: 'Themes', exact: true }).click();
      await page.locator('.theme-picker[aria-busy="false"]').waitFor();
      await page.getByRole('button', { name: theme.label, exact: true }).click();
      await page.getByRole('button', { name: theme.label, exact: true, pressed: true }).waitFor();
      await page.locator('.theme-picker[aria-busy="false"]').waitFor();
      await page.getByRole('button', { name: 'Apply theme', exact: true }).and(page.locator(':enabled')).click();
      await page.locator(`[data-visual-theme="${theme.id}"][data-active-module="settings"]`).waitFor();
      if (cardBlurProbe) {
        // Diagnostic override only in this disposable process; retain artwork,
        // opacity, animation, input and all production performance guards.
        await page.locator('#card-blur-probe').evaluateAll(nodes => nodes.forEach(node => node.remove()));
        if (cardBlurProbe !== 'baseline') {
          const filter = cardBlurProbe === 'none' ? 'none' : 'blur(8px) saturate(108%)';
          const style = await page.addStyleTag({ content: `${cardBlurSelector}{backdrop-filter:${filter}!important}` });
          await style.evaluate(node => { node.id = 'card-blur-probe'; });
        }
        result.visualOverride = `Card blur ${cardBlurProbe}: disposable diagnostic, not installed styling`;
      }
      if (natureProbe) {
        const content = natureProbe === 'no-blur' ? '.wildheart-glass,.wildheart-house{backdrop-filter:none!important}'
          : '.wildheart-mist{inset:0 0 auto;height:19vh}';
        await page.addStyleTag({ content });
        result.visualOverride = `Wildheart ${natureProbe} CSS probe; not installed styling`;
      }
      if (prismNavigationMotion) await observePrismRoute('settings-initial');
      await page.getByRole('navigation', { name: 'WallTouch apps', exact: true }).getByRole('button', { name: 'Home', exact: true }).click();
      await page.locator(`[data-visual-theme="${theme.id}"][data-active-module="today"]`).waitFor();
      await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).activeRoute === 'today', undefined, { label: 'Today main route after theme selection' });
      if (process.argv.includes('--home-compositing-check')) {
        (result.homeCompositing ??= []).push({ theme: theme.id, ...await checkInstalledHomeCompositing(page) });
      }
      if (cardBlurProbe) {
        const surfaces = await page.locator(cardBlurSelector).evaluateAll(nodes => nodes.map(node => ({
          classes: [...node.classList], filter: getComputedStyle(node).backdropFilter, width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height
        })));
        assert(surfaces.length > 0, `${theme.label}: diagnostic must target existing card surfaces`);
        if (theme.id === 'techno') assert(['forge-reactor-band', 'forge-panel', 'forge-house-conduit'].every(name => surfaces.some(surface => surface.classes.includes(name))), 'Forge diagnostic must cover reactor, panels, and house conduit');
        if (cardBlurProbe !== 'baseline') assert(surfaces.every(surface => cardBlurProbe === 'none' ? surface.filter === 'none' : surface.filter.includes('blur(8px)')), `${theme.label}: diagnostic CSS must take effect`);
        (result.cardBlurSurfaces ??= []).push({ theme: theme.id, surfaces });
      }
      const reading = await page.evaluate(() => {
        const sizes = selector => [...document.querySelectorAll(selector)].map(element => parseFloat(getComputedStyle(element).fontSize));
        return { body: sizes('.today-entry-copy strong'), secondary: sizes('.today-entry-copy small'), heading: sizes('.today-module-heading') };
      });
      if (process.argv.includes('--wall-reading-check') && !['open-house', 'gallery-two'].includes(theme.id)) {
        for (const [role, minimum] of [['body', 26], ['secondary', 22], ['heading', 24]]) assert(reading[role].length > 0 && reading[role].every(size => size >= minimum), `${theme.label}: wall ${role} sizes too small ${JSON.stringify(reading)}`);
      }
      if (!cleanMotion) await capture(`theme-${theme.id}-start.png`, theme.id);
      const observation = await page.evaluate(async durationMs => {
        const sample = () => document.getAnimations().map(animation => ({ name: animation.animationName ?? animation.constructor.name, state: animation.playState, time: Number(animation.currentTime), target: animation.effect?.target?.className?.toString() ?? '' }));
        const before = sample();
        const focusedBefore = document.hasFocus();
        const frames = [];
        const started = performance.now();
        const longTasks = [];
        const taskObserver = PerformanceObserver.supportedEntryTypes.includes('longtask') ? new PerformanceObserver(list => {
          longTasks.push(...list.getEntries().map(entry => ({ startMs: entry.startTime - started, durationMs: entry.duration })));
        }) : null;
        taskObserver?.observe({ type: 'longtask' });
        const windows = [];
        let windowStart = started, windowCallbacks = 0, windowGap = 0, previous = started, pausedAtMs = null;
        let frame;
        const observe = time => {
          if (time - started >= 2000) frames.push(time);
          windowCallbacks += 1;
          windowGap = Math.max(windowGap, time - previous);
          previous = time;
          if (time - windowStart >= 1000) {
            const paused = [...document.querySelectorAll('button[aria-label="Retry motion"]')].some(node => node.getBoundingClientRect().height > 0);
            if (paused && pausedAtMs === null) pausedAtMs = time - started;
            windows.push({ elapsedMs: time - started, durationMs: time - windowStart, callbacks: windowCallbacks, longestGapMs: windowGap, paused });
            windowStart = time; windowCallbacks = 0; windowGap = 0;
          }
          frame = requestAnimationFrame(observe);
        };
        frame = requestAnimationFrame(observe);
        // Measurement interval, not a replacement for route readiness waits.
        // Covers the 2-second startup settling plus a full 5-second guard window.
        await new Promise(resolveWait => setTimeout(resolveWait, durationMs));
        cancelAnimationFrame(frame);
        taskObserver?.disconnect();
        const gaps = frames.slice(1).map((time, index) => time - frames[index]);
        return { before, after: sample(), windows, longTasks, pausedAtMs, focusedBefore, focusedAfter: document.hasFocus(), measurementMs: durationMs, callbackCountAfterSettle: frames.length, longestCallbackGapMs: gaps.length ? Math.max(...gaps) : null, retryVisible: [...document.querySelectorAll('button')].some(button => button.getAttribute('aria-label') === 'Retry motion' && button.getBoundingClientRect().height > 0), horizontalOverflow: document.documentElement.scrollWidth > innerWidth, viewport: { width: innerWidth, height: innerHeight }, composition: document.querySelector('[data-composition]')?.getAttribute('data-composition') };
      }, Math.max(motionDurationMs ?? 8000, theme.id === 'nature' ? 24000 : 8000));
      await capture(`theme-${theme.id}-end.png`, theme.id);
      result.themes.push({ ...theme, reading, ...observation });
      if (process.argv.includes('--theme-reading-layout-check') && ['fantasy', 'moonlit-archive'].includes(theme.id)) {
        const layout = await page.evaluate(id => {
          const bounds = selector => { const node = document.querySelector(selector); return node ? { width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height, x: node.getBoundingClientRect().x, right: node.getBoundingClientRect().right } : null; };
          const failures = [];
          if (id === 'fantasy') {
            const columns = bounds('.skykeep-briefing-columns');
            const news = bounds('.skykeep-news');
            const living = bounds('.skykeep-living-column');
            const recipeImage = bounds('.skykeep-living-column > .skykeep-recipe:only-child .today-recipe-image');
            if (!columns || !news || news.width < columns.width * .44) failures.push('Skykeep briefing is squeezed below a readable half-width column');
            if (living && (!columns || living.x > columns.x + 1 || living.right < columns.right - 1)) failures.push('Skykeep living row does not span the reading columns');
            if (recipeImage && recipeImage.width > recipeImage.height * 2.1) failures.push('Skykeep recipe image is cropped into an excessively shallow strip');
            return { id, columns, news, living, recipeImage, failures };
          }
          const range = document.querySelector('.archive-hero .today-weather-range');
          const scene = bounds('.archive-hero .today-weather-scene');
          if (!range) return { id, failures: ['Archive weather range is unavailable for connected verification'] };
          const ink = document.createRange(); ink.selectNodeContents(range);
          const lines = [...new Set([...ink.getClientRects()].filter(rect => rect.width > 0).map(rect => Math.round(rect.top)))];
          const inkBounds = ink.getBoundingClientRect();
          if (lines.length !== 1) failures.push('Archive high/low range wraps onto multiple lines');
          if (!scene || inkBounds.left < scene.x - 1 || inkBounds.right > scene.right + 1) failures.push('Archive weather range escapes its panel');
          const recipeImage = bounds('.archive-ledger > .archive-recipe:only-child .today-recipe-image');
          if (recipeImage && recipeImage.width > recipeImage.height * 2.1) failures.push('Archive recipe image is cropped into an excessively shallow strip');
          return { id, rangeLines: lines.length, scene, rangeWidth: inkBounds.width, recipeImage, failures };
        }, theme.id);
        (result.themeReadingLayouts ??= []).push(layout);
      }
      if (process.argv.includes('--weather-detail-check')) (result.weatherDetails ??= []).push(await checkInstalledWeatherDetails(page, capture, theme.id));
      if (cleanMotion) {
        const sceneAnimations = observation.after.filter(animation => animation.name !== 'CSSTransition' && !animation.name.startsWith('today-'));
        const motionFailures = [];
        if (!observation.focusedBefore || !observation.focusedAfter || observation.retryVisible)
          motionFailures.push(`${theme.label}: motion check requires a focused scene without a safety pause`);
        if (!(sceneAnimations.length > 0 && sceneAnimations.every(animation => animation.state === 'running'
          && observation.before.some(before => before.name === animation.name && before.target === animation.target && animation.time > before.time))))
          motionFailures.push(`${theme.label}: theme-specific animation must advance, not just weather or route transitions`);
        if (collectMotionFailures) (result.themeMotionFailures ??= []).push(...motionFailures);
        else assert.deepEqual(motionFailures, []);
      }
      if (theme.id === 'nature') {
        const before = observation.before.filter(animation => animation.name === 'wildheart-mist-drift');
        const after = observation.after.filter(animation => animation.name === 'wildheart-mist-drift');
        assertThemeMotion(!observation.retryVisible && before.length === 1 && after.length === 1 && after[0].state === 'running' && after[0].time > before[0].time,
          'Wildheart must retain one advancing mist animation without a foreground safety pause');
        if (!natureProbe) {
          const geometry = await page.evaluate(() => {
            const owner = document.querySelector('.wildheart-atmosphere');
            const glass = [...document.querySelectorAll('.wildheart-glass,.wildheart-house')];
            return { bottom: owner?.getBoundingClientRect().bottom, clip: owner ? getComputedStyle(owner).overflow : null,
              firstPanelTop: Math.min(...glass.map(node => node.getBoundingClientRect().top)), blur: glass.map(node => getComputedStyle(node).backdropFilter) };
          });
          assert(geometry.bottom <= geometry.firstPanelTop && geometry.clip === 'clip' && geometry.blur.every(value => value.includes('blur(')), 'Wildheart mist must stay above retained blurred reading panels');
          result.wildheartGeometry = geometry;
        }
      }
      if (theme.id === 'living-canopy') {
        const geometry = await page.locator('.today-hero-clock').evaluate(clock => {
          const bounds = selector => { const range = document.createRange(); range.selectNodeContents(clock.querySelector(selector)); return range.getBoundingClientRect(); };
          return { timeBottom: bounds('time').bottom, dateTop: bounds('.today-hero-date').top };
        });
        assert(geometry.timeBottom <= geometry.dateTop, 'Living Canopy clock text must not overlap its date');
        result.canopyClockGeometry = geometry;
      }
      if (theme.id === 'moonlit-archive') {
        const assets = await page.locator('[data-theme-stage] [data-decoded-theme-surface]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-decoded-theme-surface')).sort());
        assert.deepEqual(assets, ['archive-astrolabe-v2', 'archive-environment-v2', 'archive-page-v2'], 'Archive must paint exactly three retained assets');
        for (const name of ['archive-instrument-turn', 'archive-leaf-float']) {
          const before = observation.before.filter(animation => animation.name === name);
          const after = observation.after.filter(animation => animation.name === name);
          assertThemeMotion(before.length === 1 && after.length === 1 && after[0].state === 'running' && after[0].time > before[0].time, `${name}: installed motion must advance without a duplicate owner`);
        }
        assertThemeMotion(!observation.retryVisible, 'Archive must not trip the motion guard in the foreground observation');
      }
      if (theme.id === 'bathysphere') {
        const assets = await page.locator('[data-theme-stage] [data-decoded-theme-surface]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-decoded-theme-surface')).sort());
        assert.deepEqual(assets, ['bathysphere-environment-v2', 'bathysphere-jellyfish-v2'], 'Bathysphere must paint exactly two retained assets');
        const before = observation.before.filter(animation => animation.name === 'bathysphere-jellyfish-drift');
        const after = observation.after.filter(animation => animation.name === 'bathysphere-jellyfish-drift');
        assertThemeMotion(before.length === 1 && after.length === 1 && after[0].state === 'running' && after[0].time > before[0].time, 'Bathysphere jellyfish must advance with one animation owner');
        assertThemeMotion(!observation.retryVisible, 'Bathysphere must not trip the motion guard in the foreground observation');
      }
      assert(!observation.horizontalOverflow, `${theme.label}: viewport has horizontal overflow`);
      console.log(`Captured installed ${theme.label}: retry=${observation.retryVisible}, overflow=${observation.horizontalOverflow}`);
      if (process.argv.includes('--theme-detail-check')) {
        for (const [label, route] of [['Home controls', 'home-control'], ['Media', 'media'], ['Settings', 'settings']]) {
          await page.getByRole('button', { name: label, exact: true }).click();
          await page.locator(`[data-visual-theme="${theme.id}"][data-active-module="${route}"]`).waitFor();
            await waitForAppState(page, expected => window.wallTouch.getSnapshot().then(snapshot => snapshot.activeRoute === expected), route, { label: `theme detail main route ${route}` });
            if (route === 'settings') {
              await page.locator('.theme-picker[aria-busy="false"] [data-testid="theme-preview"][data-preview-status="ready"]').waitFor();
            }
          const filename = `theme-${theme.id}-${route}.png`;
          await capture(filename);
          const detail = await page.evaluate(() => ({
            route: document.querySelector('[data-active-module]')?.getAttribute('data-active-module'),
            theme: document.querySelector('[data-visual-theme]')?.getAttribute('data-visual-theme'),
            horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
            dockButtonCount: document.querySelectorAll('.portrait-dock-shell button').length,
            dockVisible: [...document.querySelectorAll('.portrait-dock-shell button')].every(button => {
              const bounds = button.getBoundingClientRect();
              return bounds.width > 0 && bounds.height > 0 && bounds.left >= -1 && bounds.right <= innerWidth + 1 && bounds.top >= -1 && bounds.bottom <= innerHeight + 1;
            })
          }));
          (result.themeDetails ??= []).push({ screenshot: filename, ...detail });
          assert.equal(detail.theme, theme.id, `${label}: theme must persist across navigation`);
          assert(!detail.horizontalOverflow && detail.dockButtonCount >= 6 && detail.dockVisible, `${theme.label} ${label}: route and dock must fit`);
          if (route === 'settings' && settingsCheck) {
            const settings = await checkInstalledSettings(page, name => capture(name.replace('installed-', `theme-${theme.id}-`)));
            (result.themeSettings ??= []).push({ theme: theme.id, ...settings });
            assert.deepEqual(settings.failures, [], `${theme.label}: Settings regression check failed`);
          }
          if (route === 'home-control') {
            const home = await page.locator('.home-control-view').evaluate(node => {
              const style = getComputedStyle(node.closest('[data-route-surface]'));
              const setup = node.querySelector('.primary-button');
              const bounds = setup?.getBoundingClientRect();
              const dock = document.querySelector('.portrait-dock-shell').getBoundingClientRect();
              return { disconnected: node.classList.contains('home-control-disconnected'), height: node.getBoundingClientRect().height,
                routeBackground: style.backgroundColor, routeImage: style.backgroundImage, routeBlur: style.backdropFilter,
                setupReachable: !bounds || (bounds.top >= 0 && bounds.bottom <= dock.top && bounds.height >= 72 && bounds.width >= 72) };
            });
            (result.homeMaterials ??= []).push({ theme: theme.id, ...home });
            assert.equal(home.routeBackground, 'rgba(0, 0, 0, 0)', 'Home scroll owner must not paint a full-screen background');
            assert.equal(home.routeImage, 'none');
            assert.equal(home.routeBlur, 'none');
            if (home.disconnected) assert(home.height < 600 && home.setupReachable, 'Unpaired Home must remain compact with setup above the dock');
          }
          if (route === 'media') {
            const media = await page.locator('.spotify-media').evaluate(node => {
              const routeStyle = getComputedStyle(node.closest('[data-route-surface]'));
              const setup = node.querySelector('.spotify-media-empty-card button');
              const bounds = setup?.getBoundingClientRect();
              const dockTop = document.querySelector('.portrait-dock-shell').getBoundingClientRect().top;
              return { unconfigured: node.classList.contains('spotify-media-empty'), height: node.getBoundingClientRect().height,
                routeBackground: routeStyle.backgroundColor, routeImage: routeStyle.backgroundImage, routeBlur: routeStyle.backdropFilter,
                setupReachable: !bounds || (bounds.top >= 0 && bounds.bottom <= dockTop && bounds.width >= 72 && bounds.height >= 72) };
            });
            (result.mediaMaterials ??= []).push({ theme: theme.id, ...media });
            assert.equal(media.routeBackground, 'rgba(0, 0, 0, 0)');
            assert.equal(media.routeImage, 'none');
            assert.equal(media.routeBlur, 'none');
            if (media.unconfigured) assert(media.height < 600 && media.setupReachable, 'Spotify setup must remain compact above the dock');
          }
          if (theme.id === 'bathysphere') {
            const initialTransform = await page.locator('.bathysphere-stage-life .theme-retained-surface').evaluate(node => getComputedStyle(node).transform);
            await page.waitForFunction(previous => {
              const node = document.querySelector('.bathysphere-stage-life .theme-retained-surface');
              return node && getComputedStyle(node).transform !== previous && node.getAnimations().some(animation => animation.playState === 'running');
            }, initialTransform, { timeout: 5000 });
            // Settings has an intentional thumbnail preview, independent of the
            // two full-size stage surfaces. Do not count its canvas as a duplicate.
            const assets = await page.locator('[data-theme-stage] [data-decoded-theme-surface]').evaluateAll(nodes => nodes.filter(node => !node.closest('[data-testid="theme-preview"]')).map(node => node.getAttribute('data-decoded-theme-surface')).sort());
            assert.deepEqual(assets, ['bathysphere-environment-v2', 'bathysphere-jellyfish-v2'], `${label}: Bathysphere assets must remain singly owned`);
          }
        }
        await page.getByRole('navigation', { name: 'WallTouch apps', exact: true }).getByRole('button', { name: 'Home', exact: true }).click();
        await page.locator(`[data-visual-theme="${theme.id}"][data-active-module="today"]`).waitFor();
        await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).activeRoute === 'today', undefined, { label: 'Today main route after theme detail' });
      }
      if (prismNavigationMotion) {
        await observePrismRoute('today');
        await page.getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('[data-active-module="settings"]').waitFor();
        await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).activeRoute === 'settings', undefined, { label: 'Settings main route for Prism motion' });
        await page.getByRole('button', { name: 'Themes', exact: true }).click();
        await page.locator('.theme-picker[aria-busy="false"]').waitFor();
        await observePrismRoute('settings-return');
        assert(result.prismNavigationMotion.every(route => route.samples.every(sample => sample.focused && !sample.retryVisible && sample.backdropAtStart === 4 && sample.backdropAdvancingAtEnd === 4)), 'Prism must retain four advancing backdrop lights across Settings / Today / Settings');
      }
    }
  }
  if (process.argv.includes('--custom-apps-check')) {
    result.customApps = await checkInstalledCustomApps(page, capture, { app });
    await page.evaluate(() => window.wallTouch.navigate('today'));
    await page.locator('[data-active-module="today"]').waitFor();
  }
  if (process.argv.includes('--board')) result.board = await checkInstalledBoard(page, capture);
  if (result.board || result.customApps) {
    const beforeRestart = await page.evaluate(async () => (await window.wallTouch.getSnapshot()).settings);
    await app.close();
    app = undefined;
    app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`], env, timeout: 30000 });
    const restartedIdentity = await app.evaluate(({ app }) => ({ profile: app.getPath('userData'), version: app.getVersion(), packaged: app.isPackaged }));
    assert.equal(resolve(restartedIdentity.profile).toLowerCase(), resolve(profile).toLowerCase());
    assert(restartedIdentity.packaged && restartedIdentity.version === expectedVersion);
    page = undefined;
    const restartDeadline = Date.now() + 30000;
    while (!page && Date.now() < restartDeadline) {
      for (const candidate of app.windows()) {
        if (await candidate.evaluate(() => typeof window.wallTouch?.getBoardScene === 'function').catch(() => false)) { page = candidate; break; }
      }
      if (!page) await new Promise(resolveWait => setTimeout(resolveWait, 100));
    }
    assert(page, 'Installed shell must become ready after restart');
    page.on('pageerror', error => result.rendererErrors.push(error.message));
    await page.locator('[data-active-module="today"]').waitFor();
    await page.mouse.click(2, 2);
    if (result.board) {
      assert.equal(drawingDigest(await readDrawingScenes(page)), result.board.savedDigest, 'Drawing elements must survive an actual process restart');
      result.board.restartRetained = true;
    }
    if (result.customApps) {
      const custom = await page.evaluate(async id => (await window.wallTouch.getSnapshot()).applications.applications.find(item => item.id === id), result.customApps.persistenceId);
      assert.equal(custom?.name, result.customApps.persistenceName, 'Custom app must survive actual process restart');
      result.customApps.restartRetained = true;
    }
    assert.deepEqual(await page.evaluate(async () => (await window.wallTouch.getSnapshot()).settings), beforeRestart);
    await capture('installed-after-restart.png');
  }
  if (process.argv.includes('--upgrades-check')) result.upgrades = await checkInstalledUpgrades(page, capture);
  else if (process.argv.includes('--portfolio-charts-check')) result.portfolioCharts = await checkInstalledUpgrades(page, capture, { portfolioOnly: true });
  if (process.argv.includes('--home-widgets-check')) {
    await page.evaluate(() => window.wallTouch.navigate('today'));
    await page.locator('[data-active-module="today"]').waitFor();
    result.homeWidgets = await checkHomeWidgets(page, capture, { prefix: 'widgets-0111' });
  }
  if (process.argv.includes('--hue-controls-check')) result.hueControls = await checkInstalledHueControls(page, capture);
  if (process.argv.includes('--spotify-state-check')) {
    await page.evaluate(() => window.wallTouch.navigate('media'));
    await page.locator('[data-active-module="media"]').waitFor();
    const spotify = await page.evaluate(() => window.wallTouch.getSpotifyConnection());
    if (spotify.connection.state === 'error' && spotify.connection.clientIdConfigured) {
      await page.getByRole('heading', { name: 'Media', exact: true }).waitFor();
      if (spotify.connection.message) await page.getByText(spotify.connection.message, { exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Set up Spotify', exact: true }).count(), 0, 'Provider error must not become first-time onboarding');
    }
    await capture('installed-spotify-state.png');
    result.spotifyState = { state: spotify.connection.state, configured: spotify.connection.clientIdConfigured, actualProviderErrorShown: spotify.connection.state === 'error', commandsSent: 0 };
    await page.evaluate(() => window.wallTouch.navigate('today'));
    await page.locator('[data-active-module="today"]').waitFor();
  }
  if (process.argv.includes('--spotify-pages-check')) result.spotifyPages = await checkInstalledSpotifyPages(page, capture);
  if (process.argv.includes('--spotify-search-check')) result.spotifySearch = await checkInstalledSpotifySearch(page, capture);
  if (process.argv.includes('--spotify-touch-check')) result.spotifyTouch = await checkInstalledSpotifyTouch(page, capture);
  if (process.argv.includes('--global-keyboard-check')) result.globalKeyboard = await checkInstalledGlobalKeyboard(page, capture);
  if (process.argv.includes('--board-editing-check')) result.boardEditing = await checkInstalledBoardEditing(page, capture);
  if (process.argv.includes('--board-backup-check')) result.boardBackup = await checkInstalledBoardBackup(app, page, capture);
  if (process.argv.includes('--recipe-image-check')) result.recipeImage = await checkInstalledRecipeImage(page, capture);
  if (process.argv.includes('--recipe-route-check')) result.recipeRoute = await checkInstalledRecipeRoute(page, capture, { noBlurProbe: process.argv.includes('--recipe-no-blur-probe'), diagnostic: process.argv.includes('--recipe-route-diagnostic') });
  if (process.argv.includes('--spotify-media-check')) {
    await page.evaluate(() => window.wallTouch.navigate('media'));
    await page.locator('[data-active-module="media"]').waitFor();
    const spotify = await page.evaluate(() => window.wallTouch.refreshSpotify());
    assert.equal(spotify.connection.state, 'connected', 'Spotify must remain connected after an actual provider refresh');
    await page.getByRole('heading', { name: 'Media', exact: true }).waitFor();
    await capture('installed-spotify-media.png');
    result.spotifyMedia = { state: spotify.connection.state, playbackState: spotify.media.playbackState, hasCurrentTrack: !!spotify.media.currentItem, deviceCount: spotify.devices.length, playbackCommandsSent: 0 };
    if (process.argv.includes('--spotify-library-check')) result.spotifyLibrary = await checkInstalledSpotifyLibrary(page, spotify, capture);
    await page.evaluate(() => window.wallTouch.navigate('today'));
    await page.locator('[data-active-module="today"]').waitFor();
  }
  assert.deepEqual(result.themeMotionFailures ?? [], [], 'Collected theme motion failures');
  if (process.argv.includes('--theme-reading-layout-check')) assert(result.themeReadingLayouts?.length > 0, 'Reading layout verification requires a Skykeep or Archive theme selection');
  assert.deepEqual((result.themeReadingLayouts ?? []).flatMap(layout => layout.failures), [], 'Theme reading layout failures');
  assert.deepEqual(result.rendererErrors, []);
  result.verdict = 'PASS';
} catch (error) {
  result.error = error.message;
  result.errorStack = error.stack;
  if (app && !page) result.startupWindows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(window => ({
    visible: window.isVisible(), loading: window.webContents.isLoading(),
    pathname: (() => { try { return new URL(window.webContents.getURL()).pathname; } catch { return ''; } })()
  }))).catch(() => []);
  if (page && !page.isClosed()) {
    result.failureState = await page.evaluate(async () => ({ focused: document.hasFocus(), visibility: document.visibilityState, rendererRoute: document.querySelector('[data-active-module]')?.getAttribute('data-active-module'), mainRoute: (await window.wallTouch.getSnapshot()).activeRoute, trace: window.__installedRouteTrace })).catch(() => null);
    await page.screenshot({ path: join(output, 'failure.png') }).catch(() => undefined);
    if (process.argv.includes('--local-apps')) {
      await captureLocalAppWindow(app, page, join(output, 'failure-window.png')).catch(() => undefined);
    }
  }
  process.exitCode = 1;
} finally {
  if (result.verdict !== 'PASS') await writeFile(join(output, 'main-diagnostics.private.log'), mainDiagnostics);
  if (app && displaySleepBlocker !== undefined) await app.evaluate(({ powerSaveBlocker }, id) => powerSaveBlocker.stop(id), displaySleepBlocker).catch(() => undefined);
  await app?.close();
  await writeFile(join(output, 'results.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  const temporaryProfile = resolve(profile);
  assert(dirname(temporaryProfile) === resolve(tmpdir()) && /^wt-check-[a-zA-Z0-9]+$/.test(basename(temporaryProfile)), 'Refusing to clean an unexpected profile path');
  await rm(temporaryProfile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
}
