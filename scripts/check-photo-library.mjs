import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { _electron as electron } from 'playwright-core';
import { waitForAppState } from './wait-for-app-state.mjs';

// Run only when the candidate/installed package is ready. No owner profile,
// credentials, folder picker, image writes, or broad cleanup are involved.
assert(process.argv.slice(2).every(argument => ['--installed', '--diagnose-layout', '--home-cycle'].includes(argument)), 'Usage: node scripts/check-photo-library.mjs [--installed] [--diagnose-layout] [--home-cycle]');
const root = resolve(import.meta.dirname, '..');
const installed = process.argv.includes('--installed');
const diagnoseLayout = process.argv.includes('--diagnose-layout');
const homeCycle = process.argv.includes('--home-cycle');
assert(!installed || process.env.LOCALAPPDATA, 'Installed check requires LOCALAPPDATA');
const sourceExecutable = installed
  ? join(process.env.LOCALAPPDATA, 'Programs/walltouch-command-center/WallTouch Command Center.exe')
  : join(root, 'release/win-unpacked/WallTouch Command Center.exe');
const photoFolder = join(process.env.USERPROFILE, 'Pictures', 'WallTouch Photos', 'Curated');
const expectedCount = 2503;
const output = join(root, homeCycle ? 'artifacts/photo-library-home-cycle' : 'artifacts/photo-library', installed ? 'installed' : 'candidate');
await mkdir(output, { recursive: true });
const result = { verdict: 'FAIL', installedSource: installed, homeCycle, expectedCount, rendererErrors: [] };
let application;
const sha256 = async path => createHash('sha256').update(await readFile(path)).digest('hex');

async function measurePhotoLayout(page, selector) {
  return page.evaluate(query => {
    const rect = element => {
      const box = element.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    };
    return {
      viewport: { width: innerWidth, height: innerHeight },
      elements: [...document.querySelectorAll(query)].map(element => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const ancestors = [];
        let parent = element.parentElement;
        while (parent && ancestors.length < 6) {
          const parentStyle = getComputedStyle(parent);
          ancestors.push({ className: parent.className, rect: rect(parent), overflowX: parentStyle.overflowX, overflowY: parentStyle.overflowY });
          parent = parent.parentElement;
        }
        return {
          tag: element.tagName, className: element.className, rect: rect(element),
          viewportIntersection: { width: Math.max(0, Math.min(innerWidth, box.right) - Math.max(0, box.left)), height: Math.max(0, Math.min(innerHeight, box.bottom) - Math.max(0, box.top)) },
          objectFit: style.objectFit, complete: element.complete,
          naturalWidth: element.naturalWidth, naturalHeight: element.naturalHeight, ancestors
        };
      })
    };
  }, selector);
}

try {
  assert((await stat(photoFolder)).isDirectory(), 'The approved Curated folder must exist');
  const expectedVersion = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version;
  const profile = await mkdtemp(join(tmpdir(), 'wt-display-idle-'));
  const stagingRoot = await mkdtemp(join(tmpdir(), 'wt-photo-stage-'));
  const staging = join(stagingRoot, 'application');
  // Preserve these unique test-owned directories for diagnosis; never delete broadly.
  result.profile = profile;
  result.staging = staging;
  await cp(dirname(sourceExecutable), staging, { recursive: true, errorOnExist: true, force: false });
  const executablePath = join(staging, 'WallTouch Command Center.exe');
  const originalAsar = join(staging, 'resources/original-app.asar');
  await rename(join(staging, 'resources/app.asar'), originalAsar);
  result.originalAsarSha256 = await sha256(originalAsar);
  assert.equal(await sha256(executablePath), await sha256(sourceExecutable), 'Staged EXE must be byte-identical');
  assert.equal(result.originalAsarSha256, await sha256(join(dirname(sourceExecutable), 'resources/app.asar')), 'Original ASAR must be byte-identical');
  const archiveBytes = await readFile(originalAsar);
  const archiveHeader = JSON.parse(archiveBytes.subarray(16, 16 + archiveBytes.readUInt32LE(12)).toString());
  const packageEntry = archiveHeader.files['package.json'];
  const packageOffset = 8 + archiveBytes.readUInt32LE(4) + Number(packageEntry.offset);
  const sourcePackage = JSON.parse(archiveBytes.subarray(packageOffset, packageOffset + packageEntry.size).toString());
  assert.equal(sourcePackage.version, expectedVersion, 'Source ASAR version must match the intended update');
  result.version = sourcePackage.version;
  const wrapper = join(staging, 'resources/app');
  await mkdir(wrapper);
  await writeFile(join(wrapper, 'package.json'), JSON.stringify({ ...sourcePackage, main: 'bootstrap.cjs' }));
  await cp(join(root, 'scripts/check-display-idle-bootstrap.cjs'), join(wrapper, 'bootstrap.cjs'));
  await writeFile(join(profile, 'settings.json'), JSON.stringify({
    version: 4, visualTheme: diagnoseLayout ? 'living-canopy' : 'open-house', colorScheme: 'auto', soundFeedback: 'off',
    motionLevel: 'ambient', startAtLogin: false, newsFeedUrl: 'https://feeds.bbci.co.uk/news/rss.xml',
    photoFolder, pokemonUrl: 'http://localhost:3000/', calendarProvider: 'outlook',
    taskProvider: 'microsoft', photoProvider: 'local', displayOffMinutes: 0,
    ambientPhotoSeconds: homeCycle ? 600 : 45, googleOAuthClientId: null
  }));
  const env = { ...process.env, WALLTOUCH_DISPLAY_IDLE_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  application = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`], env, timeout: 60000 });
  const identity = await application.evaluate(({ app, BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) {
      // A hidden document correctly suspends the slideshow. Keep only this
      // disposable app transparent/non-interactive while testing real playback.
      window.setOpacity(0);
      window.setIgnoreMouseEvents(true);
      window.setFocusable(false);
      window.webContents.setBackgroundThrottling(false);
      if (!window.isVisible()) window.showInactive();
    }
    BrowserWindow.prototype.show = function () {};
    BrowserWindow.prototype.showInactive = function () {};
    return { profile: app.getPath('userData'), packaged: app.isPackaged, version: app.getVersion(), guard: globalThis.__displayIdleProbe?.startupGuard };
  });
  assert.equal(resolve(identity.profile).toLowerCase(), resolve(profile).toLowerCase(), 'Never test the owner profile');
  assert(identity.packaged, 'Must exercise a packaged application');
  assert.equal(identity.version, expectedVersion);
  assert.equal(identity.guard, true, 'Safety bootstrap must precede real application startup');
  result.safetyWrappedCopy = true;
  result.isolatedProfile = true;
  let page;
  const deadline = Date.now() + 60000;
  while (!page && Date.now() < deadline) {
    for (const candidate of application.windows()) {
      if (await candidate.evaluate(() => typeof window.wallTouch?.listPhotos === 'function').catch(() => false)) { page = candidate; break; }
    }
    if (!page) await new Promise(done => setTimeout(done, 100));
  }
  assert(page, 'Shell photo IPC preload must load');
  page.setDefaultTimeout(30000);
  page.on('pageerror', error => result.rendererErrors.push(error.message));
  await waitForAppState(page, async folder => {
    const settings = (await window.wallTouch.getSnapshot()).settings;
    return settings.photoFolder === folder && settings.photoProvider === 'local' && settings.displayOffMinutes === 0 && settings.startAtLogin === false;
  }, photoFolder, { timeout: 30000, label: 'isolated local-photo settings' });
  await application.evaluate(() => {
    const helper = process._getActiveHandles().find(handle => /WallTouch\.DisplayWatch\.exe$/i.test(handle.spawnfile ?? ''));
    if (!helper?.stdin?.write.__displayIdleSafe) throw new Error('Native display OFF interception must be armed');
    if (!globalThis.__displayIdleProbe.startupGuard) throw new Error('Startup safety guard is missing');
  });

  // A reintroduced 2,000-item cap must fail this real IPC count assertion.
  const listing = await page.evaluate(async () => {
    const [photos, snapshot] = await Promise.all([window.wallTouch.listPhotos(), window.wallTouch.getSnapshot()]);
    return { count: photos.length, firstUrl: photos[0]?.url, secondUrl: photos[1]?.url, lastUrl: photos[2502]?.url, providerCurrentUrl: snapshot.today.photo?.assetUrl };
  });
  result.ipcCount = listing.count;
  assert.equal(listing.count, expectedCount, 'Photo IPC must enumerate all 2,503 curated files');
  assert.match(listing.lastUrl, /^walltouch-media:\/\/photo\/[a-f0-9]{40}$/);
  // Loading index 2502 through Image exercises the actual custom protocol and
  // capability read, not a file fetch or a fabricated thumbnail.
  result.lastImage = await page.evaluate(url => new Promise((resolveImage, reject) => {
    const image = new Image();
    const timer = setTimeout(() => reject(new Error('Index 2502 image load timed out')), 30000);
    image.onload = () => { clearTimeout(timer); resolveImage({ index: 2502, width: image.naturalWidth, height: image.naturalHeight }); };
    image.onerror = () => { clearTimeout(timer); reject(new Error('Index 2502 custom-protocol image failed')); };
    image.src = url;
  }), listing.lastUrl);
  assert(result.lastImage.width > 0 && result.lastImage.height > 0, 'Last image must decode');

  if (diagnoseLayout) {
    await mkdir(join(output, 'private-layout'), { recursive: true });
    await page.waitForFunction(() => {
      const image = document.querySelector('.today-photo-action img');
      return image?.complete && image.naturalWidth > 0;
    }, undefined, { polling: 100, timeout: 30000 }).catch(error => { result.homeImageWaitError = error.message; });
    result.homePhotoLayout = await measurePhotoLayout(page, '.today-photo-action, .today-photo-action img');
    await page.screenshot({ path: join(output, 'private-layout/home.png') });
  }

  // Exercise the requested Home photo-widget entry, not an alternate Apps route.
  await page.locator('.today-hero-clock time').click();
  await page.waitForFunction(() => {
    const image = document.querySelector('.today-photo-action img');
    return image?.complete && image.naturalWidth > 0;
  }, undefined, { polling: 100, timeout: 30000 });
  let initialFrameIndex = 0;
  if (homeCycle) {
    assert.equal(listing.providerCurrentUrl, listing.firstUrl, 'Home must start from the provider-selected current library item');
    await page.waitForFunction(expectedUrl => {
      const image = document.querySelector('.today-photo-action img');
      return image?.complete && image.naturalWidth > 0 && image.currentSrc === expectedUrl;
    }, listing.firstUrl, { polling: 100, timeout: 30000 });
    result.homeInitialActualCurrent = true;
    result.homeMountedPhotoImages = await page.locator('.today-photo-action img').count();
    assert.equal(result.homeMountedPhotoImages, 1, 'Home must mount only its current photo');
    // Start a fresh interval after startup/large-library diagnostics, so their
    // variable duration cannot consume the timer we are measuring.
    const homeAdvanceStarted = Date.now();
    await page.evaluate(() => window.wallTouch.updateSettings({ ambientPhotoSeconds: 15 }));
    await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).settings.ambientPhotoSeconds === 15,
      undefined, { label: 'Home photo interval saved' });
    await page.waitForFunction(expectedUrl => {
      const image = document.querySelector('.today-photo-action img');
      return image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0 && image.currentSrc === expectedUrl;
    }, listing.secondUrl, { polling: 100, timeout: 25000 });
    result.homeAutoAdvanceElapsedMs = Date.now() - homeAdvanceStarted;
    assert(result.homeAutoAdvanceElapsedMs >= 14000, 'Home cycling must use the configured real-time duration');
    result.homeActualPhotoAdvancedDecoded = true;
    initialFrameIndex = 1;
  }
  await page.locator('.today-photo-action').click();
  await page.getByRole('heading', { name: 'Photos', exact: true }).waitFor();
  const waitForPhotoView = async (index, url, timeout = 30000) => {
    await page.waitForFunction(expected => {
      const frame = document.querySelector('.photos-page.digital-photo-frame');
      const image = document.querySelector('.photos-page .photo-frame img.photo-frame-image');
      const counter = document.querySelector('.photos-page .photo-counter');
      return frame?.dataset.photoReady === 'true' && counter?.textContent?.trim() === `${expected.index + 1} / 2503`
        && image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0 && image.currentSrc === expected.url;
    }, { index, url }, { polling: 100, timeout });
  };
  await waitForPhotoView(initialFrameIndex, initialFrameIndex === 0 ? listing.firstUrl : listing.secondUrl);
  result.uiCount = 2503;
  result.firstImageRendered = true;
  result.fullscreen = await page.evaluate(() => {
    const frame = document.querySelector('.photos-page.digital-photo-frame');
    const box = frame.getBoundingClientRect();
    return {
      x: box.x, y: box.y, width: box.width, height: box.height,
      viewportWidth: innerWidth, viewportHeight: innerHeight,
      dockCount: document.querySelectorAll('[data-portrait-dock]').length,
      mountedImages: frame.querySelectorAll('img').length
    };
  });
  assert(Math.abs(result.fullscreen.x) <= 1 && Math.abs(result.fullscreen.y) <= 1, 'Frame must start at the viewport origin');
  assert(Math.abs(result.fullscreen.width - result.fullscreen.viewportWidth) <= 1 && Math.abs(result.fullscreen.height - result.fullscreen.viewportHeight) <= 1, 'Frame must occupy the full viewport');
  assert.equal(result.fullscreen.dockCount, 0, 'Fullscreen frame must not retain the normal dock');
  assert.equal(result.fullscreen.mountedImages, 1, 'Frame must not mount the whole photo collection');
  if (diagnoseLayout) {
    result.photosLayout = await measurePhotoLayout(page, '.photos-page, .photo-stage, .photo-frame, .photo-frame img');
    await page.screenshot({ path: join(output, 'private-layout/photos.png') });
  }

  // Initial navigation leaves no slideshow control focused, allowing the real
  // five-second inactivity policy to hide controls without a synthetic clock.
  await page.locator('.digital-photo-frame[data-controls-visible="false"]').waitFor({ state: 'visible', timeout: 12000 });
  assert.equal(await page.getByRole('button', { name: 'Back to Home', exact: true }).count(), 0);
  await page.getByRole('button', { name: 'Show slideshow controls', exact: true }).click();
  await page.getByRole('button', { name: 'Back to Home', exact: true }).waitFor();
  result.controlsAutoHideAndReveal = true;
  await page.getByRole('button', { name: 'Pause slideshow', exact: true }).click();
  await page.getByRole('button', { name: 'Play slideshow', exact: true }).waitFor();
  result.pauseAvailable = true;
  await page.getByRole('button', { name: 'Previous photo', exact: true }).click();
  if (homeCycle) {
    await waitForPhotoView(0, listing.firstUrl);
    await page.getByRole('button', { name: 'Previous photo', exact: true }).click();
  }
  await waitForPhotoView(2502, listing.lastUrl);
  await page.getByRole('button', { name: 'Next photo', exact: true }).click();
  await waitForPhotoView(0, listing.firstUrl);
  result.manualWrapBothDirections = true;

  await page.getByRole('combobox', { name: 'Photo duration', exact: true }).selectOption('15');
  await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).settings.ambientPhotoSeconds === 15,
    undefined, { timeout: 30000, label: 'persisted 15-second photo duration' });
  assert.equal(JSON.parse(await readFile(join(profile, 'settings.json'), 'utf8')).ambientPhotoSeconds, 15);
  result.intervalPersistedSeconds = 15;
  assert.equal(await page.evaluate(() => document.visibilityState), 'visible', 'Actual autoplay requires a visible document in the transparent test app');
  const playbackStarted = Date.now();
  await page.getByRole('button', { name: 'Play slideshow', exact: true }).click();
  await waitForPhotoView(1, listing.secondUrl, 25000);
  result.autoAdvanceElapsedMs = Date.now() - playbackStarted;
  assert(result.autoAdvanceElapsedMs >= 14000, 'Autoplay must use the configured real-time duration');
  result.realTimedAdvanceDecoded = true;
  const revealControls = page.getByRole('button', { name: 'Show slideshow controls', exact: true });
  if (await revealControls.count()) await revealControls.click();
  await page.getByRole('button', { name: 'Pause slideshow', exact: true }).click();
  await page.getByRole('button', { name: 'Play slideshow', exact: true }).waitFor();

  // Observe the real button's busy cycle so a broken/no-op refresh cannot pass
  // merely because the old count remains visible. No preload method is mocked.
  const refresh = page.getByRole('button', { name: 'Refresh photos', exact: true });
  await refresh.evaluate(button => {
    window.__photoRefreshProbe = { started: false, completed: false };
    const observer = new MutationObserver(records => {
      if (records.some(record => record.oldValue === null)) window.__photoRefreshProbe.started = true;
      if (window.__photoRefreshProbe.started && !button.disabled) {
        window.__photoRefreshProbe.completed = true;
        observer.disconnect();
      }
    });
    observer.observe(button, { attributes: true, attributeFilter: ['disabled'], attributeOldValue: true });
  });
  await refresh.click();
  await page.waitForFunction(() => window.__photoRefreshProbe?.completed === true, undefined, { polling: 100, timeout: 30000 });
  await waitForPhotoView(0, listing.firstUrl);
  result.refreshedIpcCount = await page.evaluate(async () => (await window.wallTouch.listPhotos()).length);
  assert.equal(result.refreshedIpcCount, expectedCount, 'Refresh must retain the complete library');
  result.refreshRetainedCount = true;
  await page.getByRole('button', { name: 'Back to Home', exact: true }).click();
  await page.locator('.today-photo-action').waitFor({ state: 'visible' });
  assert.equal(await page.locator('.digital-photo-frame').count(), 0, 'Exiting the frame must return Home');
  result.returnedHome = true;
  const probe = await application.evaluate(() => globalThis.__displayIdleProbe);
  assert(probe.loginItemCalls.length > 0, 'Startup registration writes must have been intercepted');
  assert.deepEqual(probe.commands, [], 'Never setting must not request native display OFF');
  result.autostartWritesIntercepted = true;
  result.nativeOffGuardArmed = true;
  assert.deepEqual(result.rendererErrors, []);
  result.verdict = 'PASS';
} catch (error) {
  result.error = error.message;
  throw error;
} finally {
  try { if (application) await application.close(); }
  finally { await writeFile(join(output, 'result.json'), JSON.stringify(result, null, 2)); }
}
console.log(JSON.stringify(result));
