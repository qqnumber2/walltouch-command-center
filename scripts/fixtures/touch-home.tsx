import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../../src/renderer/shell/App';
import '../../src/renderer/shared/interaction/interaction.css';
import '../../src/renderer/shell/styles.css';
import '../../src/renderer/shell/native-scrolling.css';
import { todayProofSnapshot } from '../../src/renderer/shell/today/TodayProofFixture';
import { canonicalHomeLayout } from '../../src/shared/homeLayout';
import { defaultHomeWidgets } from '../../src/shared/homeWidgets';
import { createProvisioningState } from '../../src/shared/provisioning';
import manifestJson from '../../src/renderer/assets/themes/manifest.json';
import compositionJson from '../../src/renderer/assets/themes/composition.json';
import { themeManifestSchema } from '../../src/shared/themeManifest';
import { createRuntimeThemeAssetLoader } from '../../src/renderer/shell/design/runtimeThemeAssets';
import { parseRuntimeThemeComposition } from '../../src/renderer/shell/design/runtimeThemeComposition';
import { installWindowWakeGuard } from '../../src/renderer/shared/interaction/WakeGuard';

// Browser-only sample data: no credentials, provider writes, or external requests.
const snapshot = structuredClone(todayProofSnapshot);
const stamp = '2026-09-15T16:00:00.000Z';
snapshot.settings.visualTheme = new URLSearchParams(location.search).get('theme') ?? 'living-canopy';
if (new URLSearchParams(location.search).get('scheme') === 'night') snapshot.settings.colorScheme = 'night';
snapshot.settings.motionLevel = 'still';
snapshot.settings.soundFeedback = localStorage.getItem('touch-home-sound') ?? 'off';
snapshot.activeRoute = 'today';
snapshot.today.generatedAt = stamp;
snapshot.today.timeZone = 'America/New_York';
snapshot.today.photo = null;
snapshot.today.recipe = null;
snapshot.media.currentItem = null;
snapshot.connections.spotify = { state: 'disconnected', updatedAt: null };
snapshot.connections.calendar = { state: 'live', updatedAt: stamp };
if (new URLSearchParams(location.search).has('music')) {
  snapshot.media.currentItem = { id: 'sample-track', title: 'Quiet afternoon', subtitle: 'Sample artist · Living room', durationSeconds: 240, artworkUrl: null };
  snapshot.media.playbackState = 'playing';
  snapshot.media.selectedDevice = { id: 'sample-speaker', name: 'Living room', active: true, available: true };
  snapshot.connections.spotify = { state: 'live', updatedAt: stamp };
}
let layout = JSON.parse(localStorage.getItem('touch-home-layout') ?? 'null') ?? structuredClone(defaultHomeWidgets);
const calendars = [{ id: 'sample-home', title: 'Home', selected: true, source: 'google', canWrite: true }];
const events = [
  ['planning', 'Team planning', '2026-09-15T17:00:00.000Z', '2026-09-15T18:00:00.000Z', false],
  ['dinner', 'Dinner with family', '2026-09-16T22:00:00.000Z', '2026-09-16T23:00:00.000Z', false],
  ['trip', 'Weekend away', '2026-09-18T00:00:00.000Z', '2026-09-21T00:00:00.000Z', true],
  ['future', 'October planning', '2026-10-12T17:00:00.000Z', '2026-10-12T18:00:00.000Z', false]
].map(([id, title, startAt, endAt, allDay]) => ({ id, title, startAt, endAt, allDay, source: 'google', calendarId: 'sample-home', calendarLabel: 'Home', notes: '', location: null, canEdit: true, canDelete: true, canMove: true, syncState: 'live' }));
snapshot.today.calendar = events.slice(0, 2).map(({ id, title, startAt, endAt, allDay, location }) => ({ id, title, startAt, endAt, allDay, location }));
const tasks = { generatedAt: stamp, tasks: [], reminders: [], taskLists: [], checklists: [], checklistItems: [], total: 0 };
const homeControls = new URLSearchParams(location.search).has('controls');
if (homeControls) {
  tasks.taskLists = [
    { id: 'local-inbox', source: 'local', title: 'Inbox', selected: true, canEdit: true, canDelete: false, syncState: 'local' },
    { id: 'sample-google', source: 'google', title: 'Home projects', selected: true, canEdit: false, canDelete: false, syncState: 'live' }
  ];
  tasks.tasks = ['Water indoor plants', 'Plan weekend walk', 'Order replacement filters', 'Prepare dinner', 'Sort garden seeds', 'Tidy the entryway', 'Clean kitchen shelves', 'Choose a family movie', 'Check the pantry', 'Plan next week', 'Fold clean towels', 'Read a chapter'].map((title, index) => ({
    id: 'sample-task-' + index, source: 'google', taskListId: 'sample-google', taskListLabel: 'Home projects', title, notes: '', dueDate: null, completed: index === 1, important: false, canEdit: true, canDelete: true, canReorder: false, syncState: 'live'
  }));
  tasks.checklists = [{ id: 'sample-list', source: 'local', title: 'Weekend groceries', notes: '', itemCount: 2, completedItemCount: 0, canEdit: true, canDelete: true, syncState: 'local' }];
  tasks.checklistItems = ['Basil', 'Lemons'].map((title, index) => ({ id: 'sample-item-' + index, checklistId: 'sample-list', title, completed: false, canEdit: true, canDelete: true, canReorder: true }));
  tasks.reminders = [{ id: 'sample-reminder', source: 'local', title: 'Bring in the herbs', notes: '', dueAt: '2026-09-15T22:00:00.000Z', completed: false, checklistId: null, canEdit: true, canDelete: true, syncState: 'local' }];
  tasks.total = tasks.tasks.length;
  snapshot.today.tasks = tasks.tasks.slice(0, 8);
}
const google = { account: { state: 'connected', accountLabel: 'Sample calendar', updatedAt: stamp }, calendar: { state: 'live', updatedAt: stamp }, tasks: { state: 'disconnected', updatedAt: null }, selectedCalendarIds: ['sample-home'], selectedTaskListIds: [] };
const spotify = { connection: { state: 'connected', clientIdConfigured: true, account: { id: 'sample', displayName: 'Sample music' }, authorizationExpiresAt: null, message: null, updatedAt: stamp }, media: { ...snapshot.media, devices: [], shuffle: false, repeat: 'off', restrictions: [], confirmedAt: stamp, stale: false }, devices: [], playlists: [], search: null, commands: [] };
const navigationListeners = new Set();
window.touchHomeProbe = { navigation: [], calendarReads: [], settings: [], externalWrites: [], fixtureMutations: [], spotifySurfaces: [], playbackCommands: [] };
window.touchHomeTrace = [];
for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'gotpointercapture', 'lostpointercapture']) document.addEventListener(type, event => {
  window.touchHomeTrace.push({ type, x: event.clientX, y: event.clientY, pointer: event.pointerId, target: event.target?.className, action: event.target instanceof Element ? getComputedStyle(event.target).touchAction : null });
  if (window.touchHomeTrace.length > 55) window.touchHomeTrace.shift();
}, true);
const reads = {
  getSnapshot: () => snapshot,
  getHomeWidgets: () => layout,
  getProvisioning: () => ({ ...createProvisioningState('0.4.126', stamp), ready: true, resumeStepId: null }),
  getHomeLayout: () => ({ status: 'ok', state: { layout: canonicalHomeLayout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: 'none' } }),
  getDisplayMetrics: () => ({ displayId: 1, scaleFactor: devicePixelRatio, workArea: { x: 0, y: 0, width: innerWidth, height: innerHeight }, layoutVersion: 1 }),
  getNews: () => ({ items: [], updatedAt: null, stale: false }), refreshNews: () => ({ items: [], updatedAt: null, stale: false }),
  listPhotos: () => [], listRecipes: () => [], getGoogleConnection: () => google,
  getTasksDetail: () => tasks,
  getHueConnection: () => ({ connection: { state: 'unconfigured', bridge: null, candidates: [], linkButtonDeadline: null, message: null, updatedAt: null }, smartHome: snapshot.smartHome }),
  getSpotifyConnection: () => spotify, refreshSpotify: () => spotify,
  getRobinhoodConnection: () => ({ state: 'disconnected', accountLabel: null, updatedAt: null }),
  getRecipeImageSettings: () => ({ configured: false, source: 'none' }),
  getBoard: () => snapshot.board,
  flushBoard: () => ({ status: 'flushed', snapshot: snapshot.board })
};
window.wallTouch = Object.fromEntries(Object.entries(reads).map(([name, read]) => [name, async () => structuredClone(read())]));
for (const name of ['onSnapshot', 'onBoardSnapshot', 'onDisplayMetrics', 'onProviderTransitionPrepare', 'onInteractionCancellation', 'onWakeGeneration', 'onCloseRequested', 'onCloseCancelled']) window.wallTouch[name] = () => () => {};
Object.assign(window.wallTouch, {
  getTasksDetail: async request => structuredClone({ ...tasks, total: tasks[request.mode === 'lists' ? 'checklists' : request.mode].length }),
  getCalendarDetail: async request => {
    window.touchHomeProbe.calendarReads.push(request);
    const matching = events.filter(event => event.startAt.slice(0, 7) === request.month);
    return { generatedAt: stamp, events: matching.slice(request.offset, request.offset + request.limit), calendars, total: matching.length };
  },
  saveHomeWidgets: async next => {
    if (next.revision !== layout.revision) throw Error('Stale sample layout');
    layout = { ...structuredClone(next), revision: layout.revision + 1 };
    localStorage.setItem('touch-home-layout', JSON.stringify(layout));
    return structuredClone(layout);
  },
  onNavigate: callback => { navigationListeners.add(callback); return () => navigationListeners.delete(callback); },
  navigate: async route => { window.touchHomeProbe.navigation.push(route); snapshot.activeRoute = route; for (const callback of navigationListeners) callback(route); },
  activity: () => {}, requestAudioFeedback: async () => {}, setSpotifySurface: async surface => { window.touchHomeProbe.spotifySurfaces.push(surface); },
  updateSettings: async patch => { window.touchHomeProbe.settings.push(patch); snapshot.settings = { ...snapshot.settings, ...patch }; localStorage.setItem('touch-home-sound', snapshot.settings.soundFeedback); return structuredClone(snapshot.settings); },
  applyInformationMutation: async request => {
    if (!homeControls) { window.touchHomeProbe.externalWrites.push(request); throw Error('Provider writes forbidden in visual check'); }
    window.touchHomeProbe.fixtureMutations.push(request);
    if (window.touchHomeProbe.rejectNext) { window.touchHomeProbe.rejectNext = false; return { status: 'rejected', reason: 'provider-unavailable' }; }
    if (request.kind === 'task.complete') tasks.tasks = tasks.tasks.map(item => item.id === request.taskId ? { ...item, completed: request.completed } : item);
    else if (request.kind === 'task.create') tasks.tasks.unshift({ ...tasks.tasks[0], id: 'created-task-' + tasks.tasks.length, source: request.source, taskListId: request.taskListId, taskListLabel: tasks.taskLists.find(list => list.id === request.taskListId).title, title: request.title, dueDate: request.dueDate, completed: false });
    else if (request.kind === 'checklist-item.complete') tasks.checklistItems = tasks.checklistItems.map(item => item.id === request.checklistItemId ? { ...item, completed: request.completed } : item);
    else if (request.kind === 'reminder.complete') tasks.reminders = tasks.reminders.map(item => item.id === request.reminderId ? { ...item, completed: true } : item);
    else throw Error('Unsupported fixture mutation');
    return { status: 'committed' };
  },
  sendSpotifyCommand: async command => {
    if (!new URLSearchParams(location.search).has('music')) throw Error('Playback writes forbidden');
    window.touchHomeProbe.playbackCommands.push(command);
    await new Promise((resolve, reject) => { window.touchHomeProbe.finishPlayback = (success) => success ? resolve() : reject(Error('Sample playback failure')); });
    spotify.media.playbackState = command.kind === 'pause' ? 'paused' : 'playing';
    return structuredClone(spotify);
  },
  sendHueCommand: async () => { throw Error('Lighting writes forbidden'); },
  searchSpotify: async () => spotify,
  getBoardScene: async sceneId => ({ status: 'rejected', reason: 'not-found', sceneId })
});
// Match the real renderer's input guard with an explicitly awake sample window.
window.wallTouch.onWakeGeneration = callback => { callback({ generation: 1, mode: 'clear' }); return () => {}; };
installWindowWakeGuard(window.wallTouch);
const manifest = themeManifestSchema.parse(manifestJson);
createRoot(document.getElementById('root')!).render(<App themeAssetLoader={createRuntimeThemeAssetLoader({ manifest })} runtimeThemeComposition={parseRuntimeThemeComposition(compositionJson, manifest.assets)} />);
