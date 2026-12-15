import { screenBrightnessSchema, screenBrightnessRequestSchema } from "../shared/screenControls";
import { contextBridge, ipcRenderer } from "electron";
import { z } from "zod";
import { shellCloseCancellationSchema, shellCloseRequestSchema, shellCloseResultSchema } from "../shared/shellCloseContracts";
import { homeWidgetsSchema } from "../shared/homeWidgets";
import { createVoiceApi } from "./voice";
import { createAskAiApi } from "./askAi";
import { createJarvisChatApi } from "./jarvisChat";
import { customWebsiteApplicationRequestSchema } from "../shared/applications";
import { buildIdentity } from "../shared/buildProfile";
import {
  chatGptDesktopLaunchResultSchema,
  applicationCatalogLaunchRequestSchema,
  applicationCatalogLaunchResultSchema,
  applicationCatalogSnapshotSchema,
  calendarDetailRequestSchema,
  calendarDetailSnapshotSchema,
  configureGoogleOAuthClientIdRequestSchema,
  cookingWakeLockResultSchema,
  homeLayoutCommitRequestSchema,
  homeLayoutCommitResultSchema,
  homeLayoutGetRequestSchema,
  homeLayoutGetResultSchema,
  homeLayoutPreviewRequestSchema,
  homeLayoutPreviewResultSchema,
  homeLayoutResetRequestSchema,
  homeLayoutResetResultSchema,
  homeLayoutUndoRequestSchema,
  homeLayoutUndoResultSchema,
  googleCalendarSelectionRequestSchema,
  googleConnectionSnapshotSchema,
  googleDesktopCredentialsImportResultSchema,
  googleRefreshRequestSchema,
  googleSetupPageRequestSchema,
  googleTaskListSelectionRequestSchema,
  informationMutationRequestSchema,
  informationMutationResultSchema,
  informationNoPayloadRequestSchema,
  informationProviderItemOpenRequestSchema,
  informationProviderItemOpenResultSchema,
  provisioningNoPayloadRequestSchema,
  provisioningProviderConfirmationRequestSchema,
  provisioningProviderRequestSchema,
  provisioningReportExportResultSchema,
  provisioningRetryStepRequestSchema,
  provisioningRunStepRequestSchema,
  provisioningSettingsRequestSchema,
  provisioningWeatherSearchRequestSchema,
  recipeExportResultSchema,
  recipeIdSchema,
  recipeImageResultSchema,
  recipeImageSettingsSchema,
  configureRecipeImageKeyRequestSchema,
  recipeRestoreResultSchema,
  tasksDetailRequestSchema,
  tasksDetailSnapshotSchema,
  type ModuleId,
  type NewsSnapshot,
  type PhotoItem,
  type Recipe,
  type RecipeInput,
  type ShellApi,
  type WallTouchSettings,
  type WallTouchSnapshot,
  wallTouchSnapshotSchema
} from "../shared/contracts";
import { moduleIdSchema } from "../shared/navigation";
import { provisioningSnapshotSchema } from "../shared/provisioning";
import { weatherLocationChoiceSchema } from "../shared/weather";
import {
  displayMetricsSnapshotSchema,
  interactionCancellationSchema,
  type DisplayMetricsSnapshot,
  type InteractionCancellation
} from "../shared/displayContracts";
import { wakeGenerationSchema, type WakeGeneration } from "../shared/wakeGuardContracts";
import { providerTransitionPrepareSchema, type ProviderTransitionPrepare } from "../shared/transitionContracts";
import { homeLayoutSchema } from "../shared/homeLayout";
import {
  boardExportImageRequestSchema,
  boardExportBundleRequestSchema,
  boardExportResultSchema,
  boardFlushResultSchema,
  boardMutationResultSchema,
  boardNoPayloadRequestSchema,
  boardSceneDocumentV1Schema,
  boardSceneLoadRequestSchema,
  boardSceneLoadResultSchema,
  boardSceneSaveRequestSchema,
  boardSceneSaveResultSchema,
  boardServiceMutationRequestSchema,
  boardSnapshotSchema,
  type BoardSnapshot
} from "../shared/board";
import {
  hueCommandRequestSchema,
  hueCommandResultSchema,
  hueDisconnectRequestSchema,
  hueDisconnectResultSchema,
  hueDiscoverRequestSchema,
  hueDiscoverResultSchema,
  huePairRequestSchema,
  huePairResultSchema,
  hueRefreshRequestSchema,
  hueRefreshResultSchema,
  hueRuntimeSnapshotSchema
} from "../shared/hue";
import {
  spotifyCancelConnectResultSchema,
  spotifyCommandRequestSchema,
  spotifyCommandResultSchema,
  spotifyContentOpenRequestSchema,
  spotifyContentOpenResultSchema,
  spotifyConfigureClientRequestSchema,
  spotifyConfigureClientResultSchema,
  spotifyConnectResultSchema,
  spotifyConnectionResultSchema,
  spotifyDisconnectResultSchema,
  spotifyNoPayloadRequestSchema,
  spotifyPlaylistsResultSchema,
  spotifyPlaylistsRequestSchema,
  spotifyRefreshResultSchema,
  spotifySearchRequestSchema,
  spotifyCollectionRequestSchema,
  spotifySearchResultSchema,
  spotifySurfaceRequestSchema,
  spotifySurfaceResultSchema,
  spotifySetupOpenResultSchema
} from "../shared/spotify";
import {
  robinhoodConnectionSnapshotSchema,
  robinhoodNoPayloadRequestSchema
} from "../shared/robinhood";
import { embeddedLocalAppStatusSchema, embeddedLocalViewportSchema, type EmbeddedLocalAppStatus } from "../shared/embeddedLocalApps";

import { tvStatusSchema, tvKeySchema } from "../shared/tvRemote";
import { tvShareRequestSchema, tvShareSourceSchema, tvShareStatusSchema } from "../shared/tvSharing";

const api: ShellApi = {
  tvRemote: {
    sharing: {
      listSources: async () => tvShareSourceSchema.array().parse(await ipcRenderer.invoke("tv:share:sources", {})),
      getStatus: async () => tvShareStatusSchema.parse(await ipcRenderer.invoke("tv:share:status", {})),
      start: async request => tvShareStatusSchema.parse(await ipcRenderer.invoke("tv:share:start", tvShareRequestSchema.parse(request))),
      stop: async () => tvShareStatusSchema.parse(await ipcRenderer.invoke("tv:share:stop", {}))
    },
    getTvStatus: async () => tvStatusSchema.parse(await ipcRenderer.invoke("tv:status", {})),
    connectTvRemote: async () => tvStatusSchema.parse(await ipcRenderer.invoke("tv:connect", {})),
    sendTvKey: async (key) => { await ipcRenderer.invoke("tv:key", { key: tvKeySchema.parse(key) }); },
    mirrorDisplay: async () => { await ipcRenderer.invoke("tv:mirror", {}); }
  },
  getScreenBrightness: async () => screenBrightnessSchema.parse(await ipcRenderer.invoke("screen:brightness:get", {})),
  setScreenBrightness: async percent => screenBrightnessSchema.parse(await ipcRenderer.invoke("screen:brightness:set", screenBrightnessRequestSchema.parse({ percent }))),
  ...createVoiceApi((channel, payload) => ipcRenderer.invoke(channel, payload), listener => {
    const handler = (_event: unknown, payload: unknown) => listener(payload);
    ipcRenderer.on("voice:state", handler);
    return () => ipcRenderer.removeListener("voice:state", handler);
  }),
  ...createAskAiApi((channel, payload) => ipcRenderer.invoke(channel, payload)),
  ...createJarvisChatApi((channel, payload) => ipcRenderer.invoke(channel, payload), listener => {
    const handler = (_event: unknown, payload: unknown) => listener(payload);
    ipcRenderer.on("jarvis-chat:state", handler);
    return () => ipcRenderer.removeListener("jarvis-chat:state", handler);
  }),
  getSnapshot: async () => wallTouchSnapshotSchema.parse(await ipcRenderer.invoke("app:get-snapshot", {})),
  getDisplayMetrics: async () => displayMetricsSnapshotSchema.parse(await ipcRenderer.invoke("display:get-metrics", {})),
  navigate: (moduleId) => ipcRenderer.invoke("app:navigate", { moduleId: moduleIdSchema.parse(moduleId) }) as Promise<void>,
  setEmbeddedLocalViewport: async (viewport) => {
    await ipcRenderer.invoke("embedded-local-app:viewport", embeddedLocalViewportSchema.parse(viewport));
  },
  onEmbeddedLocalAppStatus: (callback) => subscribeValidated<EmbeddedLocalAppStatus>("embedded-local-app:status", embeddedLocalAppStatusSchema.parse, callback),
  updateSettings: (patch) => ipcRenderer.invoke("settings:update", { patch }) as Promise<WallTouchSettings>,
  choosePhotoFolder: () => ipcRenderer.invoke("photos:choose-folder", {}) as Promise<string | null>,
  listPhotos: () => ipcRenderer.invoke("photos:list", {}) as Promise<PhotoItem[]>,
  getNews: () => ipcRenderer.invoke("news:get", {}) as Promise<NewsSnapshot>,
  refreshNews: () => ipcRenderer.invoke("news:refresh", {}) as Promise<NewsSnapshot>,
  refreshWeather: async () => wallTouchSnapshotSchema.parse(await ipcRenderer.invoke("weather:refresh", {})),
  openNewsItem: (newsItemId) => ipcRenderer.invoke("news:open-item", { newsItemId }) as Promise<void>,
  listRecipes: () => ipcRenderer.invoke("recipes:list", {}) as Promise<Recipe[]>,
  getRecipeImage: async (recipeId, action, previewUrl) => recipeImageResultSchema.parse(await ipcRenderer.invoke("recipes:image:get", { recipeId: recipeIdSchema.parse(recipeId), ...(action ? { action: z.enum(["current", "preview", "accept", "discard"]).parse(action) } : {}), ...(previewUrl ? { previewUrl: z.string().regex(/^walltouch-media:\/\/recipe\/[a-f0-9]{64}$/).parse(previewUrl) } : {}) })),
  getHomeWidgets: async () => homeWidgetsSchema.parse(await ipcRenderer.invoke("home-widgets:get", {})),
  saveHomeWidgets: async (layout) => homeWidgetsSchema.parse(await ipcRenderer.invoke("home-widgets:save", homeWidgetsSchema.parse(layout))),
  getRecipeImageSettings: async () => recipeImageSettingsSchema.parse(await ipcRenderer.invoke("recipes:image:settings:get", {})),
  configureRecipeImageKey: async (key) => recipeImageSettingsSchema.parse(await ipcRenderer.invoke("recipes:image:key:configure", configureRecipeImageKeyRequestSchema.parse({ key }))),
  openRecipeImageSetup: async () => { await ipcRenderer.invoke("recipes:image:setup:open", {}); },
  openRecipeSource: (recipeId) => ipcRenderer.invoke("recipes:open-source", { recipeId }) as Promise<void>,
  saveRecipe: (recipe: RecipeInput) => ipcRenderer.invoke("recipes:save", { recipe }) as Promise<Recipe[]>,
  saveRecipeFeedback: (recipeId, feedback) => ipcRenderer.invoke("recipes:feedback:save", { recipeId, feedback }) as Promise<Recipe[]>,
  deleteRecipe: (recipeId) => ipcRenderer.invoke("recipes:delete", { recipeId }) as Promise<Recipe[]>,
  exportRecipes: async () => recipeExportResultSchema.parse(await ipcRenderer.invoke("recipes:export", {})),
  restoreRecipes: async () => recipeRestoreResultSchema.parse(await ipcRenderer.invoke("recipes:restore", {})),
  setCookingWakeLock: async (active) => cookingWakeLockResultSchema.parse(
    await ipcRenderer.invoke("cooking:set-wake-lock", { active })
  ),
  getHomeLayout: async () => {
    const request = homeLayoutGetRequestSchema.parse({});
    return homeLayoutGetResultSchema.parse(await ipcRenderer.invoke("home-layout:get", request));
  },
  previewHomeLayout: async (layout) => {
    const request = homeLayoutPreviewRequestSchema.parse({ layout: homeLayoutSchema.parse(layout) });
    return homeLayoutPreviewResultSchema.parse(await ipcRenderer.invoke("home-layout:preview", request));
  },
  commitHomeLayout: async (layout, expectedLayoutVersion) => {
    const request = homeLayoutCommitRequestSchema.parse({ layout: homeLayoutSchema.parse(layout), expectedLayoutVersion });
    return homeLayoutCommitResultSchema.parse(await ipcRenderer.invoke("home-layout:commit", request));
  },
  undoHomeLayout: async (expectedLayoutVersion) => {
    const request = homeLayoutUndoRequestSchema.parse({ expectedLayoutVersion });
    return homeLayoutUndoResultSchema.parse(await ipcRenderer.invoke("home-layout:undo", request));
  },
  resetHomeLayout: async () => {
    const request = homeLayoutResetRequestSchema.parse({});
    return homeLayoutResetResultSchema.parse(await ipcRenderer.invoke("home-layout:reset", request));
  },
  activity: () => ipcRenderer.send("app:activity", {}),
  onCloseRequested: (callback) => {
    const unsubscribe = subscribeValidated("shell:close-requested", shellCloseRequestSchema.parse, callback);
    ipcRenderer.send("shell:close-ready", { ready: true });
    return () => {
      ipcRenderer.send("shell:close-ready", { ready: false });
      unsubscribe();
    };
  },
  onCloseCancelled: (callback) => subscribeValidated("shell:close-cancelled", shellCloseCancellationSchema.parse, callback),
  respondToCloseRequest: (result) => ipcRenderer.send("shell:close-result", shellCloseResultSchema.parse(result)),
  onNavigate: (callback) => subscribeValidated<ModuleId>("shell:navigate", moduleIdSchema.parse, callback),
  onSnapshot: (callback) => subscribeValidated<WallTouchSnapshot>("app:snapshot", wallTouchSnapshotSchema.parse, callback),
  onDisplayMetrics: (callback) => subscribeValidated<DisplayMetricsSnapshot>("display:metrics", displayMetricsSnapshotSchema.parse, callback),
  onInteractionCancellation: (callback) => subscribeValidated<InteractionCancellation>("interaction:cancel", interactionCancellationSchema.parse, callback),
  onWakeGeneration: (callback) => subscribeValidated<WakeGeneration>("interaction:wake-generation", wakeGenerationSchema.parse, callback),
  requestAudioFeedback: (event) => ipcRenderer.invoke("audio:semantic", { event }) as Promise<void>,
  onProviderTransitionPrepare: (callback) => subscribeValidated<ProviderTransitionPrepare>("transition:prepare", providerTransitionPrepareSchema.parse, callback),
  acknowledgeProviderTransition: (generation) => ipcRenderer.invoke("transition:acknowledge", { generation }) as Promise<void>,
  retryService: (service) => ipcRenderer.invoke("service:retry", { service }) as Promise<void>,
  getProvisioning: async () => provisioningSnapshotSchema.parse(await invokeProvisioningWithoutPayload("provisioning:get")),
  runProvisioningStep: async (id, input) => {
    const request = provisioningRunStepRequestSchema.parse({ id, ...(input === undefined ? {} : { input }) });
    return provisioningSnapshotSchema.parse(await ipcRenderer.invoke("provisioning:run-step", request));
  },
  repairProvisioning: async () => provisioningSnapshotSchema.parse(await invokeProvisioningWithoutPayload("provisioning:repair")),
  launchProvisioningProvider: async (id) => {
    const request = provisioningProviderRequestSchema.parse({ id });
    return provisioningSnapshotSchema.parse(await ipcRenderer.invoke("provisioning:launch-provider", request));
  },
  confirmProvisioningProvider: async (id, confirmed) => {
    const request = provisioningProviderConfirmationRequestSchema.parse({ id, confirmed });
    return provisioningSnapshotSchema.parse(await ipcRenderer.invoke("provisioning:confirm-provider", request));
  },
  retryProvisioningStep: async (id) => {
    const request = provisioningRetryStepRequestSchema.parse({ id });
    return provisioningSnapshotSchema.parse(await ipcRenderer.invoke("provisioning:retry-step", request));
  },
  searchWeatherLocations: async (query) => {
    const request = provisioningWeatherSearchRequestSchema.parse({ query });
    return z.array(weatherLocationChoiceSchema).parse(await ipcRenderer.invoke("provisioning:search-weather", request));
  },
  openProvisioningSettings: async (page) => {
    const request = provisioningSettingsRequestSchema.parse({ page });
    await ipcRenderer.invoke("provisioning:open-settings", request);
  },
  exportProvisioningReport: async () => provisioningReportExportResultSchema.parse(await invokeProvisioningWithoutPayload("provisioning:export-report")),
  launchChatGptDesktop: async () => chatGptDesktopLaunchResultSchema.parse(await ipcRenderer.invoke("applications:launch-chatgpt")),
  launchApplication: async (applicationId) => applicationCatalogLaunchResultSchema.parse(
    await ipcRenderer.invoke("applications:catalog:launch", applicationCatalogLaunchRequestSchema.parse({ applicationId }))
  ),
  addWebsiteApplication: async input => applicationCatalogSnapshotSchema.parse(await ipcRenderer.invoke("applications:custom:add-website", customWebsiteApplicationRequestSchema.parse(input))),
  pickDesktopApplication: async () => applicationCatalogSnapshotSchema.nullable().parse(await ipcRenderer.invoke("applications:custom:pick-desktop")),
  removeCustomApplication: async applicationId => applicationCatalogSnapshotSchema.parse(await ipcRenderer.invoke("applications:custom:remove", applicationCatalogLaunchRequestSchema.parse({ applicationId }))),
  getCalendarDetail: async (request) => calendarDetailSnapshotSchema.parse(
    await ipcRenderer.invoke("information:calendar:get", calendarDetailRequestSchema.parse(request))
  ),
  getTasksDetail: async (request) => tasksDetailSnapshotSchema.parse(
    await ipcRenderer.invoke("information:tasks:get", tasksDetailRequestSchema.parse(request))
  ),
  applyInformationMutation: async (request) => informationMutationResultSchema.parse(
    await ipcRenderer.invoke("information:mutate", informationMutationRequestSchema.parse(request))
  ),
  getGoogleConnection: async () => googleConnectionSnapshotSchema.parse(
    await ipcRenderer.invoke("google:get", informationNoPayloadRequestSchema.parse({}))
  ),
  configureGoogleClientId: async (clientId) => googleConnectionSnapshotSchema.parse(
    await ipcRenderer.invoke("google:client-id:configure", configureGoogleOAuthClientIdRequestSchema.parse({ clientId }))
  ),
  importGoogleCredentials: async () => googleDesktopCredentialsImportResultSchema.parse(
    await ipcRenderer.invoke("google:credentials:import", informationNoPayloadRequestSchema.parse({}))
  ),
  openGoogleSetupPage: async (page) => {
    await ipcRenderer.invoke("google:setup:open", googleSetupPageRequestSchema.parse({ page }));
  },
  connectGoogle: async () => googleConnectionSnapshotSchema.parse(
    await ipcRenderer.invoke("google:connect", informationNoPayloadRequestSchema.parse({}))
  ),
  cancelGoogleConnect: async () => googleConnectionSnapshotSchema.parse(
    await ipcRenderer.invoke("google:connect:cancel", informationNoPayloadRequestSchema.parse({}))
  ),
  refreshGoogle: async (connection) => googleConnectionSnapshotSchema.parse(
    await ipcRenderer.invoke("google:refresh", googleRefreshRequestSchema.parse({ connection }))
  ),
  disconnectGoogle: async () => googleConnectionSnapshotSchema.parse(
    await ipcRenderer.invoke("google:disconnect", informationNoPayloadRequestSchema.parse({}))
  ),
  setGoogleCalendarSelection: async (calendarIds) => googleConnectionSnapshotSchema.parse(
    await ipcRenderer.invoke("google:calendar-selection:set", googleCalendarSelectionRequestSchema.parse({ calendarIds }))
  ),
  setGoogleTaskListSelection: async (taskListIds) => googleConnectionSnapshotSchema.parse(
    await ipcRenderer.invoke("google:task-list-selection:set", googleTaskListSelectionRequestSchema.parse({ taskListIds }))
  ),
  openInformationProviderItem: async (itemId) => informationProviderItemOpenResultSchema.parse(
    await ipcRenderer.invoke("information:provider-item:open", informationProviderItemOpenRequestSchema.parse({ itemId }))
  ),
  getHueConnection: async () => hueRuntimeSnapshotSchema.parse(
    await ipcRenderer.invoke("hue:get", hueRefreshRequestSchema.parse({}))
  ),
  discoverHueBridges: async (request = {}) => hueDiscoverResultSchema.parse(
    await ipcRenderer.invoke("hue:discover", hueDiscoverRequestSchema.parse(request))
  ),
  pairHueBridge: async (request) => huePairResultSchema.parse(
    await ipcRenderer.invoke("hue:pair", huePairRequestSchema.parse(request))
  ),
  disconnectHue: async () => hueDisconnectResultSchema.parse(
    await ipcRenderer.invoke("hue:disconnect", hueDisconnectRequestSchema.parse({}))
  ),
  refreshHue: async () => hueRefreshResultSchema.parse(
    await ipcRenderer.invoke("hue:refresh", hueRefreshRequestSchema.parse({}))
  ),
  sendHueCommand: async (command) => hueCommandResultSchema.parse(
    await ipcRenderer.invoke("hue:command", hueCommandRequestSchema.parse({ command }))
  ),
  getSpotifyConnection: async () => spotifyConnectionResultSchema.parse(
    await ipcRenderer.invoke("spotify:get", spotifyNoPayloadRequestSchema.parse({}))
  ),
  openSpotifyDeveloperDashboard: async () => spotifySetupOpenResultSchema.parse(
    await ipcRenderer.invoke("spotify:setup:open", spotifyNoPayloadRequestSchema.parse({}))
  ),
  openSpotifyContent: async (uri) => spotifyContentOpenResultSchema.parse(
    await ipcRenderer.invoke("spotify:content:open", spotifyContentOpenRequestSchema.parse({ uri }))
  ),
  configureSpotifyClient: async (clientId) => spotifyConfigureClientResultSchema.parse(
    await ipcRenderer.invoke("spotify:client-id:configure", spotifyConfigureClientRequestSchema.parse({ clientId }))
  ),
  connectSpotify: async () => spotifyConnectResultSchema.parse(
    await ipcRenderer.invoke("spotify:connect", spotifyNoPayloadRequestSchema.parse({}))
  ),
  cancelSpotifyConnect: async () => spotifyCancelConnectResultSchema.parse(
    await ipcRenderer.invoke("spotify:connect:cancel", spotifyNoPayloadRequestSchema.parse({}))
  ),
  disconnectSpotify: async () => spotifyDisconnectResultSchema.parse(
    await ipcRenderer.invoke("spotify:disconnect", spotifyNoPayloadRequestSchema.parse({}))
  ),
  refreshSpotify: async () => spotifyRefreshResultSchema.parse(
    await ipcRenderer.invoke("spotify:refresh", spotifyNoPayloadRequestSchema.parse({}))
  ),
  sendSpotifyCommand: async (command) => spotifyCommandResultSchema.parse(
    await ipcRenderer.invoke("spotify:command", spotifyCommandRequestSchema.parse({ command }))
  ),
  searchSpotify: async (request) => spotifySearchResultSchema.parse(
    await ipcRenderer.invoke("spotify:search", spotifySearchRequestSchema.parse(request))
  ),
  loadSpotifyPlaylists: async (offset = 0) => spotifyPlaylistsResultSchema.parse(
    await ipcRenderer.invoke("spotify:playlists", spotifyPlaylistsRequestSchema.parse({ offset }))
  ),
  browseSpotifyCollection: async request => spotifyConnectionResultSchema.parse(
    await ipcRenderer.invoke("spotify:collection", spotifyCollectionRequestSchema.parse(request))
  ),
  setSpotifySurface: async (surface) => spotifySurfaceResultSchema.parse(
    await ipcRenderer.invoke("spotify:surface:set", spotifySurfaceRequestSchema.parse({ surface }))
  ),
  getRobinhoodConnection: async () => robinhoodConnectionSnapshotSchema.parse(
    await ipcRenderer.invoke("robinhood:get", robinhoodNoPayloadRequestSchema.parse({}))
  ),
  connectRobinhood: async () => robinhoodConnectionSnapshotSchema.parse(
    await ipcRenderer.invoke("robinhood:connect", robinhoodNoPayloadRequestSchema.parse({}))
  ),
  refreshRobinhood: async () => robinhoodConnectionSnapshotSchema.parse(
    await ipcRenderer.invoke("robinhood:refresh", robinhoodNoPayloadRequestSchema.parse({}))
  ),
  disconnectRobinhood: async () => robinhoodConnectionSnapshotSchema.parse(
    await ipcRenderer.invoke("robinhood:disconnect", robinhoodNoPayloadRequestSchema.parse({}))
  ),
  getBoard: async () => boardSnapshotSchema.parse(
    await ipcRenderer.invoke("board:get", boardNoPayloadRequestSchema.parse({}))
  ),
  mutateBoard: async (request) => boardMutationResultSchema.parse(
    await ipcRenderer.invoke("board:mutate", boardServiceMutationRequestSchema.parse(request))
  ),
  getBoardScene: async (sceneId) => boardSceneLoadResultSchema.parse(
    await ipcRenderer.invoke("board:scene:get", boardSceneLoadRequestSchema.parse({ sceneId }))
  ),
  saveBoardScene: async (scene) => boardSceneSaveResultSchema.parse(
    await ipcRenderer.invoke("board:scene:save", boardSceneSaveRequestSchema.parse({ scene: boardSceneDocumentV1Schema.parse(scene) }))
  ),
  flushBoard: async () => boardFlushResultSchema.parse(
    await ipcRenderer.invoke("board:flush", boardNoPayloadRequestSchema.parse({}))
  ),
  retryBoard: async () => boardFlushResultSchema.parse(
    await ipcRenderer.invoke("board:retry", boardNoPayloadRequestSchema.parse({}))
  ),
  exportBoardBundle: async (document) => boardExportResultSchema.parse(
    await ipcRenderer.invoke("board:export-bundle", boardExportBundleRequestSchema.parse(document ? { document } : {}))
  ),
  exportBoardImage: async (format, bytes) => boardExportResultSchema.parse(
    await ipcRenderer.invoke("board:export-image", boardExportImageRequestSchema.parse({ format, bytes }))
  ),
  onBoardSnapshot: (callback) => subscribeValidated<BoardSnapshot>("board:snapshot", boardSnapshotSchema.parse, callback)
};

contextBridge.exposeInMainWorld("wallTouch", api);
contextBridge.exposeInMainWorld("wallTouchBuild", buildIdentity);

function subscribeValidated<T>(channel: string, parse: (value: unknown) => T, callback: (value: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, value: unknown): void => callback(parse(value));
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

function invokeProvisioningWithoutPayload(channel: "provisioning:get" | "provisioning:repair" | "provisioning:export-report"): Promise<unknown> {
  provisioningNoPayloadRequestSchema.parse(undefined);
  return ipcRenderer.invoke(channel);
}
