import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'artifacts/route-scenery');
const connectedOnly = process.argv.includes('--connected-only');
const galleryOnly = process.argv.includes('--gallery-room');
const recoveryOnly = process.argv.includes('--motion-recovery');
const frameProbe = process.argv.includes('--frame-probe');
const frameTheme = process.argv.find(argument => argument.startsWith('--frame-theme='))?.split('=')[1] ?? 'open-house';
if (frameProbe) assert(['open-house', 'deep-space'].includes(frameTheme), 'Frame probe supports Gallery and Starfall');
const sizingOnly = process.argv.includes('--scene-sizing');
const isolationOnly = process.argv.includes('--motion-isolation');
const miniPlayerOnly = process.argv.includes('--mini-player');
const readoutOnly = process.argv.includes('--readout-reflow');
const settingsLargeTextOnly = process.argv.includes('--settings-large-text');
const settingsMotionOnly = process.argv.includes('--settings-motion-scroll');
const settingsNavigationOnly = process.argv.includes('--settings-navigation') || settingsLargeTextOnly;
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react'; import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css'; import '/src/renderer/shell/styles.css';
import '/src/renderer/shell/design/typography.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import {GoogleConnectionTile} from '/src/renderer/shell/settings/GoogleConnectionTile.tsx';
import {SettingsNavigation} from '/src/renderer/shell/settings/SettingsNavigation.tsx';
import {ThemePreview} from '/src/renderer/shell/settings/ThemePreview.tsx';
import {performanceLatch} from '/src/renderer/shell/design/performanceLatch.ts';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {canonicalHomeLayout} from '/src/shared/homeLayout.ts';
import {createRuntimeThemeAssetLoader} from '/src/renderer/shell/design/runtimeThemeAssets.ts';
import {parseRuntimeThemeComposition,packageForTheme} from '/src/renderer/shell/design/runtimeThemeComposition.ts';
import manifest from '/src/renderer/assets/themes/manifest.json'; import composition from '/src/renderer/assets/themes/composition.json';
const params=new URLSearchParams(location.search),theme=params.get('theme'),route=params.get('route')||'settings';
const snapshot=structuredClone(todayProofSnapshot);snapshot.settings.visualTheme=theme;snapshot.settings.motionLevel=params.get('motion')||'ambient';
// This isolated browser has no walltouch-media protocol. Keep media local.
if(snapshot.today.photo)snapshot.today.photo.assetUrl='/src/renderer/assets/themes/open-house/gallery-environment.webp';
if(snapshot.media.currentItem)snapshot.media.currentItem.artworkUrl=null;
const handle=await createRuntimeThemeAssetLoader().load(theme),themeComposition=packageForTheme(parseRuntimeThemeComposition(composition,manifest.assets),theme);
window.sceneryProbe={actions:[],commands:[],boundAssetIds:themeComposition.bindings.flatMap(b=>b.assetIds)};
window.pauseMotion=()=>performanceLatch.record({atMs:5000,presentedFrames:200});
window.measureFrames=async()=>{
  performanceLatch.retryMotion();
  const start=performance.now(),windows=[0,0,0];let pausedAt=null;
  return new Promise(resolve=>{const sample=time=>{
    const elapsed=time-start;
    if(performanceLatch.isLatched&&pausedAt===null)pausedAt=elapsed;
    if(elapsed>=15000){resolve({windows,pausedAt,elapsed});return;}
    if(elapsed>=0)windows[Math.floor(elapsed/5000)]++;
    requestAnimationFrame(sample);
  };requestAnimationFrame(sample);});
};
const record=name=>async()=>{window.sceneryProbe.actions.push(name);};
const actions=Object.fromEntries(['configureClientId','importCredentials','connect','cancel','refresh','disconnect','setCalendarSelection','setTaskListSelection','openSetupPage'].map(name=>[name,record(name)]));
const google={account:{state:'disconnected',accountLabel:null,updatedAt:null},calendar:{state:'disconnected',updatedAt:null},tasks:{state:'disconnected',updatedAt:null},selectedCalendarIds:[],selectedTaskListIds:[]};
if(params.has('connected')){google.account.state='connected';google.calendar.state='live';google.tasks.state='live';}
const selections=params.has('connected')?{calendars:[{id:'calendar',title:'Family calendar'}],taskLists:[{id:'tasks',title:'Household tasks'}]}:{};
const navigationContent=React.createElement('div',{className:'settings-scroll-stack',style:{padding:24}},React.createElement('h1',null,'Settings'),React.createElement(SettingsNavigation),React.createElement(GoogleConnectionTile,{snapshot:google,actions,...selections}),...['spotify','hue','portfolio','recipes','theme','device'].map(id=>React.createElement('section',{key:id,id:'settings-'+id,tabIndex:-1,className:'settings-group',style:{minHeight:400}},React.createElement('h2',null,id),React.createElement('p',null,'Synthetic destination. No provider actions.'))));
const content=params.has('navigation')?navigationContent:params.has('preview')?React.createElement(ThemePreview,{visualTheme:theme,colorScheme:'day',motionLevel:snapshot.settings.motionLevel,candidate:{theme,generation:1,composition:themeComposition,handle}}):route==='settings'?React.createElement('div',{className:'settings-scroll-stack',style:{padding:24}},React.createElement('h1',null,'Connections'),React.createElement(GoogleConnectionTile,{snapshot:google,actions,...selections})):React.createElement('section',{style:{padding:24}},React.createElement('h1',null,route==='board'?'Board scenery preview':'Media scenery preview'),React.createElement('p',null,'Synthetic route content. No account connection or playback is performed.'),React.createElement('button',{className:'primary-button',onClick:record('local')},'Local action'));
const arrange=route==='arrange'?{draft:canonicalHomeLayout,selectedModuleId:null,addingModuleId:null,legalAddDestinations:[],announcement:'',failure:null,conflictAvailable:false,busy:false,...Object.fromEntries(['onSelectModule','onDragModule','onMove','onSelectMoveDestination','onResize','onRemove','onReset','onDone','onCancel','onRetry','onKeepAuthoritative','onRestoreConflict','onSelectAdd','onSelectDestination'].map(name=>[name,record(name)]))}:null;
const root=createRoot(document.getElementById('root'));
const renderRoute=active=>root.render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active,arrange,themeSurfaces:handle.surfaces,themeComposition,moduleContent:content,news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,suspended:params.get('suspended')==='1',onSpotifyCommand:async command=>{window.sceneryProbe.commands.push(command);},onNavigate:async next=>{await record('navigate')();renderRoute(next);}}));
renderRoute(route==='arrange'?'today':route);
</script></body></html>`;
const server = await createServer({ root, configFile: false, plugins: [react()], optimizeDeps: { include: ['react', 'react-dom/client'] }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (req, res, next) => {
  if (!req.url?.startsWith('/__route-scenery')) return next();
  res.setHeader('Content-Type', 'text/html');
  res.end(await server.transformIndexHtml(req.url, html));
});
let browser, verdict = 'FAIL';
const results = [], errors = [], externalRequests = [];
try {
  await mkdir(output, { recursive: true });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'data:') return route.continue();
    externalRequests.push(url.origin + url.pathname); await route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const visit = async (theme, route, extra = '') => {
    await page.goto(origin + '/__route-scenery?theme=' + theme + '&route=' + route + extra, { waitUntil: 'networkidle' });
    await page.locator('[data-theme-stage]').waitFor();
    await page.evaluate(() => document.fonts.ready);
  };
  if (settingsMotionOnly) for (const width of [720, 1440]) {
    await page.setViewportSize({ width, height: width * 16 / 9 });
    await visit('open-house', 'settings', '&connected=1&navigation=1&motion=cinematic');
    await page.waitForFunction(() => document.querySelector('.scenery-open-house .scenery-atmosphere')?.getAnimations().some(animation => Number(animation.currentTime) > 0), null, { timeout: 5000 });
    await page.evaluate(() => {
      const sprite = document.querySelector('.scenery-open-house .scenery-atmosphere');
      const animation = sprite.getAnimations()[0];
      window.scrollMotionProbe = { sprite, animation, time: Number(animation.currentTime) };
    });
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Google', exact: true }).click();
    await page.waitForFunction(() => {
      const probe = window.scrollMotionProbe;
      return document.querySelector('[data-route-surface="settings"]').scrollTop > 0 && Number(probe.animation.currentTime) > probe.time + 100;
    }, null, { timeout: 5000 });
    const motion = await page.evaluate(() => {
      const probe = window.scrollMotionProbe;
      const sprite = document.querySelector('.scenery-open-house .scenery-atmosphere');
      return { sameElement: sprite === probe.sprite, sameAnimation: sprite.getAnimations().includes(probe.animation), playState: probe.animation.playState, elapsed: Number(probe.animation.currentTime) - probe.time, scrollTop: document.querySelector('[data-route-surface="settings"]').scrollTop };
    });
    assert(motion.sameElement && motion.sameAnimation && motion.playState === 'running' && motion.scrollTop > 0, 'Scrolling restarted or stopped the live daylight animation');
    results.push({ theme: 'open-house', width, ...motion });
  }
  if (settingsNavigationOnly) for (const theme of ['open-house', 'colorful', 'deep-space', 'techno', 'deep-sea', 'fantasy', 'nature', 'signal-lattice', 'bathysphere', 'moonlit-archive', 'living-canopy']) {
    for (const [width, textScale] of settingsLargeTextOnly ? [[720, 2]] : [[720, 1], [1440, 1]]) {
      await page.setViewportSize({ width, height: width * 16 / 9 });
      await visit(theme, 'settings', '&connected=1&navigation=1&motion=still');
      if (textScale !== 1) {
        await page.evaluate(scale => { document.documentElement.style.fontSize = `${16 * scale}px`; }, textScale);
        await page.waitForFunction(() => document.querySelector('[data-portrait-layout]')?.dataset.portraitLayout === 'single-column');
      }
      const nav = page.getByRole('navigation', { name: 'Settings sections' });
      const buttons = await nav.getByRole('button').all();
      assert.equal(buttons.length, 7);
      for (const button of buttons) {
        const id = await button.getAttribute('aria-controls');
        await button.click();
        const target = page.locator('#' + id);
        assert(await target.evaluate(node => node === document.activeElement), 'Shortcut did not focus ' + id);
        const box = await target.boundingBox();
        assert(box.y >= -1 && box.y < page.viewportSize().height - 100, 'Shortcut did not reveal ' + id);
        const backdrop = await page.evaluate(() => {
          const stage = document.querySelector('[data-theme-stage]').getBoundingClientRect();
          const base = document.querySelector('[data-theme-layer="base-plate"]').getBoundingClientRect();
          const route = document.querySelector('[data-route-surface="settings"]');
          return { stageTop: stage.top, stageBottom: stage.bottom, baseTop: base.top, baseBottom: base.bottom, scrollTop: route.scrollTop, touchAction: getComputedStyle(route).touchAction };
        });
        assert(Math.abs(backdrop.baseTop - backdrop.stageTop) <= 1 && backdrop.baseBottom >= backdrop.stageBottom - 1, `${theme}/${width}/${id}: Settings scrolled the backdrop out of view: ${JSON.stringify(backdrop)}`);
        assert(Math.abs(backdrop.baseTop) <= 1 && backdrop.baseBottom >= page.viewportSize().height - 1, 'Backdrop must cover the viewport, not just the scrolling stage');
        assert.equal(backdrop.touchAction, 'pan-y', 'Settings panel must retain vertical touch scrolling');
        const buttonBox = await button.boundingBox();
        assert(buttonBox.width >= 72 && buttonBox.height >= 72, 'Shortcut target is too small');
      }
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow');
      assert.deepEqual(await page.evaluate(() => window.sceneryProbe.actions), [], 'Navigation invoked a provider');
      await nav.getByRole('button', { name: 'Google', exact: true }).click();
      await page.screenshot({ path: resolve(output, theme + '-' + width + '-settings-navigation.png') });
      results.push({ theme, width, textScale, navigationTargets: 7 });
    }
  }
  if (miniPlayerOnly || readoutOnly) for (const theme of ['open-house', 'colorful', 'deep-space', 'techno', 'deep-sea', 'fantasy', 'nature', 'signal-lattice', 'bathysphere', 'moonlit-archive', 'living-canopy']) {
    for (const [width, textScale] of [[720, 1], [1440, 1], [720, 2]]) {
      await page.setViewportSize({ width, height: width * 16 / 9 });
      await visit(theme, 'today', '&motion=still');
      if (textScale !== 1) {
        await page.evaluate(scale => { document.documentElement.style.fontSize = `${16 * scale}px`; }, textScale);
        await page.waitForFunction(() => document.querySelector('[data-portrait-layout]')?.dataset.portraitLayout === 'single-column');
      }
      await page.getByRole('complementary', { name: 'Spotify mini player' }).waitFor();
      if (readoutOnly) {
        const readouts = await page.evaluate(() => {
          const panel = document.querySelector('.today-portfolio-panel');
          const card = panel.getBoundingClientRect();
          const children = [...panel.children].map(node => ({ name: node.className.baseVal ?? node.className, box: node.getBoundingClientRect() }));
          const labels = [...document.querySelectorAll('.today-house-action .today-entry-copy strong')].map(node => ({ text: node.textContent, clipped: node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1 }));
          return { escaped: children.filter(({ box }) => box.left < card.left - 1 || box.right > card.right + 1 || box.top < card.top - 1 || box.bottom > card.bottom + 1).map(({ name }) => name), clippedLabels: labels.filter(label => label.clipped).map(label => label.text) };
        });
        results.push({ theme, width, textScale, ...readouts });
        await page.locator('.today-portfolio-panel').scrollIntoViewIfNeeded();
        await page.screenshot({ path: resolve(output, `${theme}-${width}-${textScale}x-readout-reflow.png`) });
        continue;
      }
      await page.evaluate(() => {
        const owner = document.querySelector('[data-portrait-scroll-owner]') || document.querySelector('[data-today-canvas]');
        owner.scrollTop = owner.scrollHeight;
      });
      const metrics = await page.evaluate(() => {
        const player = document.querySelector('.today-spotify-mini').getBoundingClientRect();
        const dock = document.querySelector('[data-portrait-dock]').getBoundingClientRect();
        const buttons = [...document.querySelectorAll('.today-composition button')].map(node => node.getBoundingClientRect()).filter(box => box.width && box.height);
        const toggle = document.querySelector('.today-spotify-toggle');
        const toggleBox = toggle.getBoundingClientRect();
        return { gap: dock.top - player.bottom, contentGap: player.top - Math.max(...buttons.map(box => box.bottom)), overflow: document.documentElement.scrollWidth > innerWidth,
          toggleWidth: toggleBox.width, toggleHeight: toggleBox.height, toggleReachable: toggle.contains(document.elementFromPoint(toggleBox.x + toggleBox.width / 2, toggleBox.y + toggleBox.height / 2)) };
      });
      results.push({ theme, width, textScale, ...metrics });
      await page.screenshot({ path: resolve(output, `${theme}-${width}-${textScale}x-mini-player.png`) });
      assert(metrics.gap >= 12, `${theme}/${width}/${textScale}: player overlaps dock or lacks clearance (${metrics.gap}px)`);
      assert(metrics.contentGap >= 12, `${theme}: final dashboard action is behind player (${metrics.contentGap}px)`);
      assert(!metrics.overflow && metrics.toggleReachable, 'Player is not reachable without overflow');
      assert(metrics.toggleWidth >= 72 && metrics.toggleHeight >= 72, 'Playback target is too small');
      await page.getByRole('button', { name: 'Pause Spotify' }).click();
      assert.deepEqual(await page.evaluate(() => window.sceneryProbe.commands), [{ kind: 'pause' }]);
      assert.deepEqual(await page.evaluate(() => window.sceneryProbe.actions), []);
    }
  }
  if (readoutOnly) assert.deepEqual(results.filter(result => result.escaped.length || (result.textScale > 1 && result.clippedLabels.length)), [], 'Readout content escapes its card or large-text labels are clipped');
  if (sizingOnly) for (const theme of ['open-house', 'colorful', 'techno', 'signal-lattice', 'bathysphere', 'moonlit-archive', 'living-canopy']) {
    for (const width of [720, 1440]) for (const motion of ['ambient', 'still']) {
      await page.setViewportSize({ width, height: width * 16 / 9 });
      await visit(theme, 'settings', '&preview=1&motion=' + motion);
      await page.locator(theme === 'open-house' ? '.theme-preview .scenery-gallery-room' : '.theme-preview [data-decoded-theme-surface]').first().waitFor({ state: 'attached' });
      const surfaces = await page.locator('[data-scene-runtime] [data-decoded-theme-surface]').evaluateAll(nodes => nodes.map(node => {
        const box = node.getBoundingClientRect();
        const instance = node.closest('[data-scene-id]');
        return { id: node.dataset.decodedThemeSurface, preview: !!node.closest('.theme-preview'), width: box.width, height: box.height, pointerEvents: getComputedStyle(node).pointerEvents,
          layout: instance && { x: instance.offsetLeft, y: instance.offsetTop, width: instance.offsetWidth, height: instance.offsetHeight } };
      }));
      results.push({ theme, width, motion, surfaces });
      assert(surfaces.some(surface => surface.preview), theme + ': preview scene artwork missing');
      assert(surfaces.some(surface => !surface.preview), theme + ': stage scene artwork missing');
      if (motion === 'still') {
        const expected = await page.evaluate(() => [...window.sceneryProbe.boundAssetIds].sort());
        for (const preview of [false, true]) assert.deepEqual(surfaces.filter(surface => surface.preview === preview).map(surface => surface.id).sort(), expected, `${theme}: static artwork was dropped`);
      }
      for (const surface of surfaces) {
        assert(surface.width > 0 && surface.height > 0, `${theme}/${motion}/${width}: ${surface.id} collapsed to ${surface.width}x${surface.height}`);
        assert.equal(surface.pointerEvents, 'none');
        if (motion === 'still') {
          const active = results.find(result => result.theme === theme && result.width === width && result.motion === 'ambient')?.surfaces.find(candidate => candidate.id === surface.id && candidate.preview === surface.preview);
          // Active recipes can be omitted where their motion conflicts with controls.
          if (active) assert.deepEqual(surface.layout, active.layout, `${theme}/${width}: paused artwork changed authored placement`);
        }
      }
      await page.screenshot({ path: resolve(output, `${theme}-${width}-${motion}-scene-sizing.png`) });
    }
  }
  if (isolationOnly) for (const theme of ['open-house', 'deep-space']) for (const width of [720, 1440]) {
    await page.setViewportSize({ width, height: width * 16 / 9 });
    await visit(theme, 'settings', '&preview=1');
    await page.evaluate(() => window.pauseMotion());
    await page.waitForFunction(() => document.querySelector('.theme-preview')?.dataset.previewSuppressed === 'true');
    await page.getByRole('navigation', { name: 'WallTouch apps', exact: true }).getByRole('button', { name: 'Home', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-today-canvas]')?.dataset.weatherMotion === 'clear');
    await page.waitForFunction(() => document.querySelector('[data-today-canvas]')?.getAnimations({ subtree: true }).some(animation => animation.playState === 'running' && Number(animation.currentTime) > 100));
    await page.evaluate(() => window.pauseMotion());
    const retry = page.getByRole('button', { name: 'Retry motion', exact: true });
    await retry.waitFor();
    const target = await retry.boundingBox();
    assert(target.width >= 72 && target.height >= 72, 'Dock retry is not touch sized');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Retry introduces overflow');
    await page.screenshot({ path: resolve(output, `${theme}-${width}-today-motion-retry.png`) });
    await retry.click();
    await page.waitForFunction(() => document.querySelector('[data-today-canvas]')?.dataset.weatherMotion === 'clear');
    assert(await page.getByRole('navigation', { name: 'WallTouch apps', exact: true }).getByRole('button', { name: 'Home', exact: true }).evaluate(node => document.activeElement === node), 'Retry lost focus');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.theme-preview')?.dataset.previewSuppressed === 'true');
    assert.equal(await page.getByRole('button', { name: 'Retry motion', exact: true }).count(), 1);
    results.push({ theme, width, todayMotionResumed: true, localRetryTarget: target, settingsPausePreserved: true });
  }
  if (frameProbe) for (const route of ['today', 'settings']) {
    await page.setViewportSize({ width: 1440, height: 2560 });
    await visit(frameTheme, route, route === 'settings' ? '&preview=1' : '');
    const measured = await page.evaluate(() => window.measureFrames());
    const motion = await page.evaluate(() => {
      const scene = document.querySelector('.theme-stage > [data-theme-layer="midground"] > [data-authored-scenery]');
      const preview = document.querySelector('.theme-preview');
      const running = root => root?.getAnimations({ subtree: true }).filter(animation => animation.playState === 'running').length ?? 0;
      return { focused: document.hasFocus(), stageScene: scene?.getAttribute('data-authored-scenery') ?? null, stageMotion: running(scene), previewMotion: running(preview), previewSuppressed: preview?.getAttribute('data-preview-suppressed') ?? null };
    });
    console.log(JSON.stringify({ theme: frameTheme, route, ...measured, ...motion }));
    results.push({ theme: frameTheme, route, ...measured, ...motion });
  }
  if (recoveryOnly) for (const theme of ['open-house', 'deep-space']) for (const width of [720, 1440]) {
    await page.setViewportSize({ width, height: width * 16 / 9 });
    await visit(theme, 'settings', '&preview=1');
    const preview = page.getByTestId('theme-preview');
    await page.evaluate(() => window.pauseMotion());
    const retry = page.getByRole('button', { name: 'Retry motion', exact: true });
    await retry.waitFor();
    assert.equal(await preview.getAttribute('data-preview-suppressed'), 'true');
    const box = await retry.boundingBox();
    assert(box.width >= 72 && box.height >= 72, 'Retry motion touch target is too small');
    await retry.scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(output, theme + '-' + width + '-motion-paused.png') });
    await retry.click();
    await page.waitForFunction(() => document.querySelector('[data-testid="theme-preview"]').dataset.previewSuppressed === 'false');
    assert(await preview.evaluate(node => document.activeElement === node), 'Retry lost keyboard focus');
    await page.waitForFunction(() => document.querySelector('[data-testid="theme-preview"]').getAnimations({ subtree: true }).some(animation => animation.playState === 'running' && Number(animation.currentTime) > 100));
    assert.equal(await retry.count(), 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow');
    await page.screenshot({ path: resolve(output, theme + '-' + width + '-motion-retried.png') });
    results.push({ theme, width, retryTarget: box, resumed: true });
  }
  for (const theme of recoveryOnly || frameProbe || sizingOnly || isolationOnly || miniPlayerOnly || readoutOnly || settingsNavigationOnly || settingsMotionOnly ? [] : galleryOnly ? ['open-house'] : ['deep-space', 'deep-sea', 'nature', 'fantasy']) {
    await page.setViewportSize({ width: 720, height: 1280 });
    await visit(theme, 'settings', '&connected=1');
    const chooser = page.getByRole('button', { name: /Choose calendars and task lists/ });
    assert.equal(await chooser.getAttribute('aria-expanded'), 'false');
    const compactHeight = await page.getByTestId('google-connection-tile').evaluate(node => node.getBoundingClientRect().height);
    await chooser.click();
    assert.equal(await chooser.getAttribute('aria-expanded'), 'true');
    const expandedHeight = await page.getByTestId('google-connection-tile').evaluate(node => node.getBoundingClientRect().height);
    assert(expandedHeight > compactHeight, 'Google selector disclosure did not save space when closed');
    const selections = await page.locator('.google-selection-options label').evaluateAll(labels => labels.map(label => {
      const box = label.querySelector('input').getBoundingClientRect(), text = label.querySelector('span').getBoundingClientRect();
      return { labelHeight: label.getBoundingClientRect().height, boxWidth: box.width, overlaps: box.right > text.left };
    }));
    assert.equal(selections.length, 2);
    for (const selection of selections) { assert(!selection.overlaps, 'Calendar/task checkbox overlaps its label'); assert(selection.labelHeight >= 72, 'Calendar/task label touch target too small'); }
    await page.getByRole('checkbox', { name: 'Family calendar' }).click();
    assert.deepEqual(await page.evaluate(() => window.sceneryProbe.actions), ['setCalendarSelection']);
    await page.screenshot({ path: resolve(output, theme + '-connected.png') });
    results.push({ theme, compactHeight, expandedHeight, connectedSelections: selections });
    if (connectedOnly) continue;
    for (const [width, route] of [[720, 'settings'], [720, 'media'], [720, 'board'], [720, 'arrange'], [1440, 'settings']]) {
      await page.setViewportSize({ width, height: width * 16 / 9 });
      await visit(theme, route);
      if (theme === 'open-house') {
        assert(await page.locator('.scenery-gallery-room').evaluate(image => image.complete && image.naturalWidth > 0 && image.currentSrc.includes('gallery-environment')), 'Gallery room must be decoded');
        if (route !== 'arrange') {
          const frost = await page.evaluate(() => ({
            liveFilters: [...document.querySelectorAll('.theme-route-surface, .theme-route-surface *, .portrait-dock-shell')].filter(node => getComputedStyle(node).backdropFilter !== 'none').map(node => node.className),
            roomFilter: getComputedStyle(document.querySelector('.theme-stage > [data-theme-layer="midground"] .scenery-gallery-room')).filter
          }));
          assert.deepEqual(frost.liveFilters, [], 'Gallery route must not re-filter its moving scenery');
          assert.equal(frost.roomFilter, 'blur(18px)', 'Gallery must retain static room frost instead of removing softening');
        } else {
          assert.equal(await page.locator('.scenery-gallery-room').evaluate(image => getComputedStyle(image).filter), 'none', 'Arrange must keep its original clear scenery');
        }
        const layers = await page.locator('[data-authored-scenery] > span').evaluateAll(nodes => nodes.map(node => {
          const animation = node.getAnimations()[0];
          if (!animation || animation.playState !== 'running') return false;
          const time = animation.currentTime;
          animation.currentTime = 0; const before = getComputedStyle(node).transform;
          animation.currentTime = Number(animation.effect.getTiming().duration) / 2;
          const moves = before !== getComputedStyle(node).transform; animation.currentTime = time;
          return moves;
        }));
        assert.equal(layers.length, 4); assert(layers.every(Boolean), 'Gallery light and all three dust accents must move');
      }
      const metrics = await page.evaluate(() => {
        const scenery = document.querySelector('[data-authored-scenery]');
        const atmosphere = scenery?.querySelector('.scenery-atmosphere');
        const animations = scenery?.getAnimations({ subtree: true }) || [];
        const animation = animations.find(a => a.effect.target === atmosphere);
        let moves = false;
        if (animation) { const time = animation.currentTime; animation.currentTime = 0; const before = getComputedStyle(atmosphere).transform; animation.currentTime = Number(animation.effect.getTiming().duration) / 2; moves = before !== getComputedStyle(atmosphere).transform; animation.currentTime = time; }
        const r = scenery?.getBoundingClientRect();
        return { scenery: scenery?.dataset.authoredScenery, size: r ? { width: r.width, height: r.height } : null, moves, running: animations.some(a => a.playState === 'running'), pointerEvents: scenery ? getComputedStyle(scenery).pointerEvents : null, atmosphere: atmosphere ? getComputedStyle(atmosphere).backgroundImage : null,
          legacy: [...document.querySelectorAll('[data-decoded-theme-surface]')].filter(n => window.sceneryProbe.boundAssetIds.includes(n.dataset.decodedThemeSurface)).length,
          overflow: document.documentElement.scrollWidth > innerWidth, actions: window.sceneryProbe.actions };
      });
      assert.equal(metrics.scenery, theme); assert(metrics.size.width > 0 && metrics.size.height > 0);
      assert(metrics.moves && metrics.running, 'Authored scenery must actually animate');
      assert.equal(metrics.pointerEvents, 'none'); assert.equal(metrics.legacy, 0, 'Wallpaper-copy sprites still painted');
      assert.notEqual(metrics.atmosphere, 'none'); assert(!metrics.overflow); assert.deepEqual(metrics.actions, []);
      if (route === 'settings') {
        const connect = page.getByRole('button', { name: 'Connect Google — opens browser', exact: true });
        const target = await connect.boundingBox();
        await page.screenshot({ path: resolve(output, theme + '-' + width + '-' + route + '.png') });
        assert(target.width >= 72 && target.height >= 72, 'Google Connect touch target: ' + JSON.stringify(target));
        await connect.click(); assert.deepEqual(await page.evaluate(() => window.sceneryProbe.actions), ['connect']);
      } else if (route !== 'arrange') {
        await page.getByRole('button', { name: 'Local action', exact: true }).click();
        assert.deepEqual(await page.evaluate(() => window.sceneryProbe.actions), ['local']);
      }
      await page.screenshot({ path: resolve(output, theme + '-' + width + '-' + route + '.png') });
      results.push({ theme, width, route, ...metrics });
    }
    await page.setViewportSize({ width: 720, height: 1280 });
    for (const mode of ['still', 'suspended', 'safe', 'reduced', 'forced']) {
      await page.emulateMedia({ reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference', forcedColors: mode === 'forced' ? 'active' : 'none' });
      await visit(theme, 'settings', mode === 'still' ? '&motion=still' : mode === 'suspended' ? '&suspended=1' : mode === 'safe' ? '&safe=1' : '');
      const active = await page.locator('[data-theme-stage]').evaluate(stage => [...stage.querySelectorAll('[data-authored-scenery]')].flatMap(n => n.getAnimations({ subtree: true })).filter(a => a.playState === 'running').length);
      assert.equal(active, 0, theme + ' ignores ' + mode);
      if (mode === 'forced') assert.equal(await page.locator('[data-authored-scenery]').count(), 0);
      results.push({ theme, mode, active });
    }
    await page.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'none' });
    await visit(theme, 'settings', '&preview=1');
    const preview = page.getByTestId('theme-preview');
    assert.equal(await preview.getAttribute('data-preview-status'), 'ready');
    assert.equal(await preview.locator('[data-scene-runtime]').count(), 0);
    assert.equal(await preview.locator('[data-authored-scenery]').getAttribute('data-authored-scenery'), theme);
    const previewMoves = await preview.locator('.scenery-atmosphere').evaluate(node => {
      const animation = node.getAnimations()[0];
      if (!animation || animation.playState !== 'running') return false;
      const time = animation.currentTime; animation.currentTime = 0; const start = getComputedStyle(node).transform;
      animation.currentTime = Number(animation.effect.getTiming().duration) / 2;
      const moves = start !== getComputedStyle(node).transform; animation.currentTime = time; return moves;
    });
    assert(previewMoves, 'Theme picker preview must use moving authored scenery');
    await preview.screenshot({ path: resolve(output, theme + '-preview.png') });
    results.push({ theme, previewMoves });
    if (theme === 'open-house') {
      assert(await preview.locator('.scenery-gallery-room').evaluate(image => image.complete && image.naturalWidth > 0), 'Gallery preview room must be decoded');
      assert.equal(await preview.locator('.scenery-gallery-room').evaluate(image => getComputedStyle(image).filter), 'none', 'Theme preview must retain its clear room image');
      const fixed = await preview.locator('[data-authored-scenery]').evaluate(scenery => {
        scenery.dataset.sceneryFixed = 'true';
        scenery.style.setProperty('--scenery-phase', '-7s');
        return [...scenery.querySelectorAll('span')].map(node => ({ playState: getComputedStyle(node).animationPlayState, delay: getComputedStyle(node).animationDelay }));
      });
      assert(fixed.length > 0 && fixed.every(layer => layer.playState === 'paused'), 'Fixed-phase Gallery must pause every animated layer');
      assert.equal(fixed[0].delay, '-7s', 'Gallery must preserve its requested fixed phase');
      results.push({ theme, fixed });
      await visit(theme, 'today', '&motion=still');
      assert.equal(await page.locator('.scenery-gallery-room').count(), 0, 'Today must retain its own room composition');
      assert.equal(await page.locator('.portrait-dock-shell').evaluate(node => getComputedStyle(node).backdropFilter), 'blur(24px) saturate(1.15)', 'Route frost must not override Today dock styling');
    }
  }
  assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []); verdict = frameProbe ? 'MEASURED' : 'PASS';
} finally {
  await writeFile(resolve(output, readoutOnly ? 'readout-reflow-results.json' : miniPlayerOnly ? 'mini-player-results.json' : isolationOnly ? 'motion-isolation-results.json' : sizingOnly ? 'scene-sizing-results.json' : frameProbe ? `frame-probe-${frameTheme}-results.json` : recoveryOnly ? 'motion-recovery-results.json' : connectedOnly ? 'connected-results.json' : 'results.json'), JSON.stringify({ verdict, results, errors, externalRequests }, null, 2));
  console.log(JSON.stringify({ verdict, cases: results.length, errors, externalRequests }));
  await browser?.close(); await server.close();
}
