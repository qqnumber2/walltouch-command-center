import { VoiceService } from "./voiceService";
import { openLocalApplicationWhenReady, startShellWithOptionalServices } from "./optionalServicesStartup";
import { JarvisChatBrowser } from "./jarvisChatBrowser";
import { loadJarvisChromium } from "./jarvisBrowserRuntime";
import { JarvisChatService } from "./jarvisChatService";
import { registerJarvisChatIpc } from "./jarvisChatIpc";
import { AlexaRoutines } from "./alexaRoutines";
import { routineRequest } from "../shared/alexaRoutines";
import { registerVoiceIpc } from "./voiceIpc";
import { ScreenBrightnessService } from "./screenBrightness";
import { screenBrightnessRequestSchema } from "../shared/screenControls";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { access, stat, statfs } from "node:fs/promises";
import { cpus, release as operatingSystemRelease } from "node:os";
import { join, resolve } from "node:path";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net,
  powerMonitor,
  powerSaveBlocker,
  protocol,
  safeStorage,
  screen,
  session,
  shell as electronShell,
  WebContentsView
} from "electron";
import writeFileAtomic from "write-file-atomic";
import { CloseSaveCoordinator } from "./closeSaveCoordinator";
import { shellCloseReadinessSchema, shellCloseResultSchema } from "../shared/shellCloseContracts";
import {
  applicationCatalogSnapshotSchema,
  defaultSettings,
  recipeInputSchema,
  settingsSchema,
  todaySnapshotSchema,
  wallTouchDockSnapshotSchema,
  wallTouchSnapshotSchema,
  type PhotoItem,
  type RecoverableService,
  type TodaySnapshot,
  type WallTouchDockSnapshot,
  type WallTouchSnapshot,
  type WallTouchSettings
} from "../shared/contracts";
import { boardDocumentV1Schema, boardSceneDocumentV1Schema, createDefaultBoardDocument, type BoardSceneDocumentV1 } from "../shared/board";
import { applicationCatalog } from "../shared/applications";
import {
  defaultLocalInformationState,
  emptyGoogleInformationCache,
  storedInformationEnvelopeV1Schema
} from "../shared/information";
import type { ModuleId } from "../shared/navigation";
import { embeddedLocalAppIdSchema } from "../shared/embeddedLocalApps";
import { buildIdentity, buildProfile } from "../shared/buildProfile";
import { dockWindowHeightCssPx } from "../shared/dockLayout";
import {
  displayMetricsSnapshotSchema,
  interactionCancellationSchema,
  type DisplayMetricsSnapshot,
  type InteractionCancellationReason
} from "../shared/displayContracts";
import { chatgptWebFallback, edgeLaunchRouteFor } from "../shared/providers";
import { AppLogger, type AppLogCode } from "./appLogger";
import { assertFreshUserActivation, launchChatGptApplication, registerApplicationsIpc, type ChatGptLaunchDependencies } from "./applications/ipc";
import { OfficialApplications } from "./applications/officialApplications";
import { CustomApplications, launchCustomApplication } from "./applications/customApplications";
import { registerCustomApplicationsIpc } from "./applications/customApplicationsIpc";
import { createWindowsApplicationAdapters } from "./applications/windowsAdapters";
import { WindowsPackageManager } from "./applications/windowsPackageManager";
import { afterStableRun, canMarkShellStable, crashStateSchema, defaultCrashState, type CrashState } from "./crashRecovery";
import { EdgeLauncher } from "./edge";
import { DockAccessController } from "./dockAccess";
import { shouldRequestIdleDisplayOff } from "./idleDisplayPolicy";
import { NewsService } from "./news";
import { openNewsItem as openVerifiedNewsItem } from "./newsLaunch";
import { openRecipeSource as openVerifiedRecipeSource } from "./recipeLaunch";
import { createShellLaunchPolicy } from "./launchPolicy";
import { RecipeService } from "./recipes";
import { RecipeImageService } from "./recipeImageService";
import { createRecipeImageDecoder } from "./recipeImageDecoder";
import { RecipeImageKeyStore, openRecipeImageSetup } from "./recipeImageKeyStore";
import { RecipeImageRuntime, handleRecipeImageProtocolRequest } from "./recipeImageRuntime";
import { RecipeTransferService } from "./recipeTransfer";
import { PokemonGuideServer } from "./pokemonServer";
import { ProvisioningController } from "./provisioning/controller";
import {
  createLiveSettingsAccessAdapter,
  createHueSafeStorageEncryptionPort,
  createSafeStorageAdapter,
  bootstrapPokemonGuide,
  ProvisioningRuntime,
  readExactResource,
  registerProvisioningIpc,
  verifyPokemonGuideHealth,
  verifyTrafficLabHealth
} from "./provisioning/runtime";
import { loadVerifiedResourceManifest, provisioningResourceManifest } from "./provisioning/resourceManifest";
import { WindowsProvisioner } from "./provisioning/windows";
import { advanceRecoveryAfterShellCrash, canNavigateDuringRecovery, createRecoveryIpcOperations, recoveryIsActive, type RecoveryIpcOperations } from "./recoveryRuntime";
import { createSettingsAccess, type SettingsAccess } from "./settingsAccess";
import { createSettingsMigrationDependencies, migrateSettingsAndLayout } from "./settingsMigration";
import { coordinateStartup, createStartupActivationGate } from "./startupCoordinator";
import { AtomicJsonStore } from "./storage";
import { assertTrustedSender, registerPrivilegedIpcHandlers } from "./security/ipcTrust";
import { installNavigationPolicy } from "./security/navigationPolicy";
import { createShellWindowIconOptions, createTrustedWindow } from "./security/windowPolicy";
import { DisplayMetricsTracker, type DisplayMetricsRole } from "./displayMetrics";
import { verifyDisplayWatchPackage } from "./displayWatchPackage";
import { DisplayWatchSupervisor } from "./displayWatchSupervisor";
import { DisplayWatchRecordRouter } from "./displayWatchRecordRouter";
import { externalDockShouldBeVisible, moduleUsesShellWindow } from "./externalDockPolicy";
import { createEmbeddedLocalDepartureCommit, EmbeddedLocalAppsHost } from "./embeddedLocalApps";
import { WakeGuardCoordinator } from "./wakeGuardCoordinator";
import { wakeGenerationSchema } from "../shared/wakeGuardContracts";
import { AudioRouter } from "./audioRouter";
import { ProviderTransitionCoordinator } from "./providerTransitionCoordinator";
import { providerTransitionAcknowledgementSchema } from "../shared/transitionContracts";
import { audioHostStatusSchema } from "../shared/audioContracts";
import { canonicalHomeLayout, homeLayoutSchema } from "../shared/homeLayout";
import { HomeLayoutStore, homeLayoutFileLock } from "./homeLayoutStore";
import { HomeWidgetsStore } from "./homeWidgetsStore";
import { AskAiStore, AskAiKeyStore } from "./askAiStore";
import { AskAiService } from "./askAiService";
import { AskAiClient } from "./askAiClient";
import { registerAskAiIpc } from "./askAiIpc";
import { createQualificationRuntimeFacade, type QualificationRuntimeFacade } from "./qualificationRuntimeFacade";
import { createQualificationRuntimeHost } from "./qualificationRuntimeHost";
import { TrafficLabRuntime } from "./trafficLabRuntime";
import { createWindowsTrafficLabAssetReader } from "./trafficLabAssetReader";
import { TrafficLabServer } from "./trafficLabServer";
import { WeatherService } from "./weather";
import { PhotoLibrary } from "./photoLibrary";
import { CookingWakeLock } from "./cookingWakeLock";
import { DashboardService } from "./dashboardService";
import { ProviderCoordinator } from "./providerCoordinator";
import { WeatherRefresh } from "./weatherRefresh";
import { waitForStartupSmokeReadiness } from "./startupSmoke";
import { InformationStore } from "./informationStore";
import { InformationService } from "./informationService";
import { registerInformationIpc } from "./informationIpc";
import { openGoogleSetupPage } from "./googleSetupDestinations";
import { isAllowedInformationProviderDestination, resolveInformationApplicationDestination } from "./informationLaunch";
import { GoogleTokenStore } from "./googleTokenStore";
import { GoogleDesktopClientStore } from "./googleDesktopClientStore";
import { createNodeGoogleOAuthLoopback, GoogleConnectionService } from "./googleConnectionService";
import { createGoogleConnectionIpcOperations, type GoogleConnectionIpcOperations } from "./googleConnectionRuntime";
import { GoogleDesktopCredentialsImportService } from "./googleDesktopCredentialsImport";
import { GoogleCalendarAdapter } from "./googleCalendarAdapter";
import { GoogleTasksAdapter } from "./googleTasksAdapter";
import { InformationRefreshScheduler } from "./informationRefreshScheduler";
import { createInformationRefreshLifecycle, type InformationRefreshLifecycle } from "./informationRuntimeWiring";
import { registerHueIpc } from "./hueIpc";
import { bindHueRuntime, createHueRuntimeService, hueConnectionStatus, type HueRuntimeBinding } from "./hueRuntimeWiring";
import type { HueService } from "./hueService";
import { SamsungRemote, registerTvRemoteIpc, openMirrorPicker } from "./tvRemote";
import { createElectronTvSharing, disconnectSamsungCast } from "./electronTvSharing";
import { registerTvSharingIpc } from "./tvSharingIpc";
import { registerSpotifyIpc } from "./spotifyIpc";
import { openSpotifyContent } from "./spotifyContentLaunch";
import { registerRobinhoodIpc } from "./robinhoodIpc";
import { RobinhoodTokenStore } from "./robinhoodTokenStore";
import { RobinhoodService } from "./robinhoodService";
import { createNodeRobinhoodOAuthLoopback, SdkRobinhoodSessionFactory } from "./robinhoodMcpSession";
import { SpotifyArtworkCache } from "./spotifyArtworkCache";
import { createNodeSpotifyOAuthLoopback, SpotifyAuthorization } from "./spotifyAuthorization";
import { SpotifyClient } from "./spotifyClient";
import { SpotifyService } from "./spotifyService";
import { SpotifyTokenStore } from "./spotifyTokenStore";
import {
  bindSpotifyRuntime,
  createSpotifyHttpPort,
  createSpotifyStatePorts,
  projectSpotifyRuntime,
  readSpotifyArtworkCapability,
  spotifyRuntimePaths,
  type SpotifyRuntimeBinding
} from "./spotifyRuntimeWiring";
import { BoardStore } from "./boardStore";
import { BoardMediaLibrary, BoardService } from "./boardService";
import { BoardTransfer } from "./boardTransfer";
import { registerBoardIpc } from "./boardIpc";
import {
  BoardRuntimeWiring,
  findBoardReminderById,
  findBoardTaskById,
  handleBoardMediaProtocolRequest
} from "./boardRuntimeWiring";

const developmentMultiInstance = !app.isPackaged && process.env.WALLTOUCH_ALLOW_MULTI_INSTANCE === "1";
const ownsSingleInstance = developmentMultiInstance || app.requestSingleInstanceLock();
if (!ownsSingleInstance) app.quit();
const startupSmokeRequested = buildProfile === "release" && !app.isPackaged && process.argv.includes("--walltouch-startup-smoke");

protocol.registerSchemesAsPrivileged([
  {
    scheme: "walltouch-media",
    privileges: { secure: true, standard: true, supportFetchAPI: true }
  }
]);

let shellWindow: BrowserWindow | null = null;
let tvSharing: ReturnType<typeof createElectronTvSharing> | undefined;
let dockWindow: BrowserWindow | null = null;
let audioWindow: BrowserWindow | null = null;
let shellCloseReadyId: number | undefined;
const closeSaveCoordinator = new CloseSaveCoordinator({
  currentShellId: () => shellWindow && !shellWindow.isDestroyed() && !shellWindow.webContents.isDestroyed() && !shellWindow.webContents.isCrashed() && shellCloseReadyId === shellWindow.webContents.id ? shellWindow.webContents.id : undefined,
  requestSave: (shellId, request) => {
    if (!shellWindow || shellWindow.isDestroyed() || shellWindow.webContents.id !== shellId || shellWindow.webContents.isDestroyed() || shellWindow.webContents.isCrashed()) throw new Error("Shell renderer unavailable");
    shellWindow.webContents.send("shell:close-requested", request);
  },
  cancelSave: (shellId, cancellation) => {
    if (!shellWindow || shellWindow.isDestroyed() || shellWindow.webContents.id !== shellId) return;
    if (!shellWindow.webContents.isDestroyed()) shellWindow.webContents.send("shell:close-cancelled", cancellation);
    if (cancellation.reason !== "save-failed") {
      void dialog.showMessageBox(shellWindow, {
        type: "warning", title: "WallTouch remains open", buttons: ["Keep open"],
        message: "Closing was cancelled because Board saving did not finish.",
        detail: "Your window remains open. Check your changes and retry closing. If the interface is unavailable, reload it to recover; unsaved changes may not have reached storage."
      }).catch(() => undefined);
    }
  },
  closeShell: shellId => {
    if (shellWindow && !shellWindow.isDestroyed() && shellWindow.webContents.id === shellId) shellWindow.close();
  },
  quit: () => app.quit()
});
let settings: WallTouchSettings = defaultSettings;
let settingsStore: AtomicJsonStore<WallTouchSettings>;
let settingsAccess: SettingsAccess;
let homeLayoutStore: HomeLayoutStore;
let homeWidgetsStore: HomeWidgetsStore;
let voiceService: VoiceService | undefined;
let disposeVoiceIpc: (() => void) | undefined;
let alexa: AlexaRoutines;
let jarvisChatService: JarvisChatService | undefined;
let disposeJarvisChatIpc: (() => void) | undefined;
let askAiService: AskAiService;
let disposeAskAiIpc: (() => void) | undefined;
let crashStore: AtomicJsonStore<CrashState>;
let crashState: CrashState = defaultCrashState;
let newsService: NewsService;
let weatherService: WeatherService;
let recipeService: RecipeService;
let recipeImageRuntime: RecipeImageRuntime;
let recipeImageKeyStore: RecipeImageKeyStore;
let providerCoordinator: ProviderCoordinator;
let weatherRefresh: WeatherRefresh | undefined;
let dashboardService: DashboardService;
let informationService: InformationService;
let informationRefreshScheduler: InformationRefreshScheduler | undefined;
let informationRefreshLifecycle: InformationRefreshLifecycle | undefined;
let unsubscribeInformationProjection: (() => void) | undefined;
let unsubscribeDashboardSnapshot: (() => void) | undefined;
let unsubscribeProviderSnapshot: (() => void) | undefined;
let removeInformationWindowLifecycle: (() => void) | undefined;
let informationSuspendListener: (() => void) | undefined;
let informationResumeListener: (() => void) | undefined;
let googleConnectionService: GoogleConnectionService | undefined;
let googleConnectionOperations!: GoogleConnectionIpcOperations;
let googleDesktopCredentialsImportService: GoogleDesktopCredentialsImportService;
let hueService: HueService;
let hueRuntimeBinding: HueRuntimeBinding | undefined;
let disposeHueIpc: (() => void) | undefined;
let spotifyService: SpotifyService;
let spotifyArtworkCache: SpotifyArtworkCache;
let spotifyRuntimeBinding: SpotifyRuntimeBinding | undefined;
let disposeSpotifyIpc: (() => void) | undefined;
let robinhoodService: RobinhoodService;
let disposeRobinhoodIpc: (() => void) | undefined;
let recipeTransferService: RecipeTransferService;
let boardService: BoardService;
let boardTransfer: BoardTransfer;
let boardRuntime: BoardRuntimeWiring;
let disposeBoardIpc: (() => void) | undefined;
let recoveryIpc: RecoveryIpcOperations;
let edgeLauncher!: EdgeLauncher;
let pokemonGuideServer: PokemonGuideServer | undefined;
let trafficLabRuntime: TrafficLabRuntime | undefined;
let embeddedLocalAppsHost: EmbeddedLocalAppsHost | undefined;
let provisioningController: ProvisioningController | undefined;
let provisioningInitialization: Promise<void> | undefined;
let localAppNavigationGeneration = 0;
let appLogger: AppLogger | undefined;
let chatGptLaunchDependencies: ChatGptLaunchDependencies | undefined;
let activeModule: ModuleId = "today";
let lastTrustedActivityAt = Number.NEGATIVE_INFINITY;
let safeMode = false;
let migrationReadOnly = false;
let migrationRecovery: WallTouchSnapshot["recovery"] = "none";
let shellCrashGeneration = 0;
let shellRendererGeneration = 0;
let shellRendererStartedInSafeMode = false;
let shellRendererCrashGenerationAtStart = 0;
const dockAccess = new DockAccessController(false);
const photoLibrary = new PhotoLibrary();
const cookingWakeLock = new CookingWakeLock(powerSaveBlocker);
const shellLaunchPolicy = createShellLaunchPolicy(process.argv);
const displayMetricsTracker = new DisplayMetricsTracker();
const displayLayoutVersion = 0;
let displayEventsRegistered = false;
let qualificationLayoutVersion = 0;
let displayWatchSupervisor: DisplayWatchSupervisor | null = null;
let serviceHealth: WallTouchSnapshot["services"] = { displayWatcher: "recovering", audioHost: "recovering" };
let displayOffRequested = false;
const wakeGuardCoordinator = new WakeGuardCoordinator({
  cancelInteractions: () => broadcastInteractionCancellation("wake-generation"),
  publish: () => publishWakeGeneration()
});
const audioRouter = new AudioRouter({
  trustedSenderIds: () => [shellWindow?.webContents.id, dockWindow?.webContents.id].filter((id): id is number => id !== undefined),
  hostSenderId: () => audioWindow?.webContents.id,
  enabled: () => settings.soundFeedback === "subtle",
  safeMode: () => safeMode,
  send: (command) => {
    if (audioWindow && !audioWindow.isDestroyed()) audioWindow.webContents.send("audio:command", command);
  }
});
const providerTransitionCoordinator = new ProviderTransitionCoordinator({
  sendPrepare: (message) => shellWindow?.webContents.send("transition:prepare", message),
  setTimer: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimer: (handle) => clearTimeout(handle as NodeJS.Timeout),
  onExecutingInvalidated: (message) => {
    if (message.kind === "provider-launch") edgeLauncher?.terminate(message.moduleId);
  }
});
const qualificationRuntimeHost = createQualificationRuntimeHost({
  hardware: () => {
    if (!shellWindow || shellWindow.isDestroyed()) throw new Error("Qualification shell is unavailable");
    const display = screen.getDisplayMatching(shellWindow.getBounds());
    const cpuModel = cpus()[0]?.model ?? "unknown";
    const logicalProcessorCount = cpus().length;
    const nativeResolution = {
      width: Math.round(display.size.width * display.scaleFactor),
      height: Math.round(display.size.height * display.scaleFactor)
    };
    const windowsScalePercent = Math.round(display.scaleFactor * 100);
    const hardwareHash = createHash("sha256")
      .update(cpuModel).update("\0").update(String(logicalProcessorCount)).update("\0")
      .update(operatingSystemRelease()).update("\0").update(`${nativeResolution.width}x${nativeResolution.height}`)
      .digest("hex").slice(0, 16);
    return {
      id: `n100-${hardwareHash}`,
      cpuModel,
      logicalProcessorCount,
      osBuild: `Windows ${operatingSystemRelease()}`,
      nativeResolution,
      windowsScalePercent: windowsScalePercent as 100 | 125 | 150
    };
  },
  executeShell: async (script) => {
    if (!shellWindow || shellWindow.isDestroyed()) throw new Error("Qualification shell is unavailable");
    return shellWindow.webContents.executeJavaScript(script, true);
  },
  executeAudio: async (script) => {
    if (!audioWindow || audioWindow.isDestroyed()) throw new Error("Qualification audio host is unavailable");
    return audioWindow.webContents.executeJavaScript(script, true);
  },
  clearAudio: () => { audioRouter.clear("host-reset"); },
  delay: (milliseconds, signal) => new Promise<void>((resolveDelay, rejectDelay) => {
    if (signal.aborted) { rejectDelay(signal.reason); return; }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolveDelay();
    }, milliseconds);
    const abort = (): void => {
      clearTimeout(timer);
      rejectDelay(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
  })
});
const qualificationRuntime = createQualificationRuntimeFacade({
  profile: buildProfile,
  argv: process.argv,
  environment: process.env,
  qualificationPid: process.pid,
  trustedShellId: () => shellWindow?.webContents.id,
  shellSnapshotSource: () => {
    if (!shellWindow || shellWindow.isDestroyed()) return null;
    const contentBounds = shellWindow.getContentBounds();
    const display = screen.getDisplayMatching(contentBounds);
    return {
      webContentsId: shellWindow.webContents.id,
      contentBounds,
      display: { id: display.id, scaleFactor: display.scaleFactor, bounds: display.bounds },
      devicePixelRatio: display.scaleFactor,
      layoutVersion: qualificationLayoutVersion,
      zoomFactor: shellWindow.webContents.getZoomFactor(),
      visible: shellWindow.isVisible(),
      focused: shellWindow.isFocused()
    };
  },
  dipToScreenPoint: (point) => screen.dipToScreenPoint({ x: Math.round(point.x), y: Math.round(point.y) }),
  sendInputState: (state) => {
    if (!shellWindow || shellWindow.isDestroyed()) throw new Error("Qualification shell is unavailable");
    shellWindow.webContents.send("qualification-input:state", state);
  },
  ready: qualificationRuntimeHost.ready,
  setScene: qualificationRuntimeHost.setScene,
  samplePerformance: qualificationRuntimeHost.samplePerformance,
  invalidateInput: qualificationRuntimeHost.invalidateInput
});

function invalidateInputWorkload(reason: Parameters<QualificationRuntimeFacade["invalidate"]>[0]): void {
  qualificationRuntime.invalidate(reason);
}

const startupActivation = createStartupActivationGate((repairRequested) => {
  if (!shellWindow || shellWindow.isDestroyed()) createWindows();
  if (repairRequested) {
    loadShellRenderer(isRecoveryActive());
    shellWindow?.show();
    shellWindow?.focus();
    syncExternalDockVisibility();
    return;
  }
  showToday();
});

let customApplications: CustomApplications | undefined;

app.whenReady().then(async () => {
  if (!ownsSingleInstance) return;
  console.info(`WallTouch build identity: ${JSON.stringify(buildIdentity)}`);
  const dataDirectory = app.getPath("userData");
  customApplications = new CustomApplications(join(dataDirectory, "custom-apps.json"));
  await customApplications.load().catch(() => console.warn("Custom apps could not be loaded; existing file preserved read-only."));
  registerCustomApplicationsIpc(ipcMain, {
    store: customApplications,
    assertAuthorized: event => {
      assertShellEvent(event);
      if (isRecoveryActive() || migrationReadOnly) throw new Error("CUSTOM_APPLICATIONS_READ_ONLY");
      assertFreshUserActivation(hasRecentTrustedGesture);
    },
    pickDesktop: async () => {
      if (!shellWindow || shellWindow.isDestroyed()) throw new Error("SHELL_UNAVAILABLE");
      const result = await dialog.showOpenDialog(shellWindow, { title: "Choose an installed Windows app", buttonLabel: "Add to Apps", properties: ["openFile"], filters: [{ name: "Windows applications and shortcuts", extensions: ["exe", "lnk"] }] });
      if (result.canceled || result.filePaths.length !== 1) return null;
      if (isRecoveryActive() || migrationReadOnly) throw new Error("CUSTOM_APPLICATIONS_READ_ONLY");
      const selected = result.filePaths[0]!;
      if (!(await stat(selected)).isFile()) throw new Error("CUSTOM_APPLICATION_SELECTION_INVALID");
      return selected;
    },
    catalog: applicationCatalogSnapshot,
    removePreferences: async applicationId => {
      settings = await settingsAccess.removeApplicationPreferences(applicationId);
      broadcastSnapshot();
    },
    changed: () => broadcastSnapshot()
  });
  const settingsPath = join(dataDirectory, "settings.json");
  const homeLayoutPath = join(dataDirectory, "home-layout.json");
  homeWidgetsStore = new HomeWidgetsStore(join(dataDirectory, "home-widgets.json"));
  const askAiKeys = new AskAiKeyStore({ filePath: join(dataDirectory, "auth", "openai-key.json"), encryption: createSafeStorageAdapter(safeStorage) });
  askAiService = new AskAiService({ store: new AskAiStore(join(dataDirectory, "ask-ai-history.json")), keys: askAiKeys, client: new AskAiClient() });
  await coordinateStartup({
    migrate: () => migrateSettingsAndLayout(createSettingsMigrationDependencies(settingsPath, homeLayoutPath)),
    initialize: async (migration) => {
      settings = migration.settings;
      migrationReadOnly = migration.readOnly;
      migrationRecovery = migration.kind === "ready" ? "none" : migration.kind;
      settingsStore = new AtomicJsonStore(settingsPath, settingsSchema, defaultSettings);
      homeLayoutStore = new HomeLayoutStore({
        storage: new AtomicJsonStore(homeLayoutPath, homeLayoutSchema, canonicalHomeLayout),
        lock: homeLayoutFileLock
      });
      await homeLayoutStore.initialize();
      settingsAccess = createSettingsAccess({ settings, readOnly: migrationReadOnly, read: () => settingsStore.read(), write: (next) => settingsStore.write(next), setLoginItem: (enabled) => app.setLoginItemSettings({ openAtLogin: enabled, args: ["--walltouch-startup"] }) });
      const googleSafeStorage = createSafeStorageAdapter(safeStorage);
      const googleClientStore = new GoogleDesktopClientStore(
        join(dataDirectory, "auth", "google-desktop-client-v1.json"),
        {
          isAvailable: () => googleSafeStorage.isAvailable(),
          encrypt: async (plaintext) => Buffer.from(await googleSafeStorage.encrypt(plaintext)),
          decrypt: (ciphertext) => googleSafeStorage.decrypt(ciphertext)
        }
      );
      googleConnectionService = new GoogleConnectionService({
        tokenStore: new GoogleTokenStore({
          filePath: join(dataDirectory, "auth", "google-oauth-v1.json"),
          encryption: {
            isAvailable: () => googleSafeStorage.isAvailable(),
            encrypt: async (plaintext) => Buffer.from(await googleSafeStorage.encrypt(plaintext)),
            decrypt: (ciphertext) => googleSafeStorage.decrypt(ciphertext)
          }
        }),
        getClientId: () => settingsAccess.settings.googleOAuthClientId,
        getClientSecret: (clientId) => googleClientStore.getSecret(clientId),
        configureClientId: async (clientId) => {
          settings = await settingsAccess.configureGoogleOAuthClientId(clientId);
          broadcastSnapshot();
        },
        loopback: createNodeGoogleOAuthLoopback(),
        request: (url, init) => fetch(url, init),
        openExternal: (url) => electronShell.openExternal(url),
        now: () => new Date()
      });
      await googleConnectionService.initialize();
      const informationStore = new InformationStore({
        storage: new AtomicJsonStore(
          join(dataDirectory, "data", "information-v1.json"),
          storedInformationEnvelopeV1Schema,
          { version: 1, local: defaultLocalInformationState, google: emptyGoogleInformationCache }
        )
      });
      informationService = new InformationService({
        store: informationStore,
        now: () => new Date(),
        randomUUID,
        locale: Intl.DateTimeFormat().resolvedOptions().locale || "en-US",
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
      });
      await informationService.initialize();
      crashStore = new AtomicJsonStore(join(dataDirectory, "crash-state.json"), crashStateSchema, defaultCrashState);
      newsService = new NewsService(join(dataDirectory, "cache", "news.json"), undefined, settings.newsFeedUrl);
      recipeService = new RecipeService(join(dataDirectory, "data", "recipes.json"));
      recipeImageKeyStore = new RecipeImageKeyStore({
        filePath: join(dataDirectory, "auth", "recipe-image-key-v1.json"),
        encryption: createSafeStorageAdapter(safeStorage),
        getEnvironmentKey: () => process.env.WALLTOUCH_SERPAPI_API_KEY
      });
      recipeImageRuntime = new RecipeImageRuntime({
        recipes: recipeService,
        images: new RecipeImageService({
          directoryPath: join(dataDirectory, "cache", "recipe-images"),
          getApiKey: () => recipeImageKeyStore.getApiKey(),
          readImageSize: createRecipeImageDecoder(() => shellWindow && !shellWindow.isDestroyed() ? shellWindow.webContents : null),
          request: (input, init) => fetch(input, init)
        })
      });
      weatherService = new WeatherService({
        rootDirectory: join(dataDirectory, "weather"),
        fetcher: (url, init) => fetch(url, init),
        encryption: createSafeStorageAdapter(safeStorage)
      });
      providerCoordinator = new ProviderCoordinator();
      const robinhoodTokenStore = new RobinhoodTokenStore({
        filePath: join(dataDirectory, "auth", "robinhood-oauth-v1.json"),
        encryption: {
          isAvailable: () => safeStorage.isEncryptionAvailable(),
          encrypt: async (plaintext) => safeStorage.encryptString(plaintext),
          decrypt: async (ciphertext) => safeStorage.decryptString(ciphertext)
        }
      });
      robinhoodService = new RobinhoodService({
        tokenStore: robinhoodTokenStore,
        sessions: new SdkRobinhoodSessionFactory({ tokenStore: robinhoodTokenStore, request: (input, init) => fetch(input, init) }),
        loopback: createNodeRobinhoodOAuthLoopback(),
        openExternal: (url) => electronShell.openExternal(url),
        now: () => new Date()
      });
      await robinhoodService.initialize();
      const googleCalendarAdapter = new GoogleCalendarAdapter({
        repository: informationService,
        authorization: (signal) => googleConnectionService!.authorization(signal),
        request: (url, init) => fetch(url, init),
        now: () => new Date()
      });
      providerCoordinator.register(googleCalendarAdapter);
      informationService.setGoogleCalendarMutator(googleCalendarAdapter);
      const googleTasksAdapter = new GoogleTasksAdapter({
        repository: informationService,
        authorization: (signal) => googleConnectionService!.authorization(signal),
        request: (url, init) => fetch(url, init),
        now: () => new Date()
      });
      providerCoordinator.register(googleTasksAdapter);
      informationService.setGoogleTaskMutator(googleTasksAdapter);
      hueService = createHueRuntimeService({
        userDataDirectory: dataDirectory,
        encryption: createHueSafeStorageEncryptionPort(safeStorage)
      });
      hueRuntimeBinding = bindHueRuntime(hueService, providerCoordinator);
      const spotifyPaths = spotifyRuntimePaths(dataDirectory);
      const spotifyState = createSpotifyStatePorts(spotifyPaths.snapshotFilePath);
      spotifyArtworkCache = new SpotifyArtworkCache({
        directoryPath: spotifyPaths.artworkDirectoryPath,
        request: (url, init) => fetch(url, init)
      });
      spotifyService = new SpotifyService({
        authorization: new SpotifyAuthorization({
          loopback: createNodeSpotifyOAuthLoopback(),
          request: (input, init) => fetch(input, init),
          openExternal: (url) => electronShell.openExternal(url)
        }),
        tokenStore: new SpotifyTokenStore({
          filePath: spotifyPaths.tokenFilePath,
          encryption: {
            isAvailable: () => safeStorage.isEncryptionAvailable(),
            encrypt: async (plaintext) => safeStorage.encryptString(plaintext),
            decrypt: async (ciphertext) => safeStorage.decryptString(ciphertext)
          }
        }),
        configuration: spotifyState.configuration,
        cache: spotifyState.cache,
        artwork: spotifyArtworkCache,
        client: new SpotifyClient({
          http: createSpotifyHttpPort((input, init) => fetch(input, init)),
          artwork: spotifyArtworkCache
        })
      });
      spotifyRuntimeBinding = bindSpotifyRuntime(spotifyService, providerCoordinator);
      const boardDirectory = join(dataDirectory, "data", "board");
      const boardMedia = new BoardMediaLibrary(join(boardDirectory, "media"));
      const boardStore = new BoardStore({
        storage: new AtomicJsonStore(
          join(boardDirectory, "manifest-v1.json"),
          boardDocumentV1Schema,
          createDefaultBoardDocument(new Date())
        ),
        sceneStorage: (sceneId) => new AtomicJsonStore<BoardSceneDocumentV1>(
          join(boardDirectory, "scenes", `${sceneId}.json`),
          boardSceneDocumentV1Schema,
          { version: 1, sceneId, elements: [], appState: {}, imageFileIds: [], updatedAt: new Date().toISOString() }
        )
      });
      boardService = new BoardService({
        store: boardStore,
        media: boardMedia,
        references: {
          task: (id) => {
            const task = findBoardTaskById(informationService, id);
            return task ? { title: task.title, detail: task.dueDate ? `Due ${task.dueDate}` : task.taskListLabel, completed: task.completed, source: task.source } : null;
          },
          reminder: (id) => {
            const reminder = findBoardReminderById(informationService, id);
            return reminder ? { title: reminder.title, detail: `Due ${reminder.dueAt}`, completed: reminder.completed, source: reminder.source } : null;
          },
          recipe: async (id) => {
            const recipe = (await recipeService.list()).find((entry) => entry.id === id);
            return recipe ? { title: recipe.title, detail: `${recipe.minutes} min · Serves ${recipe.servings}` } : null;
          },
          hueScene: (id) => {
            const scene = hueService.snapshot().smartHome.scenes.find((entry) => entry.id === id);
            return scene ? { title: scene.name, detail: "Hue scene" } : null;
          },
          spotifyShortcut: (id) => {
            const spotify = spotifyService.snapshot();
            const playlist = spotify.playlists.find((entry) => entry.id === id);
            if (playlist) return { title: playlist.title, detail: playlist.subtitle || "Spotify playlist" };
            const saved = spotify.media.savedContent.find((entry) => entry.id === id);
            return saved ? { title: saved.title, detail: saved.subtitle || `Spotify ${saved.kind}` } : null;
          },
          photo: async (id) => {
            if (!settings.photoFolder) return null;
            const photo = (await photoLibrary.list(settings.photoFolder)).find((entry) => entry.id === id);
            if (!photo) return null;
            const url = new URL(photo.url);
            if (url.protocol !== "walltouch-media:" || url.hostname !== "photo" || !/^\/[a-f0-9]{40}$/.test(url.pathname)) return null;
            const payload = await photoLibrary.read(settings.photoFolder, url.pathname.slice(1));
            return { title: photo.name, bytes: payload.data, contentType: payload.contentType };
          },
          completeTask: (request) => informationService.mutate(request),
          completeReminder: (request) => informationService.mutate(request)
        }
      });
      boardRuntime = new BoardRuntimeWiring({
        board: boardService,
        diagnostic: () => console.error("Unable to refresh Board references.")
      });
      await boardRuntime.initialize(() => [
        boardService.subscribe((snapshot) => {
          if (shellWindow && !shellWindow.isDestroyed()) shellWindow.webContents.send("board:snapshot", snapshot);
          broadcastSnapshot();
        }),
        hueService.subscribe(() => { void boardRuntime.refreshFromSource(); }),
        spotifyService.subscribe(() => { void boardRuntime.refreshFromSource(); })
      ]);
      dashboardService = new DashboardService({
        cache: new AtomicJsonStore(join(dataDirectory, "cache", "today-v1.json"), todaySnapshotSchema, foundationTodaySnapshot()),
        providers: providerCoordinator,
        sources: {
          weather: () => weatherService.get({ forceRefresh: true }),
          news: () => newsService.refresh(settings.newsFeedUrl),
          photos: () => listPhotos(),
          recipes: () => recipeService.list(),
          portfolio: () => robinhoodService.refresh()
        },
        localSources: { projectInformation: () => informationService.projectToday() },
        now: () => new Date(),
        locale: Intl.DateTimeFormat().resolvedOptions().locale || "en-US",
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
      });
      await dashboardService.loadCached();
      weatherRefresh = new WeatherRefresh({ refresh: () => providerCoordinator.refresh("weather"), isOnline: () => net.isOnline() });
      unsubscribeInformationProjection = informationService.subscribe((projection) => {
        void boardRuntime.refreshFromSource();
        void dashboardService.replaceInformationProjection(projection).catch((error) => {
          console.error("Unable to update Today information projection.", error);
        });
      });
      await dashboardService.reprojectLocalSources();
      informationRefreshScheduler = new InformationRefreshScheduler({
        coordinator: providerCoordinator,
        now: () => new Date(),
        initialForeground: true
      });
      informationRefreshLifecycle = createInformationRefreshLifecycle({
        scheduler: informationRefreshScheduler,
        reprojectLocalSources: () => dashboardService.reprojectLocalSources(),
        onReprojectionError: (error) => {
          console.error("Unable to reproject local Today sources after resume.", error);
        }
      });
      unsubscribeDashboardSnapshot = dashboardService.subscribe(() => broadcastSnapshot());
      unsubscribeProviderSnapshot = providerCoordinator.subscribe(() => broadcastSnapshot());
      await hueRuntimeBinding.start();
      await spotifyRuntimeBinding.start();
      googleConnectionOperations = createGoogleConnectionIpcOperations({
        accountService: googleConnectionService,
        coordinator: providerCoordinator,
        informationService
      });
      googleDesktopCredentialsImportService = new GoogleDesktopCredentialsImportService({
        dialog: {
          showOpenDialog: async (options) => {
            const electronOptions = {
              ...options,
              defaultPath: app.getPath("downloads"),
              properties: [...options.properties],
              filters: options.filters.map((filter) => ({ name: filter.name, extensions: [...filter.extensions] }))
            };
            return shellWindow
              ? dialog.showOpenDialog(shellWindow, electronOptions)
              : dialog.showOpenDialog(electronOptions);
          }
        },
        configureClientId: async (clientId, clientSecret) => {
          await googleClientStore.write(clientId, clientSecret);
          return await googleConnectionOperations.configureGoogleClientId(clientId);
        }
      });
      recipeTransferService = new RecipeTransferService({
        dialog: {
          showSaveDialog: async (options) => {
            const electronOptions = {
              ...options,
              defaultPath: join(app.getPath("documents"), options.defaultPath),
              filters: options.filters.map((filter) => ({ name: filter.name, extensions: [...filter.extensions] }))
            };
            return shellWindow
              ? dialog.showSaveDialog(shellWindow, electronOptions)
              : dialog.showSaveDialog(electronOptions);
          },
          showOpenDialog: async (options) => {
            const electronOptions = {
              ...options,
              defaultPath: app.getPath("documents"),
              properties: [...options.properties],
              filters: options.filters.map((filter) => ({ name: filter.name, extensions: [...filter.extensions] }))
            };
            return shellWindow
              ? dialog.showOpenDialog(shellWindow, electronOptions)
              : dialog.showOpenDialog(electronOptions);
          }
        },
        recipes: recipeService
      });
      boardTransfer = new BoardTransfer({
        dialog: {
          showSaveDialog: async (options) => {
            const electronOptions = {
              ...options,
              defaultPath: join(app.getPath("documents"), options.defaultPath),
              filters: options.filters.map((filter) => ({ name: filter.name, extensions: [...filter.extensions] }))
            };
            return shellWindow
              ? dialog.showSaveDialog(shellWindow, electronOptions)
              : dialog.showSaveDialog(electronOptions);
          }
        },
        board: boardService
      });
      crashState = await crashStore.read();
      safeMode = migrationReadOnly || crashState.safeMode || crashState.consecutiveShellCrashes >= 3;
      dockAccess.setSafeRecoveryActive(isRecoveryActive());
      recoveryIpc = createRecoveryIpcOperations({
        isRecoveryActive,
        assertWriteEnabled: () => settingsAccess.assertWriteEnabled(),
        newsGet: () => newsService.get(),
        newsRefresh: () => newsService.refresh(settings.newsFeedUrl),
        recipesList: () => recipeService.list(),
        recipesSave: async (rawRecipe) => {
          const saved = await recipeService.save(recipeInputSchema.parse(rawRecipe));
          await dashboardService.reprojectLocalSources();
          await boardRuntime.refreshFromSource();
          return saved;
        },
        recipesDelete: async (rawId) => {
          if (typeof rawId !== "string" || rawId.length > 80) throw new Error("Invalid recipe id");
          await recipeService.delete(rawId);
          await recipeImageRuntime.prune().catch(() => undefined);
          await dashboardService.reprojectLocalSources();
          await boardRuntime.refreshFromSource();
        },
        settingsUpdate: updateSettings,
        photosChooseFolder: choosePhotoFolder
      });
      getSnapshot();
    },
    autostart: () => app.setLoginItemSettings({ openAtLogin: settings.startAtLogin, args: ["--walltouch-startup"] }),
    registerIpc: () => registerIpc(),
    setupProviders: () => {
      denyRemotePrivileges();
      registerMediaProtocol();
      registerLifecycleEvents();
      registerDisplayEvents();
      void startDisplayWatch();
    },
    createRenderers: () => {
      const initializeLocalApps = configureProvisioningServices(dataDirectory);
      provisioningInitialization = startShellWithOptionalServices({
        createShell: createWindows,
        initialize: initializeLocalApps,
        onError: error => console.error("Background local application initialization failed.", error)
      });
      startIdleMonitor();
      void dashboardService.refreshAll();
      weatherRefresh?.start();
      informationRefreshScheduler?.start();
    }
  });

  startupActivation.complete();
});

app.on("activate", () => startupActivation.request(false));
app.on("second-instance", (_event, commandLine) => {
  const repairRequested = shellLaunchPolicy.acceptSecondInstance(commandLine);
  startupActivation.request(repairRequested);
});

app.on("window-all-closed", () => app.quit());
let quittingAfterRuntimeStop = false;
app.on("before-quit", (event) => {
  if (closeSaveCoordinator.intercept("quit")) {
    event.preventDefault();
    return;
  }
  startupActivation.stop();
  disposeRobinhoodIpc?.();
  disposeVoiceIpc?.();
  disposeVoiceIpc = undefined;
  disposeJarvisChatIpc?.();
  disposeJarvisChatIpc = undefined;
  disposeAskAiIpc?.();
  disposeAskAiIpc = undefined;
  disposeRobinhoodIpc = undefined;
  disposeBoardIpc?.();
  disposeBoardIpc = undefined;
  disposeSpotifyIpc?.();
  disposeSpotifyIpc = undefined;
  spotifyRuntimeBinding?.dispose();
  spotifyRuntimeBinding = undefined;
  disposeHueIpc?.();
  disposeHueIpc = undefined;
  hueRuntimeBinding?.dispose();
  hueRuntimeBinding = undefined;
  removeInformationWindowLifecycle?.();
  removeInformationWindowLifecycle = undefined;
  if (informationSuspendListener) powerMonitor.removeListener("suspend", informationSuspendListener);
  if (informationResumeListener) powerMonitor.removeListener("resume", informationResumeListener);
  informationSuspendListener = undefined;
  informationResumeListener = undefined;
  unsubscribeInformationProjection?.();
  unsubscribeInformationProjection = undefined;
  unsubscribeDashboardSnapshot?.();
  unsubscribeDashboardSnapshot = undefined;
  unsubscribeProviderSnapshot?.();
  unsubscribeProviderSnapshot = undefined;
  informationRefreshLifecycle?.dispose();
  informationRefreshLifecycle = undefined;
  informationRefreshScheduler = undefined;
  weatherRefresh?.stop();
  weatherRefresh = undefined;
  invalidateInputWorkload("renderer-teardown");
  cookingWakeLock.clear();
  embeddedLocalAppsHost?.dispose();
  embeddedLocalAppsHost = undefined;
  edgeLauncher?.dispose();
  void qualificationRuntime.close().catch(() => undefined);
  displayWatchSupervisor?.stop();
  if (quittingAfterRuntimeStop || (!googleConnectionService && !pokemonGuideServer && !trafficLabRuntime && !jarvisChatService)) return;
  event.preventDefault();
  quittingAfterRuntimeStop = true;
  void Promise.allSettled([
    jarvisChatService?.dispose() ?? Promise.resolve(),
    boardRuntime?.shutdown() ?? Promise.resolve(),
    googleConnectionService?.dispose() ?? Promise.resolve(),
    pokemonGuideServer?.stop() ?? Promise.resolve(),
    trafficLabRuntime?.stop() ?? Promise.resolve()
  ]).finally(() => app.quit());
});

function configureProvisioningServices(dataDirectory: string): () => Promise<void> {
  appLogger = new AppLogger({ directory: join(dataDirectory, "logs") });
  logAppEvent("APP_STARTED");
  const resourceRoot = app.isPackaged
    ? join(process.resourcesPath, "resources")
    : resolve(app.getAppPath(), "resources");
  const trafficLabAssetReader = createWindowsTrafficLabAssetReader({
    spawnProcess: (executablePath, args, options) => spawn(executablePath, [...args], options),
    timers: {
      setTimeout: (listener, milliseconds) => setTimeout(listener, milliseconds),
      clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout)
    }
  });
  trafficLabRuntime = new TrafficLabRuntime({
    loadVerifiedManifest: () => loadVerifiedResourceManifest((relativePath) => readExactResource(resourceRoot, relativePath)),
    createServer: (manifest) => new TrafficLabServer(resourceRoot, manifest, { assetReader: trafficLabAssetReader }),
    verifyHealth: (url, indexFile) => verifyTrafficLabHealth(url, indexFile)
  });
  pokemonGuideServer = new PokemonGuideServer(join(resourceRoot, "pokemon-guide"));
  const windowsProvisioner = new WindowsProvisioner({
    scriptPath: join(resourceRoot, "provisioning", "walltouch-provision.ps1"),
    tempPath: app.getPath("temp"),
    expectedScriptSha256: provisioningResourceManifest["provisioning/walltouch-provision.ps1"]
  });
  const windowsApplicationAdapters = createWindowsApplicationAdapters({
    spawnProcess: (executablePath, args, options) => spawn(executablePath, [...args], options),
    timers: {
      setTimeout: (listener, milliseconds) => setTimeout(listener, milliseconds),
      clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout)
    }
  });
  const authenticode = { inspect: (executablePath: string) => windowsApplicationAdapters.inspectAuthenticode(executablePath) };
  const windowsPackageManager = new WindowsPackageManager({
    packageInventory: {
      findPackage: async () => (await windowsApplicationAdapters.readAppInstallerPackage()) ?? undefined
    },
    authenticode,
    spawnProcess: (executablePath, args, options) => spawn(executablePath, [...args], options),
    timers: {
      setTimeout: (listener, milliseconds) => setTimeout(listener, milliseconds),
      clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout)
    },
    shutdown: {
      subscribe: (listener) => {
        app.once("will-quit", listener);
        return () => app.removeListener("will-quit", listener);
      }
    }
  });
  const officialApplications = new OfficialApplications({
    packageManager: windowsPackageManager,
    applicationInventory: { listPackages: windowsApplicationAdapters.readInstalledChatGptPackages },
    authenticode,
    fileSystem: { exists: async (path) => access(path).then(() => true, () => false) },
    launchShell: windowsApplicationAdapters.launchWindowsShell,
    trafficResearchLab: {
      check: () => trafficLabRuntime!.verify(),
      ensure: () => trafficLabRuntime!.verify()
    }
  });
  edgeLauncher = new EdgeLauncher({ officialApplications, onProcessExit: handleEdgeProcessExit });
  const jarvisBrowser = new JarvisChatBrowser({
    chromium: () => loadJarvisChromium(app.isPackaged, process.resourcesPath),
    profilePath: join(app.getPath("userData"), "edge-profiles", "jarvis-chatgpt"),
    executablePath: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    verify: path => officialApplications.verifyEdgeForLaunch(path),
    onVoiceReady: () => jarvisChatService?.onVoiceReady(),
    onVoiceEnd: () => jarvisChatService?.onVoiceEnd()
  });
  alexa = new AlexaRoutines(join(app.getPath("userData"), "auth", "alexa-routines.bin"), createSafeStorageAdapter(safeStorage));
  jarvisChatService = new JarvisChatService({ browser: jarvisBrowser,
    routineNames: async () => (await alexa.run({ action: "get" })).routines.map(routine => routine.name),
    stopVoice: () => { if (voiceService && voiceService.getSnapshot().phase !== "idle") voiceService.stop(); },
    restore: () => { if (shellWindow && !shellWindow.isDestroyed()) { shellWindow.show(); shellWindow.focus(); } },
    publish: state => { if (shellWindow && !shellWindow.isDestroyed()) shellWindow.webContents.send("jarvis-chat:state", state); }
  });
  disposeJarvisChatIpc = registerJarvisChatIpc({ ipcMain, trust: assertShellEvent, service: jarvisChatService,
    requireSetupGesture: () => assertFreshUserActivation(hasRecentTrustedGesture),
    openOllamaInstaller: () => electronShell.openExternal("https://ollama.com/download/windows")
  });
  const provisioningRuntime = new ProvisioningRuntime({
    appVersion: app.getVersion(),
    platform: process.platform,
    architecture: process.arch,
    singleSessionOwned: ownsSingleInstance,
    getFreeDiskBytes: async () => {
      const facts = await statfs(dataDirectory);
      return Number(facts.bavail) * Number(facts.bsize);
    },
    isOnline: () => net.isOnline(),
    readResource: (relativePath) => readExactResource(resourceRoot, relativePath),
    expectedResourceManifest: provisioningResourceManifest,
    allowDevelopmentDisplayOverride: !app.isPackaged,
    machineProvisioner: windowsProvisioner,
    officialApplications,
    settingsStore: createLiveSettingsAccessAdapter(
      settingsAccess,
      (next) => { settings = next; },
      broadcastSnapshot
    ),
    pokemonGuide: pokemonGuideServer,
    checkPokemonHealth: verifyPokemonGuideHealth,
    weatherService,
    newsService,
    recipeService,
    setLoginItem: (loginSettings) => app.setLoginItemSettings(loginSettings),
    getLoginItem: () => app.getLoginItemSettings({ args: ["--walltouch-startup"] }),
    edgeLauncher: {
      launch: (provider, dockHeight) => edgeLauncher.launch(provider, dockHeight),
      terminatePokemonGuide: () => edgeLauncher.terminate("pokemonGuide")
    },
    getDockHeight,
    openExternal: (uri) => electronShell.openExternal(uri),
    chooseReportPath: async () => {
      const options = {
        title: "Export WallTouch provisioning report",
        defaultPath: join(app.getPath("documents"), "WallTouch-provisioning-report.json"),
        filters: [{ name: "JSON", extensions: ["json"] }]
      };
      const result = shellWindow
        ? await dialog.showSaveDialog(shellWindow, options)
        : await dialog.showSaveDialog(options);
      return result.canceled || !result.filePath ? null : result.filePath;
    },
    writeReport: (path, contents) => writeFileAtomic(path, contents, { encoding: "utf8", fsync: true }).then(() => undefined),
    createProbeId: randomUUID
  });
  provisioningController = new ProvisioningController({
    userDataPath: dataDirectory,
    appVersion: app.getVersion(),
    runtime: provisioningRuntime,
    safeRecovery: {
      isActive: isRecoveryActive,
      clear: async () => {
        if (migrationReadOnly) return;
        crashState = afterStableRun();
        await crashStore.write(crashState);
        safeMode = false;
        dockAccess.setSafeRecoveryActive(false);
        logAppEvent("SAFE_RECOVERY_CLEARED");
        broadcastSnapshot();
        loadShellRenderer(false);
      }
    }
  });
  chatGptLaunchDependencies = {
    officialApplications,
    isSafeRecoveryActive: isRecoveryActive,
    hasRecentGesture: hasRecentTrustedGesture,
    onLaunched: activateChatGptNavigation,
    launchChatGptWebFallback: async (assertAuthorized) => {
      const result = await providerTransitionCoordinator.run(
        { kind: "provider-launch", moduleId: "chatgpt", private: false },
        async (signal) => {
          await assertAuthorized();
          await edgeLauncher.launch(chatgptWebFallback, getDockHeight(), signal);
          await assertAuthorized();
        },
        activateChatGptNavigation
      );
      if (result.status !== "completed") throw new Error("ChatGPT web fallback launch was cancelled");
      return { status: "launched" };
    },
    launchInformationApplication: async (applicationId, assertAuthorized) => {
      if (applicationId === "chatgpt-desktop") {
        if (!chatGptLaunchDependencies) throw new Error("APPLICATIONS_UNAVAILABLE");
        await launchChatGptApplication(chatGptLaunchDependencies);
        return;
      }
      if (applicationId.startsWith("custom-")) {
        if (!customApplications) throw new Error("CUSTOM_APPLICATIONS_UNAVAILABLE");
        await launchCustomApplication(customApplications, applicationId, {
          assertAuthorized,
          openWebsite: url => electronShell.openExternal(url),
          openDesktop: async path => {
            if (await electronShell.openPath(path)) throw new Error("CUSTOM_APPLICATION_LAUNCH_FAILED");
          }
        });
        return;
      }
      await assertAuthorized();
      await electronShell.openExternal(resolveInformationApplicationDestination(applicationId));
    }
  };
  registerProvisioningIpc(
    {
      handle: (channel, handler) => ipcMain.handle(channel, async (event, ...rawArguments) => {
        assertShellEvent(event);
        if (rawArguments.length > 1) throw new Error("Provisioning IPC accepts at most one payload envelope");
        // Setup/repair must not race local-server bootstrap. A failed bootstrap
        // still permits repair; Home and ordinary provider IPC remain usable.
        await provisioningInitialization?.catch(() => undefined);
        return handler(event, rawArguments[0]);
      })
    },
    provisioningController,
    assertShellEvent,
    () => broadcastSnapshot()
  );
  registerApplicationsIpc(ipcMain, {
    ...chatGptLaunchDependencies,
    assertTrusted: assertTrustedEvent
  });
  const localTrafficLab = trafficLabRuntime;
  const localPokemonGuide = pokemonGuideServer;
  const localProvisioningController = provisioningController;
  return async () => {
    if (quittingAfterRuntimeStop) return;
    // Start both before yielding so shutdown can stop both owned runtimes;
    // neither optional app delays construction of the Home window.
    const [trafficLabStartupResult] = await Promise.all([
      localTrafficLab.verify(),
      bootstrapPokemonGuide(localPokemonGuide, verifyPokemonGuideHealth)
    ]);
    if (quittingAfterRuntimeStop) return;
    await localProvisioningController.reconcileApplicationVerification(trafficLabStartupResult);
    broadcastSnapshot();
  };
}

function createWindows(): void {
  if (shellWindow && !shellWindow.isDestroyed()) return;
  const display = screen.getPrimaryDisplay();
  const { workArea } = display;
  const dockHeight = getDockHeight();
  const trustedPolicy = {
    preloadDirectory: join(__dirname, "../preload"),
    devTools: !app.isPackaged
  };

  shellWindow = createTrustedWindow("shell", {
    ...trustedPolicy,
    shellPreload: qualificationRuntime.shellPreload
  }, {
    ...display.bounds,
    ...createShellWindowIconOptions(app.getAppPath(), app.isPackaged),
    frame: false,
    fullscreen: true,
    show: false,
    backgroundColor: "#06151b",
    autoHideMenuBar: true
  }, (options) => new BrowserWindow(options), installNavigationPolicy);

  dockWindow = createTrustedWindow("dock", trustedPolicy, {
    x: workArea.x,
    y: workArea.y + workArea.height - dockHeight,
    width: workArea.width,
    height: dockHeight,
    frame: false,
    show: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: "#071c24"
  }, (options) => new BrowserWindow(options), installNavigationPolicy);

  audioWindow = createTrustedWindow("audio", trustedPolicy, {
    width: 1,
    height: 1,
    frame: false,
    show: false,
    focusable: false,
    skipTaskbar: true
  }, (options) => new BrowserWindow(options), installNavigationPolicy);

  embeddedLocalAppsHost = new EmbeddedLocalAppsHost({
    window: {
      addChildView: (view) => shellWindow?.contentView.addChildView(view as WebContentsView),
      removeChildView: (view) => shellWindow?.contentView.removeChildView(view as WebContentsView),
      getContentBounds: () => shellWindow?.getContentBounds() ?? { width: 0, height: 0 },
      isDestroyed: () => !shellWindow || shellWindow.isDestroyed()
    },
    createView: (options) => new WebContentsView(options),
    onStatus: (status) => {
      if (shellWindow && !shellWindow.isDestroyed()) shellWindow.webContents.send("embedded-local-app:status", status);
    }
  });

  removeInformationWindowLifecycle?.();
  removeInformationWindowLifecycle = registerInformationWindowLifecycle(shellWindow);

  dockWindow.setAlwaysOnTop(true, "screen-saver");
  dockWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  shellWindow.webContents.on("did-start-loading", () => {
    shellCloseReadyId = undefined;
    embeddedLocalAppsHost?.hide();
    if (embeddedLocalAppIdSchema.safeParse(activeModule).success) activeModule = "apps";
    invalidateShellRendererStability();
  });
  loadShellRenderer(isRecoveryActive());
  loadRenderer(dockWindow, "dock.html");
  loadRenderer(audioWindow, "audio.html");

  shellWindow.once("ready-to-show", () => {
    if (startupSmokeRequested) {
      void completeStartupSmoke();
      return;
    }
    shellWindow?.show();
    shellWindow?.focus();
    syncExternalDockVisibility();
  });
  dockWindow.once("ready-to-show", syncExternalDockVisibility);

  void qualificationRuntime.start().catch((error) => {
    console.error(`Qualification runtime could not start: ${error instanceof Error ? error.message : "unknown error"}`);
    app.quit();
  });

  shellWindow.webContents.on("did-start-loading", () => voiceService?.stop("Microphone stopped by Windows."));
  shellWindow.webContents.on("render-process-gone", (_event, details) => {
    tvSharing?.stop();
    voiceService?.stop();
    embeddedLocalAppsHost?.hide();
    invalidateInputWorkload("renderer-teardown");
    cookingWakeLock.clear();
    qualificationRuntime.clearRendererEvidence();
    if (details.reason === "clean-exit") return;
    qualificationRuntimeHost.recordRendererCrash();
    providerTransitionCoordinator.rendererLost();
    void handleShellCrash();
  });
  dockWindow.webContents.on("render-process-gone", (_event, details) => {
    if (details.reason !== "clean-exit") qualificationRuntimeHost.recordRendererCrash();
    dockWindow?.reload();
  });
  audioWindow.webContents.on("render-process-gone", (_event, details) => {
    if (details.reason !== "clean-exit") qualificationRuntimeHost.recordRendererCrash();
    audioRouter.hostGone();
    serviceHealth = { ...serviceHealth, audioHost: "failed" };
    broadcastSnapshot();
  });
  shellWindow.webContents.on("did-finish-load", () => {
    scheduleShellRendererStability();
    publishWakeGeneration("shell");
    publishDisplayMetrics("shell");
  });
  dockWindow.webContents.on("did-finish-load", () => {
    publishWakeGeneration("dock");
    publishDisplayMetrics("dock");
  });
  shellWindow.on("moved", () => publishDisplayMetrics("shell"));
  shellWindow.on("moved", () => invalidateInputWorkload("display-change"));
  shellWindow.on("resized", () => {
    invalidateInputWorkload("viewport-change");
    publishDisplayMetrics("shell");
  });
  dockWindow.on("moved", () => publishDisplayMetrics("dock"));
  dockWindow.on("resized", () => publishDisplayMetrics("dock"));
  shellWindow.on("blur", () => {
    invalidateInputWorkload("blur");
    audioRouter.clear("blur");
  });
  shellWindow.on("hide", () => invalidateInputWorkload("visibility-loss"));
  shellWindow.webContents.on("did-start-navigation", () => invalidateInputWorkload("navigation"));
  dockWindow.on("blur", () => audioRouter.clear("blur"));

  shellWindow.on("close", (event) => {
    if (closeSaveCoordinator.intercept("close")) event.preventDefault();
  });
  shellWindow.on("closed", () => {
    tvSharing?.stop();
    embeddedLocalAppsHost?.dispose();
    embeddedLocalAppsHost = undefined;
    removeInformationWindowLifecycle?.();
    removeInformationWindowLifecycle = undefined;
    invalidateInputWorkload("renderer-teardown");
    cookingWakeLock.clear();
    qualificationRuntime.clearRendererEvidence();
    shellWindow = null;
    dockWindow?.close();
    audioWindow?.close();
  });
  dockWindow.on("closed", () => {
    dockWindow = null;
  });
  audioWindow.on("closed", () => {
    audioRouter.hostGone();
    audioWindow = null;
  });
}

function loadRenderer(window: BrowserWindow, page: string): void {
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(`${process.env.ELECTRON_RENDERER_URL}/${page}`);
  } else {
    void window.loadFile(join(__dirname, `../renderer/${page}`));
  }
}

function loadShellRenderer(useSafeMode: boolean): void {
  if (!shellWindow) return;
  const query = new URLSearchParams(shellLaunchPolicy.query(useSafeMode).replace(/^\?/, ""));
  qualificationRuntime.configureShellQuery(query);
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    const suffix = query.size > 0 ? `?${query.toString()}` : "";
    void shellWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}/shell.html${suffix}`);
  } else {
    const values = Object.fromEntries(query.entries());
    void shellWindow.loadFile(join(__dirname, "../renderer/shell.html"), query.size > 0 ? { query: values } : undefined);
  }
}

async function completeStartupSmoke(): Promise<void> {
  try {
    await waitForStartupSmokeReadiness({
      provisioning: provisioningInitialization ?? Promise.reject(new Error("Provisioning initialization was not started.")),
      checkPreload: async () => (await shellWindow?.webContents.executeJavaScript(
        `Boolean(window.wallTouch && typeof window.wallTouch.getSnapshot === "function" && window.wallTouchBuild?.profile === "release")`,
        true
      )) === true
    });
    console.info(`WALLTOUCH_STARTUP_SMOKE_OK ${JSON.stringify({
      profile: buildProfile,
      appVersion: app.getVersion(),
      rendererLoaded: true,
      preloadReady: true
    })}`);
    setImmediate(() => app.quit());
  } catch (error) {
    console.error(`WALLTOUCH_STARTUP_SMOKE_FAILED ${error instanceof Error ? error.message : "unknown error"}`);
    app.exit(1);
  }
}

function invalidateShellRendererStability(): void {
  shellRendererGeneration += 1;
  shellRendererStartedInSafeMode = isRecoveryActive();
  shellRendererCrashGenerationAtStart = shellCrashGeneration;
  provisioningController?.invalidateRendererStability(shellRendererGeneration);
}

function scheduleShellRendererStability(): void {
  const generation = shellRendererGeneration;
  const startedInSafeMode = shellRendererStartedInSafeMode;
  const crashGenerationAtStart = shellRendererCrashGenerationAtStart;
  setTimeout(() => {
    if (
      !shellWindow ||
      shellWindow.isDestroyed() ||
      generation !== shellRendererGeneration ||
      crashGenerationAtStart !== shellCrashGeneration
    ) return;
    if (startedInSafeMode) {
      void provisioningController?.markRendererStable(generation).catch(() => undefined);
      return;
    }
    if (!canMarkShellStable(false, crashGenerationAtStart, shellCrashGeneration)) return;
    crashState = afterStableRun();
    void crashStore.write(crashState);
  }, 60_000).unref();
}

async function handleShellCrash(): Promise<void> {
  shellCrashGeneration += 1;
  logAppEvent("SHELL_RENDERER_CRASHED");
  const recovery = advanceRecoveryAfterShellCrash(migrationReadOnly, crashState);
  crashState = recovery.crashState;
  safeMode = recovery.safeMode;
  dockAccess.setSafeRecoveryActive(isRecoveryActive());
  await crashStore.write(crashState);
  edgeLauncher?.terminate(activeModule);
  activeModule = "today";
  if (!shellWindow || shellWindow.isDestroyed()) return;

  if (crashState.consecutiveShellCrashes > 3) {
    const html = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>WallTouch Safe Home</title><style>body{margin:0;display:grid;min-height:100vh;place-items:center;color:#f5fafb;background:#06151b;font:24px 'Segoe UI',sans-serif}.panel{max-width:880px;padding:48px;border:2px solid #3bd5e4;border-radius:16px;background:#0c252f}h1{font:700 54px Bahnschrift,sans-serif;margin:0 0 18px}p{color:#a0b7c0;line-height:1.5}</style><div class="panel"><h1>WallTouch entered recovery mode</h1><p>The main interface stopped repeatedly. Restart, repair the installation, or keep the local recovery view open.</p></div>`;
    void shellWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  } else {
    loadShellRenderer(isRecoveryActive());
  }
  shellWindow.show();
  syncExternalDockVisibility();
}

function denyRemotePrivileges(): void {
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
}

function registerIpc(): void {
  const castConnectorPath = join(app.isPackaged ? join(process.resourcesPath, "resources") : join(app.getAppPath(), "resources"), "tv-cast", "WallTouch.TvCast.exe");
  const sharingService = createElectronTvSharing({
    rendererPath: join(__dirname, "../renderer/tv-share.html"),
    connectorPath: castConnectorPath
  });
  tvSharing = sharingService;
  app.once("before-quit", () => sharingService.stop());
  registerTvSharingIpc(ipcMain, () => shellWindow?.webContents.id, {
    listSources: () => sharingService.listSources(), getStatus: async () => sharingService.status(),
    start: request => sharingService.start(request), stop: async () => {
      sharingService.stop();
      try { await disconnectSamsungCast(castConnectorPath); }
      catch { return { state: "error", message: "Sharing has stopped. Open Windows Cast and choose Disconnect to finish disconnecting the TV." }; }
      return sharingService.status();
    }
  });
  const tvRemote = new SamsungRemote(join(app.getPath("userData"), "auth", "samsung-tv-token.bin"), safeStorage);
  app.once("before-quit", () => tvRemote.dispose());
  registerTvRemoteIpc(ipcMain, () => shellWindow?.webContents.id, {
    getTvStatus: () => tvRemote.getStatus(),
    connectTvRemote: () => tvRemote.connect(),
    sendTvKey: (key) => tvRemote.sendKey(key),
    mirrorDisplay: () => openMirrorPicker((uri) => electronShell.openExternal(uri))
  });
  const screenBrightness = new ScreenBrightnessService();
  ipcMain.handle("screen:brightness:get", (event, ...args) => {
    assertShellEvent(event);
    if (args.length !== 1 || !args[0] || typeof args[0] !== "object" || Array.isArray(args[0]) || Object.keys(args[0]).length) throw new Error("Invalid screen request");
    return screenBrightness.get();
  });
  ipcMain.handle("screen:brightness:set", (event, ...args) => {
    assertShellEvent(event);
    if (args.length !== 1) throw new Error("Invalid screen request");
    return screenBrightness.set(screenBrightnessRequestSchema.parse(args[0]).percent);
  });
  ipcMain.on("shell:close-ready", (event, ...rawArguments) => {
    assertShellEvent(event);
    if (rawArguments.length !== 1) throw new Error("Close readiness requires exactly one payload");
    const { ready } = shellCloseReadinessSchema.parse(rawArguments[0]);
    shellCloseReadyId = ready ? event.sender.id : undefined;
  });
  ipcMain.on("shell:close-result", (event, ...rawArguments) => {
    assertShellEvent(event);
    if (rawArguments.length !== 1) throw new Error("Close response requires exactly one payload");
    closeSaveCoordinator.respond(event.sender.id, shellCloseResultSchema.parse(rawArguments[0]));
  });
  voiceService = new VoiceService({
    bundledRuntimeDir: app.isPackaged ? join(process.resourcesPath, "voice-runtime") : undefined,
    scriptPath: app.isPackaged ? join(process.resourcesPath, "resources", "voice", "voice.ps1") : join(app.getAppPath(), "resources", "voice", "voice.ps1"),
    publish: state => { if (shellWindow && !shellWindow.isDestroyed()) shellWindow.webContents.send("voice:state", state); }
  });
  ipcMain.handle("voice:alexa", (event, ...args) => {
    assertShellEvent(event);
    if (args.length !== 1) throw new Error("Alexa requires one request.");
    const request = routineRequest.parse(args[0]);
    if (request.action === "save" || request.action === "forget") assertFreshUserActivation(hasRecentTrustedGesture);
    return alexa.run(request);
  });
  let runtimeInstall: Promise<void> | undefined;
  disposeVoiceIpc = registerVoiceIpc({ ipcMain, trust: assertShellEvent, service: voiceService,
    installRuntime: () => {
      assertFreshUserActivation(hasRecentTrustedGesture);
      if (runtimeInstall) return runtimeInstall;
      voiceService?.stop();
      const scriptRoot = app.isPackaged ? process.resourcesPath : app.getAppPath();
      runtimeInstall = new Promise<void>((resolveInstall, reject) => {
        const installer = spawn(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
          ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "RemoteSigned", "-File", join(scriptRoot, "scripts", "install-jarvis-runtime.ps1")],
          { windowsHide: true, stdio: "ignore" });
        installer.once("error", () => reject(new Error("Windows could not start voice setup.")));
        installer.once("close", code => code === 0 ? resolveInstall() : reject(new Error("Voice setup could not finish. Check the internet connection and retry.")));
      }).finally(() => { runtimeInstall = undefined; });
      return runtimeInstall;
    },
    openSettings: async () => { assertFreshUserActivation(hasRecentTrustedGesture); await electronShell.openExternal("ms-settings:sound"); }
  });
  powerMonitor.on("lock-screen", () => voiceService?.stop("Microphone stopped by Windows."));
  powerMonitor.on("lock-screen", () => { void jarvisChatService?.run({ action: "cancel" }); });
  disposeAskAiIpc = registerAskAiIpc({
    ipcMain, service: askAiService,
    trust: (event, channel) => { assertTrustedSender(senderIdFromEvent(event), channel, () => ({ shellId: shellWindow?.webContents.id, dockId: dockWindow?.webContents.id })); },
    openSetup: async () => { assertFreshUserActivation(hasRecentTrustedGesture); await electronShell.openExternal("https://platform.openai.com/api-keys"); }
  });
  ipcMain.handle("dock:get-snapshot", (event, ...rawArguments) => {
    if (!dockWindow || event.sender.id !== dockWindow.webContents.id) throw new Error("Untrusted IPC sender");
    if (rawArguments.length !== 1) throw new Error("Dock snapshot IPC requires exactly one payload envelope");
    const payload = rawArguments[0];
    if (typeof payload !== "object" || payload === null || Array.isArray(payload) || Object.keys(payload).length !== 0) {
      throw new Error("Dock snapshot IPC payload must be an empty object");
    }
    return getDockSnapshot();
  });
  registerPrivilegedIpcHandlers(ipcMain, () => ({
    shellId: shellWindow?.webContents.id,
    dockId: dockWindow?.webContents.id
  }), {
    getSnapshot,
    getDisplayMetrics,
    navigate,
    setEmbeddedLocalViewport: (viewport) => embeddedLocalAppsHost?.setViewport(viewport),
    updateSettings: (patch) => recoveryIpc.settingsUpdate(patch),
    activity: () => {
      displayOffRequested = false;
      lastTrustedActivityAt = Date.now();
    },
    choosePhotoFolder: () => recoveryIpc.photosChooseFolder(),
    listPhotos,
    getNews: () => recoveryIpc.newsGet(),
    refreshNews: () => recoveryIpc.newsRefresh(),
    refreshWeather: async () => {
      if (isRecoveryActive() || !weatherRefresh) throw new Error("Weather refresh is unavailable.");
      await weatherRefresh.refreshNow();
      return getSnapshot();
    },
    openNewsItem,
    listRecipes: () => recoveryIpc.recipesList(),
    getRecipeImage: (recipeId, action, previewUrl) => isRecoveryActive() ? { status: "no-image" } : recipeImageRuntime.get(recipeId, action, previewUrl),
    getRecipeImageSettings: () => recipeImageKeyStore.settings(),
    configureRecipeImageKey: (key) => {
      if (isRecoveryActive()) throw new Error("Recipe image key setup is unavailable in Safe Home.");
      settingsAccess.assertWriteEnabled();
      return recipeImageKeyStore.configure(key);
    },
    openRecipeImageSetup: () => openRecipeImageSetup(hasRecentTrustedGesture, (url) => electronShell.openExternal(url)),
    openRecipeSource,
    saveRecipe: (recipe) => recoveryIpc.recipesSave(recipe),
    saveRecipeFeedback: async (recipeId, feedback) => {
      if (isRecoveryActive()) throw new Error("Recipe notes are read-only in Safe Home.");
      settingsAccess.assertWriteEnabled();
      return recipeService.saveFeedback(recipeId, feedback);
    },
    deleteRecipe: (recipeId) => recoveryIpc.recipesDelete(recipeId),
    exportRecipes: () => recipeTransferService.exportRecipes(),
    restoreRecipes: async () => {
      if (isRecoveryActive()) throw new Error("Recipe restore is unavailable in Safe Home");
      settingsAccess.assertWriteEnabled();
      const restored = await recipeTransferService.restoreRecipes();
      if (restored.status === "restored") await recipeImageRuntime.prune().catch(() => undefined);
      await dashboardService.reprojectLocalSources();
      await boardRuntime.refreshFromSource();
      return restored;
    },
    setCookingWakeLock: (active) => cookingWakeLock.setActive(active),
    getHomeLayout: () => homeLayoutStore.get(),
    previewHomeLayout: (layout) => homeLayoutStore.preview(layout),
    commitHomeLayout: (layout, expectedLayoutVersion) => homeLayoutStore.commit(layout, expectedLayoutVersion),
    undoHomeLayout: (expectedLayoutVersion) => homeLayoutStore.undo(expectedLayoutVersion),
    resetHomeLayout: () => homeLayoutStore.reset(),
    getHomeWidgets: () => homeWidgetsStore.get(),
    saveHomeWidgets: (layout) => homeWidgetsStore.save(layout),
    retryService
  });
  registerInformationIpc({
    ipcMain,
    trust: (event, channel) => {
      assertTrustedSender(senderIdFromEvent(event), channel, () => ({
        shellId: shellWindow?.webContents.id,
        dockId: dockWindow?.webContents.id
      }));
    },
    operations: {
      getCalendarDetail: (request) => informationService.loadCalendarSnapshot(request),
      getTasksDetail: (request) => informationService.tasksSnapshot(request),
      applyInformationMutation: (request) => informationService.mutate(request),
      ...googleConnectionOperations,
      openGoogleSetupPage: async (page) => {
        assertFreshUserActivation(hasRecentTrustedGesture);
        await openGoogleSetupPage(page, (url) => electronShell.openExternal(url));
      },
      importGoogleCredentials: async () => {
        if (isRecoveryActive()) throw new Error("Google credential import is unavailable in Safe Home");
        settingsAccess.assertWriteEnabled();
        return googleDesktopCredentialsImportService.importCredentials();
      },
      openInformationProviderItem: async (itemId) => {
        assertFreshUserActivation(hasRecentTrustedGesture);
        const destination = informationService.providerItemDestination(itemId);
        if (!destination || !isAllowedInformationProviderDestination(destination)) throw new Error("INFORMATION_ITEM_NOT_LAUNCHABLE");
        assertFreshUserActivation(hasRecentTrustedGesture);
        await electronShell.openExternal(destination);
      }
    }
  });
  disposeBoardIpc = registerBoardIpc({
    ipcMain,
    trust: (event, channel) => {
      assertTrustedSender(senderIdFromEvent(event), channel, () => ({
        shellId: shellWindow?.webContents.id,
        dockId: dockWindow?.webContents.id
      }));
    },
    operations: {
      getBoard: () => boardService.refresh(),
      mutateBoard: (request) => boardService.mutate(request),
      getBoardScene: (sceneId) => boardService.loadScene({ sceneId }),
      saveBoardScene: (scene) => boardService.saveScene({ scene }),
      flushBoard: () => boardService.flush(),
      retryBoard: () => boardService.retry(),
      exportBoardBundle: (document) => boardTransfer.exportBundle(document),
      exportBoardImage: (request) => boardTransfer.exportImage(request)
    }
  });
  disposeHueIpc = registerHueIpc({
    ipcMain,
    trust: (event, channel) => {
      assertTrustedSender(senderIdFromEvent(event), channel, () => ({
        shellId: shellWindow?.webContents.id,
        dockId: dockWindow?.webContents.id
      }));
    },
    operations: hueService
  });
  disposeSpotifyIpc = registerSpotifyIpc({
    ipcMain,
    trust: (event, channel) => {
      assertTrustedSender(senderIdFromEvent(event), channel, () => ({
        shellId: shellWindow?.webContents.id,
        dockId: dockWindow?.webContents.id
      }));
    },
    operations: {
      getSpotifyConnection: () => spotifyService.getSpotifyConnection(),
      openSpotifyDeveloperDashboard: async () => {
        assertFreshUserActivation(hasRecentTrustedGesture);
        await electronShell.openExternal("https://developer.spotify.com/dashboard");
      },
      openSpotifyContent: (uri) => openSpotifyContent(uri, hasRecentTrustedGesture, url => electronShell.openExternal(url)),
      configureSpotifyClient: (clientId) => spotifyService.configureSpotifyClient(clientId),
      connectSpotify: () => spotifyService.connectSpotify(),
      cancelSpotifyConnect: () => spotifyService.cancelSpotifyConnect(),
      disconnectSpotify: () => spotifyService.disconnectSpotify(),
      refreshSpotify: () => spotifyService.refreshSpotify(),
      sendSpotifyCommand: (command) => spotifyService.sendSpotifyCommand(command),
      searchSpotify: (request) => spotifyService.searchSpotify(request),
      loadSpotifyPlaylists: (offset) => spotifyService.loadSpotifyPlaylists(offset),
      browseSpotifyCollection: request => spotifyService.browseSpotifyCollection(request),
      setSpotifySurface: async (surface) => spotifyService.setSpotifySurface(surface)
    }
  });
  disposeRobinhoodIpc = registerRobinhoodIpc({
    ipcMain,
    trust: (event, channel) => {
      assertTrustedSender(senderIdFromEvent(event), channel, () => ({
        shellId: shellWindow?.webContents.id,
        dockId: dockWindow?.webContents.id
      }));
    },
    operations: {
      getRobinhoodConnection: async () => robinhoodService.snapshot(),
      connectRobinhood: async () => {
        assertFreshUserActivation(hasRecentTrustedGesture);
        const connection = await robinhoodService.connect();
        const portfolio = robinhoodService.portfolioSnapshot();
        if (portfolio) {
          await dashboardService.acceptPortfolio(portfolio);
          providerCoordinator.setStatus("portfolio", { state: "live", updatedAt: portfolio.asOf });
        }
        broadcastSnapshot();
        return connection;
      },
      refreshRobinhood: async () => {
        await providerCoordinator.refresh("portfolio");
        return robinhoodService.snapshot();
      },
      disconnectRobinhood: async () => {
        const connection = await robinhoodService.disconnect();
        providerCoordinator.setStatus("portfolio", {
          state: "needs-action",
          updatedAt: dashboardService.snapshot().portfolio?.asOf ?? null,
          message: "Connect Robinhood in Settings"
        });
        broadcastSnapshot();
        return connection;
      }
    }
  });
  ipcMain.handle("audio:semantic", (event, ...rawArguments) => {
    if (rawArguments.length !== 1) throw new Error("Audio IPC requires exactly one payload envelope");
    audioRouter.route(event.sender.id, rawArguments[0]);
  });
  ipcMain.on("audio:status", (event, ...rawArguments) => {
    if (rawArguments.length !== 1) throw new Error("Audio status requires exactly one payload envelope");
    const status = audioHostStatusSchema.parse(rawArguments[0]);
    audioRouter.status(event.sender.id, status);
    serviceHealth = { ...serviceHealth, audioHost: status.status === "ready" ? "ok" : "failed" };
    broadcastSnapshot();
    audioRouter.clear("host-reset");
  });
  ipcMain.handle("transition:acknowledge", (event, ...rawArguments) => {
    if (event.sender.id !== shellWindow?.webContents.id) throw new Error("Untrusted transition sender");
    if (rawArguments.length !== 1) throw new Error("Transition acknowledgement requires exactly one payload envelope");
    providerTransitionCoordinator.acknowledge(providerTransitionAcknowledgementSchema.parse(rawArguments[0]));
  });
  qualificationRuntime.registerIpc(ipcMain);
}

function senderIdFromEvent(event: unknown): number {
  const sender = (event as { sender?: { id?: unknown } }).sender;
  if (typeof sender?.id !== "number") throw new Error("Untrusted IPC sender");
  return sender.id;
}

function assertShellEvent(event: unknown): void {
  if (!shellWindow || senderIdFromEvent(event) !== shellWindow.webContents.id) throw new Error("Untrusted IPC sender");
}

function assertTrustedEvent(event: unknown): void {
  const senderId = senderIdFromEvent(event);
  if (senderId !== shellWindow?.webContents.id && senderId !== dockWindow?.webContents.id) {
    throw new Error("Untrusted IPC sender");
  }
}

async function openNewsItem(newsItemId: string): Promise<void> {
  await openVerifiedNewsItem(newsItemId, {
    getNews: () => newsService.get(),
    isSafeMode: isRecoveryActive,
    hasRecentGesture: hasRecentTrustedGesture,
    openExternal: (url) => electronShell.openExternal(url)
  });
}

async function openRecipeSource(recipeId: string): Promise<void> {
  await openVerifiedRecipeSource(recipeId, {
    listRecipes: () => recipeService.list(),
    isSafeMode: isRecoveryActive,
    hasRecentGesture: hasRecentTrustedGesture,
    openExternal: (url) => electronShell.openExternal(url)
  });
}

async function navigate(moduleId: ModuleId): Promise<void> {
  const navigationGeneration = ++localAppNavigationGeneration;
  const rendererGeneration = shellRendererGeneration;
  invalidateInputWorkload("navigation");
  await boardRuntime.routeChanged(activeModule, moduleId);
  if (!canNavigateDuringRecovery(isRecoveryActive(), moduleId)) {
    showToday();
    return;
  }
  const embeddedLocalId = embeddedLocalAppIdSchema.safeParse(moduleId);
  if (embeddedLocalId.success) {
    if (navigationGeneration !== localAppNavigationGeneration || rendererGeneration !== shellRendererGeneration) return;
    const previousModule = activeModule;
    let routeCommitted = false;
    shellWindow?.webContents.send("embedded-local-app:status", { moduleId: embeddedLocalId.data, state: "loading" });
    await openLocalApplicationWhenReady({
      ready: provisioningInitialization ?? Promise.reject(new Error("LOCAL_APPS_NOT_INITIALIZED")),
      isCurrent: () => !quittingAfterRuntimeStop && navigationGeneration === localAppNavigationGeneration
        && rendererGeneration === shellRendererGeneration
        && activeModule === (routeCommitted ? embeddedLocalId.data : previousModule)
        && Boolean(shellWindow && !shellWindow.isDestroyed()),
      open: async () => {
        const localAppUrl = embeddedLocalId.data === "trafficLab"
          ? trafficLabRuntime?.getLaunchUrl()
          : pokemonGuideServer?.getLaunchUrl();
        if (!localAppUrl || !embeddedLocalAppsHost) throw new Error(embeddedLocalId.data === "trafficLab"
          ? "TRAFFIC_LAB_SERVER_UNAVAILABLE" : "POKEMON_GUIDE_SERVER_UNAVAILABLE");
        providerTransitionCoordinator.supersede();
        edgeLauncher?.terminate(activeModule);
        embeddedLocalAppsHost.hide();
        // Establish the host's active ID before the renderer can report its
        // viewport. Keep the previous route usable while startup is pending.
        const opening = embeddedLocalAppsHost.open(embeddedLocalId.data, localAppUrl);
        routeCommitted = true;
        activeModule = embeddedLocalId.data;
        shellWindow?.show();
        shellWindow?.focus();
        syncExternalDockVisibility();
        shellWindow?.webContents.send("shell:navigate", embeddedLocalId.data);
        broadcastSnapshot();
        await opening;
      },
      onError: () => shellWindow?.webContents.send("embedded-local-app:status", { moduleId: embeddedLocalId.data, state: "error" })
    });
    return;
  }
  if (moduleUsesShellWindow({ activeModule: moduleId, photoProvider: settings.photoProvider })) {
    const commitReturn = createEmbeddedLocalDepartureCommit(embeddedLocalAppsHost, (): void => {
      edgeLauncher?.terminate(activeModule);
      activeModule = moduleId;
      shellWindow?.show();
      shellWindow?.focus();
      syncExternalDockVisibility();
      shellWindow?.webContents.send("shell:navigate", moduleId);
      broadcastSnapshot();
    });
    if (shellWindow && !shellWindow.isVisible()) {
      const result = await providerTransitionCoordinator.run(
        { kind: "provider-return", moduleId, private: false },
        () => undefined,
        commitReturn
      );
      if (result.status !== "completed") throw new Error("Provider return was cancelled");
    } else commitReturn();
    return;
  }

  // Launchers verify their own executable/server. Unrelated installation checks
  // must not silently block a tool the user explicitly selected.
  if (moduleId === "chatgpt") {
    if (!chatGptLaunchDependencies) throw new Error("CHATGPT_DESKTOP_LAUNCH_UNAVAILABLE");
    await launchChatGptApplication(chatGptLaunchDependencies);
    return;
  }

  assertFreshUserActivation(hasRecentTrustedGesture);
  const route = edgeLaunchRouteFor(moduleId);
  if (!route) throw new Error("This provider is not configured");
  const previousExternalModule = activeModule;
  const result = await providerTransitionCoordinator.run({ kind: "provider-launch", moduleId, private: false }, async (signal) => {
    if (route.kind === "provider") {
      await edgeLauncher.launch(route.provider, getDockHeight(), signal);
      return;
    }
    if (route.kind === "browser") {
      await edgeLauncher.launchBrowser(getDockHeight(), signal);
    }
  }, createEmbeddedLocalDepartureCommit(embeddedLocalAppsHost, () => {
    if (previousExternalModule !== moduleId) edgeLauncher.terminate(previousExternalModule);
    activeModule = moduleId;
    shellWindow?.hide();
    syncExternalDockVisibility();
    broadcastSnapshot();
  }));
  if (result.status !== "completed") throw new Error("Provider launch was cancelled");
}

function isRecoveryActive(): boolean {
  return recoveryIsActive(migrationReadOnly, safeMode);
}

async function updateSettings(rawPatch: unknown): Promise<WallTouchSettings> {
  settings = await settingsAccess.update(rawPatch);
  newsService.bindFeed(settings.newsFeedUrl);
  if (settings.soundFeedback === "off") audioRouter.clear("host-reset");
  broadcastSnapshot();
  return settings;
}

async function choosePhotoFolder(): Promise<string | null> {
  const result = await dialog.showOpenDialog(shellWindow!, { properties: ["openDirectory"], title: "Choose the WallTouch photo folder" });
  if (result.canceled || !result.filePaths[0]) return null;
  settings = await settingsAccess.choosePhotoFolder(resolve(result.filePaths[0]));
  await dashboardService.reprojectLocalSources();
  broadcastSnapshot();
  return settings.photoFolder;
}

function showToday(): void {
  localAppNavigationGeneration += 1;
  void boardRuntime.routeChanged(activeModule, "today");
  edgeLauncher?.terminate(activeModule);
  embeddedLocalAppsHost?.hide();
  cookingWakeLock.clear();
  activeModule = "today";
  shellWindow?.show();
  shellWindow?.focus();
  shellWindow?.webContents.send("shell:navigate", "today");
  syncExternalDockVisibility();
  broadcastSnapshot();
}

function handleEdgeProcessExit(providerId: string): void {
  const moduleId: ModuleId | null = providerId === "trafficResearchLab"
    ? "trafficLab"
    : providerId === "pokemonGuide"
      ? "pokemon"
      : ["calendar", "tasks", "photos", "chatgpt", "robinhood", "edge"].includes(providerId)
        ? providerId as ModuleId
        : null;
  if (moduleId && activeModule === moduleId) showToday();
}

function registerLifecycleEvents(): void {
  informationSuspendListener = () => {
    voiceService?.stop("Microphone stopped by Windows.");
    void boardRuntime.suspend();
    void jarvisChatService?.run({ action: "cancel" });
    invalidateInputWorkload("suspend");
    audioRouter.clear("suspend");
    broadcastInteractionCancellation("suspend");
    cookingWakeLock.clear();
    hueRuntimeBinding?.suspend();
    spotifyRuntimeBinding?.suspend();
  };
  informationResumeListener = () => {
    weatherRefresh?.notifyResume();
    void informationRefreshLifecycle?.resume();
    void providerCoordinator.refresh("portfolio");
    void hueRuntimeBinding?.resume().catch((error) => {
      console.error("Unable to refresh Hue after resume.", error);
    });
    void spotifyRuntimeBinding?.resume().catch((error) => {
      console.error("Unable to refresh Spotify after resume.", error);
    });
  };
  powerMonitor.on("suspend", informationSuspendListener);
  powerMonitor.on("resume", informationResumeListener);
}

function registerInformationWindowLifecycle(window: BrowserWindow): () => void {
  const foreground = (): void => {
    weatherRefresh?.notifyResume();
    informationRefreshLifecycle?.setForeground(true);
    void providerCoordinator.refresh("portfolio");
  };
  const background = (): void => informationRefreshLifecycle?.setForeground(false);
  window.on("focus", foreground);
  window.on("restore", foreground);
  window.on("blur", background);
  window.on("minimize", background);
  return () => {
    window.removeListener("focus", foreground);
    window.removeListener("restore", foreground);
    window.removeListener("blur", background);
    window.removeListener("minimize", background);
  };
}

function startIdleMonitor(): void {
  setInterval(() => {
    const idleSeconds = powerMonitor.getSystemIdleTime();
    if (shouldRequestIdleDisplayOff({ displayOffMinutes: settings.displayOffMinutes, idleSeconds, cookingActive: cookingWakeLock.isActive(), displayOffRequested })) requestDisplayOff();
  }, 5000).unref();
}

function requestDisplayOff(): void {
  displayOffRequested = true;
  wakeGuardCoordinator.armForAppOwnedOff(concealForDisplayOff, () => {
    if (!displayWatchSupervisor?.send("OFF")) wakeGuardCoordinator.helperFailed();
  });
}

function concealForDisplayOff(): void {
  cookingWakeLock.clear();
  shellWindow?.showInactive();
  syncExternalDockVisibility();
  broadcastSnapshot();
}

function getSnapshot(): WallTouchSnapshot {
  const hueSnapshot = hueService.snapshot();
  const spotifySnapshot = projectSpotifyRuntime(spotifyService.snapshot());
  return wallTouchSnapshotSchema.parse({
    version: 1,
    settings,
    online: net.isOnline(),
    activeRoute: activeModule,
    recovery: migrationRecovery !== "none" ? migrationRecovery : safeMode ? "safe-home" : "none",
    services: serviceHealth,
    today: dashboardService.snapshot(),
    smartHome: hueSnapshot.smartHome,
    media: spotifySnapshot.media,
    board: boardService.snapshot(),
    applications: applicationCatalogSnapshot(),
    connections: {
      ...providerCoordinator.snapshot(),
      hue: hueConnectionStatus(hueSnapshot.connection),
      spotify: spotifySnapshot.connection
    }
  });
}

function broadcastSnapshot(): void {
  const snapshot = getSnapshot();
  if (shellWindow && !shellWindow.isDestroyed()) shellWindow.webContents.send("app:snapshot", snapshot);
  if (dockWindow && !dockWindow.isDestroyed()) dockWindow.webContents.send("dock:snapshot", getDockSnapshot());
}

function getDockSnapshot(): WallTouchDockSnapshot {
  return wallTouchDockSnapshotSchema.parse({ ...getSnapshot(), ...dockAccess.snapshot() });
}

function activateChatGptNavigation(): void {
  if (!edgeLauncher.terminatePrevious(activeModule, "chatgpt")) {
    throw new Error("PREVIOUS_EDGE_TERMINATION_FAILED");
  }
  embeddedLocalAppsHost?.hide();
  activeModule = "chatgpt";
  shellWindow?.hide();
  syncExternalDockVisibility();
  broadcastSnapshot();
}

function hasRecentTrustedGesture(): boolean {
  const age = Date.now() - lastTrustedActivityAt;
  return age >= 0 && age <= 5_000;
}

function getDockHeight(): number {
  const scale = screen.getPrimaryDisplay().scaleFactor || 1;
  return dockWindowHeightCssPx(scale);
}

function syncExternalDockVisibility(): void {
  if (!dockWindow || dockWindow.isDestroyed()) return;
  const shellVisible = Boolean(shellWindow && !shellWindow.isDestroyed() && shellWindow.isVisible());
  if (externalDockShouldBeVisible({ shellVisible, activeModule, photoProvider: settings.photoProvider })) dockWindow.showInactive();
  else dockWindow.hide();
}

function positionWindows(): void {
  const { bounds, workArea } = screen.getPrimaryDisplay();
  const dockHeight = getDockHeight();
  // The shell covers the taskbar; external apps and their dock still use the work area.
  shellWindow?.setBounds(bounds);
  dockWindow?.setBounds({ x: workArea.x, y: workArea.y + workArea.height - dockHeight, width: workArea.width, height: dockHeight });
}

function registerDisplayEvents(): void {
  if (displayEventsRegistered) return;
  displayEventsRegistered = true;
  const repositionThenPublish = (reason: "layout-change" | "display-change" | "dpi-change"): void => {
    qualificationLayoutVersion += 1;
    invalidateInputWorkload(reason);
    positionWindows();
    publishAllDisplayMetrics();
  };
  screen.on("display-added", () => repositionThenPublish("display-change"));
  screen.on("display-removed", () => repositionThenPublish("display-change"));
  screen.on("display-metrics-changed", (_event, _display, changedMetrics) => {
    repositionThenPublish(changedMetrics.includes("scaleFactor") ? "dpi-change" : "layout-change");
  });
}

function publishAllDisplayMetrics(): void {
  publishDisplayMetrics("shell");
  publishDisplayMetrics("dock");
}

function windowForRole(role: DisplayMetricsRole): BrowserWindow | null {
  return role === "shell" ? shellWindow : dockWindow;
}

function refreshDisplayMetrics(role: DisplayMetricsRole): DisplayMetricsSnapshot | null {
  const window = windowForRole(role);
  if (!window || window.isDestroyed()) return null;
  const update = displayMetricsTracker.update(role, window.getBounds(), screen.getAllDisplays(), displayLayoutVersion);
  if (update?.type === "invalidated") {
    sendInteractionCancellation(window, update.reason);
    return null;
  }
  if (update?.type === "metrics") {
    window.webContents.send("display:metrics", displayMetricsSnapshotSchema.parse(update.snapshot));
  }
  return displayMetricsTracker.current(role);
}

function publishDisplayMetrics(role: DisplayMetricsRole): void {
  refreshDisplayMetrics(role);
}

function getDisplayMetrics(role: DisplayMetricsRole): DisplayMetricsSnapshot {
  const snapshot = refreshDisplayMetrics(role);
  if (!snapshot) throw new Error("No authoritative display intersects the requesting window");
  return displayMetricsSnapshotSchema.parse(snapshot);
}

function broadcastInteractionCancellation(reason: Exclude<InteractionCancellationReason, "display-invalidated">): void {
  localAppNavigationGeneration += 1;
  if (shellWindow && !shellWindow.isDestroyed()) sendInteractionCancellation(shellWindow, reason);
  if (dockWindow && !dockWindow.isDestroyed()) sendInteractionCancellation(dockWindow, reason);
}

function publishWakeGeneration(role?: DisplayMetricsRole): void {
  const value = wakeGenerationSchema.parse(wakeGuardCoordinator.current());
  const publish = (window: BrowserWindow | null): void => {
    if (window && !window.isDestroyed()) window.webContents.send("interaction:wake-generation", value);
  };
  if (role === "shell") publish(shellWindow);
  else if (role === "dock") publish(dockWindow);
  else {
    publish(shellWindow);
    publish(dockWindow);
  }
}

async function startDisplayWatch(): Promise<void> {
  serviceHealth = { ...serviceHealth, displayWatcher: "recovering" };
  broadcastSnapshot();
  if (process.platform !== "win32") {
    serviceHealth = { ...serviceHealth, displayWatcher: "failed" };
    wakeGuardCoordinator.helperFailed();
    return;
  }
  try {
    const packageDirectory = app.isPackaged
      ? join(process.resourcesPath, "display-watch")
      : join(app.getAppPath(), "resources", "display-watch");
    const executablePath = await verifyDisplayWatchPackage(resolve(packageDirectory));
    const recordRouter = new DisplayWatchRecordRouter(wakeGuardCoordinator, () => {
      serviceHealth = { ...serviceHealth, displayWatcher: "ok" };
      broadcastSnapshot();
    });
    displayWatchSupervisor = new DisplayWatchSupervisor({
      executablePath,
      spawnChild: (path, args, options) => spawn(path, [...args], options),
      onRecord: (record) => recordRouter.handle(record),
      onGap: (reason) => {
        serviceHealth = { ...serviceHealth, displayWatcher: reason === "restart-exhausted" ? "failed" : "recovering" };
        broadcastSnapshot();
        wakeGuardCoordinator.helperFailed();
      },
      setTimer: (callback, delayMs) => setTimeout(callback, delayMs),
      clearTimer: (handle) => clearTimeout(handle as NodeJS.Timeout)
    });
    displayWatchSupervisor.start();
  } catch (error) {
    console.error("Display watcher unavailable; pointer input remains blocked.", error);
    displayWatchSupervisor = null;
    serviceHealth = { ...serviceHealth, displayWatcher: "failed" };
    broadcastSnapshot();
    wakeGuardCoordinator.helperFailed();
  }
}

async function retryService(service: RecoverableService): Promise<void> {
  if (service === "displayWatcher") {
    displayWatchSupervisor?.stop();
    displayWatchSupervisor = null;
    await startDisplayWatch();
    return;
  }
  serviceHealth = { ...serviceHealth, audioHost: "recovering" };
  audioRouter.hostGone();
  broadcastSnapshot();
  if (!audioWindow || audioWindow.isDestroyed()) throw new Error("Audio host is unavailable");
  audioWindow.reload();
}

function sendInteractionCancellation(window: BrowserWindow, reason: InteractionCancellationReason): void {
  window.webContents.send("interaction:cancel", interactionCancellationSchema.parse({ reason }));
}

async function listPhotos(): Promise<PhotoItem[]> {
  if (!settings.photoFolder) return [];
  return photoLibrary.list(settings.photoFolder);
}

function foundationTodaySnapshot(): TodaySnapshot {
  const resolved = Intl.DateTimeFormat().resolvedOptions();
  return todaySnapshotSchema.parse({
    generatedAt: new Date().toISOString(),
    locale: resolved.locale || "en-US",
    timeZone: resolved.timeZone || "UTC",
    weather: null,
    calendar: [],
    tasks: [],
    reminders: [],
    headlines: [],
    portfolio: null,
    photo: null,
    recipe: null,
    household: { summary: "No household activity", peopleHome: 0, lightsOn: 0 }
  });
}

function applicationCatalogSnapshot() {
  return applicationCatalogSnapshotSchema.parse({ applications: [...applicationCatalog, ...(customApplications?.catalog() ?? [])] });
}

function registerMediaProtocol(): void {
  protocol.handle("walltouch-media", async (request) => {
    try {
      const url = new URL(request.url);
      const boardResponse = await handleBoardMediaProtocolRequest(request.url, (id) => boardService.readMedia(id));
      if (boardResponse) return boardResponse;
      const recipeResponse = await handleRecipeImageProtocolRequest(request.url, (id) => recipeImageRuntime.read(id));
      if (recipeResponse) return recipeResponse;
      if (url.hostname === "spotify") {
        const payload = await readSpotifyArtworkCapability(spotifyArtworkCache, request.url);
        if (!payload) return new Response("Not found", { status: 404 });
        return new Response(Uint8Array.from(payload.bytes), {
          headers: { "Content-Type": payload.contentType, "Cache-Control": "private, max-age=300" }
        });
      }
      if (url.hostname !== "photo" || !settings.photoFolder) return new Response("Not found", { status: 404 });
      const token = url.pathname.replace(/^\//, "");
      const { data, contentType } = await photoLibrary.read(settings.photoFolder, token);
      return new Response(Uint8Array.from(data), { headers: { "Content-Type": contentType, "Cache-Control": "private, max-age=300" } });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
}

function logAppEvent(code: AppLogCode): void {
  void appLogger?.write(code).catch(() => undefined);
}
