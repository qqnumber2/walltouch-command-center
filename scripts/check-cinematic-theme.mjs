import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { _electron as electron } from 'playwright-core';
import sharp from 'sharp';
import { waitForAppState } from './wait-for-app-state.mjs';

// Explicitly run against a ready package. Video cadence needs a visible,
// focused window: Windows may occlude transparent or inactive test windows.
assert(process.argv.slice(2).every(argument => ['--installed', '--aurora', '--all-themes'].includes(argument)), 'Usage: node scripts/check-cinematic-theme.mjs [--installed] [--aurora|--all-themes]');
const root = resolve(import.meta.dirname, '..');
const installed = process.argv.includes('--installed');
const aurora = process.argv.includes('--aurora');
const allThemes = process.argv.includes('--all-themes');
assert(!(allThemes && aurora), 'Select one cinematic check mode');
const themeId = allThemes ? 'moonlit-archive' : aurora ? 'aurora-falls-cinematic' : 'living-canopy-cinematic';
const themeLabel = aurora ? 'Aurora Falls' : 'Living Canopy Cinematic';
assert(!installed || process.env.LOCALAPPDATA, 'Installed check requires LOCALAPPDATA');
const sourceExecutable = installed
  ? join(process.env.LOCALAPPDATA, 'Programs/walltouch-command-center/WallTouch Command Center.exe')
  : join(root, 'release/win-unpacked/WallTouch Command Center.exe');
const output = join(root, allThemes ? 'artifacts/all-theme-cinema' : aurora ? 'artifacts/aurora-falls' : 'artifacts/cinematic-theme', installed ? 'installed' : 'candidate');
const expectedVersion = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version;
const expectedLabels = ['Gallery', 'Gallery 2', 'Prism', 'Neon Forge', 'Starfall', 'Abyssal Kingdom', 'Skykeep', 'Wildheart', 'Signal Lattice', 'Bathysphere', 'Moonlit Archive', 'Living Canopy', 'Living Canopy Cinematic', 'Aurora Falls'];
const expectedIds = ['open-house', 'gallery-two', 'colorful', 'techno', 'deep-space', 'deep-sea', 'fantasy', 'nature', 'signal-lattice', 'bathysphere', 'moonlit-archive', 'living-canopy', 'living-canopy-cinematic', 'aurora-falls-cinematic'];
const stageVideo = '[data-theme-layer="base-plate"] [data-cinematic-background] video';
const previewVideo = '.theme-preview [data-cinematic-background] video';
const result = { verdict: 'FAIL', installedSource: installed, rendererErrors: [], samples: [] };
let application, page, executablePath, profile;
const sha256 = async path => createHash('sha256').update(await readFile(path)).digest('hex');
await mkdir(output, { recursive: true });

async function launch() {
  const env = { ...process.env, WALLTOUCH_DISPLAY_IDLE_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  application = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`], env, timeout: 60000 });
  const identity = await application.evaluate(({ app }) => ({ profile: app.getPath('userData'), packaged: app.isPackaged, version: app.getVersion(), guarded: globalThis.__displayIdleProbe?.startupGuard }));
  assert.equal(resolve(identity.profile).toLowerCase(), resolve(profile).toLowerCase(), 'Never test the owner profile');
  assert(identity.packaged && identity.guarded, 'Packaged app must start behind the safety wrapper');
  assert.equal(identity.version, expectedVersion);
  result.version = identity.version;
  result.isolatedProfile = true;
  page = undefined;
  const deadline = Date.now() + 60000;
  while (!page && Date.now() < deadline) {
    // Audio/web hosts may be hidden or unresponsive. Select by URL without
    // evaluating their page context or changing their visibility.
    const candidates = application.windows().filter(candidate => candidate.url().startsWith('file:') && new URL(candidate.url()).pathname.endsWith('/dist-release/renderer/shell.html'));
    assert(candidates.length <= 1, 'Expected only one release shell');
    page = candidates[0];
    if (!page) await new Promise(done => setTimeout(done, 100));
  }
  assert(page, 'Packaged release shell must load');
  page.setDefaultTimeout(30000);
  page.on('pageerror', error => result.rendererErrors.push(error.message));
  const windowHandle = await application.browserWindow(page);
  await windowHandle.evaluate(window => {
    window.setOpacity(1); window.setFocusable(true); window.setIgnoreMouseEvents(false);
    window.webContents.setBackgroundThrottling(false);
    window.setFullScreen(true); window.show(); window.focus();
  });
  await page.waitForFunction(() => document.visibilityState === 'visible' && document.hasFocus() && typeof window.wallTouch?.getSnapshot === 'function');
  await waitForAppState(page, async () => {
    const settings = (await window.wallTouch.getSnapshot()).settings;
    return settings.displayOffMinutes === 0 && settings.startAtLogin === false && settings.googleOAuthClientId === null;
  }, undefined, { label: 'isolated safe startup settings' });
  await application.evaluate(() => {
    const helper = process._getActiveHandles().find(handle => /WallTouch\.DisplayWatch\.exe$/i.test(handle.spawnfile ?? ''));
    if (!helper?.stdin?.write.__displayIdleSafe) throw new Error('Native display OFF interception must be armed');
  });
  await page.locator('[data-portrait-dock]').waitFor();
  result.visibleRenderer = true;
}

async function navigate(route, label) {
  await page.getByRole('button', { name: route === 'today' ? 'Home' : label, exact: true }).click();
  await page.locator(`[data-active-module="${route}"]`).waitFor();
  await waitForAppState(page, async expected => (await window.wallTouch.getSnapshot()).activeRoute === expected, route, { label: `${route} route` });
}

async function waitForVideo(selector) {
  await page.waitForFunction(selector => {
    const video = document.querySelector(selector);
    return document.visibilityState === 'visible' && video?.readyState >= 2 && video.videoWidth > 0 && !video.paused && video.currentTime > 0 && video.closest('[data-cinematic-background]')?.dataset.cinematicState === 'playing';
  }, selector, { timeout: 45000 });
  assert.equal(await page.locator(selector).count(), 1, 'Exactly one video must own this backdrop');
}

async function sampleFrames(selector, name) {
  await waitForVideo(selector);
  const frames = await page.locator(selector).evaluate(video => new Promise((resolveFrames, reject) => {
    if (!video.requestVideoFrameCallback) { reject(new Error('Decoded video frame callbacks are unavailable')); return; }
    const canvas = document.createElement('canvas');
    canvas.width = 360; canvas.height = 640;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) { reject(new Error('Canvas context unavailable')); return; }
    let callback, first;
    const timer = setTimeout(() => { video.cancelVideoFrameCallback(callback); reject(new Error('Video frame sampling exceeded 12 seconds')); }, 12000);
    const draw = () => {
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      return { png: canvas.toDataURL('image/png').split(',')[1], pixels: context.getImageData(0, 0, canvas.width, canvas.height).data };
    };
    const capture = (now, metadata) => {
      try {
        if (document.visibilityState !== 'visible' || video.paused) throw new Error('Video stopped or window hidden during sampling');
        if (!first) { first = { ...draw(), at: now, mediaTime: metadata.mediaTime, presentedFrames: metadata.presentedFrames }; }
        else if (now - first.at >= 1000) {
          const second = draw();
          let difference = 0, changed = 0;
          for (let index = 0; index < second.pixels.length; index += 4) {
            const delta = Math.abs(second.pixels[index] - first.pixels[index]) + Math.abs(second.pixels[index + 1] - first.pixels[index + 1]) + Math.abs(second.pixels[index + 2] - first.pixels[index + 2]);
            difference += delta;
            if (delta > 6) changed++;
          }
          clearTimeout(timer);
          resolveFrames({ firstPng: first.png, secondPng: second.png, firstTime: first.mediaTime, secondTime: metadata.mediaTime,
            duration: video.duration, decodedWidth: video.videoWidth, decodedHeight: video.videoHeight,
            framesAdvanced: metadata.presentedFrames - first.presentedFrames, observedMs: now - first.at,
            meanPixelDifference: difference / (canvas.width * canvas.height * 3), changedPixelFraction: changed / (canvas.width * canvas.height), source: video.currentSrc });
          return;
        }
        callback = video.requestVideoFrameCallback(capture);
      } catch (error) { clearTimeout(timer); reject(error); }
    };
    callback = video.requestVideoFrameCallback(capture);
  }));
  const { firstPng, secondPng, ...metrics } = frames;
  await writeFile(join(output, `${name}-frame-a.png`), Buffer.from(firstPng, 'base64'));
  await writeFile(join(output, `${name}-frame-b.png`), Buffer.from(secondPng, 'base64'));
  assert.equal(new URL(metrics.source).protocol, 'file:', 'Background must come from the packaged local asset');
  assert(metrics.framesAdvanced >= 2 && metrics.firstTime !== metrics.secondTime, 'Decoded video frames and media time must advance');
  assert(metrics.meanPixelDifference > 0.1 && metrics.changedPixelFraction > 0.005, 'A static picture in a playing video must fail');
  result.samples.push({ name, ...metrics, presentedFramesPerSecond: metrics.framesAdvanced * 1000 / metrics.observedMs });
  console.log(`${name}: ${(metrics.framesAdvanced * 1000 / metrics.observedMs).toFixed(1)} presented frames/s; ${(metrics.changedPixelFraction * 100).toFixed(1)}% pixels changed`);
}

async function selectTheme(label, id) {
  await page.getByRole('button', { name: label, exact: true }).click();
  await page.waitForFunction(id => {
    const preview = document.querySelector('.theme-preview');
    return preview?.dataset.previewTheme === id && preview.dataset.previewStatus === 'ready';
  }, id);
  await page.waitForFunction(() => {
    const apply = document.querySelector('.theme-picker-actions button');
    return apply && !apply.disabled;
  });
}

async function applyTheme(id, motion) {
  await page.getByRole('button', { name: 'Apply theme', exact: true }).click();
  await waitForAppState(page, async ({ id, motion }) => {
    const settings = (await window.wallTouch.getSnapshot()).settings;
    return settings.visualTheme === id && settings.motionLevel === motion;
  }, { id, motion }, { timeout: 30000, label: 'saved appearance' });
  await page.locator(`.portrait-shell[data-visual-theme="${id}"]`).waitFor();
}

async function backgroundFingerprint() {
  return page.evaluate(() => [...document.querySelectorAll('.gallery-dashboard,.prism-daybook,.starfall-command,.forge-atmosphere,.lattice-atmosphere')].map(element => {
    const style = getComputedStyle(element);
    return { className: element.className, backgroundImage: style.backgroundImage, backgroundColor: style.backgroundColor };
  }));
}

async function verifyVisibleBackdrop(id) {
  // A decoder can advance underneath an opaque Home image. Hide the decorative
  // backdrop briefly, with animations/media frozen and an unchanged-state
  // control, so unrelated foreground motion cannot make this check pass.
  const backdrop = page.locator('[data-theme-layer="base-plate"] [data-cinematic-background]');
  const frozen = await page.evaluateHandle(() => {
    const animations = document.getAnimations().filter(animation => animation.playState === 'running');
    const media = [...document.querySelectorAll('video')].filter(video => !video.paused);
    animations.forEach(animation => animation.pause());
    media.forEach(video => video.pause());
    return { animations, media };
  });
  let before, hidden, restored;
  try {
    before = await page.screenshot({ path: join(output, `${id}-home.png`) });
    await backdrop.evaluate(element => { element.style.visibility = 'hidden'; });
    hidden = await page.screenshot();
    await backdrop.evaluate(element => { element.style.removeProperty('visibility'); });
    restored = await page.screenshot();
  } finally {
    await backdrop.evaluate(element => { element.style.removeProperty('visibility'); });
    await frozen.evaluate(({ animations, media }) => {
      animations.forEach(animation => animation.play());
      media.forEach(video => { void video.play().catch(() => undefined); });
    });
    await frozen.dispose();
  }
  const a = await sharp(before).resize(360, 640).removeAlpha().raw().toBuffer();
  const b = await sharp(hidden).resize(360, 640).removeAlpha().raw().toBuffer();
  const c = await sharp(restored).resize(360, 640).removeAlpha().raw().toBuffer();
  let sum = 0, changed = 0, controlSum = 0;
  for (let index = 0; index < a.length; index += 3) {
    const delta = Math.abs(a[index] - b[index]) + Math.abs(a[index + 1] - b[index + 1]) + Math.abs(a[index + 2] - b[index + 2]);
    const control = Math.abs(a[index] - c[index]) + Math.abs(a[index + 1] - c[index + 1]) + Math.abs(a[index + 2] - c[index + 2]);
    controlSum += control;
    const isolatedDelta = Math.max(0, delta - control * 3);
    sum += isolatedDelta; if (isolatedDelta > 9) changed++;
  }
  const metrics = { id, meanVisibleDifference: sum / a.length, controlDifference: controlSum / a.length, changedFraction: changed / (a.length / 3) };
  assert(metrics.meanVisibleDifference > Math.max(0.15, metrics.controlDifference * 4) && metrics.changedFraction > 0.002, `Video is hidden behind Home artwork for ${id}: ${JSON.stringify(metrics)}`);
  return metrics;
}

async function checkAllThemes() {
  result.themeChecks = [];
  const motionControl = label => page.getByRole('radiogroup', { name: 'Motion level' }).getByRole('radio', { name: label, exact: true });
  for (let index = 0; index < expectedIds.length; index++) {
    const id = expectedIds[index], label = expectedLabels[index], newlyEnabled = index < 12;
    await selectTheme(label, id);
    await motionControl('Still').click();
    if (newlyEnabled) assert.equal(await page.locator(previewVideo).count(), 0, `${label}: Still preview must preserve original rendering`);
    else await page.waitForFunction(selector => document.querySelector(selector)?.paused, previewVideo);
    await motionControl('Ambient').click();
    if (newlyEnabled) assert.equal(await page.locator(previewVideo).count(), 0, `${label}: Ambient preview must not acquire video`);
    await applyTheme(id, 'ambient');
    await navigate('today', 'Today');
    if (newlyEnabled) assert.equal(await page.locator(stageVideo).count(), 0, `${label}: Ambient Home must not acquire video`);
    const originalBackground = await backgroundFingerprint();
    await navigate('settings', 'Settings');
    await motionControl('Cinematic').click();
    await sampleFrames(previewVideo, `${id}-preview`);
    await applyTheme(id, 'cinematic');
    await navigate('today', 'Today');
    await sampleFrames(stageVideo, `${id}-home`);
    const visible = await verifyVisibleBackdrop(id);
    await navigate('settings', 'Settings');
    await motionControl('Ambient').click();
    await applyTheme(id, 'ambient');
    await navigate('today', 'Today');
    if (newlyEnabled) assert.equal(await page.locator(stageVideo).count(), 0, `${label}: video must unmount when Cinematic is deselected`);
    assert.deepEqual(await backgroundFingerprint(), originalBackground, `${label}: original Home background styles must return`);
    result.themeChecks.push({ id, label, newlyEnabled, nonCinematicRestored: true, ...visible });
    await writeFile(join(output, 'result.json'), JSON.stringify(result, null, 2));
    console.log(`${label}: Cinematic visible; original Ambient restored`);
    await navigate('settings', 'Settings');
  }
  // Restart a newly supported theme, rather than only an old video variant.
  await selectTheme('Moonlit Archive', 'moonlit-archive');
  await motionControl('Cinematic').click();
  await applyTheme('moonlit-archive', 'cinematic');
  await navigate('today', 'Today');
}

try {
  profile = await mkdtemp(join(tmpdir(), 'wt-display-idle-'));
  const stagingRoot = await mkdtemp(join(tmpdir(), 'wt-cinematic-stage-'));
  const staging = join(stagingRoot, 'application');
  result.profile = profile; result.staging = staging;
  // Only this unique copy is changed. Keep it and the profile for diagnosis.
  await cp(dirname(sourceExecutable), staging, { recursive: true, errorOnExist: true, force: false });
  executablePath = join(staging, 'WallTouch Command Center.exe');
  const originalAsar = join(staging, 'resources/original-app.asar');
  await rename(join(staging, 'resources/app.asar'), originalAsar);
  assert.equal(await sha256(executablePath), await sha256(sourceExecutable), 'EXE must be byte-identical');
  result.originalAsarSha256 = await sha256(originalAsar);
  assert.equal(result.originalAsarSha256, await sha256(join(dirname(sourceExecutable), 'resources/app.asar')), 'Original ASAR must be byte-identical');
  const archiveBytes = await readFile(originalAsar);
  const archiveHeader = JSON.parse(archiveBytes.subarray(16, 16 + archiveBytes.readUInt32LE(12)).toString());
  const packageEntry = archiveHeader.files['package.json'];
  const packageOffset = 8 + archiveBytes.readUInt32LE(4) + Number(packageEntry.offset);
  const sourcePackage = JSON.parse(archiveBytes.subarray(packageOffset, packageOffset + packageEntry.size).toString());
  assert.equal(sourcePackage.version, expectedVersion, 'Ready package version must match the intended update');
  const wrapper = join(staging, 'resources/app');
  await mkdir(wrapper);
  await writeFile(join(wrapper, 'package.json'), JSON.stringify({ ...sourcePackage, main: 'bootstrap.cjs' }));
  await cp(join(root, 'scripts/check-display-idle-bootstrap.cjs'), join(wrapper, 'bootstrap.cjs'));
  result.safetyWrappedCopy = true;
  await writeFile(join(profile, 'settings.json'), JSON.stringify({ version: 4, visualTheme: 'living-canopy', colorScheme: 'day', soundFeedback: 'off',
    motionLevel: 'ambient', startAtLogin: false, newsFeedUrl: 'https://feeds.bbci.co.uk/news/rss.xml', photoFolder: null,
    pokemonUrl: 'http://localhost:3000/', calendarProvider: 'outlook', taskProvider: 'microsoft', photoProvider: 'local',
    displayOffMinutes: 0, ambientPhotoSeconds: 45, googleOAuthClientId: null }));

  await launch();
  await page.locator('.today-hero-clock time').click();
  await navigate('settings', 'Settings');
  const labels = await page.locator('.theme-card-button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')));
  assert.deepEqual([...labels].sort(), [...expectedLabels].sort(), 'All fourteen themes, including both existing Canopy variants, must remain available');
  result.catalogCount = labels.length;
  if (allThemes) {
    await checkAllThemes();
  } else {
  await selectTheme(themeLabel, themeId);
  await page.getByRole('radiogroup', { name: 'Motion level' }).getByRole('radio', { name: 'Cinematic', exact: true }).click();
  await sampleFrames(previewVideo, 'preview');
  await applyTheme(themeId, 'cinematic');
  await navigate('today', 'Today');
  await sampleFrames(stageVideo, 'home');
  await page.screenshot({ path: join(output, 'home.png') });

  await navigate('settings', 'Settings');
  await page.getByRole('radiogroup', { name: 'Motion level' }).getByRole('radio', { name: 'Still', exact: true }).click();
  await page.waitForFunction(selector => document.querySelector(selector)?.paused && document.querySelector(selector)?.closest('[data-cinematic-background]')?.dataset.cinematicState === 'poster', previewVideo);
  await applyTheme(themeId, 'still');
  await navigate('today', 'Today');
  await page.waitForFunction(selector => document.querySelector(selector)?.paused && document.querySelector(selector)?.closest('[data-cinematic-background]')?.dataset.cinematicState === 'poster', stageVideo);
  const stopped = await page.locator(stageVideo).evaluate(async video => {
    const initial = video.currentTime;
    await new Promise(done => setTimeout(done, 600));
    return { initial, final: video.currentTime, paused: video.paused };
  });
  assert(stopped.paused && Math.abs(stopped.final - stopped.initial) < 0.01, 'Still must actually stop playback');
  result.stillStopsVideo = true;

  await navigate('settings', 'Settings');
  await page.getByRole('radiogroup', { name: 'Motion level' }).getByRole('radio', { name: 'Cinematic', exact: true }).click();
  await applyTheme(themeId, 'cinematic');
  await navigate('today', 'Today');
  await sampleFrames(stageVideo, 'resumed');
  await navigate('settings', 'Settings');
  await selectTheme('Living Canopy', 'living-canopy');
  await page.getByRole('radiogroup', { name: 'Motion level' }).getByRole('radio', { name: 'Ambient', exact: true }).click();
  assert.equal(await page.locator(previewVideo).count(), 0, 'Original Canopy preview must remain its existing variant');
  await applyTheme('living-canopy', 'ambient');
  await navigate('today', 'Today');
  assert.equal(await page.locator('[data-cinematic-background]').count(), 0, 'Original Canopy must not be replaced with the experiment');
  assert.equal(await page.locator('[data-decoded-theme-surface="canopy-environment-v2"]').count(), 1);
  result.originalCanopyPreserved = true;
  await navigate('settings', 'Settings');
  await page.getByRole('radiogroup', { name: 'Motion level' }).getByRole('radio', { name: 'Cinematic', exact: true }).click();
  if (aurora) {
    await selectTheme('Living Canopy Cinematic', 'living-canopy-cinematic');
    await sampleFrames(previewVideo, 'existing-canopy-preview');
    assert.equal(await page.locator('.theme-preview [data-cinematic-background="living-canopy-cinematic"]').count(), 1);
  }
  await selectTheme(themeLabel, themeId);
  await applyTheme(themeId, 'cinematic');
  await navigate('today', 'Today');
  }
  const saved = JSON.parse(await readFile(join(profile, 'settings.json'), 'utf8'));
  assert.equal(saved.visualTheme, themeId);
  assert.equal(saved.motionLevel, 'cinematic');
  await application.close(); application = undefined;
  await launch();
  await waitForAppState(page, async id => {
    const settings = (await window.wallTouch.getSnapshot()).settings;
    return settings.visualTheme === id && settings.motionLevel === 'cinematic';
  }, themeId, { label: 'appearance restored after restart' });
  if (await page.locator('[data-active-module="today"]').count() === 0) await navigate('today', 'Today');
  await sampleFrames(stageVideo, 'restarted');
  result.restartPersistence = true;
  const guards = await application.evaluate(() => globalThis.__displayIdleProbe);
  assert(guards.startupGuard && guards.loginItemCalls.length > 0, 'Startup writes must remain intercepted');
  assert.deepEqual(guards.commands, [], 'Check must not request display OFF');
  assert.deepEqual(result.rendererErrors, []);
  result.verdict = 'PASS';
} catch (error) {
  result.error = error.message;
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(output, 'failure.png'), timeout: 5000 }).catch(() => undefined);
    const diagnostic = await Promise.race([
      page.locator('body').innerText({ timeout: 5000 }).catch(() => 'Renderer text unavailable'),
      new Promise(resolveText => setTimeout(() => resolveText('Renderer text timed out'), 5000))
    ]);
    await writeFile(join(output, 'failure.txt'), diagnostic);
  }
  throw error;
} finally {
  await writeFile(join(output, 'result.json'), JSON.stringify(result, null, 2));
  try { if (application) await application.close(); }
  finally { await writeFile(join(output, 'result.json'), JSON.stringify(result, null, 2)); }
}
console.log(JSON.stringify(result));
