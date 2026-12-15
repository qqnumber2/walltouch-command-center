import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../../src/renderer/shell/App';
import '../../src/renderer/shared/interaction/interaction.css';
import '../../src/renderer/shell/styles.css';
import '../../src/renderer/shell/native-scrolling.css';
import { todayProofSnapshot } from '../../src/renderer/shell/today/TodayProofFixture';
import { canonicalHomeLayout } from '../../src/shared/homeLayout';
import { defaultHomeWidgets, homeWidgetsSchema } from '../../src/shared/homeWidgets';
import { createProvisioningState } from '../../src/shared/provisioning';
import { portfolioBriefSchema } from '../../src/shared/contracts';
import { boardSceneDocumentV1Schema, boardSnapshotSchema, boardServiceMutationRequestSchema, createEmptyBoardSceneDocument } from '../../src/shared/board';
import { informationMutationRequestSchema } from '../../src/shared/information';
import { hueCommandSchema } from '../../src/shared/hue';
import { spotifyCommandSchema } from '../../src/shared/spotify';
import manifestJson from '../../src/renderer/assets/themes/manifest.json';
import compositionJson from '../../src/renderer/assets/themes/composition.json';
import { themeManifestSchema } from '../../src/shared/themeManifest';
import { createRuntimeThemeAssetLoader } from '../../src/renderer/shell/design/runtimeThemeAssets';
import { parseRuntimeThemeComposition } from '../../src/renderer/shell/design/runtimeThemeComposition';
import { installWindowWakeGuard } from '../../src/renderer/shared/interaction/WakeGuard';

// Browser-only fixture. This replaces the complete desktop boundary before App
// mounts; provider-looking IDs and all writes below belong only to this origin.
const stamp = '2026-09-15T21:20:00.000Z';
const params = new URLSearchParams(location.search);
const clone = <T,>(value: T): T => structuredClone(value);
const snapshot = clone(todayProofSnapshot);
snapshot.settings.visualTheme = (params.get('theme') ?? 'voltage') as typeof snapshot.settings.visualTheme;
snapshot.settings.colorScheme = params.get('scheme') === 'night' ? 'night' : 'day';
snapshot.settings.motionLevel = params.get('motion') === 'cinematic' ? 'cinematic' : 'still';
snapshot.settings.soundFeedback = 'off';
snapshot.activeRoute = 'today';
snapshot.today.generatedAt = stamp;
snapshot.today.timeZone = 'America/New_York';
// Browser fixture image URLs deliberately use this isolated HTTP origin;
// Electron's walltouch-media capability protocol is not available in Chromium.
const photoUrl = new URL('../../src/renderer/assets/themes/gallery-two/family-photo.webp', import.meta.url).href;
const recipeUrl = new URL('../../src/renderer/assets/themes/gallery-two/recipe.webp', import.meta.url).href;
const sampleRecipe = { id: 'sample-garden-pasta', title: 'Garden pasta', description: 'A simple meal for a quiet evening.', minutes: 25, servings: 4, sourceUrl: '', ingredients: ['Pasta', 'Tomatoes', 'Fresh basil'], steps: ['Cook the pasta.', 'Toss with tomatoes and basil.'], updatedAt: stamp };
const samplePhotos = [{ id: 'sample-family', name: 'Sunday at the lake', url: photoUrl }];
snapshot.settings.photoFolder = 'Isolated sample library';
snapshot.today.photo = { id: 'sample-family', title: 'Sunday at the lake', assetUrl: photoUrl, capturedAt: stamp };
snapshot.today.recipe = { id: sampleRecipe.id, title: sampleRecipe.title, description: sampleRecipe.description, minutes: sampleRecipe.minutes, servings: sampleRecipe.servings, sourceUrl: sampleRecipe.sourceUrl };
snapshot.today.headlines = [];
snapshot.today.reminders = [];
snapshot.today.weather = { category: 'partly-cloudy', locationLabel: 'Pasadena, CA', temperatureF: 72, apparentTemperatureF: 72, isDay: true, weatherCode: 2, highF: 75, lowF: 61, updatedAt: stamp, expiresAt: '2026-09-16T21:20:00.000Z', stale: false, forecastTimeZone: 'America/New_York', dailyForecast: [
  { date: '2026-09-16', weatherCode: 0, highF: 75, lowF: 61, precipitationProbability: null },
  { date: '2026-09-17', weatherCode: 3, highF: 73, lowF: 60, precipitationProbability: null },
  { date: '2026-09-18', weatherCode: 0, highF: 76, lowF: 62, precipitationProbability: null }
] };
for (const connection of Object.values(snapshot.connections)) { connection.state = 'live'; connection.updatedAt = stamp; }
snapshot.today.portfolio = portfolioBriefSchema.parse({ value: 248930.42, change: 1254.76, changePercent: .51, currency: 'USD', asOf: stamp, holdingsState: 'available', holdings: [{
  symbol: 'SAMPLE', name: 'Illustrative sample holding', quantity: 1000, price: 248.93, value: 248930.42, dayChange: 1254.76, dayChangePercent: .51, totalChange: null, totalChangePercent: null, priceHistoryState: 'available',
  priceHistory: [201, 205, 202, 214, 209, 212, 209, 225, 221, 223, 219, 229, 227, 232, 230, 236, 231, 242, 239, 248.93].map((value, index) => ({ at: new Date(Date.parse(stamp) - (19 - index) * 86400000).toISOString(), value }))
}] });
const calendars = [{ id: 'sample-home', title: 'Home', selected: true, source: 'google', canWrite: true }];
const eventBase = { source: 'google', calendarId: 'sample-home', calendarLabel: 'Home', notes: '', allDay: false, location: null, canEdit: true, canDelete: true, canMove: true, syncState: 'live' };
const events = [
  { ...eventBase, id: 'sample-garden', title: 'Garden delivery', location: 'Front porch', startAt: '2026-09-16T20:30:00.000Z', endAt: '2026-09-16T21:00:00.000Z' },
  { ...eventBase, id: 'sample-dinner', title: 'Dinner with friends', location: 'At home', startAt: '2026-09-17T22:00:00.000Z', endAt: '2026-09-18T00:00:00.000Z' },
  { ...eventBase, id: 'sample-groceries', title: 'Pick up groceries', location: 'Riverside Market', startAt: '2026-09-18T19:00:00.000Z', endAt: '2026-09-18T19:30:00.000Z' }
];
const taskBase = { source: 'google', taskListId: 'sample-google', taskListLabel: 'Home', notes: '', dueDate: null, completed: false, important: false, canEdit: true, canDelete: true, canReorder: false, syncState: 'live' };
const tasks = { generatedAt: stamp, tasks: [
  { ...taskBase, id: 'sample-herbs', title: 'Water the herbs', taskListLabel: 'Backyard' },
  { ...taskBase, id: 'sample-walk', title: 'Plan weekend walk', completed: true, taskListLabel: 'Personal' },
  { ...taskBase, id: 'sample-pantry', title: 'Order pantry staples' }
], reminders: [], taskLists: [
  { id: 'local-inbox', source: 'local', title: 'Inbox', selected: false, canEdit: false, canDelete: false, syncState: 'local' },
  { id: 'sample-google', source: 'google', title: 'Home', selected: true, canEdit: false, canDelete: false, syncState: 'live' }
], checklists: [], checklistItems: [], total: 3 };
const projectInformation = () => {
  snapshot.today.calendar = events.slice(0, 8).map(({ id, title, startAt, endAt, allDay, source, calendarId, location }) => ({ id, title, startAt, endAt, allDay, source, calendarId, location })) as typeof snapshot.today.calendar;
  snapshot.today.tasks = tasks.tasks.slice(0, 8).map(({ id, title, completed, source, taskListId, important }) => ({ id, title, completed, source, taskListId, important })) as typeof snapshot.today.tasks;
  tasks.total = tasks.tasks.length;
};
projectInformation();
const google = { account: { state: 'connected', accountLabel: 'Isolated sample account', updatedAt: stamp }, calendar: { state: 'live', updatedAt: stamp }, tasks: { state: 'live', updatedAt: stamp }, selectedCalendarIds: ['sample-home'], selectedTaskListIds: ['sample-google'] };
snapshot.smartHome = {
  bridges: [{ id: 'sample-bridge', name: 'Sample bridge', reachable: true }],
  rooms: [{ id: 'sample-living', name: 'Living room', groupedLightId: 'sample-grouped', lightIds: ['sample-light'], reachable: true, on: true, brightnessPercent: 65 }], zones: [],
  lights: [{ id: 'sample-light', name: 'Reading lamp', reachable: true, on: true, brightnessPercent: 65 }],
  scenes: [{ id: 'sample-evening', name: 'Evening', roomId: 'sample-living' }, { id: 'sample-focus', name: 'Focus', roomId: 'sample-living' }], recentCommands: []
};
const hue = { connection: { state: 'connected', bridge: { id: 'sample-bridge', name: 'Sample bridge', address: '192.0.2.1', port: 443 }, candidates: [], linkButtonDeadline: null, message: null, updatedAt: stamp }, smartHome: snapshot.smartHome };
if (params.get('controls') === '1') {
  snapshot.smartHome.lights[0].color = {x: .3, y: .3};
  snapshot.smartHome.rooms.push({id: 'sample-bedroom', name: 'Bedroom', groupedLightId: 'sample-bed-group', lightIds: ['sample-bed-light'], reachable: true, on: false, brightnessPercent: 30});
  snapshot.smartHome.lights.push({id: 'sample-bed-light', name: 'Bedside lamp', reachable: true, on: false, brightnessPercent: 30, color: {x: .3, y: .3}});
  snapshot.smartHome.scenes.push({id: 'sample-bedtime', name: 'Bedtime', roomId: 'sample-bedroom'});
}
if (params.get('controls-grid') === '1') {
  snapshot.smartHome.lights[0].minimumColorTemperatureMirek = 153;
  snapshot.smartHome.lights[0].maximumColorTemperatureMirek = 500;
  for (let index = 1; index <= 10; index++) {
    const id = `sample-grid-${index}`;
    snapshot.smartHome.lights.push({ id, name: ['Desk lamp', 'Ceiling left', 'Ceiling right', 'Kitchen pendant', 'Counter strip', 'Dining table', 'Hallway', 'Porch', 'Garden', 'Corner lamp'][index - 1], reachable: index !== 10, on: index % 3 !== 0, brightnessPercent: 55, ...(index < 8 ? { color: { x: .3, y: .3 } } : {}), minimumColorTemperatureMirek: 153, maximumColorTemperatureMirek: 500 });
    snapshot.smartHome.rooms[0].lightIds.push(id);
  }
}
const device = { id: 'sample-speaker', name: 'Living room', available: true, active: true, restricted: false, supportsVolume: true };
snapshot.media = { currentItem: { id: 'sample-jazz', title: 'Evening jazz', subtitle: 'Harbor Lights', artworkUrl: null, durationSeconds: 248 }, playbackState: 'paused', progressSeconds: 84, volumePercent: 64, queuePreview: [], selectedDevice: device, savedContent: [], devices: [device], shuffle: false, repeat: 'off', restrictions: [], confirmedAt: stamp, stale: false };
const spotify = { connection: { state: 'connected', clientIdConfigured: true, account: { id: 'sample', displayName: 'Sample music' }, authorizationExpiresAt: null, message: null, updatedAt: stamp }, media: snapshot.media, devices: [device], playlists: [], search: null, commands: [] };
const layoutKey = 'purpose-fixture-layout-v1';
let layout = homeWidgetsSchema.parse(JSON.parse(localStorage.getItem(layoutKey) ?? JSON.stringify(defaultHomeWidgets)));
const snapshotListeners = new Set<(next: typeof snapshot) => void>();
const boardListeners = new Set<(next: typeof snapshot.board) => void>();
const navigationListeners = new Set<(next: string) => void>();
const boardKey = 'walltouch-purpose-fixture-board-v1';
const persisted = localStorage.getItem(boardKey);
const scenes: Record<string, ReturnType<typeof boardSceneDocumentV1Schema.parse>> = {};
if (persisted) {
  const stored = JSON.parse(persisted);
  snapshot.board = boardSnapshotSchema.parse(stored.snapshot);
  for (const [id, scene] of Object.entries(stored.scenes)) scenes[id] = boardSceneDocumentV1Schema.parse(scene);
}
const persistBoard = () => { localStorage.setItem(boardKey, JSON.stringify({ snapshot: snapshot.board, scenes })); boardListeners.forEach(listener => listener(clone(snapshot.board))); };
const publish = () => snapshotListeners.forEach(listener => listener(clone(snapshot)));
const probe = {
  sampleOnly: true, fixedNow: stamp, navigation: [] as string[], settings: [] as unknown[], fixtureMutations: [] as unknown[], externalWrites: [] as unknown[], unexpectedCalls: [] as string[],
  calendarReads: [] as unknown[], hueCommands: [] as unknown[], spotifyCommands: [] as unknown[], boardMutations: [] as unknown[], boardSaves: [] as unknown[], boardLoads: [] as string[], boardFlushes: 0,
  holdHue: false, holdSpotify: false, rejectNextInformation: false, rejectNextBoardSave: false,
  finishHue: null as null | ((success: boolean) => void), finishSpotify: null as null | ((success: boolean) => void),
  board: () => clone({ snapshot: snapshot.board, scenes }), information: () => clone({ tasks, events }), state: () => clone(snapshot), layout: () => clone(layout)
};
(window as unknown as { purposeThemeProbe: typeof probe }).purposeThemeProbe = probe;
const hold = (provider: 'Hue' | 'Spotify') => new Promise<void>((resolve, reject) => {
  if (!probe[`hold${provider}`]) { resolve(); return; }
  probe[`finish${provider}`] = success => { probe[`finish${provider}`] = null; if (success) resolve(); else reject(new Error(`Isolated sample ${provider} rejection`)); };
});
const api: Record<string, unknown> = {
  getSnapshot: async () => clone(snapshot), getHomeWidgets: async () => clone(layout),
  getProvisioning: async () => ({ ...createProvisioningState('0.4.126', stamp), ready: true, resumeStepId: null }),
  getHomeLayout: async () => ({ status: 'ok', state: { layout: canonicalHomeLayout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: 'none' } }),
  getDisplayMetrics: async () => ({ displayId: 1, scaleFactor: devicePixelRatio, workArea: { x: 0, y: 0, width: innerWidth, height: innerHeight }, layoutVersion: 1 }),
  getNews: async () => ({ updatedAt: stamp, items: [], stale: false }), refreshNews: async () => ({ updatedAt: stamp, items: [], stale: false }),
  listPhotos: async () => clone(samplePhotos), listRecipes: async () => clone([sampleRecipe]),
  getRecipeImage: async (recipeId: string) => { if (recipeId !== sampleRecipe.id) return { status: 'no-image' }; return { status: 'ready', assetUrl: recipeUrl }; },
  getGoogleConnection: async () => clone(google), getHueConnection: async () => clone(hue), refreshHue: async () => clone(hue),
  getSpotifyConnection: async () => clone(spotify), refreshSpotify: async () => clone(spotify), setSpotifySurface: async () => {},
  getRobinhoodConnection: async () => ({ state: 'disconnected', accountLabel: null, updatedAt: null }), getRecipeImageSettings: async () => ({ configured: false, source: 'none' }),
  getTasksDetail: async (request: { mode: string }) => clone({ ...tasks, total: tasks[request.mode === 'lists' ? 'checklists' : request.mode].length }),
  getCalendarDetail: async (request: { month?: string; offset: number; limit: number }) => {
    probe.calendarReads.push(clone(request));
    const matches = events.filter(event => !request.month || event.startAt.startsWith(request.month));
    return clone({ generatedAt: stamp, events: matches.slice(request.offset, request.offset + request.limit), calendars, total: matches.length });
  },
  saveHomeWidgets: async (next: typeof layout) => { if (next.revision !== layout.revision) throw Error('Fixture layout revision conflict'); layout = homeWidgetsSchema.parse({ ...clone(next), revision: next.revision + 1 }); localStorage.setItem(layoutKey, JSON.stringify(layout)); return clone(layout); },
  updateSettings: async (patch: Partial<typeof snapshot.settings>) => { probe.settings.push(clone(patch)); snapshot.settings = { ...snapshot.settings, ...patch }; return clone(snapshot.settings); },
  onSnapshot: (listener: typeof snapshotListeners extends Set<infer T> ? T : never) => { snapshotListeners.add(listener); return () => snapshotListeners.delete(listener); },
  onBoardSnapshot: (listener: typeof boardListeners extends Set<infer T> ? T : never) => { boardListeners.add(listener); return () => boardListeners.delete(listener); },
  onNavigate: (listener: (next: string) => void) => { navigationListeners.add(listener); return () => navigationListeners.delete(listener); },
  navigate: async (route: typeof snapshot.activeRoute) => { probe.navigation.push(route); snapshot.activeRoute = route; navigationListeners.forEach(listener => listener(route)); },
  activity: async () => {}, requestAudioFeedback: async () => {}, acknowledgeClose: async () => {}, cancelClose: async () => {},
  applyInformationMutation: async (raw: unknown) => {
    const request = informationMutationRequestSchema.parse(raw); probe.fixtureMutations.push(clone(request));
    if (probe.rejectNextInformation) { probe.rejectNextInformation = false; return { status: 'rejected', reason: 'provider-unavailable' }; }
    if (request.kind === 'task.complete') { const task = tasks.tasks.find(item => item.id === request.taskId); if (!task) return { status: 'rejected', reason: 'not-found' }; task.completed = request.completed; }
    else if (request.kind === 'task.create') tasks.tasks.unshift({ ...taskBase, id: 'sample-created-' + tasks.tasks.length, ...request });
    else if (request.kind === 'calendar-event.create') events.push({ ...eventBase, ...request, id: 'sample-created-event-' + events.length });
    else throw new Error('Unsupported sample information mutation: ' + request.kind);
    projectInformation(); publish(); return { status: 'committed' };
  },
  sendHueCommand: async (raw: unknown) => {
    const command = hueCommandSchema.parse(raw); probe.hueCommands.push(clone(command)); await hold('Hue');
    if (command.kind === 'all-off') { snapshot.smartHome.lights.forEach(light => { light.on = false; }); snapshot.smartHome.rooms.forEach(room => { room.on = false; room.brightnessPercent = 0; }); }
    if (command.kind === 'set-group') { const room = snapshot.smartHome.rooms.find(item => item.id === command.groupId); if (room) { Object.assign(room, command.brightnessPercent === undefined ? {} : { brightnessPercent: command.brightnessPercent }); if (command.on !== undefined) room.on = command.on; snapshot.smartHome.lights.filter(light => room.lightIds.includes(light.id)).forEach(light => { if (command.brightnessPercent !== undefined) light.brightnessPercent = command.brightnessPercent; if (command.on !== undefined) light.on = command.on; }); } }
    if (command.kind === 'set-light') { const light = snapshot.smartHome.lights.find(item => item.id === command.lightId); if (light) Object.assign(light, command); }
    if (command.kind === 'activate-scene') { snapshot.smartHome.lights.forEach(light => { light.on = true; light.brightnessPercent = command.sceneId === 'sample-focus' ? 90 : 42; }); snapshot.smartHome.rooms[0].brightnessPercent = command.sceneId === 'sample-focus' ? 90 : 42; }
    publish(); return clone(hue);
  },
  sendSpotifyCommand: async (raw: unknown) => {
    const command = spotifyCommandSchema.parse(raw); probe.spotifyCommands.push(clone(command)); await hold('Spotify');
    if (command.kind === 'play' || command.kind === 'pause') snapshot.media.playbackState = command.kind === 'play' ? 'playing' : 'paused';
    if (command.kind === 'volume') snapshot.media.volumePercent = command.volumePercent;
    if (command.kind === 'next' || command.kind === 'previous') snapshot.media.progressSeconds = 0;
    publish(); return clone(spotify);
  },
  getBoard: async () => clone(snapshot.board),
  getBoardScene: async (sceneId: string) => { probe.boardLoads.push(sceneId); const registered = snapshot.board.document.items.some(item => item.kind === 'drawing-region' && item.sceneId === sceneId); return registered ? { status: 'loaded', scene: clone(scenes[sceneId] ?? createEmptyBoardSceneDocument(sceneId, new Date(stamp))) } : { status: 'rejected', reason: 'not-found', sceneId }; },
  mutateBoard: async (raw: unknown) => {
    const request = boardServiceMutationRequestSchema.parse(raw); probe.boardMutations.push(clone(request));
    if (request.kind === 'page.create') snapshot.board.document.pages.push(request.page);
    else if (request.kind === 'item.create') snapshot.board.document.items.push(request.item);
    else if (request.kind === 'item.update') snapshot.board.document.items = snapshot.board.document.items.map(item => item.id === request.item.id ? request.item : item);
    else throw new Error('Unsupported sample Board mutation: ' + request.kind);
    snapshot.board = boardSnapshotSchema.parse(snapshot.board); persistBoard(); return { status: 'committed', snapshot: clone(snapshot.board) };
  },
  saveBoardScene: async (raw: unknown) => {
    const scene = boardSceneDocumentV1Schema.parse(raw); probe.boardSaves.push(clone(scene));
    if (probe.rejectNextBoardSave) { probe.rejectNextBoardSave = false; return { status: 'rejected', reason: 'write-failed', snapshot: clone(snapshot.board) }; }
    if (!snapshot.board.document.items.some(item => item.kind === 'drawing-region' && item.sceneId === scene.sceneId)) return { status: 'rejected', reason: 'not-found', snapshot: clone(snapshot.board) };
    scenes[scene.sceneId] = clone(scene); persistBoard(); return { status: 'saved', snapshot: clone(snapshot.board) };
  },
  flushBoard: async () => { probe.boardFlushes++; persistBoard(); return { status: 'flushed', snapshot: clone(snapshot.board) }; },
  retryBoard: async () => ({ status: 'flushed', snapshot: clone(snapshot.board) })
};
for (const name of ['onDisplayMetrics', 'onProviderTransitionPrepare', 'onInteractionCancellation', 'onCloseRequested', 'onCloseCancelled']) api[name] = () => () => {};
api.onWakeGeneration = (listener: (value: unknown) => void) => { listener({ generation: 1, mode: 'clear' }); return () => {}; };
// No proxy to a desktop API and no fallback to real integrations exists here.
window.wallTouch = api as unknown as typeof window.wallTouch;
installWindowWakeGuard(window.wallTouch!);
const manifest = themeManifestSchema.parse(manifestJson);
const sampleLabel = <aside role="note" data-purpose-sample-label style={{ position: 'fixed', zIndex: 10000, top: 4, left: '50%', transform: 'translateX(-50%)', padding: '3px 10px', borderRadius: 8, background: '#102027dd', color: '#fff', font: '12px/1.4 system-ui', pointerEvents: 'none' }}>Sample data · Isolated browser fixture</aside>;
createRoot(document.getElementById('root')!).render(<>{sampleLabel}<App themeAssetLoader={createRuntimeThemeAssetLoader({ manifest })} runtimeThemeComposition={parseRuntimeThemeComposition(compositionJson, manifest.assets)} /></>);
