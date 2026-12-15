import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

// Actual App, forms, keyboard, and shell layout. Only the desktop IPC boundary is
// synthetic: writes stay in this page and every external request is blocked.
const root = resolve(import.meta.dirname, '..');
const hueMoods = process.argv.includes('--hue-moods');
const output = resolve(root, hueMoods ? 'artifacts/hue-moods' : 'artifacts/global-touch-keyboard');
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react'; import {createRoot} from 'react-dom/client';
import {App} from '/src/renderer/shell/App.tsx';
import '/src/renderer/shared/interaction/interaction.css';
import '/src/renderer/shell/styles.css';
import {todayProofSnapshot} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {canonicalHomeLayout} from '/src/shared/homeLayout.ts';
import {createProvisioningState} from '/src/shared/provisioning.ts';
const stamp='2026-09-12T12:00:00Z';
const snapshot=structuredClone(todayProofSnapshot);
snapshot.activeRoute='tasks';snapshot.settings={...snapshot.settings,visualTheme:'deep-space',colorScheme:'night',motionLevel:'still',soundFeedback:'off'};
snapshot.today.photo=null;snapshot.today.recipe=null;snapshot.today.tasks=[];
snapshot.services={displayWatcher:'ok',audioHost:'ok'};
snapshot.smartHome={bridges:[],rooms:[],zones:[],lights:[],scenes:[],recentCommands:[]};
snapshot.connections.tasks={state:'disconnected',updatedAt:null};
const media={currentItem:null,playbackState:'stopped',progressSeconds:0,volumePercent:0,queuePreview:[],selectedDevice:null,savedContent:[],devices:[],shuffle:false,repeat:'off',restrictions:[],confirmedAt:stamp,stale:false};snapshot.media=media;
const spotify={connection:{state:'connected',clientIdConfigured:true,account:{id:'fixture',displayName:'Fixture'},authorizationExpiresAt:null,message:null,updatedAt:stamp},media,devices:[],playlists:[],search:null,commands:[]};
const google={account:{state:'disconnected',accountLabel:null,updatedAt:null},calendar:{state:'disconnected',updatedAt:null},tasks:{state:'disconnected',updatedAt:null},selectedCalendarIds:[],selectedTaskListIds:[]};
const tasks={generatedAt:stamp,tasks:[],reminders:[],taskLists:[{id:'local-inbox',source:'local',title:'Inbox',selected:true,canEdit:true,canDelete:false,syncState:'local'}],checklists:[],checklistItems:[],total:0};
const recipes=[];const navigationListeners=new Set();
window.keyboardProbe={mutations:[],recipes:[],providerCommands:[],searches:[],settings:[]};
window.keyboardTrace=[];for(const type of ['pointerdown','pointerup','pointercancel','click','focusin'])document.addEventListener(type,event=>{const target=event.target;window.keyboardTrace.push({type,pointerType:event.pointerType,tag:target.tagName,label:target.getAttribute?.('aria-label')||target.labels?.[0]?.textContent.trim(),keyboard:Boolean(document.querySelector('[aria-label="On-screen keyboard"]'))});if(window.keyboardTrace.length>45)window.keyboardTrace.shift();},true);
const reads={getSnapshot:()=>snapshot,getProvisioning:()=>({...createProvisioningState('0.4.117',stamp),ready:true,resumeStepId:null}),getHomeLayout:()=>({status:'ok',state:{layout:canonicalHomeLayout,layoutVersion:0,undoAvailableUntilMs:null,recovery:'none'}}),getDisplayMetrics:()=>({displayId:1,scaleFactor:1,workArea:{x:0,y:0,width:innerWidth,height:innerHeight},layoutVersion:1}),getNews:()=>({items:[],updatedAt:null,stale:false}),listPhotos:()=>[],listRecipes:()=>recipes,getGoogleConnection:()=>google,getCalendarDetail:()=>({generatedAt:stamp,events:[],calendars:[],total:0}),getTasksDetail:()=>tasks,getHueConnection:()=>({connection:{state:'unconfigured',bridge:null,candidates:[],linkButtonDeadline:null,message:null,updatedAt:null},smartHome:snapshot.smartHome}),getSpotifyConnection:()=>spotify,getRobinhoodConnection:()=>({state:'disconnected',accountLabel:null,updatedAt:null}),getRecipeImageSettings:()=>({configured:false,source:'none'})};
window.wallTouch=Object.fromEntries(Object.entries(reads).map(([name,read])=>[name,async()=>structuredClone(read())]));
for(const name of ['onSnapshot','onBoardSnapshot','onDisplayMetrics','onProviderTransitionPrepare','onInteractionCancellation','onWakeGeneration'])window.wallTouch[name]=()=>()=>{};
Object.assign(window.wallTouch,{
 onNavigate:callback=>{navigationListeners.add(callback);return()=>navigationListeners.delete(callback);},
 navigate:async route=>{snapshot.activeRoute=route;for(const callback of navigationListeners)callback(route);},
 activity:()=>{},requestAudioFeedback:async()=>{},setSpotifySurface:async()=>{},
 updateSettings:async patch=>{window.keyboardProbe.settings.push(structuredClone(patch));snapshot.settings={...snapshot.settings,...patch};return structuredClone(snapshot.settings);},
 applyInformationMutation:async request=>{
  if(request.source!=='local')throw Error('External information writes are forbidden');
  window.keyboardProbe.mutations.push(structuredClone(request));
  if(request.kind==='checklist.create')tasks.checklists.push({id:'list-touch',source:'local',title:request.title,notes:request.notes,itemCount:0,completedItemCount:0,canEdit:true,canDelete:true,syncState:'local'});
  else if(request.kind==='checklist.update'){const list=tasks.checklists.find(item=>item.id===request.checklistId);if(!list)throw Error('Unknown local list');Object.assign(list,{title:request.title,notes:request.notes});}
  else throw Error('Unexpected fixture mutation: '+request.kind);
  tasks.total=tasks.checklists.length;return{status:'committed'};
 },
 saveRecipe:async input=>{window.keyboardProbe.recipes.push(structuredClone(input));recipes.push({...input,id:'touch-recipe',updatedAt:stamp});return structuredClone(recipes);},
 sendSpotifyCommand:async command=>{window.keyboardProbe.providerCommands.push(command);throw Error('Playback commands forbidden');},
 sendHueCommand:async command=>{window.keyboardProbe.providerCommands.push(command);throw Error('Hue commands forbidden');},
 searchSpotify:async request=>{window.keyboardProbe.searches.push(request);return structuredClone(spotify);}
});
${hueMoods ? `
snapshot.activeRoute='home-control';snapshot.settings.visualTheme='living-canopy';
snapshot.smartHome={bridges:[{id:'bridge',name:'Home',reachable:true}],rooms:[{id:'living-room',name:'Living room',lightIds:['lamp-one','lamp-two'],reachable:true,on:true,brightnessPercent:50,groupedLightId:'room-lights'}],zones:[],lights:[{id:'lamp-one',name:'Sofa lamp',on:true,reachable:true,brightnessPercent:50,color:{x:.3,y:.3}},{id:'lamp-two',name:'Reading lamp',on:true,reachable:true,brightnessPercent:50,minimumColorTemperatureMirek:200,maximumColorTemperatureMirek:400}],scenes:[],recentCommands:[]};
snapshot.connections.hue={state:'live',updatedAt:stamp};
const hue=()=>({connection:{state:'connected',bridge:{id:'bridge',name:'Home',address:'192.0.2.1',port:443},candidates:[],linkButtonDeadline:null,message:null,updatedAt:stamp},smartHome:structuredClone(snapshot.smartHome)});
window.wallTouch.getHueConnection=async()=>hue();window.wallTouch.refreshHue=async()=>hue();
window.wallTouch.sendHueCommand=async command=>{if(command.kind!=='set-light'||!['lamp-one','lamp-two'].includes(command.lightId))throw Error('Unexpected fixture Hue target');window.keyboardProbe.providerCommands.push(command);Object.assign(snapshot.smartHome.lights.find(light=>light.id===command.lightId),command);return hue();};
` : ''}
createRoot(document.getElementById('root')).render(React.createElement(App));
</script></body></html>`;

const server = await createServer({ root, cacheDir: resolve(output, '.vite'), configFile: false, plugins: [react()], optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'zod'] }, define: { __WALLTOUCH_BUILD_PROFILE__: JSON.stringify('release') }, server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }, appType: 'custom' });
server.middlewares.use(async (request, response, next) => {
  if (!request.url?.startsWith('/__global-keyboard')) return next();
  response.setHeader('Content-Type', 'text/html');
  response.end(await server.transformIndexHtml(request.url, html));
});

let browser, page, verdict = 'FAIL';
const cases = [], errors = [], blockedRequests = [];
try {
  await mkdir(output, { recursive: true });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ hasTouch: true, serviceWorkers: 'block' });
  context.setDefaultTimeout(7000);
  context.setDefaultNavigationTimeout(45000);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'data:') return route.continue();
    blockedRequests.push(url.origin + url.pathname);
    return route.abort();
  });
  page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  const keyboard = page.getByRole('region', { name: 'On-screen keyboard', exact: true });
  const key = name => keyboard.getByRole('button', { name, exact: true });
  const textField = name => page.getByRole('textbox', { name, exact: true });
  async function type(text) {
    for (const character of text) await key(character === ' ' ? 'Space' : character === '\n' ? 'New line' : `Type ${character}`).tap();
  }
  async function expectValue(field, value) {
    const deadline = Date.now() + 5000;
    while (await field.inputValue() !== value && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(await field.inputValue(), value);
  }
  async function assertUncovered(field) {
    await page.waitForFunction(() => {
      const input = document.activeElement;
      const panel = document.querySelector('[aria-label="On-screen keyboard"]');
      if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) || !panel) return false;
      const a = input.getBoundingClientRect(), b = panel.getBoundingClientRect();
      return a.top >= 0 && a.bottom <= b.top + 1 && a.left >= 0 && a.right <= innerWidth;
    });
    assert(await field.evaluate(input => input === document.activeElement), 'The edited field must retain focus');
    const hit = await field.evaluate(input => { const r = input.getBoundingClientRect(), target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { uncovered: input === target, box: r.toJSON(), target: target?.outerHTML.slice(0, 500) }; });
    assert(hit.uncovered, 'Keyboard or sheet must not cover the edited field: ' + JSON.stringify(hit));
  }
  async function navigate(route) {
    // Route setup goes through the fixture's normal IPC subscription; text never does.
    await page.evaluate(route => window.wallTouch.navigate(route), route);
    await page.locator(`[data-active-module="${route}"]`).waitFor();
  }
  async function backspaceAll(field) {
    const box = await field.boundingBox();
    assert(box);
    await field.tap({ position: { x: box.width - 12, y: box.height / 2 } });
    const length = (await field.inputValue()).length;
    for (let index = 0; index < length; index++) await key('Backspace').tap();
    await expectValue(field, '');
  }

  const displays = process.argv.includes('--diagnostic-720') ? [[720, 1280]] : [[1440, 2512], [720, 1280]];
  for (const [width, height] of displays) {
    await page.setViewportSize({ width, height });
    await page.goto(origin + '/__global-keyboard', { waitUntil: 'networkidle' });
    if (hueMoods) {
      await page.getByRole('heading', { name: 'Mood lighting', exact: true }).waitFor();
      await page.getByLabel('Mood room or zone', { exact: true }).selectOption('living-room');
      await page.getByRole('button', { name: 'Sunset', exact: true }).tap();
      assert.deepEqual(await page.evaluate(() => window.keyboardProbe.providerCommands), []);
      await page.getByRole('button', { name: 'Apply mood', exact: true }).tap();
      await page.getByText('Applied Sunset to 2 lights in Living room.', { exact: true }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.keyboardProbe.providerCommands), [
        {kind:'set-light',lightId:'lamp-one',on:true,brightnessPercent:55,color:{x:.56,y:.38}},
        {kind:'set-light',lightId:'lamp-two',on:true,brightnessPercent:55,colorTemperatureMirek:400}
      ]);
      await page.screenshot({ path: resolve(output, `${width}-moods.png`) });
      await page.getByRole('button', { name: 'Customize mood', exact: true }).tap();
      const name = textField('Mood name');
      await name.tap(); await keyboard.waitFor(); await key('Clear text').tap();
      await type('movie night'); await expectValue(name, 'movie night'); await assertUncovered(name);
      await page.screenshot({ path: resolve(output, `${width}-name-keyboard.png`) });
      await key('Done').tap(); await keyboard.waitFor({state:'hidden'});
      await page.getByRole('button', { name: 'Save mood', exact: true }).tap();
      await page.getByText('Saved movie night. Your lights have not changed.', {exact:true}).waitFor();
      assert.equal(await page.evaluate(() => window.keyboardProbe.providerCommands.length), 2);
      await page.reload({waitUntil:'networkidle'});
      await page.getByRole('button', {name:'movie night',exact:true}).tap();
      await expectValue(textField('Mood name'), 'movie night');
      const targets = await page.locator('.hue-mood-panel button, .hue-mood-panel input, .hue-mood-panel select').evaluateAll(nodes=>nodes.map(node=>{const box=node.getBoundingClientRect();return {width:box.width,height:box.height};}));
      assert(targets.every(box=>box.width>=72&&box.height>=72), 'Mood touch targets must be at least 72px');
      assert.equal(await page.locator('.hue-mood-panel').evaluate(node=>node.scrollWidth>node.clientWidth+1),false);
      await page.getByRole('button', {name:'Remove saved mood',exact:true}).tap();
      cases.push({width,height,moodAppliedToSelectedRoom:true,capabilityPayloads:true,touchOnlyNaming:true,activeFieldVisible:true,persistedAcrossReload:true,minimumTargets72:true});
      continue;
    }
    await page.getByRole('radio', { name: 'Lists', exact: true }).tap();
    await page.getByRole('button', { name: 'Add local list', exact: true }).tap();
    const title = textField('List title'), notes = textField('List notes');
    await title.tap();
    await keyboard.waitFor();
    await type('groceries');
    await expectValue(title, 'groceries');
    await assertUncovered(title);
    assert.equal(await keyboard.count(), 1, 'Exactly one global keyboard must open');
    const minimumKey = width <= 850 ? { width: 48, height: 58 } : { width: 72, height: 72 };
    assert(await keyboard.locator('button').evaluateAll((buttons, minimum) => buttons.every(button => { const r = button.getBoundingClientRect(); return r.width >= minimum.width && r.height >= minimum.height; }), minimumKey), 'Keys must meet the agreed compact/full-wall touch targets');
    await key('Next field').tap();
    await type('milk\nbread');
    await expectValue(notes, 'milk\nbread');
    await assertUncovered(notes);
    assert.deepEqual(await page.evaluate(() => window.keyboardProbe.mutations), [], 'Typing and New line must not save a list');
    await page.screenshot({ path: resolve(output, `${width}-list-keyboard.png`) });
    await key('Done').tap();
    await keyboard.waitFor({ state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => window.keyboardProbe.mutations), [], 'Done must dismiss, never submit');
    await page.getByRole('button', { name: 'Add list', exact: true }).tap();
    await page.getByRole('button', { name: 'Edit groceries', exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.keyboardProbe.mutations), [{ kind: 'checklist.create', source: 'local', title: 'groceries', notes: 'milk\nbread' }]);

    await page.getByRole('button', { name: 'Edit groceries', exact: true }).tap();
    await backspaceAll(title);
    await type('evening');
    await expectValue(title, 'evening');
    await key('Hide keyboard').tap();
    await keyboard.waitFor({ state: 'hidden' });
    await title.tap();
    await keyboard.waitFor();
    await key('Done').tap();
    await page.getByRole('button', { name: 'Save list', exact: true }).tap();
    await page.getByRole('button', { name: 'Edit evening', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Edit evening', exact: true }).tap();
    await expectValue(title, 'evening');
    await expectValue(notes, 'milk\nbread');
    assert.deepEqual(await page.evaluate(() => window.keyboardProbe.mutations[1]), { kind: 'checklist.update', source: 'local', checklistId: 'list-touch', title: 'evening', notes: 'milk\nbread' });
    await title.tap();
    await keyboard.waitFor();
    await navigate('recipes');
    await keyboard.waitFor({ state: 'hidden' });

    await page.getByRole('button', { name: 'New recipe', exact: true }).tap();
    const recipeName = page.getByLabel('Recipe name', { exact: true });
    await recipeName.tap();
    await keyboard.waitFor();
    await type('soup');
    await key('Next field').tap();
    await type('warm');
    await expectValue(page.getByLabel('Short description', { exact: true }), 'warm');
    await key('Next field').tap();
    const minutes = page.getByLabel('Minutes', { exact: true });
    await assertUncovered(minutes);
    await backspaceAll(minutes);
    await type('45');
    await expectValue(minutes, '45');
    await assertUncovered(minutes);
    await key('Done').tap();
    const recipeDialog = page.getByRole('dialog', { name: 'Add recipe', exact: true });
    const ingredients = recipeDialog.getByRole('textbox', { name: /^Ingredients, one per line/ });
    await ingredients.tap();
    await keyboard.waitFor();
    await type('salt\nwater');
    await expectValue(ingredients, 'salt\nwater');
    await assertUncovered(ingredients);
    await page.screenshot({ path: resolve(output, `${width}-recipe-keyboard.png`) });
    await key('Next field').tap();
    const steps = recipeDialog.getByRole('textbox', { name: /^Steps, one per line/ });
    await type('mix\nserve');
    await expectValue(steps, 'mix\nserve');
    await assertUncovered(steps);
    await page.screenshot({ path: resolve(output, `${width}-recipe-bottom-field.png`) });
    assert.deepEqual(await page.evaluate(() => window.keyboardProbe.recipes), [], 'Field navigation and typing must not save a recipe');
    await key('Done').tap();
    await page.getByRole('button', { name: 'Cancel', exact: true }).tap();
    await keyboard.waitFor({ state: 'hidden' });

    await navigate('settings');
    const feed = textField('News RSS feed');
    await feed.tap();
    await keyboard.waitFor();
    await key('Clear text').tap();
    await type('example');
    await expectValue(feed, 'example');
    await assertUncovered(feed);
    await page.screenshot({ path: resolve(output, `${width}-settings-keyboard.png`) });
    await key('Done').tap();
    await keyboard.waitFor({ state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => window.keyboardProbe.settings), [], 'Touch typing and Done must not save Settings');

    await navigate('media');
    await textField('Search Spotify').tap();
    const spotifyKeyboard = page.getByRole('region', { name: 'Spotify search keyboard', exact: true });
    await spotifyKeyboard.waitFor();
    assert.equal(await keyboard.count(), 0, 'Spotify must not also open the global keyboard');
    assert.equal(await spotifyKeyboard.count(), 1);
    await spotifyKeyboard.getByRole('button', { name: 'Type a', exact: true }).tap();
    await expectValue(textField('Search Spotify'), 'a');
    assert.deepEqual(await page.evaluate(() => window.keyboardProbe.providerCommands), []);
    assert.deepEqual(await page.evaluate(() => window.keyboardProbe.searches), [], 'Typing must not search Spotify automatically');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'Keyboard layouts must not overflow the viewport');
    cases.push({ width, height, touchOnlyTextEntry: true, localListCreateEdit: true, multiline: true, numeric: true, activeFieldVisible: true, bottomSheetFieldVisible: true, settingsNoImplicitSave: true, dismissReopen: true, noImplicitSubmit: true, spotifySingleKeyboard: true });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(blockedRequests, []);
  verdict = 'PASS';
} catch (error) {
  if (page) {
    await page.screenshot({ path: resolve(output, 'failure.png') }).catch(() => undefined);
    const diagnostic = await page.evaluate(() => {
      const panel = document.querySelector('[aria-label="On-screen keyboard"]');
      const field = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement ? document.activeElement : document.querySelector('.recipe-form input') ?? document.activeElement;
      const box = field?.getBoundingClientRect();
      const ancestors = [];
      for (let element = field?.parentElement; element; element = element.parentElement) { const style = getComputedStyle(element); ancestors.push({ tag: element.tagName, class: element.className, box: element.getBoundingClientRect().toJSON(), clientHeight: element.clientHeight, scrollHeight: element.scrollHeight, scrollTop: element.scrollTop, overflow: style.overflow, position: style.position, transform: style.transform, filter: style.filter, backdropFilter: style.backdropFilter, contain: style.contain }); }
      return { activeElement: document.activeElement?.outerHTML.slice(0, 500), keyboard: panel && { box: panel.getBoundingClientRect().toJSON(), popoverOpen: panel.matches(':popover-open'), display: getComputedStyle(panel).display, visibility: getComputedStyle(panel).visibility }, inputBox: box?.toJSON(), hit: box && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.outerHTML.slice(0, 500), activeRoute: document.querySelector('[data-active-module]')?.getAttribute('data-active-module'), ancestors, trace: window.keyboardTrace };
    }).catch(() => null);
    await writeFile(resolve(output, 'failure.json'), JSON.stringify(diagnostic, null, 2));
    console.error('Failure geometry and event trace: ' + resolve(output, 'failure.json'));
    if (['--trial-sheet-height', '--trial-sheet-root', '--trial-sheet-transform'].some(flag => process.argv.includes(flag)) && diagnostic?.activeRoute === 'recipes') {
      const trialName = process.argv.includes('--trial-sheet-transform') ? 'trial-sheet-transform' : process.argv.includes('--trial-sheet-root') ? 'trial-sheet-root' : 'trial-sheet-height';
      await page.addStyleTag({ content: trialName === 'trial-sheet-transform'
        ? 'html[data-touch-keyboard-open] .recipes-page {transform:none!important;animation:none!important;}'
        : trialName === 'trial-sheet-root'
        ? 'html[data-touch-keyboard-open] #root {height:100%;} html[data-touch-keyboard-open] [data-interface-version="2"].portrait-shell {height:100dvh;min-height:0;} html[data-touch-keyboard-open] [data-interface-version="2"][data-portrait-layout="single-column"] [data-portrait-scroll-owner] {block-size:100dvh;}'
        : 'html[data-touch-keyboard-open] .sheet-backdrop { bottom: auto; height: calc(100dvh - var(--wt-keyboard-height)); }' });
      const trial = await page.evaluate(async () => {
        const input = document.activeElement;
        input.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const box = input.getBoundingClientRect(), panel = document.querySelector('[aria-label="On-screen keyboard"]'), backdrop = input.closest('.sheet-backdrop'), form = input.closest('form');
        return { input: box.toJSON(), hit: document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.outerHTML.slice(0, 400), uncovered: input === document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2), keyboard: panel.getBoundingClientRect().toJSON(), backdrop: backdrop.getBoundingClientRect().toJSON(), form: form.getBoundingClientRect().toJSON() };
      });
      await writeFile(resolve(output, trialName + '.json'), JSON.stringify(trial, null, 2));
      await page.screenshot({ path: resolve(output, trialName + '.png') });
      console.error({ trialName, trial });
    }
  }
  console.error(error);
  throw error;
} finally {
  await writeFile(resolve(output, 'results.json'), JSON.stringify({ verdict, cases, errors, blockedRequests }, null, 2));
  console.log(JSON.stringify({ verdict, cases, errors, blockedRequests }));
  await browser?.close();
  await server.close();
}
