import { RecipeFeedback, useRecipeFeedback, type RecipeFeedbackController } from "./RecipeFeedback";
import { paginateCookingSteps } from "./cookingPagination";
import { RecipeNutrition } from "./RecipeNutrition";
import "./cooking-view.css";
import { VoiceAssistant } from "./voice/VoiceAssistant";
import { TouchKeyboard } from "../shared/keyboard/TouchKeyboard";
import { useBlackout } from "../shared/interaction/useBlackout";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CloudOff,
  CookingPot,
  Download,
  ExternalLink,
  FolderOpen,
  Plus,
  RefreshCw,
  Settings as SettingsIcon,
  Soup,
  Trash2,
  Upload,
  Wifi,
  X
} from "lucide-react";
import { TvRemoteView } from "./destinations/TvRemoteView";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type JSX } from "react";
import { flushSync } from "react-dom";
import { installCloseSaveGuard } from "./closeSaveGuard";
import { flushStudioHomeBoard } from "./today/compositions/concepts/studioBoardSession";
import {
  defaultSettings,
  newsFeedUrlSchema,
  recipeInputSchema,
  type HomeLayoutState,
  type ModuleId,
  type NewsSnapshot,
  type PhotoItem,
  type Recipe,
  type RecipeImageResult,
  type RecipeInput,
  type RecoverableService,
  type RendererSettingsPatch,
  type ShellApi,
  type ColorScheme,
  type WallTouchSettings,
  type WallTouchSnapshot
} from "../../shared/contracts";
import { canonicalHomeLayout, homeModuleIds, qualificationLayoutFixtures, type HomeLayoutV1, type HomeModuleId } from "../../shared/homeLayout";
import type { HomeCalendarTarget } from "../../shared/homeWidgets";
import { dateOnlySchema } from "../../shared/information";
import { buildIdentity, buildProfile } from "../../shared/buildProfile";
import { featureFlagsFor } from "../../shared/featureFlags";
import { DockBar } from "../shared/DockBar";
import { dockModules, moduleMeta } from "../shared/moduleMeta";
import { Pressable } from "../shared/interaction/Pressable";
import { SegmentedSelection } from "../shared/interaction/SegmentedSelection";
import { PhotosView } from "./photos/PhotosView";
import { useHomePhotoCycle } from "./photos/useHomePhotoCycle";
import { Toggle } from "../shared/interaction/Toggle";
import { minimumTargetCssPx } from "../shared/interaction/definition";
import { PortraitShell, type PortraitArrangeSession, type PortraitOrientation } from "./app/PortraitShell";
import { recipeImageKey } from "./recipeImageState";
import { buildIngredientCatalog, filterRecipes } from "./recipeLibrary";
import { RecipeIngredientPicker, useSavedRecipeIngredients } from "./RecipeIngredientPicker";
import { RecipeImageReplacement } from "./RecipeImageReplacement";
import "./recipe-library.css";
import { AskAiView } from "./destinations/AskAiView";
import { RecipeImageSettings } from "./settings/RecipeImageSettings";
import { DisplayIdleSettings } from "./settings/DisplayIdleSettings";
import { recipeImageStateCopy } from "./today/modules/TodayModules";
import { InstrumentationSurface } from "./diagnostics/InstrumentationSurface";
import { useTouchTrialRuntimeBinding } from "./diagnostics/useTouchTrialRuntimeBinding";
import { TransitionCoordinator } from "../shared/interaction/TransitionCoordinator";
import { emitSemanticAudio, isSoundChoicePatch } from "../shared/interaction/semanticAudio";
import { ThemePicker, type AppearanceDraft, type CandidateState } from "./settings/ThemePicker";
import { TouchEffectsSettings } from "./settings/TouchEffectsSettings";
import { TouchEffectsLayer } from "../shared/interaction/TouchEffectsLayer";
import type { ReadyThemePreviewPackage } from "./settings/ThemePreview";
import { GoogleConnectionTile } from "./settings/GoogleConnectionTile";
import { InstallationReview } from "./settings/InstallationReview";
import type { GoogleSelectionOption } from "./settings/GoogleSelections";
import { HueSettings } from "./settings/HueSettings";
import type { HueRuntimeSnapshot } from "../../shared/hue";
import { SpotifySettings } from "./settings/SpotifySettings";
import { GoogleSettingsShortcut, SettingsNavigation, type SettingsSectionId } from "./settings/SettingsNavigation";
import type { SpotifyDevice, SpotifyPlaybackDevice, SpotifyRuntimeSnapshot, SpotifySurface } from "../../shared/spotify";
import type { RobinhoodConnectionSnapshot } from "../../shared/robinhood";
import { RobinhoodSettings } from "./settings/RobinhoodSettings";
import type { ThemeAssetHandle, ThemeAssetLoaderLike, ThemeAssetSurface } from "./design/themeAssetLoader";
import { RetainedThemeSurface } from "./design/ThemeSurfaceLayer";
import { packageForTheme, type RuntimeThemeComposition } from "./design/runtimeThemeComposition";
import { afterTwoAnimationFrames, isTodayProofFixture, parseQualificationCaptureState, parseQualificationPerformanceState, qualificationProofClock, qualificationTodaySnapshot, type QualificationCaptureState } from "./design/qualificationCapture";
import { performanceLatch } from "./design/performanceLatch";
import { themeCatalog, type VisualThemeId } from "../../shared/themeContracts";
import { addToHome, dragTarget, legalDestinations, moveItem, moveToOrigin, removeItem, resetLayout, resizeItem, type GridCellSize, type GridOrigin, type LayoutActionResult, type MoveDirection } from "./home/layoutEngine";
import { formatAddAnnouncement, formatAddedAnnouncement, formatConflictAnnouncement, formatMovedAnnouncement, formatRejectedAnnouncement, formatRemovedAnnouncement, formatResetAnnouncement, formatResizedAnnouncement, formatSavedAnnouncement, formatSelectedAnnouncement, formatWriteFailureAnnouncement, type ArrangeFailure } from "./home/ArrangeHome";
import type { ProvisioningSnapshot } from "../../shared/provisioning";
import { ProvisioningView } from "./setup/ProvisioningView";
import { CocktailMatrix } from "./cocktails/CocktailMatrix";
import { FruitNinja } from "./fruitNinja/FruitNinja";
import { MusicDJStudio } from "./dj/DJStudio";
import { AppsShelf } from "./destinations/AppsShelf";
import { StageDestinationView } from "./destinations/StageDestinationView";
import { HomeControlView } from "./destinations/HomeControlView";
import { SpotifyMediaView, type SpotifyMediaEntryRequest } from "./destinations/SpotifyMediaView";
import { PortfolioRoute } from "./destinations/PortfolioRoute";
import { EmbeddedLocalApp } from "./destinations/EmbeddedLocalApp";
import { BoardView, type BoardPinSources } from "./board/BoardView";
import { CalendarRoute, type CalendarRouteCallbacks, type CalendarRouteMode } from "./information/CalendarRoute";
import { TasksRoute, type InformationFocus, type TasksRouteCallbacks, type TasksRouteMode } from "./information/TasksRoute";
import type { CalendarDetailSnapshot, GoogleConnectionSnapshot, InformationMutationRequest, TasksDetailSnapshot } from "../../shared/information";
import type { EmbeddedLocalAppId, EmbeddedLocalAppStatus } from "../../shared/embeddedLocalApps";

declare const __WALLTOUCH_BUILD_PROFILE__: string | undefined;
function qualificationControllerEnabled(): boolean {
  return typeof __WALLTOUCH_BUILD_PROFILE__ === "string"
    ? __WALLTOUCH_BUILD_PROFILE__ === "qualification"
    : buildProfile === "qualification";
}

const initialSnapshot: WallTouchSnapshot = {
  version: 1,
  settings: defaultSettings,
  online: navigator.onLine,
  activeRoute: "today",
  recovery: "none",
  services: { displayWatcher: "recovering", audioHost: "recovering" },
  today: { generatedAt: "2026-09-01T00:00:00.000Z", locale: "en-US", timeZone: "UTC", weather: null, calendar: [], tasks: [], reminders: [], headlines: [], portfolio: null, photo: null, recipe: null, household: { summary: "No household activity", peopleHome: 0, lightsOn: 0 } },
  smartHome: { bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] },
  media: { currentItem: null, playbackState: "stopped", progressSeconds: 0, volumePercent: 0, queuePreview: [], selectedDevice: null, savedContent: [] },
  board: { document: { version: 1, pages: [{ id: "page-default", title: "Board", createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z" }], items: [] }, dirty: false, recovery: "none" },
  applications: { applications: [] },
  connections: { weather: disconnected(), news: disconnected(), calendar: disconnected(), tasks: disconnected(), portfolio: disconnected(), photos: disconnected(), hue: disconnected(), spotify: disconnected() }
};

const unavailableNews: NewsSnapshot = {
  items: [],
  updatedAt: null,
  stale: true,
  error: "No cached briefing is available yet. Refresh when WallTouch is online."
};

const emptyTasksDetail: TasksDetailSnapshot = {
  generatedAt: "2026-09-01T00:00:00.000Z",
  tasks: [],
  reminders: [],
  taskLists: [],
  checklists: [],
  checklistItems: [],
  total: 0
};

const emptyCalendarDetail: CalendarDetailSnapshot = {
  generatedAt: "2026-09-01T00:00:00.000Z",
  events: [],
  calendars: [],
  total: 0
};

function disconnected() {
  return { state: "disconnected" as const, updatedAt: null };
}

function connectionFromHue(runtime: HueRuntimeSnapshot): WallTouchSnapshot["connections"]["hue"] {
  const { state, updatedAt, message } = runtime.connection;
  const projectedState = state === "connected"
    ? "live" as const
    : state === "discovering" || state === "pairing"
      ? "connecting" as const
      : state === "offline"
        ? "offline" as const
        : state === "error"
          ? "error" as const
          : "needs-action" as const;
  return { state: projectedState, updatedAt, ...(message ? { message } : {}) };
}

function reconcileHueConnection(
  current: HueRuntimeSnapshot["connection"],
  published: WallTouchSnapshot["connections"]["hue"]
): HueRuntimeSnapshot["connection"] {
  const shared = { updatedAt: published.updatedAt, message: published.message ?? null };
  if (published.state === "live") return { ...current, ...shared, state: "connected", linkButtonDeadline: null };
  if (published.state === "offline" || published.state === "stale") return { ...current, ...shared, state: "offline", linkButtonDeadline: null };
  if (published.state === "error") return { ...current, ...shared, state: "error", linkButtonDeadline: null };
  return current;
}

function connectionFromSpotify(runtime: SpotifyRuntimeSnapshot): WallTouchSnapshot["connections"]["spotify"] {
  const { state, updatedAt, message } = runtime.connection;
  const projectedState = state === "connected"
    ? "live" as const
    : state === "authorizing"
      ? "connecting" as const
      : state === "offline"
        ? "offline" as const
        : state === "error"
          ? "error" as const
          : "needs-action" as const;
  return { state: projectedState, updatedAt, ...(message ? { message } : {}) };
}

function reconcileSpotifyConnection(
  current: SpotifyRuntimeSnapshot["connection"],
  published: WallTouchSnapshot["connections"]["spotify"]
): SpotifyRuntimeSnapshot["connection"] {
  if (current.state === "authorizing" && (published.state === "connecting" || published.state === "needs-action")) return current;
  if ((current.state === "premium-required" || current.state === "access-denied") && published.state === "needs-action") return current;
  if (!current.clientIdConfigured && published.state === "needs-action") return current;
  const shared = { updatedAt: published.updatedAt, message: published.message ?? null, authorizationExpiresAt: null };
  if (published.state === "live" && current.account) return { ...current, ...shared, state: "connected", clientIdConfigured: true };
  if (published.state === "offline" || published.state === "stale") return { ...current, ...shared, state: "offline", clientIdConfigured: true };
  if (published.state === "error") return { ...current, ...shared, state: "error", clientIdConfigured: true };
  if (published.state === "disconnected") return current.clientIdConfigured
    ? { ...current, ...shared, state: "needs-action", account: null }
    : { ...current, ...shared, state: "unconfigured", clientIdConfigured: false, account: null };
  if (published.state === "needs-action") return { ...current, ...shared, state: "needs-action", clientIdConfigured: true };
  return current;
}

function reconcileSpotifyDevices(
  current: SpotifyRuntimeSnapshot,
  published: WallTouchSnapshot["media"]
): { readonly devices: SpotifyDevice[]; readonly selectedDevice: SpotifyPlaybackDevice | null } {
  const enrichSelected = (device: NonNullable<WallTouchSnapshot["media"]["selectedDevice"]>): SpotifyPlaybackDevice => {
    const known = device.id === null
      ? current.media.selectedDevice?.id === null && current.media.selectedDevice.name === device.name
        ? current.media.selectedDevice
        : undefined
      : current.devices.find(({ id }) => id === device.id)
        ?? current.media.devices.find(({ id }) => id === device.id)
        ?? (current.media.selectedDevice?.id === device.id ? current.media.selectedDevice : undefined);
    return {
      ...device,
      kind: known?.kind ?? "other",
      restricted: device.restricted ?? known?.restricted ?? false,
      supportsVolume: device.supportsVolume ?? known?.supportsVolume ?? false,
      volumePercent: device.active ? published.volumePercent : known?.volumePercent ?? null
    };
  };
  const enrichDevice = (device: NonNullable<WallTouchSnapshot["media"]["devices"]>[number]): SpotifyDevice => ({
    ...enrichSelected(device),
    id: device.id
  });
  const devices = published.devices === undefined ? [...current.devices] : published.devices.map(enrichDevice);
  const selectedDevice = published.selectedDevice === null
    ? null
    : published.selectedDevice.id === null
      ? enrichSelected(published.selectedDevice)
      : devices.find(({ id }) => id === published.selectedDevice?.id) ?? enrichSelected(published.selectedDevice);
  return { devices, selectedDevice };
}

function newsFromToday(snapshot: WallTouchSnapshot): NewsSnapshot {
  const status = snapshot.connections.news;
  return {
    items: snapshot.today.headlines.map((headline) => ({ ...headline })),
    updatedAt: status.updatedAt ?? snapshot.today.generatedAt,
    stale: status.state !== "live",
    ...(status.message ? { error: status.message } : {})
  };
}

const demoRecipes: Recipe[] = [
  {
    id: "demo-lemon-chicken",
    title: "Weeknight lemon chicken",
    description: "A straightforward skillet dinner with a bright pan sauce.",
    minutes: 35,
    servings: 4,
    ingredients: ["4 chicken cutlets", "1 lemon", "2 cloves garlic", "1 cup chicken stock", "2 tablespoons butter"],
    steps: [
      "Pat the chicken dry, season it, and sear it until browned on both sides.",
      "Lower the heat, add garlic, then pour in the stock and lemon juice.",
      "Simmer until cooked through and finish the sauce with butter."
    ],
    sourceUrl: "",
    updatedAt: "2026-08-27T12:00:00.000Z"
  }
];

function qualificationLayout(fixture: QualificationCaptureState["layoutFixture"]): HomeLayoutV1 {
  return qualificationLayoutFixtures[fixture];
}

const semanticControlsContext = createContext(false);
const allRuntimeThemeIds = Object.freeze(themeCatalog.map((theme) => theme.id));

function ActionButton(props: ButtonHTMLAttributes<HTMLButtonElement>): JSX.Element {
  return useContext(semanticControlsContext) ? <Pressable {...props} /> : <button {...props} />;
}

export interface AppProps {
  /** Browser-only initial data; the native shell always owns its snapshot. */
  readonly browserSnapshot?: WallTouchSnapshot;
  readonly themeAssetLoader?: ThemeAssetLoaderLike;
  readonly runtimeThemeComposition?: RuntimeThemeComposition | null;
  readonly installedRuntimeThemes?: readonly VisualThemeId[];
}

interface AppearanceTransitionSurface {
  readonly fromTheme: AppearanceDraft["visualTheme"];
  readonly toTheme: AppearanceDraft["visualTheme"];
  readonly fromSurfaces: ThemeAssetHandle["surfaces"];
  readonly toSurfaces: ThemeAssetHandle["surfaces"];
}

interface ArrangeSessionState {
  readonly generation: number;
  readonly entryState: HomeLayoutState;
  readonly draft: HomeLayoutV1;
  readonly selectedModuleId: HomeModuleId | null;
  readonly addingModuleId: Exclude<HomeModuleId, "today"> | null;
  readonly legalAddDestinations: readonly GridOrigin[];
  readonly announcement: string;
  readonly failure: ArrangeFailure;
  readonly busy: boolean;
  readonly conflictDraft: HomeLayoutV1 | null;
}

const localHomeLayoutState: HomeLayoutState = {
  layout: canonicalHomeLayout,
  layoutVersion: 0,
  undoAvailableUntilMs: null,
  recovery: "none"
};

export function App({ themeAssetLoader, runtimeThemeComposition = null, installedRuntimeThemes = allRuntimeThemeIds, browserSnapshot }: AppProps = {}): JSX.Element {
  const desktopApi = window.wallTouch;
  const launchParameters = new URLSearchParams(window.location.search);
  const repairRequested = Boolean(desktopApi && launchParameters.get("repair") === "1");
  const safeRecoveryActive = launchParameters.get("safe") === "1";
  const startupSnapshot = !desktopApi && browserSnapshot ? browserSnapshot : initialSnapshot;
  const [snapshot, setSnapshot] = useState(startupSnapshot);
  const [renderedAppearance, setRenderedAppearance] = useState<AppearanceDraft>({ visualTheme: startupSnapshot.settings.visualTheme, colorScheme: startupSnapshot.settings.colorScheme, motionLevel: startupSnapshot.settings.motionLevel });
  const renderedAppearanceRef = useRef(renderedAppearance);
  const [candidateState, setCandidateState] = useState<CandidateState>({ status: "ready", theme: startupSnapshot.settings.visualTheme, generation: 0 });
  const [readyPreviewHandle, setReadyPreviewHandle] = useState<ThemeAssetHandle | null>(null);
  const candidateStateRef = useRef(candidateState);
  const [appearanceTransition, setAppearanceTransition] = useState<AppearanceTransitionSurface | null>(null);
  const [committedThemeSurfaces, setCommittedThemeSurfaces] = useState<readonly ThemeAssetSurface[]>([]);
  const [qualificationCaptureState, setQualificationCaptureState] = useState<QualificationCaptureState | null>(null);
  const [sceneTransitionSuspended, setSceneSuspended] = useState(false);
  const blackout = useBlackout();
  const sceneSuspended = sceneTransitionSuspended || blackout;
  const candidateGeneration = useRef(0);
  const candidateHandle = useRef<ThemeAssetHandle | null>(null);
  const pendingAppearanceHandle = useRef<ThemeAssetHandle | null>(null);
  const currentAppearanceHandle = useRef<ThemeAssetHandle | null>(null);
  const retiringAppearanceHandle = useRef<ThemeAssetHandle | null>(null);
  const pendingAppearanceDraft = useRef<AppearanceDraft | null>(null);
  const appearancePhase = useRef<"idle" | "persisting" | "transitioning">("idle");
  const appearanceConcealed = useRef(false);
  const appearanceConcealGeneration = useRef(0);
  const appearanceInitialized = useRef(false);
  const interruptedCurrentTheme = useRef(false);
  const mounted = useRef(true);
  const appearanceTransitionTimer = useRef<number | null>(null);
  const appearanceRetireWatchdog = useRef<number | null>(null);
  const appearanceRetireFrame = useRef<number | null>(null);
  const qualificationCaptureGeneration = useRef(0);
  const finalizeAppearanceNow = useRef<(() => void) | null>(null);
  const pendingAppearanceRetirement = useRef<(() => void) | null>(null);
  const [active, setActive] = useState<ModuleId>(repairRequested ? "settings" : "today");
  const spotifyEntrySequence = useRef(0);
  const [spotifyEntryRequest, setSpotifyEntryRequest] = useState<SpotifyMediaEntryRequest | undefined>();
  const [embeddedLocalStatuses, setEmbeddedLocalStatuses] = useState<Record<EmbeddedLocalAppId, EmbeddedLocalAppStatus["state"]>>({ trafficLab: "loading", pokemon: "loading" });
  const activeRef = useRef<ModuleId>(repairRequested ? "settings" : "today");
  const pendingNavigation = useRef<{ moduleId: ModuleId } | null>(null);
  const [settingsFocus, setSettingsFocus] = useState<SettingsSectionId | null>(null);
  const boardBeforeLeave = useRef<(() => Promise<boolean>) | null>(null);
  const [boardEntry, setBoardEntry] = useState<{ pageId: string; sceneId: string } | null>(null);
  const cancelBoardBeforeLeave = useRef<(() => void) | null>(null);
  const [homeLayoutState, setHomeLayoutState] = useState<HomeLayoutState>(localHomeLayoutState);
  const [undoNow, setUndoNow] = useState(() => Date.now());
  const homeLayoutStateRef = useRef<HomeLayoutState>(localHomeLayoutState);
  const [arrangeSession, setArrangeSession] = useState<ArrangeSessionState | null>(null);
  const arrangeSessionRef = useRef<ArrangeSessionState | null>(null);
  const arrangeGeneration = useRef(0);
  const previewGeneration = useRef(0);
  const homeLayoutReadGeneration = useRef(0);
  const doneGuard = useRef(false);
  const [news, setNews] = useState<NewsSnapshot>(unavailableNews);
  const [selectedNewsItem, setSelectedNewsItem] = useState<NewsSnapshot["items"][number] | null>(null);
  const [recipeFocus, setRecipeFocus] = useState<string | null>(null);
  const pendingHomeTasks = useRef(new Set<string>());
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [photosLoading, setPhotosLoading] = useState(false);
  const [photosLoadError, setPhotosLoadError] = useState(false);
  const [photoPickerBusy, setPhotoPickerBusy] = useState(false);
  const photoPickerPending = useRef(false);
  const photosLoadGeneration = useRef(0);
  const homePhoto = useHomePhotoCycle({
    photos,
    initialPhotoId: snapshot.today.photo?.id,
    intervalSeconds: snapshot.settings.ambientPhotoSeconds,
    active: active === "today" && !isTodayProofFixture(qualificationCaptureState),
    suspended: sceneSuspended,
    libraryKey: snapshot.settings.photoFolder
  });
  const [recipes, setRecipes] = useState<Recipe[]>(() => window.wallTouch ? [] : demoRecipes);
  const recipeFeedback = useRecipeFeedback(setRecipes);
  const [recipesLoadError, setRecipesLoadError] = useState<string | null>(null);
  const [recipeImages, setRecipeImages] = useState<Readonly<Record<string, RecipeImageResult>>>({});
  const recipeImageRequests = useRef(new Set<string>());
  const recipeImageGeneration = useRef(0);
  const latestRecipeImageKeys = useRef(new Map<string, string>());
  const [tasksDetail, setTasksDetail] = useState<TasksDetailSnapshot>(emptyTasksDetail);
  const [tasksMode, setTasksMode] = useState<TasksRouteMode>("tasks");
  const [tasksFocus, setTasksFocus] = useState<InformationFocus | null>(null);
  const [tasksBusyOperation, setTasksBusyOperation] = useState<string | null>(null);
  const [tasksLoadError, setTasksLoadError] = useState<string | null>(null);
  const [boardInformationSources, setBoardInformationSources] = useState<Pick<BoardPinSources, "tasks" | "reminders">>({ tasks: [], reminders: [] });
  const tasksLoadGeneration = useRef(0);
  const [calendarDetail, setCalendarDetail] = useState<CalendarDetailSnapshot>(emptyCalendarDetail);
  const [calendarMode, setCalendarMode] = useState<CalendarRouteMode>("month");
  const [calendarMonth, setCalendarMonth] = useState(() => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`; });
  const [calendarFocus, setCalendarFocus] = useState<string | null>(null);
  const [calendarSelectedDate, setCalendarSelectedDate] = useState<string | undefined>(undefined);
  const [calendarCreateRequestNonce, setCalendarCreateRequestNonce] = useState<number | undefined>(undefined);
  const calendarCreateSequence = useRef(0);
  const [calendarDetailReady, setCalendarDetailReady] = useState(false);
  const [calendarBusyOperation, setCalendarBusyOperation] = useState<string | null>(null);
  const [calendarLoadError, setCalendarLoadError] = useState<string | null>(null);
  const calendarLoadGeneration = useRef(0);
  const [googleConnection, setGoogleConnection] = useState<GoogleConnectionSnapshot | null>(null);
  const [googleConnectionLoadState, setGoogleConnectionLoadState] = useState<"idle" | "loading" | "ready" | "error">(desktopApi ? "loading" : "idle");
  const [googleCalendars, setGoogleCalendars] = useState<readonly GoogleSelectionOption[] | null>(null);
  const [googleTaskLists, setGoogleTaskLists] = useState<readonly GoogleSelectionOption[] | null>(null);
  const [hueRuntime, setHueRuntime] = useState<HueRuntimeSnapshot | null>(null);
  const [hueConnectionLoadState, setHueConnectionLoadState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [spotifyRuntime, setSpotifyRuntime] = useState<SpotifyRuntimeSnapshot | null>(null);
  const [quickSettingsVisible, setQuickSettingsVisible] = useState(false);
  const acceptedSpotifyHealth = useRef<WallTouchSnapshot["connections"]["spotify"] | null>(null);
  const [spotifyConnectionLoadState, setSpotifyConnectionLoadState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [robinhoodConnection, setRobinhoodConnection] = useState<RobinhoodConnectionSnapshot | null>(null);
  const [robinhoodConnectionLoadState, setRobinhoodConnectionLoadState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [notice, setNotice] = useState<string | null>(null);
  const registerBoardBeforeLeave = useCallback((handler: () => Promise<boolean>, cancel?: () => void): (() => void) => {
    boardBeforeLeave.current = handler;
    cancelBoardBeforeLeave.current = cancel ?? null;
    return () => {
      if (boardBeforeLeave.current === handler) {
        boardBeforeLeave.current = null;
        cancelBoardBeforeLeave.current = null;
      }
    };
  }, []);
  const prepareBoardDeparture = useCallback(async (): Promise<boolean> => {
    try {
      const studioSaved = await flushStudioHomeBoard();
      const boardSaved = studioSaved && (boardBeforeLeave.current ? await boardBeforeLeave.current() : activeRef.current !== "board");
      if (boardSaved) {
        setNotice(null);
        return true;
      }
    } catch {
      // A rejected save must never unmount the renderer's remaining drafts.
    }
    setNotice("Board is still open because your changes could not be saved. Retry saving before leaving.");
    return false;
  }, []);
  useEffect(() => {
    // Older browser previews/test fixtures do not expose the native close protocol.
    if (!desktopApi?.onCloseRequested || !desktopApi.onCloseCancelled || !desktopApi.respondToCloseRequest) return;
    return installCloseSaveGuard(desktopApi, prepareBoardDeparture, document.body, setNotice, () => cancelBoardBeforeLeave.current?.());
  }, [desktopApi, prepareBoardDeparture]);
  const [provisioning, setProvisioning] = useState<ProvisioningSnapshot | null>(null);
  const [provisioningPhase, setProvisioningPhase] = useState<"demo" | "loading" | "failed" | "home" | "setup">(desktopApi ? "loading" : "demo");
  const [provisioningMode, setProvisioningMode] = useState<"firstRun" | "repair">(repairRequested ? "repair" : "firstRun");
  const [installationReviewOpen, setInstallationReviewOpen] = useState(repairRequested);
  const [installationReviewBusy, setInstallationReviewBusy] = useState(false);
  const initialProvisioningRequest = useRef<Promise<ProvisioningSnapshot> | null>(null);
  const [startupState, setStartupState] = useState<"pending" | "ready" | "failed">(desktopApi ? "pending" : "ready");
  const startupRead = useRef<Promise<WallTouchSnapshot> | null>(null);
  const [portraitOrientation, setPortraitOrientation] = useState<PortraitOrientation>(() => window.wallTouch ? "pending" : "portrait");
  const [wallClock, setWallClock] = useState(() => new Date());
  const transitionCoordinator = useRef(new TransitionCoordinator());
  const closeInstallationReview = useCallback(() => {
    setInstallationReviewOpen(false);
    setProvisioningPhase("home");
  }, []);

  const loadProvisioning = useCallback(async (force = false): Promise<void> => {
    const api = window.wallTouch;
    if (!api) return;
    setProvisioningPhase("loading");
    try {
      if (force || !initialProvisioningRequest.current) initialProvisioningRequest.current = api.getProvisioning();
      const next = await initialProvisioningRequest.current;
      setProvisioning(next);
      setProvisioningPhase(!next.ready || repairRequested ? "setup" : "home");
    } catch {
      setProvisioningPhase("failed");
    }
  }, [repairRequested]);

  useEffect(() => {
    if (!desktopApi) return;
    if (!initialProvisioningRequest.current) initialProvisioningRequest.current = desktopApi.getProvisioning();
    void initialProvisioningRequest.current.then((next) => {
      setProvisioning(next);
      setProvisioningPhase(!next.ready || repairRequested ? "setup" : "home");
    }).catch(() => setProvisioningPhase("failed"));
  }, [desktopApi, repairRequested]);
  const commitActive = useCallback((moduleId: ModuleId): void => {
    activeRef.current = moduleId;
    setActive(moduleId);
  }, []);
  const transitionUi = useCallback((kind: "route" | "sheet", commit: () => void) => {
    return transitionCoordinator.current.transition({
      kind,
      // Internal navigation retains the outgoing screen until commit. A solid
      // viewport cover here produced a blank flash on every route/sheet change.
      conceal: () => {},
      reducedMotion: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
      safeMode: new URLSearchParams(window.location.search).get("safe") === "1",
      commit: () => flushSync(() => {
        commit();
      })
    });
  }, []);
  const emitAudio = (event: "commit" | "failure" | "swipe"): void => {
    emitSemanticAudio(window.wallTouch, event);
  };

  const publishHomeLayoutState = useCallback((next: HomeLayoutState): void => {
    homeLayoutStateRef.current = next;
    setHomeLayoutState(next);
  }, []);
  const publishArrangeSession = useCallback((next: ArrangeSessionState | null): void => {
    arrangeSessionRef.current = next;
    setArrangeSession(next);
  }, []);
  const focusArrangeEntry = useCallback((): void => {
    queueMicrotask(() => document.querySelector<HTMLElement>('[data-arrange-home-slot="entry"] button')?.focus());
  }, []);
  const cancelArrange = useCallback((restoreFocus = true): void => {
    const hadSession = arrangeSessionRef.current !== null;
    arrangeGeneration.current += 1;
    previewGeneration.current += 1;
    homeLayoutReadGeneration.current += 1;
    doneGuard.current = false;
    if (hadSession) publishArrangeSession(null);
    if (restoreFocus && hadSession) focusArrangeEntry();
  }, [focusArrangeEntry, publishArrangeSession]);

  const startArrange = useCallback(async (): Promise<void> => {
    if (!await prepareBoardDeparture()) return;
    const generation = ++arrangeGeneration.current;
    homeLayoutReadGeneration.current += 1;
    previewGeneration.current += 1;
    doneGuard.current = false;
    const open = (state: HomeLayoutState): void => {
      if (generation !== arrangeGeneration.current || !mounted.current || activeRef.current !== "today") return;
      publishHomeLayoutState(state);
      if (state.recovery === "safe-home" || state.recovery === "newer-version") {
        setNotice("Home arrangement is read-only until its layout data is repaired or upgraded.");
        return;
      }
      const selected = rowMajorLayoutItems(state.layout).find((item) => item.visible)?.moduleId ?? null;
      publishArrangeSession({
        generation,
        entryState: state,
        draft: structuredClone(state.layout),
        selectedModuleId: selected,
        addingModuleId: null,
        legalAddDestinations: [],
        announcement: selected ? formatSelectedAnnouncement(selected, itemOrigin(state.layout, selected)) : "Arrange Home opened.",
        failure: null,
        busy: false,
        conflictDraft: null
      });
    };
    const api = window.wallTouch;
    if (!api || typeof api.getHomeLayout !== "function") {
      open(homeLayoutStateRef.current);
      return;
    }
    void api.getHomeLayout().then(
      (result) => open(result.state),
      () => {
        if (generation === arrangeGeneration.current && mounted.current) setNotice("Home layout could not be loaded.");
      }
    );
  }, [prepareBoardDeparture, publishArrangeSession, publishHomeLayoutState]);

  const previewArrangeCandidate = useCallback((candidate: HomeLayoutV1, announcement: string, selectedModuleId?: HomeModuleId | null): void => {
    const session = arrangeSessionRef.current;
    if (!session) return;
    const generation = session.generation;
    const proposalGeneration = ++previewGeneration.current;
    const selected = selectedModuleId === undefined ? session.selectedModuleId : selectedModuleId;
    publishArrangeSession({ ...session, draft: candidate, selectedModuleId: selected, addingModuleId: null, legalAddDestinations: [], announcement, busy: false, failure: null });
    const api = window.wallTouch;
    const request = api && typeof api.previewHomeLayout === "function"
      ? api.previewHomeLayout(candidate)
      : Promise.resolve({ status: "ok" as const, state: { ...homeLayoutStateRef.current, layout: candidate } });
    void request.then(
      (result) => {
        const current = arrangeSessionRef.current;
        if (!current || current.generation !== generation || proposalGeneration !== previewGeneration.current) return;
        if (result.status === "ok") {
          publishArrangeSession({
            ...current,
            draft: result.state.layout,
            selectedModuleId: selected,
            addingModuleId: null,
            legalAddDestinations: [],
            announcement,
            failure: null,
            busy: false
          });
        } else {
          publishArrangeSession({ ...current, draft: session.draft, selectedModuleId: session.selectedModuleId, announcement: formatRejectedAnnouncement(result.reason), busy: false });
        }
      },
      () => {
        const current = arrangeSessionRef.current;
        if (!current || current.generation !== generation || proposalGeneration !== previewGeneration.current) return;
        publishArrangeSession({ ...current, draft: session.draft, selectedModuleId: session.selectedModuleId, announcement: formatRejectedAnnouncement("preview unavailable"), busy: false });
      }
    );
  }, [publishArrangeSession]);

  const applyArrangeAction = useCallback((result: LayoutActionResult, selectedModuleId?: HomeModuleId | null, announcementOverride?: string): void => {
    const current = arrangeSessionRef.current;
    if (!current) return;
    if (current.conflictDraft) return;
    if (result.status === "rejected") {
      publishArrangeSession({ ...current, announcement: formatRejectedAnnouncement(result.reason), busy: false });
      return;
    }
    const selected = selectedModuleId === undefined ? current.selectedModuleId : selectedModuleId;
    const announcement = announcementOverride ?? (selected
      ? formatMovedAnnouncement(selected, itemOrigin(result.layout, selected))
      : "Home layout changed. Draft not saved.");
    previewArrangeCandidate(result.layout, announcement, selected);
  }, [previewArrangeCandidate, publishArrangeSession]);

  const selectArrangeModule = useCallback((moduleId: HomeModuleId): void => {
    const current = arrangeSessionRef.current;
    if (!current || current.conflictDraft) return;
    publishArrangeSession({ ...current, selectedModuleId: moduleId, addingModuleId: null, legalAddDestinations: [], announcement: formatSelectedAnnouncement(moduleId, itemOrigin(current.draft, moduleId)), failure: null });
  }, [publishArrangeSession]);
  const moveArrangeModule = useCallback((direction: MoveDirection): void => {
    const current = arrangeSessionRef.current;
    if (!current?.selectedModuleId) return;
    applyArrangeAction(moveItem(current.draft, current.selectedModuleId, direction));
  }, [applyArrangeAction]);
  const selectMoveDestination = useCallback((origin: GridOrigin): void => {
    const current = arrangeSessionRef.current;
    if (!current?.selectedModuleId || current.conflictDraft) return;
    applyArrangeAction(moveToOrigin(current.draft, current.selectedModuleId, origin));
  }, [applyArrangeAction]);
  const dragArrangeModule = useCallback((moduleId: HomeModuleId, deltaPhysicalPx: GridOrigin, cellPhysicalPx: GridCellSize): void => {
    const current = arrangeSessionRef.current;
    const item = current?.draft.activeItems.find((candidate) => candidate.moduleId === moduleId);
    if (!current || !item || current.selectedModuleId !== moduleId) return;
    applyArrangeAction(moveToOrigin(current.draft, moduleId, dragTarget({ x: item.x, y: item.y }, deltaPhysicalPx, cellPhysicalPx)));
  }, [applyArrangeAction]);
  const resizeArrangeModule = useCallback((): void => {
    const current = arrangeSessionRef.current;
    if (!current?.selectedModuleId) return;
    const result = resizeItem(current.draft, current.selectedModuleId);
    const resized = result.status === "accepted" ? result.layout.activeItems.find((item) => item.moduleId === current.selectedModuleId) : null;
    applyArrangeAction(result, undefined, resized ? formatResizedAnnouncement(current.selectedModuleId, resized.width, resized.height) : undefined);
  }, [applyArrangeAction]);
  const removeArrangeModule = useCallback((): void => {
    const current = arrangeSessionRef.current;
    if (current?.selectedModuleId && current.selectedModuleId !== "today") applyArrangeAction(removeItem(current.draft, current.selectedModuleId), null, formatRemovedAnnouncement(current.selectedModuleId));
  }, [applyArrangeAction]);
  const selectArrangeAdd = useCallback((moduleId: Exclude<HomeModuleId, "today">): void => {
    const current = arrangeSessionRef.current;
    if (!current || current.conflictDraft) return;
    const destinations = legalDestinations(current.draft, moduleId);
    publishArrangeSession({ ...current, addingModuleId: moduleId, legalAddDestinations: destinations, announcement: formatAddAnnouncement(moduleId, destinations.length) });
  }, [publishArrangeSession]);
  const selectArrangeDestination = useCallback((origin: GridOrigin): void => {
    const current = arrangeSessionRef.current;
    if (!current?.addingModuleId || current.conflictDraft) return;
    applyArrangeAction(addToHome(current.draft, current.addingModuleId, origin), current.addingModuleId, formatAddedAnnouncement(current.addingModuleId, origin));
  }, [applyArrangeAction]);
  const resetArrange = useCallback((): void => {
    const current = arrangeSessionRef.current;
    if (!current || current.conflictDraft) return;
    const api = window.wallTouch;
    if (!api || typeof api.resetHomeLayout !== "function") {
      applyArrangeAction(resetLayout(current.draft), "today", formatResetAnnouncement());
      return;
    }
    const generation = current.generation;
    const proposalGeneration = ++previewGeneration.current;
    publishArrangeSession({ ...current, busy: true, failure: null });
    void api.resetHomeLayout().then((result) => {
      const latest = arrangeSessionRef.current;
      if (!latest || latest.generation !== generation || proposalGeneration !== previewGeneration.current) return;
      if (result.status === "ok") publishArrangeSession({ ...latest, draft: result.state.layout, selectedModuleId: "today", addingModuleId: null, legalAddDestinations: [], announcement: formatResetAnnouncement(), busy: false, failure: null });
      else publishArrangeSession({ ...latest, busy: false, announcement: "Home arrangement is read-only." });
    }, () => {
      const latest = arrangeSessionRef.current;
      if (latest?.generation === generation && proposalGeneration === previewGeneration.current) publishArrangeSession({ ...latest, busy: false, announcement: formatRejectedAnnouncement("reset unavailable") });
    });
  }, [applyArrangeAction, publishArrangeSession]);

  const commitArrange = useCallback((): void => {
    const session = arrangeSessionRef.current;
    if (!session || session.conflictDraft || doneGuard.current) return;
    doneGuard.current = true;
    previewGeneration.current += 1;
    const generation = session.generation;
    publishArrangeSession({ ...session, busy: true });
    const api = window.wallTouch;
    const request = api && typeof api.commitHomeLayout === "function"
      ? api.commitHomeLayout(session.draft, session.entryState.layoutVersion)
      : Promise.resolve({ status: "ok" as const, state: { layout: session.draft, layoutVersion: session.entryState.layoutVersion + 1, undoAvailableUntilMs: Date.now() + 10_000, recovery: "none" as const } });
    void request.then(
      (result) => {
        if (generation !== arrangeGeneration.current || !mounted.current) return;
        doneGuard.current = false;
        if (result.status === "ok") {
          publishHomeLayoutState(result.state);
          const selected = session.selectedModuleId;
          if (selected && result.state.layout.activeItems.some((item) => item.moduleId === selected)) setNotice(formatSavedAnnouncement(selected, itemOrigin(result.state.layout, selected)));
          arrangeGeneration.current += 1;
          previewGeneration.current += 1;
          publishArrangeSession(null);
          focusArrangeEntry();
          emitAudio("commit");
          return;
        }
        publishHomeLayoutState(result.state);
        const current = arrangeSessionRef.current;
        if (!current) return;
        if (result.reason === "write-failed") {
          publishArrangeSession({ ...current, busy: false, failure: "write-failed", announcement: formatWriteFailureAnnouncement() });
          emitAudio("failure");
        } else if (result.reason === "stale-version") {
          const authoritativeSelection = current.selectedModuleId && result.state.layout.activeItems.some((item) => item.moduleId === current.selectedModuleId)
            ? current.selectedModuleId
            : rowMajorLayoutItems(result.state.layout).find((item) => item.visible)?.moduleId ?? null;
          publishArrangeSession({ ...current, entryState: result.state, draft: result.state.layout, conflictDraft: current.draft, selectedModuleId: authoritativeSelection, addingModuleId: null, legalAddDestinations: [], busy: false, failure: "stale-version", announcement: formatConflictAnnouncement() });
        } else if (result.reason === "read-only") {
          setNotice("Home arrangement became read-only.");
          cancelArrange();
        } else {
          publishArrangeSession({ ...current, busy: false, announcement: formatRejectedAnnouncement(result.reason) });
        }
      },
      () => {
        if (generation !== arrangeGeneration.current || !mounted.current) return;
        doneGuard.current = false;
        const current = arrangeSessionRef.current;
        if (current) publishArrangeSession({ ...current, busy: false, failure: "write-failed", announcement: formatWriteFailureAnnouncement() });
        emitAudio("failure");
      }
    );
  }, [cancelArrange, focusArrangeEntry, publishArrangeSession, publishHomeLayoutState]);

  const keepAuthoritativeLayout = useCallback((): void => {
    const current = arrangeSessionRef.current;
    if (!current?.conflictDraft) return;
    publishArrangeSession({ ...current, conflictDraft: null, failure: null, announcement: "Current Home selected. Continue arranging or save." });
  }, [publishArrangeSession]);

  const restoreConflictDraft = useCallback((): void => {
    const current = arrangeSessionRef.current;
    if (!current?.conflictDraft) return;
    const restored = current.conflictDraft;
    const selected = current.selectedModuleId && restored.activeItems.some((item) => item.moduleId === current.selectedModuleId)
      ? current.selectedModuleId
      : rowMajorLayoutItems(restored).find((item) => item.visible)?.moduleId ?? null;
    publishArrangeSession({ ...current, draft: restored, conflictDraft: null, failure: null, selectedModuleId: selected, announcement: "Your draft is restored for review. It is not saved." });
  }, [publishArrangeSession]);

  const undoHomeLayout = useCallback((): void => {
    const current = homeLayoutStateRef.current;
    const api = window.wallTouch;
    if (!api || typeof api.undoHomeLayout !== "function") return;
    void api.undoHomeLayout(current.layoutVersion).then((result) => {
      publishHomeLayoutState(result.state);
      if (result.status === "ok") setNotice("Home arrangement undone.");
      else setNotice(result.reason === "undo-expired" ? "Undo has expired." : "Home arrangement could not be undone.");
    }, () => setNotice("Home arrangement could not be undone."));
  }, [publishHomeLayoutState]);

  useEffect(() => { renderedAppearanceRef.current = renderedAppearance; }, [renderedAppearance]);
  useEffect(() => { candidateStateRef.current = candidateState; }, [candidateState]);

  useLayoutEffect(() => {
    const retire = pendingAppearanceRetirement.current;
    if (!retire || typeof window.requestAnimationFrame !== "function") return;
    appearanceRetireFrame.current = window.requestAnimationFrame(() => {
      appearanceRetireFrame.current = null;
      pendingAppearanceRetirement.current = null;
      retire();
    });
  }, [renderedAppearance]);

  const clearAppearanceTimers = useCallback((): void => {
    if (appearanceTransitionTimer.current !== null) window.clearTimeout(appearanceTransitionTimer.current);
    if (appearanceRetireWatchdog.current !== null) window.clearTimeout(appearanceRetireWatchdog.current);
    if (appearanceRetireFrame.current !== null && typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(appearanceRetireFrame.current);
    appearanceTransitionTimer.current = null;
    appearanceRetireWatchdog.current = null;
    appearanceRetireFrame.current = null;
  }, []);

  const releaseCandidate = useCallback((): void => {
    candidateHandle.current?.release();
    candidateHandle.current = null;
  }, []);

  const requestAppearanceCandidate = useCallback((theme: AppearanceDraft["visualTheme"]): void => {
    if (appearancePhase.current !== "idle") return;
    const isCurrentPackage = theme === renderedAppearanceRef.current.visualTheme && currentAppearanceHandle.current === null;
    interruptedCurrentTheme.current = false;
    const generation = ++candidateGeneration.current;
    themeAssetLoader?.cancel();
    releaseCandidate();
    setReadyPreviewHandle(null);
    if (theme === renderedAppearanceRef.current.visualTheme && currentAppearanceHandle.current) {
      setReadyPreviewHandle(currentAppearanceHandle.current);
      setCandidateState({ status: "ready", theme, generation });
      return;
    }
    setCandidateState({ status: "loading", theme, generation });
    if (!themeAssetLoader) {
      setCandidateState({ status: "failed", theme, generation, failure: "decode" });
      return;
    }
    void themeAssetLoader.load(theme, { currentDecodedBytes: currentAppearanceHandle.current?.decodedBytes ?? 0 }).then(
      (handle) => {
        if (!mounted.current || generation !== candidateGeneration.current || handle.theme !== theme || appearancePhase.current !== "idle") {
          handle.release();
          return;
        }
        if (isCurrentPackage) {
          currentAppearanceHandle.current = handle;
          setCommittedThemeSurfaces(handle.surfaces);
        }
        else candidateHandle.current = handle;
        setReadyPreviewHandle(handle);
        setCandidateState({ status: "ready", theme, generation });
      },
      (error: unknown) => {
        if (!mounted.current || generation !== candidateGeneration.current || appearancePhase.current !== "idle") return;
        const failureDetail = error instanceof Error && error.message === "Theme candidate deadline exceeded"
          ? "Loading took too long. Select Retry to try again."
          : "Select Retry to reload the artwork. Your saved theme has not changed.";
        setCandidateState({ status: "failed", theme, generation, failure: isCurrentPackage ? "current" : "decode", failureDetail });
      }
    );
  }, [releaseCandidate, themeAssetLoader]);

  useEffect(() => {
    if (window.wallTouch || !themeAssetLoader || appearanceInitialized.current) return;
    appearanceInitialized.current = true;
    requestAppearanceCandidate(renderedAppearanceRef.current.visualTheme);
  }, [requestAppearanceCandidate, themeAssetLoader]);

  const cancelAppearanceCandidate = useCallback((forceLifecycle = false): void => {
    if (appearancePhase.current !== "idle") return;
    const currentPackageUnavailable = Boolean(themeAssetLoader && !currentAppearanceHandle.current);
    if (currentPackageUnavailable && !forceLifecycle && candidateStateRef.current.status === "loading" && candidateStateRef.current.theme === renderedAppearanceRef.current.visualTheme) return;
    interruptedCurrentTheme.current = currentPackageUnavailable && forceLifecycle;
    candidateGeneration.current += 1;
    themeAssetLoader?.cancel();
    releaseCandidate();
    pendingAppearanceDraft.current = null;
    setReadyPreviewHandle(currentPackageUnavailable ? null : currentAppearanceHandle.current);
    setCandidateState(currentPackageUnavailable
      ? { status: "failed", theme: renderedAppearanceRef.current.visualTheme, generation: candidateGeneration.current, failure: "current" }
      : { status: "ready", theme: renderedAppearanceRef.current.visualTheme, generation: candidateGeneration.current });
  }, [releaseCandidate, themeAssetLoader]);

  const concealAppearanceTransaction = useCallback((): void => {
    appearanceConcealGeneration.current += 1;
    if (appearancePhase.current === "idle") cancelAppearanceCandidate(true);
    else {
      appearanceConcealed.current = true;
      if (appearancePhase.current === "transitioning") finalizeAppearanceNow.current?.();
    }
  }, [cancelAppearanceCandidate]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      arrangeGeneration.current += 1;
      previewGeneration.current += 1;
      homeLayoutReadGeneration.current += 1;
      doneGuard.current = false;
      arrangeSessionRef.current = null;
      candidateGeneration.current += 1;
      themeAssetLoader?.cancel();
      clearAppearanceTimers();
      releaseCandidate();
      pendingAppearanceHandle.current?.release();
      pendingAppearanceHandle.current = null;
      currentAppearanceHandle.current?.release();
      currentAppearanceHandle.current = null;
      retiringAppearanceHandle.current?.release();
      retiringAppearanceHandle.current = null;
      pendingAppearanceRetirement.current = null;
    };
  }, [clearAppearanceTimers, releaseCandidate, themeAssetLoader]);

  useEffect(() => {
    const api = window.wallTouch;
    if (!api || typeof api.getHomeLayout !== "function") return;
    const generation = ++homeLayoutReadGeneration.current;
    void api.getHomeLayout().then((result) => {
      if (!mounted.current || generation !== homeLayoutReadGeneration.current || arrangeSessionRef.current) return;
      publishHomeLayoutState(result.state);
    }, () => undefined);
    return () => {
      homeLayoutReadGeneration.current += 1;
    };
  }, [publishHomeLayoutState]);

  useEffect(() => {
    const deadline = homeLayoutState.undoAvailableUntilMs;
    if (deadline === null || undoNow >= deadline) return;
    const refreshUndoClock = (): void => setUndoNow(Date.now());
    const delay = Math.max(0, deadline - Date.now());
    const timer = window.setTimeout(refreshUndoClock, delay + 1);
    return () => window.clearTimeout(timer);
  }, [homeLayoutState.undoAvailableUntilMs, undoNow]);

  useEffect(() => {
    let timer: number | undefined;
    const scheduleNextMinute = (): void => {
      const delay = 60_000 - (Date.now() % 60_000);
      timer = window.setTimeout(() => {
        setWallClock(new Date());
        scheduleNextMinute();
      }, delay);
    };
    scheduleNextMinute();
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  const refreshPhotos = useCallback(async (): Promise<boolean> => {
    const api = window.wallTouch;
    if (!api) return false;
    const generation = ++photosLoadGeneration.current;
    setPhotosLoading(true);
    setPhotosLoadError(false);
    try {
      const items = await api.listPhotos();
      if (!mounted.current || generation !== photosLoadGeneration.current) return false;
      setPhotos(items);
      return true;
    } catch {
      if (mounted.current && generation === photosLoadGeneration.current) {
        setPhotos([]);
        setPhotosLoadError(true);
      }
      return false;
    } finally {
      if (mounted.current && generation === photosLoadGeneration.current) setPhotosLoading(false);
    }
  }, []);

  const refreshContent = useCallback(async (): Promise<void> => {
    const api = window.wallTouch;
    if (!api) return;
    const [nextNews, , nextRecipes] = await Promise.all([
      api.getNews().catch(() => unavailableNews),
      refreshPhotos(),
      api.listRecipes().then(
        (items) => ({ items, error: null }),
        () => ({ items: [] as Recipe[], error: "The local recipe library could not be loaded." })
      )
    ]);
    setNews(nextNews);
    setRecipes(nextRecipes.items);
    setRecipesLoadError(nextRecipes.error);
  }, [refreshPhotos]);

  const loadRecipeImage = useCallback(async (recipe: Pick<Recipe, "id" | "title">): Promise<void> => {
    const api = window.wallTouch;
    const key = recipeImageKey(recipe);
    const generation = recipeImageGeneration.current;
    const requestKey = `${generation}:${key}`;
    if (!api || typeof api.getRecipeImage !== "function" || recipeImageRequests.current.has(requestKey)) return;
    latestRecipeImageKeys.current.set(recipe.id, key);
    recipeImageRequests.current.add(requestKey);
    try {
      const image = await api.getRecipeImage(recipe.id);
      if (mounted.current && generation === recipeImageGeneration.current && latestRecipeImageKeys.current.get(recipe.id) === key) {
        setRecipeImages((current) => ({
          ...Object.fromEntries(Object.entries(current).filter(([candidate]) => !candidate.startsWith(`${recipe.id}\0`))),
          [key]: image
        }));
      }
    } catch {
      if (mounted.current && generation === recipeImageGeneration.current && latestRecipeImageKeys.current.get(recipe.id) === key) {
        setRecipeImages((current) => ({
          ...Object.fromEntries(Object.entries(current).filter(([candidate]) => !candidate.startsWith(`${recipe.id}\0`))),
          [key]: { status: "error" }
        }));
      }
    } finally {
      recipeImageRequests.current.delete(requestKey);
    }
  }, []);

  const resetRecipeImages = useCallback((): void => {
    recipeImageGeneration.current += 1;
    setRecipeImages({});
  }, []);

  useEffect(() => {
    const recipe = snapshot.today.recipe;
    let current = true;
    if (recipe && !recipeImages[recipeImageKey(recipe)]) queueMicrotask(() => { if (current) void loadRecipeImage(recipe); });
    return () => { current = false; };
  }, [loadRecipeImage, recipeImages, snapshot.today.recipe]);

  const loadTasksDetail = useCallback(async (mode: TasksRouteMode): Promise<void> => {
    const api = window.wallTouch;
    const generation = ++tasksLoadGeneration.current;
    if (!api || typeof api.getTasksDetail !== "function") {
      if (mounted.current && generation === tasksLoadGeneration.current) setTasksDetail(emptyTasksDetail);
      return;
    }
    setTasksBusyOperation("tasks.load");
    setTasksLoadError(null);
    try {
      const next = await api.getTasksDetail({ mode, offset: 0, limit: 100 });
      if (!mounted.current || generation !== tasksLoadGeneration.current) return;
      setTasksDetail(next);
    } catch {
      if (mounted.current && generation === tasksLoadGeneration.current) setTasksLoadError("Tasks & Lists could not be loaded. Local data is unchanged.");
    } finally {
      if (mounted.current && generation === tasksLoadGeneration.current) setTasksBusyOperation(null);
    }
  }, []);

  const loadCalendarDetail = useCallback(async (mode: CalendarRouteMode): Promise<void> => {
    const api = window.wallTouch;
    const generation = ++calendarLoadGeneration.current;
    if (!api || typeof api.getCalendarDetail !== "function") {
      if (mounted.current && generation === calendarLoadGeneration.current) { setCalendarDetail(emptyCalendarDetail); setCalendarDetailReady(true); }
      return;
    }
    setCalendarBusyOperation("calendar.load");
    setCalendarLoadError(null);
    try {
      const next = await api.getCalendarDetail({ mode, month: calendarMonth, offset: 0, limit: 100 });
      if (!mounted.current || generation !== calendarLoadGeneration.current) return;
      const events = [...next.events];
      if (mode === "month") {
        while (events.length < next.total && events.length < 1000) {
          const page = await api.getCalendarDetail({ mode, month: calendarMonth, offset: events.length, limit: 100, refresh: false });
          if (!mounted.current || generation !== calendarLoadGeneration.current) return;
          if (page.events.length === 0) break;
          const seen = new Set(events.map(event => event.id));
          const additional = page.events.filter(event => !seen.has(event.id));
          if (additional.length === 0) break;
          events.push(...additional);
        }
      }
      setCalendarDetail({ ...next, events });
    } catch {
      if (mounted.current && generation === calendarLoadGeneration.current) setCalendarLoadError("Calendar could not be loaded. Cached information is unchanged.");
    } finally {
      if (mounted.current && generation === calendarLoadGeneration.current) { setCalendarBusyOperation(null); setCalendarDetailReady(true); }
    }
  }, [calendarMonth]);

  useEffect(() => {
    if (active !== "tasks") return;
    let current = true;
    queueMicrotask(() => { if (current) void loadTasksDetail(tasksMode); });
    return () => {
      current = false;
      tasksLoadGeneration.current += 1;
    };
  }, [active, loadTasksDetail, tasksMode]);

  useEffect(() => {
    const api = window.wallTouch;
    if (active !== "board" || !api || typeof api.getTasksDetail !== "function") return;
    let current = true;
    void Promise.all([
      api.getTasksDetail({ mode: "tasks", offset: 0, limit: 100 }),
      api.getTasksDetail({ mode: "reminders", offset: 0, limit: 100 })
    ]).then(([taskDetail, reminderDetail]) => {
      if (!current) return;
      setBoardInformationSources({
        tasks: taskDetail.tasks.map((task) => ({
          id: task.id,
          title: task.title,
          detail: task.completed ? "Completed task" : task.dueDate ? `Due ${task.dueDate}` : task.taskListLabel
        })),
        reminders: reminderDetail.reminders.map((reminder) => ({
          id: reminder.id,
          title: reminder.title,
          detail: reminder.completed ? "Completed reminder" : `Due ${new Date(reminder.dueAt).toLocaleString()}`
        }))
      });
    }, () => {
      if (current) setBoardInformationSources({ tasks: [], reminders: [] });
    });
    return () => { current = false; };
  }, [active]);

  useEffect(() => {
    if (active !== "calendar") return;
    let current = true;
    queueMicrotask(() => { if (current) void loadCalendarDetail(calendarMode); });
    return () => {
      current = false;
      calendarLoadGeneration.current += 1;
    };
  }, [active, calendarMode, loadCalendarDetail]);

  useEffect(() => {
    const api = window.wallTouch;
    if (active !== "settings" || !api || typeof api.getGoogleConnection !== "function") return;
    let current = true;
    queueMicrotask(() => { if (current) setGoogleConnectionLoadState("loading"); });
    void api.getGoogleConnection().then((next) => {
      if (!current) return;
      setGoogleConnection(next);
      if (next.account.state !== "connected") {
        setGoogleCalendars(null);
        setGoogleTaskLists(null);
      }
      setGoogleConnectionLoadState("ready");
    }, () => {
      if (current) setGoogleConnectionLoadState("error");
    });
    return () => { current = false; };
  }, [active]);

  useEffect(() => {
    const api = window.wallTouch;
    if (active !== "settings" || !api || googleConnection?.account.state !== "connected") return;
    let current = true;
    if (typeof api.getCalendarDetail === "function") {
      void api.getCalendarDetail({ mode: "upcoming", offset: 0, limit: 1 }).then((detail) => {
        if (current) setGoogleCalendars(detail.calendars.filter(({ source }) => source === "google").map(({ id, title }) => ({ id, title })));
      }, () => {
        if (current) setGoogleCalendars(null);
      });
    }
    if (typeof api.getTasksDetail === "function") {
      void api.getTasksDetail({ mode: "lists", offset: 0, limit: 1 }).then((detail) => {
        if (current) setGoogleTaskLists(detail.taskLists.filter(({ source }) => source === "google").map(({ id, title }) => ({ id, title })));
      }, () => {
        if (current) setGoogleTaskLists(null);
      });
    }
    return () => { current = false; };
  }, [active, googleConnection]);

  const runGoogleAction = useCallback(async (action: (api: ShellApi) => Promise<GoogleConnectionSnapshot>): Promise<void> => {
    const api = window.wallTouch;
    if (!api) throw new Error("Google connection settings are available in the installed Windows app.");
    let next: GoogleConnectionSnapshot;
    try {
      next = await action(api);
    } catch (error) {
      const failed = await api.getGoogleConnection().catch(() => null);
      if (mounted.current && failed) {
        setGoogleConnection(failed);
        setGoogleConnectionLoadState("ready");
      }
      throw error;
    }
    if (!mounted.current) return;
    setGoogleConnection(next);
    if (next.account.state !== "connected") {
      setGoogleCalendars(null);
      setGoogleTaskLists(null);
    }
    setGoogleConnectionLoadState("ready");
  }, []);

  const acceptHueRuntime = useCallback((next: HueRuntimeSnapshot): void => {
    if (!mounted.current) return;
    setHueRuntime(next);
    setHueConnectionLoadState("ready");
    setSnapshot((current) => ({
      ...current,
      smartHome: next.smartHome,
      connections: { ...current.connections, hue: connectionFromHue(next) }
    }));
  }, []);

  useEffect(() => {
    const api = window.wallTouch;
    if ((active !== "settings" && active !== "home-control" && active !== "board") || !api || typeof api.getHueConnection !== "function") return;
    let current = true;
    queueMicrotask(() => { if (current) setHueConnectionLoadState("loading"); });
    void api.getHueConnection().then((next) => {
      if (current) acceptHueRuntime(next);
    }, () => {
      if (current) setHueConnectionLoadState("error");
    });
    return () => { current = false; };
  }, [acceptHueRuntime, active]);

  const runHueAction = useCallback(async (action: (api: ShellApi) => Promise<HueRuntimeSnapshot>): Promise<void> => {
    const api = window.wallTouch;
    if (!api) throw new Error("Philips Hue settings are available in the installed Windows app.");
    try {
      acceptHueRuntime(await action(api));
    } catch (error) {
      // Failed discovery can clear the bridge; provider health alone cannot carry that change.
      const failed = await api.getHueConnection().catch(() => null);
      if (failed) acceptHueRuntime(failed);
      throw error;
    }
  }, [acceptHueRuntime]);

  const acceptSpotifyRuntime = useCallback((next: SpotifyRuntimeSnapshot): void => {
    if (!mounted.current) return;
    acceptedSpotifyHealth.current = connectionFromSpotify(next);
    setSpotifyRuntime(next);
    setSpotifyConnectionLoadState("ready");
    setSnapshot((current) => ({
      ...current,
      media: next.media,
      connections: { ...current.connections, spotify: connectionFromSpotify(next) }
    }));
  }, []);

  useEffect(() => {
    const api = window.wallTouch;
    if ((active !== "settings" && active !== "media" && active !== "today" && active !== "board") || !api || typeof api.getSpotifyConnection !== "function") return;
    let current = true;
    queueMicrotask(() => { if (current) setSpotifyConnectionLoadState("loading"); });
    void api.getSpotifyConnection().then((next) => {
      if (current) acceptSpotifyRuntime(next);
    }, () => {
      if (current) setSpotifyConnectionLoadState("error");
    });
    return () => { current = false; };
  }, [acceptSpotifyRuntime, active]);

  const spotifyHealth = snapshot.connections.spotify;
  useEffect(() => {
    const api = window.wallTouch;
    if ((active !== "settings" && active !== "media" && active !== "today" && active !== "board")
      || spotifyHealth.state !== "needs-action" || !api || typeof api.getSpotifyConnection !== "function") return;
    const known = acceptedSpotifyHealth.current;
    if (known?.state === spotifyHealth.state && known.updatedAt === spotifyHealth.updatedAt && known.message === spotifyHealth.message) return;
    // General provider health omits the reason (for example Premium vs. denied API access).
    let current = true;
    void api.getSpotifyConnection().then((next) => {
      if (current) acceptSpotifyRuntime(next);
    }, () => undefined);
    return () => { current = false; };
  }, [acceptSpotifyRuntime, active, spotifyHealth.state, spotifyHealth.updatedAt, spotifyHealth.message]);

  const performSpotifyAction = useCallback(async (action: (api: ShellApi) => Promise<SpotifyRuntimeSnapshot>): Promise<SpotifyRuntimeSnapshot> => {
    const api = window.wallTouch;
    if (!api) throw new Error("Spotify settings are available in the installed Windows app.");
    try {
      const next = await action(api);
      acceptSpotifyRuntime(next);
      return next;
    } catch (error) {
      const failed = await api.getSpotifyConnection().catch(() => null);
      if (failed) acceptSpotifyRuntime(failed);
      throw error;
    }
  }, [acceptSpotifyRuntime]);

  const runSpotifyAction = useCallback(async (action: (api: ShellApi) => Promise<SpotifyRuntimeSnapshot>): Promise<void> => {
    await performSpotifyAction(action);
  }, [performSpotifyAction]);

  const setSpotifySurface = useCallback((surface: SpotifySurface): Promise<void> => {
    return window.wallTouch?.setSpotifySurface(surface) ?? Promise.resolve();
  }, []);

  // Primary pages stay mounted for sliding navigation. Only the visible route
  // owns provider polling; hidden Home/Media pages must not overwrite it.
  useEffect(() => {
    void setSpotifySurface(active === "media" || active === "dj" ? "media" : active === "today" || quickSettingsVisible ? "today" : "hidden");
  }, [active, quickSettingsVisible, setSpotifySurface]);

  const acceptRobinhoodConnection = useCallback((next: RobinhoodConnectionSnapshot): void => {
    if (!mounted.current) return;
    setRobinhoodConnection(next);
    setRobinhoodConnectionLoadState("ready");
  }, []);

  useEffect(() => {
    const api = window.wallTouch;
    if ((active !== "settings" && active !== "robinhood") || !api || typeof api.getRobinhoodConnection !== "function") return;
    let current = true;
    queueMicrotask(() => { if (current) setRobinhoodConnectionLoadState("loading"); });
    void api.getRobinhoodConnection().then((next) => {
      if (current) acceptRobinhoodConnection(next);
    }, () => {
      if (current) setRobinhoodConnectionLoadState("error");
    });
    return () => { current = false; };
  }, [acceptRobinhoodConnection, active]);

  const runRobinhoodAction = useCallback(async (action: (api: ShellApi) => Promise<RobinhoodConnectionSnapshot>): Promise<void> => {
    const api = window.wallTouch;
    if (!api) throw new Error("Robinhood settings are available in the installed Windows app.");
    acceptRobinhoodConnection(await action(api));
  }, [acceptRobinhoodConnection]);

  useEffect(() => {
    const api = window.wallTouch;
    if (active !== "board" || !api || typeof api.getBoard !== "function") return;
    let current = true;
    void api.getBoard().then((board) => {
      if (current) setSnapshot((existing) => ({ ...existing, board }));
    }, () => {
      // The subscribed or last-known snapshot remains visible when refresh fails.
    });
    return () => { current = false; };
  }, [active]);

  useEffect(() => {
    const api = window.wallTouch;
    if (!api) return;
    const initialConcealGeneration = appearanceConcealGeneration.current;
    let contentReadActive = true;
    // Reuse the in-flight native read if Strict Mode reattaches the effect.
    const read = startupRead.current ??= api.getSnapshot();
    const timeout = window.setTimeout(() => {
      if (contentReadActive) setStartupState(current => current === "pending" ? "failed" : current);
    }, 10000);
    void read.then((next) => {
      if (!contentReadActive || !mounted.current) return;
      window.clearTimeout(timeout);
      startupRead.current = null;
      setSceneSuspended(false);
      setSnapshot(next);
      if (!appearanceInitialized.current && appearancePhase.current === "idle") {
        appearanceInitialized.current = true;
        const savedThemeInstalled = installedRuntimeThemes.includes(next.settings.visualTheme);
        const initialAppearance = { visualTheme: savedThemeInstalled ? next.settings.visualTheme : "open-house", colorScheme: next.settings.colorScheme, motionLevel: next.settings.motionLevel } as const;
        renderedAppearanceRef.current = initialAppearance;
        setRenderedAppearance(initialAppearance);
        if (!savedThemeInstalled) setNotice("Saved theme artwork is not installed in this development build. Gallery is displayed without changing your saved setting.");
        if (themeAssetLoader && appearanceConcealGeneration.current === initialConcealGeneration) requestAppearanceCandidate(initialAppearance.visualTheme);
        else if (themeAssetLoader) setCandidateState({ status: "failed", theme: initialAppearance.visualTheme, generation: candidateGeneration.current, failure: "current" });
        else setCandidateState({ status: "ready", theme: initialAppearance.visualTheme, generation: candidateGeneration.current });
      }
      setStartupState("ready");
      setNews(newsFromToday(next));
      commitActive(repairRequested ? "settings" : next.activeRoute);
    }).catch(() => {
      if (!contentReadActive || !mounted.current) return;
      window.clearTimeout(timeout);
      startupRead.current = null;
      setStartupState("failed");
    });
    queueMicrotask(() => { if (contentReadActive) void refreshPhotos(); });
    void api.listRecipes().then(
        (items) => ({ items, error: null }),
        () => ({ items: [] as Recipe[], error: "The local recipe library could not be loaded." })
      ).then((nextRecipes) => {
      if (!mounted.current) return;
      setRecipes(nextRecipes.items);
      setRecipesLoadError(nextRecipes.error);
    });
    const offNavigate = api.onNavigate((moduleId) => {
      if (moduleId === "trafficLab" || moduleId === "pokemon") {
        setEmbeddedLocalStatuses((current) => ({ ...current, [moduleId]: "loading" }));
      }
      pendingNavigation.current = null;
      cancelArrange(false);
      if (activeRef.current === moduleId) return;
      if (activeRef.current === "settings" && moduleId !== "settings") concealAppearanceTransaction();
      void (async () => {
        if (!await prepareBoardDeparture()) return;
        if (activeRef.current === "board" && moduleId !== "board") {
          flushSync(() => commitActive(moduleId));
          return;
        }
        await transitionUi("route", () => commitActive(moduleId));
      })();
    });
    const offSnapshot = api.onSnapshot((next) => {
      if (next.activeRoute !== "today") cancelArrange(false);
      setSceneSuspended(false);
      setSnapshot(next);
      setHueRuntime((current) => current ? {
        connection: reconcileHueConnection(current.connection, next.connections.hue),
        smartHome: next.smartHome
      } : current);
      setSpotifyRuntime((current) => {
        if (!current) return current;
        const deviceProjection = reconcileSpotifyDevices(current, next.media);
        return {
          ...current,
          connection: reconcileSpotifyConnection(current.connection, next.connections.spotify),
          devices: deviceProjection.devices,
          media: {
            ...current.media,
            currentItem: next.media.currentItem,
            playbackState: next.media.playbackState,
            progressSeconds: next.media.progressSeconds,
            volumePercent: next.media.volumePercent,
            queuePreview: next.media.queuePreview,
            selectedDevice: deviceProjection.selectedDevice,
            devices: deviceProjection.devices,
            savedContent: next.media.savedContent,
            shuffle: next.media.shuffle ?? current.media.shuffle,
            repeat: next.media.repeat ?? current.media.repeat,
            restrictions: next.media.restrictions ?? current.media.restrictions,
            confirmedAt: next.media.confirmedAt ?? current.media.confirmedAt,
            stale: next.media.stale ?? current.media.stale
          }
        };
      });
      setNews(newsFromToday(next));
      // Optimistic route entry can refresh data before main acknowledges navigation.
      // Those snapshots still describe the previous Today route, not a Home command.
      if (!repairRequested && next.activeRoute === "today" && (!pendingNavigation.current || pendingNavigation.current.moduleId === "today")) {
        if (activeRef.current === "board") {
          void prepareBoardDeparture().then((saved) => {
            if (saved && mounted.current) flushSync(() => commitActive("today"));
          });
          return;
        }
        if (activeRef.current === "settings") concealAppearanceTransaction();
        commitActive("today");
      }
      // A lifecycle cancellation retires unfinished artwork, not the saved theme.
      // Resume it once when live snapshots return; consume the flag before loading
      // so frequent provider updates cannot keep cancelling the same recovery.
      if (interruptedCurrentTheme.current && appearanceInitialized.current && appearancePhase.current === "idle" && !currentAppearanceHandle.current) {
        requestAppearanceCandidate(renderedAppearanceRef.current.visualTheme);
      }
    });
    const offBoardSnapshot = typeof api.onBoardSnapshot === "function"
      ? api.onBoardSnapshot((board) => {
          setSnapshot((current) => ({ ...current, board }));
        })
      : () => undefined;
    const offEmbeddedLocalStatus = typeof api.onEmbeddedLocalAppStatus === "function"
      ? api.onEmbeddedLocalAppStatus((status) => {
          setEmbeddedLocalStatuses((current) => ({ ...current, [status.moduleId]: status.state }));
        })
      : () => undefined;
    return () => {
      contentReadActive = false;
      window.clearTimeout(timeout);
      photosLoadGeneration.current += 1;
      offNavigate();
      offSnapshot();
      offBoardSnapshot();
      offEmbeddedLocalStatus();
    };
  }, [cancelArrange, commitActive, concealAppearanceTransaction, installedRuntimeThemes, prepareBoardDeparture, refreshContent, refreshPhotos, repairRequested, requestAppearanceCandidate, themeAssetLoader, transitionUi]);

  useEffect(() => {
    const api = window.wallTouch;
    if (!api) return;
    const coordinator = transitionCoordinator.current;
    const offPrepare = api.onProviderTransitionPrepare((request) => {
      cancelArrange(false);
      if (request.kind === "provider-return" && request.moduleId !== activeRef.current) {
        void prepareBoardDeparture().then((saved) => {
          if (saved && mounted.current) flushSync(() => commitActive(request.moduleId));
          void api.acknowledgeProviderTransition(request.generation);
        });
        return;
      }
      if (activeRef.current === "settings") concealAppearanceTransaction();
      void coordinator.transition({
        kind: "provider",
        // Keep the current content visible during the handoff. The main process
        // still waits for this generation's acknowledgement before launching.
        conceal: () => undefined,
        reducedMotion: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
        safeMode: new URLSearchParams(window.location.search).get("safe") === "1",
        commit: () => {
          flushSync(() => {
            if (request.kind === "provider-return") commitActive(request.moduleId);
          });
          void api.acknowledgeProviderTransition(request.generation);
        }
      });
    });
    const offCancel = api.onInteractionCancellation(({ reason }) => {
      cancelArrange(false);
      setSceneSuspended(true);
      coordinator.cancel(reason === "lock" ? "lock" : reason === "suspend" ? "suspend" : "renderer-loss");
      appearanceConcealGeneration.current += 1;
      if (appearancePhase.current === "idle") cancelAppearanceCandidate(true);
      else {
        appearanceConcealed.current = true;
        if (appearancePhase.current === "transitioning") finalizeAppearanceNow.current?.();
      }
    });
    return () => {
      offPrepare();
      offCancel();
      coordinator.cancel("renderer-loss");
    };
  }, [cancelAppearanceCandidate, cancelArrange, commitActive, concealAppearanceTransaction, prepareBoardDeparture]);

  useEffect(() => {
    const activity = (): void => window.wallTouch?.activity();
    window.addEventListener("pointerdown", activity, { passive: true });
    window.addEventListener("keydown", activity);
    return () => {
      window.removeEventListener("pointerdown", activity);
      window.removeEventListener("keydown", activity);
    };
  }, []);

  useLayoutEffect(() => {
    const api = window.wallTouch;
    if (!api || typeof api.getDisplayMetrics !== "function" || typeof api.onDisplayMetrics !== "function") return;
    let displayGeneration = 0;
    const toOrientation = (metrics: Awaited<ReturnType<typeof api.getDisplayMetrics>> | null): PortraitOrientation => {
      if (!metrics) return "invalid";
      if (metrics.workArea.height > metrics.workArea.width) return "portrait";
      if (metrics.workArea.width > metrics.workArea.height) return "landscape";
      return "invalid";
    };
    const commitMetrics = (metrics: Awaited<ReturnType<typeof api.getDisplayMetrics>> | null): void => {
      flushSync(() => setPortraitOrientation(toOrientation(metrics)));
    };
    const initialGeneration = displayGeneration;
    void api.getDisplayMetrics().then(
      (metrics) => { if (displayGeneration === initialGeneration) commitMetrics(metrics); },
      () => { if (displayGeneration === initialGeneration) commitMetrics(null); }
    );
    return api.onDisplayMetrics((metrics) => {
      displayGeneration += 1;
      cancelArrange(false);
      commitMetrics(metrics);
    });
  }, [cancelArrange]);

  const navigate = async (id: ModuleId, preserveNewsSelection = false, selectedRecipeId: string | null = null): Promise<void> => {
    if (id !== "settings") setSettingsFocus(null);
    if (id === "recipes") setRecipeFocus(selectedRecipeId);
    cancelArrange(id === "today");
    if (!preserveNewsSelection) setSelectedNewsItem(null);
    setNotice(null);
    if (activeRef.current === "settings" && id !== "settings") concealAppearanceTransaction();
    const leavingBoard = activeRef.current === "board" && id !== "board";
    if (id !== activeRef.current && !await prepareBoardDeparture()) return;
    if (id === "board") {
      let entry: { pageId: string; sceneId: string } | null = null;
      const homeTheme = renderedAppearanceRef.current.visualTheme;
      if (activeRef.current === "today" && (homeTheme === "studio" || homeTheme === "velvet" || homeTheme === "nightcap" || homeTheme === "playhouse") && window.wallTouch?.getBoard) {
        try {
          // The inline board's first save can create this page while Home is still showing
          // an older snapshot. Resolve its actual owner before mounting Board.
          const board = await window.wallTouch.getBoard();
          if (!mounted.current || activeRef.current !== "today") return;
          const drawing = board.document.items.find(item => item.kind === "drawing-region" && item.sceneId === "scene-studio-home-v1");
          if (drawing?.kind === "drawing-region" && board.document.pages.some(page => page.id === drawing.pageId)) {
            entry = { pageId: drawing.pageId, sceneId: drawing.sceneId };
          }
          setSnapshot(current => ({ ...current, board }));
        } catch {
          setNotice(`${homeTheme === "playhouse" ? "Playhouse" : "Studio"} is still open because its saved Board page could not be loaded. Try opening Board again.`);
          return;
        }
      }
      setBoardEntry(entry);
    }
    const navigation = { moduleId: id };
    pendingNavigation.current = navigation;
    let navigationCompleted = false;
    try {
      if (["today", "home-control", "media", "remote", "board", "apps", "calendar", "tasks", "news", "photos", "recipes", "robinhood", "chatgpt", "settings", "fruitNinja", "dj", "cocktails"].includes(id)) {
        // The Board freezes editors while saving. Commit immediately after success
        // so a cancelled animation cannot strand those editors in the frozen state.
        const primarySlide = flags.immersiveInterfaceEnabled
          && dockModules.some(route => route === activeRef.current)
          && dockModules.some(route => route === id);
        if (leavingBoard || primarySlide) flushSync(() => commitActive(id));
        else {
          const result = await transitionUi("route", () => commitActive(id));
          if (result.status === "cancelled") return;
        }
      }

      if (!window.wallTouch) {
        if (!["today", "home-control", "media", "remote", "board", "apps", "calendar", "tasks", "news", "photos", "recipes", "robinhood", "chatgpt", "settings", "fruitNinja", "dj", "cocktails"].includes(id)) {
          const label = id === "pokemon" ? "Pokemon Guide" : moduleMeta[id].label;
          setNotice(id === "trafficLab" || id === "pokemon"
            ? `${label} is available inside the installed WallTouch app.`
            : `${label} opens in its isolated Edge app in the installed Windows version.`);
        }
        return;
      }

      try {
        await window.wallTouch.navigate(id);
        navigationCompleted = true;
        emitAudio("commit");
      } catch (error) {
        emitAudio("failure");
        setNotice(error instanceof Error ? error.message : `${moduleMeta[id].label} could not open.`);
      }
    } finally {
      // IPC replies can precede queued snapshots and shell:navigate events.
      // Successful requests stay protected until the authoritative route event.
      if (!navigationCompleted && pendingNavigation.current === navigation) pendingNavigation.current = null;
    }
  };

  const mutateTasks = useCallback(async (request: InformationMutationRequest): Promise<void> => {
    const api = window.wallTouch;
    if (!api || typeof api.applyInformationMutation !== "function") {
      setTasksLoadError("Local information changes are available in the installed Windows app.");
      return;
    }
    setTasksBusyOperation(request.kind);
    setTasksLoadError(null);
    try {
      const result = await api.applyInformationMutation(request);
      if (result.status === "rejected") {
        setTasksLoadError(`The change was not saved (${result.reason.replaceAll("-", " ")}).`);
        emitAudio("failure");
        return;
      }
      await loadTasksDetail(tasksMode);
      emitAudio("commit");
    } catch {
      setTasksLoadError("The change was not saved. Local data is unchanged.");
      emitAudio("failure");
    } finally {
      setTasksBusyOperation(null);
    }
  }, [loadTasksDetail, tasksMode]);

  const toggleHomeTask = async (taskId: string): Promise<void> => {
    const task = snapshot.today.tasks.find((entry) => entry.id === taskId);
    const api = window.wallTouch;
    if (!task || pendingHomeTasks.current.has(taskId)) return;
    if (!api) { setNotice("Task changes are available in the installed Windows app."); return; }
    pendingHomeTasks.current.add(taskId);
    try {
      const completed = !task.completed;
      const result = await api.applyInformationMutation({ kind: "task.complete", source: task.source, taskId, completed });
      if (result.status !== "committed") {
        setNotice(`Task was not changed (${result.reason.replaceAll("-", " ")}).`);
        return;
      }
      setSnapshot((current) => ({ ...current, today: { ...current.today, tasks: current.today.tasks.map((entry) => entry.id === taskId ? { ...entry, completed } : entry) } }));
      emitAudio("commit");
    } catch {
      setNotice("Task could not be changed. Please try again.");
    } finally {
      pendingHomeTasks.current.delete(taskId);
    }
  };

  const mutateCalendar = useCallback(async (request: InformationMutationRequest): Promise<boolean> => {
    const api = window.wallTouch;
    if (!api || typeof api.applyInformationMutation !== "function") {
      setCalendarLoadError("Calendar changes are available in the installed Windows app.");
      return false;
    }
    setCalendarBusyOperation(request.kind);
    setCalendarLoadError(null);
    try {
      const result = await api.applyInformationMutation(request);
      if (result.status === "rejected") {
        setCalendarLoadError(`The change was not saved (${result.reason.replaceAll("-", " ")}).`);
        emitAudio("failure");
        return false;
      }
      await loadCalendarDetail(calendarMode);
      emitAudio("commit");
      return true;
    } catch {
      setCalendarLoadError("The change was not saved. Calendar data is unchanged.");
      emitAudio("failure");
      return false;
    } finally {
      setCalendarBusyOperation(null);
    }
  }, [calendarMode, loadCalendarDetail]);

  const setCalendarSelection = useCallback(async (calendarIds: readonly string[]): Promise<void> => {
    const api = window.wallTouch;
    if (!api) {
      setCalendarLoadError("Calendar selection is available in the installed Windows app.");
      return;
    }
    setCalendarBusyOperation("calendar.selection");
    try {
      await api.setGoogleCalendarSelection(calendarIds);
      await loadCalendarDetail(calendarMode);
    } catch {
      setCalendarLoadError("Calendar selection could not be saved.");
    } finally {
      setCalendarBusyOperation(null);
    }
  }, [calendarMode, loadCalendarDetail]);

  const retryCalendarDetail = useCallback((): void => {
    void loadCalendarDetail(calendarMode);
  }, [calendarMode, loadCalendarDetail]);

  const retryTasksDetail = useCallback((): void => {
    void loadTasksDetail(tasksMode);
  }, [loadTasksDetail, tasksMode]);

  const calendarRouteCallbacks: CalendarRouteCallbacks = {
    consumeCreateRequest: nonce => setCalendarCreateRequestNonce(current => current === nonce ? undefined : current),
    setMode: setCalendarMode,
    setMonth: setCalendarMonth,
    mutate: mutateCalendar,
    setCalendarSelection,
    openInGoogle: () => {
      const api = window.wallTouch;
      if (!api) return;
      void api.openInformationProviderItem(calendarFocus ?? "calendar").catch(() => setCalendarLoadError("Google Calendar could not be opened."));
    },
    openSettings: () => { setSettingsFocus("settings-google"); void navigate("settings"); },
    retry: retryCalendarDetail,
    focus: setCalendarFocus
  };

  const tasksRouteCallbacks: TasksRouteCallbacks = {
    setMode: setTasksMode,
    mutate: mutateTasks,
    openSettings: () => { setSettingsFocus("settings-google"); void navigate("settings"); },
    retry: retryTasksDetail,
    focus: setTasksFocus
  };

  const updateSettings = async (patch: RendererSettingsPatch): Promise<void> => {
    const isSoundChoice = isSoundChoicePatch(patch);
    if (!window.wallTouch) {
      setSnapshot((current) => ({ ...current, settings: { ...current.settings, ...patch } }));
      return;
    }
    try {
      const next = await window.wallTouch.updateSettings(patch);
      setSnapshot((current) => ({ ...current, settings: next }));
      await refreshContent();
      if (!isSoundChoice) emitAudio("commit");
    } catch (error) {
      if (!isSoundChoice) emitAudio("failure");
      throw error;
    }
  };
  const updateNewsFeed = async (newsFeedUrl: string): Promise<void> => {
    await updateSettings({ newsFeedUrl });
    if (!window.wallTouch) return;
    try {
      const refreshed = await window.wallTouch.refreshNews();
      setNews(refreshed);
      if (refreshed.error) throw new NewsFeedRefreshError();
    } catch {
      throw new NewsFeedRefreshError();
    }
  };
  const updateAppearance = async (draft: AppearanceDraft, retryPersist = false): Promise<void> => {
    const ready = candidateStateRef.current;
    const exactReady = ready.status === "ready" && ready.theme === draft.visualTheme;
    const exactPersistenceRetry = retryPersist && ready.status === "failed" && ready.failure === "persist" && ready.theme === draft.visualTheme;
    if (appearancePhase.current !== "idle" || (!exactReady && !exactPersistenceRetry)) return;
    const visualThemeChanges = draft.visualTheme !== renderedAppearanceRef.current.visualTheme;
    if (visualThemeChanges && candidateHandle.current?.theme !== draft.visualTheme) return;
    if (visualThemeChanges && !await prepareBoardDeparture()) return;
    const patch: RendererSettingsPatch = { visualTheme: draft.visualTheme, colorScheme: draft.colorScheme, motionLevel: draft.motionLevel };
    appearancePhase.current = "persisting";
    appearanceConcealed.current = false;
    const concealGenerationAtStart = appearanceConcealGeneration.current;
    pendingAppearanceDraft.current = draft;
    setCandidateState({ status: "persisting", theme: draft.visualTheme, generation: ready.generation });
    try {
      const next = window.wallTouch
        ? await window.wallTouch.updateSettings(patch)
        : { ...snapshot.settings, ...patch };
      if (!mounted.current) {
        releaseCandidate();
        currentAppearanceHandle.current?.release();
        currentAppearanceHandle.current = null;
        return;
      }
      setSnapshot((current) => ({ ...current, settings: next }));
      const oldHandle = currentAppearanceHandle.current;
      const nextHandle = visualThemeChanges ? candidateHandle.current : oldHandle;
      if (visualThemeChanges) {
        candidateHandle.current = null;
        pendingAppearanceHandle.current = nextHandle;
      }
      let finalized = false;
      let completed = false;
      const completeTransaction = (): void => {
        if (completed) return;
        completed = true;
        appearancePhase.current = "idle";
        appearanceConcealed.current = false;
        pendingAppearanceDraft.current = null;
        setReadyPreviewHandle(nextHandle);
        setCandidateState({ status: "ready", theme: draft.visualTheme, generation: ready.generation });
        finalizeAppearanceNow.current = null;
      };
      const retireOld = (): void => {
        pendingAppearanceRetirement.current = null;
        if (appearanceRetireFrame.current !== null && typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(appearanceRetireFrame.current);
        appearanceRetireFrame.current = null;
        const retiringHandle = retiringAppearanceHandle.current ?? oldHandle;
        if (visualThemeChanges && retiringHandle && retiringHandle !== nextHandle && !retiringHandle.released) retiringHandle.release();
        retiringAppearanceHandle.current = null;
        if (appearanceRetireWatchdog.current !== null) window.clearTimeout(appearanceRetireWatchdog.current);
        appearanceRetireWatchdog.current = null;
        completeTransaction();
      };
      const finalize = (): void => {
        if (finalized) return;
        finalized = true;
        if (appearanceTransitionTimer.current !== null) window.clearTimeout(appearanceTransitionTimer.current);
        appearanceTransitionTimer.current = null;
        renderedAppearanceRef.current = draft;
        setRenderedAppearance(draft);
        currentAppearanceHandle.current = nextHandle;
        pendingAppearanceHandle.current = null;
        setCommittedThemeSurfaces(nextHandle?.surfaces ?? []);
        setAppearanceTransition(null);
        if (visualThemeChanges && oldHandle && oldHandle !== nextHandle) {
          retiringAppearanceHandle.current = oldHandle;
          if (typeof window.requestAnimationFrame === "function") pendingAppearanceRetirement.current = retireOld;
          else retireOld();
        }
        else completeTransaction();
      };
      const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || draft.motionLevel === "still";
      const safeMode = new URLSearchParams(window.location.search).get("safe") === "1";
      if (reducedMotion || safeMode || appearanceConcealed.current || appearanceConcealGeneration.current !== concealGenerationAtStart || !visualThemeChanges || !nextHandle) {
        finalize();
        retireOld();
      } else {
        appearancePhase.current = "transitioning";
        finalizeAppearanceNow.current = finalize;
        setCommittedThemeSurfaces([]);
        setAppearanceTransition({ fromTheme: renderedAppearanceRef.current.visualTheme, toTheme: draft.visualTheme, fromSurfaces: oldHandle?.surfaces ?? [], toSurfaces: nextHandle.surfaces });
        appearanceTransitionTimer.current = window.setTimeout(finalize, 220);
        if (oldHandle && oldHandle !== nextHandle) appearanceRetireWatchdog.current = window.setTimeout(retireOld, 2_000);
      }
      emitAudio("commit");
    } catch {
      if (!mounted.current) return;
      appearancePhase.current = "idle";
      appearanceConcealed.current = false;
      setCandidateState({ status: "failed", theme: draft.visualTheme, generation: ready.generation, failure: "persist" });
      setNotice("The theme could not be saved. Your current appearance is unchanged.");
      emitAudio("failure");
    }
  };

  const retryAppearance = (): void => {
    const state = candidateStateRef.current;
    const draft = pendingAppearanceDraft.current;
    if (state.status === "failed" && state.failure === "persist" && draft) void updateAppearance(draft, true);
    else requestAppearanceCandidate(state.theme);
  };

  const openArrangeFromState = useCallback((state: HomeLayoutState): void => {
    const generation = ++arrangeGeneration.current;
    homeLayoutReadGeneration.current += 1;
    previewGeneration.current += 1;
    doneGuard.current = false;
    const selected = rowMajorLayoutItems(state.layout).find((item) => item.visible)?.moduleId ?? null;
    publishArrangeSession({
      generation,
      entryState: state,
      draft: structuredClone(state.layout),
      selectedModuleId: selected,
      addingModuleId: null,
      legalAddDestinations: [],
      announcement: selected ? formatSelectedAnnouncement(selected, itemOrigin(state.layout, selected)) : "Arrange Home opened.",
      failure: null,
      busy: false,
      conflictDraft: null
    });
  }, [publishArrangeSession]);

  const touchTrialRuntimeBinding = useTouchTrialRuntimeBinding({
    activeModule: active,
    arrangeDraft: arrangeSession?.draft ?? null,
    homeLayout: homeLayoutState.layout,
    closeArrange: cancelArrange,
    applyHomeLayoutState: publishHomeLayoutState,
    activateModule: commitActive,
    openArrangeFromState
  });

  useEffect(() => {
    if (!qualificationControllerEnabled() || !themeAssetLoader || !runtimeThemeComposition) return;
    let unhandledRejections = 0;
    const recordUnhandledRejection = (): void => { unhandledRejections += 1; };
    window.addEventListener("unhandledrejection", recordUnhandledRejection);
    const applyState = async (state: QualificationCaptureState): Promise<void> => {
        if (!installedRuntimeThemes.includes(state.theme)) throw new Error("Qualification theme is not installed");
        const composition = packageForTheme(runtimeThemeComposition, state.theme);
        if (!composition) throw new Error("Qualification theme composition is unavailable");
        const generation = ++qualificationCaptureGeneration.current;
        candidateGeneration.current += 1;
        themeAssetLoader.cancel();
        releaseCandidate();
        clearAppearanceTimers();
        pendingAppearanceHandle.current?.release();
        pendingAppearanceHandle.current = null;
        retiringAppearanceHandle.current?.release();
        retiringAppearanceHandle.current = null;
        setAppearanceTransition(null);

        let handle = currentAppearanceHandle.current;
        let locallyOwnedHandle: ThemeAssetHandle | null = null;
        const assertCurrentGeneration = (): void => {
          if (!mounted.current || generation !== qualificationCaptureGeneration.current) throw new Error("Qualification capture superseded");
        };
        try {
          if (!handle || handle.theme !== state.theme || handle.released) {
            const previous = handle;
            locallyOwnedHandle = await themeAssetLoader.load(state.theme, { currentDecodedBytes: previous?.decodedBytes ?? 0 });
            handle = locallyOwnedHandle;
            assertCurrentGeneration();
            flushSync(() => setCommittedThemeSurfaces([]));
            await afterTwoAnimationFrames();
            assertCurrentGeneration();
            previous?.release();
            currentAppearanceHandle.current = handle;
            locallyOwnedHandle = null;
          }

          assertCurrentGeneration();
          const layout = qualificationLayout(state.layoutFixture);
          const layoutState: HomeLayoutState = { layout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" };
          const appearance: AppearanceDraft = { visualTheme: state.theme, colorScheme: state.scheme, motionLevel: state.motionLevel };
          const proofFixture = qualificationTodaySnapshot();
          const proofClock = qualificationProofClock();
          if (!proofFixture || !proofClock) throw new Error("Qualification fixture is unavailable in this build profile");
          const proofSnapshot: WallTouchSnapshot = {
            ...proofFixture,
            settings: { ...proofFixture.settings, ...appearance, soundFeedback: "off" }
          };
          document.documentElement.style.fontSize = state.textScale === "200" ? "32px" : "16px";
          cancelArrange(false);
          flushSync(() => {
            appearancePhase.current = "idle";
            renderedAppearanceRef.current = appearance;
            setRenderedAppearance(appearance);
            setCommittedThemeSurfaces(handle!.surfaces);
            setQualificationCaptureState(state);
            setWallClock(new Date(proofClock));
            setPortraitOrientation("portrait");
            setSnapshot(proofSnapshot);
            setNews(newsFromToday(proofSnapshot));
            setSelectedNewsItem(null);
            setRecipes(demoRecipes);
            publishHomeLayoutState(layoutState);
            commitActive("today");
            setReadyPreviewHandle(handle);
            setCandidateState({ status: "ready", theme: state.theme, generation: candidateGeneration.current });
          });
          if (state.view === "arrange") startArrange();
          await afterTwoAnimationFrames();
          assertCurrentGeneration();
          const stage = document.querySelector<HTMLElement>("[data-theme-stage]");
          if (!stage || stage.dataset.themeAssetsReady !== "true" || stage.dataset.visualTheme !== state.theme || stage.dataset.themeSurfaceOwner !== "stage") {
            throw new Error("Qualification stage did not become ready");
          }
        } finally {
          locallyOwnedHandle?.release();
        }
      };
    const controller = {
      metrics: () => {
        if (typeof themeAssetLoader.cacheBytes !== "function") throw new Error("Theme asset cache telemetry is unavailable");
        const measuredCacheBytes = themeAssetLoader.cacheBytes();
        if (!Number.isSafeInteger(measuredCacheBytes) || measuredCacheBytes < 0) throw new Error("Theme asset cache telemetry is invalid");
        return {
          themeId: renderedAppearanceRef.current.visualTheme,
          decodedThemeBytes: currentAppearanceHandle.current?.decodedBytes ?? 0,
          cacheBytes: measuredCacheBytes,
          activePointerStates: document.querySelectorAll('[data-pointer-state="pressed"], [data-pointer-state="dragging"]').length,
          unhandledRejections,
          sceneMotion: renderedAppearanceRef.current.motionLevel,
          sceneMode: document.querySelector('[data-scene-runtime][data-scene-schedule-mode="live"]:not([data-fixed-scene-phase])') ? "live" as const : "fixed" as const,
          performanceLatchActive: performanceLatch.isLatched
        };
      },
      apply: (candidate: unknown): Promise<void> => applyState(parseQualificationCaptureState(candidate)),
      applyPerformance: (candidate: unknown): Promise<void> => applyState(parseQualificationPerformanceState(candidate))
    };
    window.wallTouchQualificationCapture = controller;
    return () => {
      qualificationCaptureGeneration.current += 1;
      window.removeEventListener("unhandledrejection", recordUnhandledRejection);
      if (window.wallTouchQualificationCapture === controller) delete window.wallTouchQualificationCapture;
    };
  }, [cancelArrange, clearAppearanceTimers, commitActive, installedRuntimeThemes, publishHomeLayoutState, releaseCandidate, runtimeThemeComposition, startArrange, themeAssetLoader]);

  const choosePhotos = async (): Promise<void> => {
    if (!window.wallTouch) {
      setNotice("Folder selection is available in the installed Windows app.");
      return;
    }
    if (photoPickerPending.current) return;
    photoPickerPending.current = true;
    setPhotoPickerBusy(true);
    try {
      const folder = await window.wallTouch.choosePhotoFolder();
      if (!folder || !mounted.current) return;
      // The desktop owns persistence; reflect its successful result even if its
      // snapshot notification has not reached the renderer yet.
      setSnapshot((current) => ({ ...current, settings: { ...current.settings, photoFolder: folder } }));
      setPhotos([]);
      if (await refreshPhotos()) emitAudio("commit");
      else if (mounted.current) setNotice("The selected photo folder could not be read. Open Photos to retry or choose another folder.");
    } catch {
      if (mounted.current) {
        // Selection can be persisted before dashboard reprojection rejects.
        // Reconcile with the desktop instead of leaving an old library visible.
        const latest = await window.wallTouch.getSnapshot().catch(() => null);
        if (!mounted.current) return;
        if (latest && latest.settings.photoFolder !== snapshot.settings.photoFolder) {
          setSnapshot((current) => ({ ...current, settings: { ...current.settings, photoFolder: latest.settings.photoFolder } }));
          setPhotos([]);
          await refreshPhotos();
          if (mounted.current) setNotice("Your photo folder was saved, but the dashboard refresh did not finish. The photo library has been rechecked.");
        } else {
          setNotice("The photo folder could not be selected. Try again.");
        }
        emitAudio("failure");
      }
    } finally {
      photoPickerPending.current = false;
      if (mounted.current) setPhotoPickerBusy(false);
    }
  };

  const refreshNews = async (): Promise<void> => {
    if (!window.wallTouch) {
      setNotice("Live RSS refresh is available in the installed Windows app.");
      return;
    }
    try {
      const refreshed = await window.wallTouch.refreshNews();
      setNews(refreshed);
      if (refreshed.error) throw new Error(refreshed.error);
      emitAudio("commit");
    } catch {
      emitAudio("failure");
      setNotice("The news briefing could not refresh. Cached stories remain available.");
    }
  };

  const openNewsItem = async (newsItemId: string): Promise<void> => {
    if (!window.wallTouch) {
      setNotice("News links open in Edge from the installed Windows app.");
      return;
    }
    try {
      await window.wallTouch.openNewsItem(newsItemId);
      emitAudio("commit");
    } catch {
      emitAudio("failure");
      setNotice("The news story could not open in Edge.");
    }
  };

  const selectTodayHeadline = async (newsItemId: string): Promise<void> => {
    const proofFixture = isTodayProofFixture(qualificationCaptureState) ? qualificationTodaySnapshot() : undefined;
    const todaySource = proofFixture?.today ?? snapshot.today;
    const selected = todaySource.headlines.find((headline) => headline.id === newsItemId);
    if (!selected) return;
    setSelectedNewsItem({ ...selected });
    await navigate("news", true);
  };

  const openRecipeSource = async (recipeId: string): Promise<void> => {
    if (!window.wallTouch) {
      setNotice("Recipe sources open in Edge from the installed Windows app.");
      return;
    }
    try {
      await window.wallTouch.openRecipeSource(recipeId);
      emitAudio("commit");
    } catch {
      emitAudio("failure");
      setNotice("The original recipe source could not open in Edge.");
    }
  };

  const saveRecipe = async (input: RecipeInput): Promise<void> => {
    if (window.wallTouch) {
      try {
        setRecipes(await window.wallTouch.saveRecipe(input));
        emitAudio("commit");
      } catch (error) {
        emitAudio("failure");
        throw error;
      }
    } else {
      setRecipes((current) => [{ ...input, id: crypto.randomUUID(), updatedAt: new Date().toISOString() }, ...current]);
    }
  };

  const deleteRecipe = async (id: string): Promise<void> => {
    if (window.wallTouch) {
      try {
        setRecipes(await window.wallTouch.deleteRecipe(id));
        emitAudio("commit");
      } catch (error) {
        emitAudio("failure");
        throw error;
      }
    }
    else setRecipes((current) => current.filter((recipe) => recipe.id !== id));
  };

  const exportRecipes = async (): Promise<void> => {
    if (!window.wallTouch) {
      setNotice("Recipe export is available in the installed Windows app.");
      return;
    }
    try {
      const result = await window.wallTouch.exportRecipes();
      if (result.status === "saved") {
        setNotice(`Exported ${result.recipeCount} recipes to ${result.filename}.`);
        emitAudio("commit");
      }
    } catch {
      emitAudio("failure");
      setNotice("The recipe backup could not be exported.");
    }
  };

  const restoreRecipes = async (): Promise<void> => {
    if (!window.wallTouch) {
      setNotice("Recipe restore is available in the installed Windows app.");
      return;
    }
    try {
      const result = await window.wallTouch.restoreRecipes();
      if (result.status === "restored") {
        setRecipes(await window.wallTouch.listRecipes());
        setNotice(`Restored ${result.recipeCount} recipes from ${result.filename}.`);
        emitAudio("commit");
      }
    } catch (error) {
      emitAudio("failure");
      setNotice("The recipe backup was not restored. Your current recipes are unchanged.");
      throw error;
    }
  };

  if ((safeRecoveryActive && !repairRequested) || startupState === "failed") {
    return <SafeModeHome snapshot={snapshot} />;
  }
  // Match the window background without mounting a throwaway Home scene.
  if (startupState === "pending") {
    return <div aria-busy="true" aria-label="Opening WallTouch" role="status" style={{ position: "fixed", inset: 0, background: "#06151b" }} />;
  }

  const qualificationFixture = isTodayProofFixture(qualificationCaptureState) ? qualificationTodaySnapshot() : undefined;
  const qualificationProofProjection: WallTouchSnapshot | null = qualificationFixture
    ? { ...qualificationFixture, settings: { ...qualificationFixture.settings, ...renderedAppearance, soundFeedback: "off" } }
    : null;
  const basePaintedSnapshot: WallTouchSnapshot = qualificationProofProjection ?? { ...snapshot, settings: { ...snapshot.settings, ...renderedAppearance } };
  const paintedSnapshot: WallTouchSnapshot = !qualificationProofProjection && homePhoto
    ? {
        ...basePaintedSnapshot,
        today: {
          ...basePaintedSnapshot.today,
          photo: {
            id: homePhoto.id,
            title: snapshot.today.photo?.id === homePhoto.id ? snapshot.today.photo.title : "Photo",
            assetUrl: homePhoto.url,
            capturedAt: null
          }
        }
      }
    : basePaintedSnapshot;
  const paintedNews = qualificationProofProjection ? newsFromToday(qualificationProofProjection) : news;
  const previewComposition = runtimeThemeComposition && candidateState.status === "ready"
    ? packageForTheme(runtimeThemeComposition, candidateState.theme)
    : null;
  const previewPackage: ReadyThemePreviewPackage | null = candidateState.status === "ready"
    && readyPreviewHandle?.theme === candidateState.theme
    && !readyPreviewHandle.released
    && previewComposition
    ? { theme: candidateState.theme, generation: candidateState.generation, composition: previewComposition, handle: readyPreviewHandle }
    : null;
  const boardPinSources: BoardPinSources = {
    tasks: boardInformationSources.tasks,
    reminders: boardInformationSources.reminders,
    recipes: recipes.map((recipe) => ({
      id: recipe.id,
      title: recipe.title,
      detail: `${recipe.minutes} min · serves ${recipe.servings}`
    })),
    photos: photos.map((photo) => ({ id: photo.id, title: photo.name, detail: "Local photo" })),
    hueScenes: paintedSnapshot.smartHome.scenes.map((scene) => ({
      id: scene.id,
      title: scene.name,
      detail: scene.groupKind ? `${scene.groupKind} scene` : "Hue scene"
    })),
    spotifyShortcuts: (spotifyRuntime?.playlists ?? []).map((playlist) => ({
      id: playlist.id,
      title: playlist.title,
      detail: playlist.subtitle || `${playlist.itemCount} items`
    }))
  };

  const renderActive = (route: ModuleId = active): JSX.Element => {
    switch (route) {
      case "remote":
        return <TvRemoteView api={window.wallTouch?.tvRemote} active={active === "remote" && !sceneSuspended} />;
      case "home-control":
        return <HomeControlView snapshot={paintedSnapshot.smartHome} connection={paintedSnapshot.connections.hue} onNavigate={navigate} onCommand={(command) => runHueAction((api) => api.sendHueCommand(command))} onRefresh={() => runHueAction((api) => api.refreshHue())} />;
      case "media":
        return spotifyRuntime
          ? <SpotifyMediaView
              onOpenDj={() => void navigate("dj")}
              runtime={spotifyRuntime}
              onOpenSettings={() => { setSettingsFocus("settings-spotify"); void navigate("settings"); }}
              onCommand={(command) => performSpotifyAction((api) => api.sendSpotifyCommand(command))}
              onSearch={(request) => performSpotifyAction((api) => api.searchSpotify(request))}
              onLoadPlaylists={(offset) => performSpotifyAction((api) => api.loadSpotifyPlaylists(offset))}
              autoLoadLibrary
              onBrowseCollection={request => performSpotifyAction(api => {
                if (!api.browseSpotifyCollection) throw new Error("Collection browsing unavailable");
                return api.browseSpotifyCollection(request);
              })}
              onOpenSpotify={() => window.wallTouch?.launchApplication("spotify-desktop")}
              suspended={sceneSuspended || active !== "media"}
              entryRequest={spotifyEntryRequest}
              isActive={active === "media"}
            />
          : <><Pressable className="secondary-button" style={{ minHeight: 72 }} onClick={() => void navigate("dj")}>DJ Studio</Pressable><StageDestinationView destination="media" snapshot={paintedSnapshot.media} connection={paintedSnapshot.connections.spotify} onNavigate={navigate} /></>;
      case "board":
        // Do not initialize a live drawing editor solely for a neighboring-page
        // preview. Its normal save-before-leave lifecycle remains authoritative.
        if (active !== "board") return <section className="board-page-preview"><span className="kicker">YOUR DIGITAL WHITEBOARD</span><h1>Board</h1><p>Notes, lists and drawings, ready when you are.</p></section>;
        return <BoardView
          initialPageId={boardEntry?.pageId}
          initialSceneId={boardEntry?.sceneId}
          registerBeforeLeave={registerBoardBeforeLeave}
          snapshot={paintedSnapshot.board}
          api={desktopApi!}
          sources={boardPinSources}
          recipes={recipes}
          sourceActions={{
            hue: {
              available: hueRuntime?.connection.state === "connected",
              activate: async (sceneId) => {
                if (!hueRuntime?.smartHome.scenes.some((scene) => scene.id === sceneId)) throw new Error("Hue scene is unavailable.");
                await runHueAction((api) => api.sendHueCommand({ kind: "activate-scene", sceneId }));
              }
            },
            spotify: {
              available: spotifyRuntime?.connection.state === "connected"
                && spotifyRuntime.media.selectedDevice !== null
                && spotifyRuntime.media.selectedDevice.active
                && spotifyRuntime.media.selectedDevice.available
                && !spotifyRuntime.media.selectedDevice.restricted
                && !spotifyRuntime.media.restrictions.includes("play"),
              play: async (shortcutId) => {
                const playlist = spotifyRuntime?.playlists.find((candidate) => candidate.id === shortcutId);
                if (!playlist) throw new Error("Spotify shortcut is unavailable.");
                await runSpotifyAction((api) => api.sendSpotifyCommand({ kind: "play", contextUri: playlist.uri }));
              }
            }
          }}
        />;
      case "cocktails":
        return <CocktailMatrix still={paintedSnapshot.settings.motionLevel === "still" || sceneSuspended || quickSettingsVisible} />;
      case "fruitNinja":
        return <FruitNinja onExit={() => void navigate("apps")} suspended={sceneSuspended || quickSettingsVisible} />;
      case "dj":
        return <MusicDJStudio onExit={() => void navigate("media")} runtime={spotifyRuntime ?? undefined}
          onOpenSettings={() => { setSettingsFocus("settings-spotify"); void navigate("settings"); }}
          onCommand={command => performSpotifyAction(api => api.sendSpotifyCommand(command))}
          onSearch={request => performSpotifyAction(api => api.searchSpotify(request))}
          onLoadPlaylists={offset => performSpotifyAction(api => api.loadSpotifyPlaylists(offset))}
          autoLoadLibrary
          onBrowseCollection={request => performSpotifyAction(api => {
            if (!api.browseSpotifyCollection) throw new Error("Collection browsing unavailable");
            return api.browseSpotifyCollection(request);
          })}
          onOpenSpotify={() => window.wallTouch?.launchApplication("spotify-desktop")}
          onOpenContent={uri => window.wallTouch?.openSpotifyContent?.(uri) ?? Promise.reject(new Error("Open Spotify content is available in the installed app."))}
          isActive
        />;
      case "apps":
        return <AppsShelf catalog={paintedSnapshot.applications} preferences={paintedSnapshot.settings.appsShelf} onUpdatePreferences={async (appsShelf) => updateSettings({ appsShelf })}
          onAddWebsite={window.wallTouch?.addWebsiteApplication ? async input => {
            const applications = await window.wallTouch!.addWebsiteApplication(input);
            setSnapshot(current => ({ ...current, applications }));
          } : undefined}
          onPickDesktop={window.wallTouch?.pickDesktopApplication ? async () => {
            const applications = await window.wallTouch!.pickDesktopApplication();
            if (!applications) return false;
            setSnapshot(current => ({ ...current, applications }));
            return true;
          } : undefined}
          onRemoveCustom={window.wallTouch?.removeCustomApplication ? async id => {
            const applications = await window.wallTouch!.removeCustomApplication(id);
            setSnapshot(current => ({ ...current, applications }));
          } : undefined}
          onNavigate={navigate} onLaunchApplication={async (applicationId) => {
          if (!window.wallTouch) {
            setNotice("Desktop apps and external websites open inside the installed WallTouch app.");
            return;
          }
          await window.wallTouch.launchApplication(applicationId);
        }} />;
      case "trafficLab":
      case "pokemon":
        return <EmbeddedLocalApp moduleId={route} status={embeddedLocalStatuses[route]} api={desktopApi} onNavigate={navigate} />;
      case "calendar":
        return <CalendarRoute snapshot={calendarDetail} month={calendarMonth} selectedDate={calendarSelectedDate} createRequestNonce={calendarDetailReady ? calendarCreateRequestNonce : undefined} connection={paintedSnapshot.connections.calendar} activeMode={calendarMode} focusedEventId={calendarFocus} busyOperation={calendarBusyOperation} loadError={calendarLoadError} callbacks={calendarRouteCallbacks} />;
      case "chatgpt":
        return window.wallTouch?.getAskAi ? <AskAiView api={window.wallTouch} /> : <div className="page"><h1>Ask AI</h1><p>Open the updated Windows app to chat and configure your API key.</p></div>;
      case "tasks":
        return <TasksRoute snapshot={tasksDetail} connection={paintedSnapshot.connections.tasks} activeMode={tasksMode} focusedRecord={tasksFocus} busyOperation={tasksBusyOperation} loadError={tasksLoadError} callbacks={tasksRouteCallbacks} />;
      case "news":
        return <NewsView news={paintedNews} selectedNewsItem={selectedNewsItem} onRefresh={refreshNews} onOpenNewsItem={openNewsItem} />;
      case "photos":
        return <PhotosView photos={photos} folder={paintedSnapshot.settings.photoFolder} loading={photosLoading} loadError={photosLoadError} pickerBusy={photoPickerBusy} onRefresh={() => void refreshPhotos()} onChooseFolder={choosePhotos} onHome={() => void navigate("today")} initialPhotoId={paintedSnapshot.today.photo?.id} intervalSeconds={paintedSnapshot.settings.ambientPhotoSeconds} onIntervalChange={(ambientPhotoSeconds) => { void updateSettings({ ambientPhotoSeconds }); }} suspended={sceneSuspended} />;
      case "recipes":
        return <RecipesView feedback={recipeFeedback} recipes={recipes} initialSelectedId={recipeFocus} images={recipeImages} onImageSettingsChanged={resetRecipeImages} loadError={recipesLoadError} onRetry={refreshContent} onLoadImage={loadRecipeImage} onOpenSource={openRecipeSource} onSave={saveRecipe} onDelete={deleteRecipe} onExport={exportRecipes} onRestore={restoreRecipes} onHome={() => void navigate("today")} transition={transitionUi} />;
      case "robinhood":
        return <PortfolioRoute portfolio={paintedSnapshot.today.portfolio} locale={paintedSnapshot.today.locale} connection={paintedSnapshot.connections.portfolio}
          accountLabel={robinhoodConnection?.accountLabel ?? null} authorizing={robinhoodConnection?.state === "authorizing"}
          onConnect={() => runRobinhoodAction((api) => api.connectRobinhood())}
          onRefresh={() => runRobinhoodAction((api) => api.refreshRobinhood())} />;
      case "settings":
        return <div className="page module-page settings-page settings-scroll-stack" data-testid="settings-scroll-stack"><PageHeader kicker="MAKE YOURSELF AT HOME" title="Settings" /><SettingsNavigation initialSection={settingsFocus} onSectionFocused={() => setSettingsFocus(null)} />{googleConnection && <GoogleConnectionTile snapshot={googleConnection} calendars={googleCalendars} taskLists={googleTaskLists} actions={{
          openSetupPage: async (page) => {
            if (!window.wallTouch) throw new Error("Desktop connection unavailable");
            await window.wallTouch.openGoogleSetupPage(page);
          },
          configureClientId: (clientId) => runGoogleAction((api) => api.configureGoogleClientId(clientId)),
          importCredentials: () => runGoogleAction(async (api) => {
            const result = await api.importGoogleCredentials();
            return result.status === "configured" ? result.connection : googleConnection;
          }),
          connect: () => runGoogleAction((api) => api.connectGoogle()),
          cancel: () => runGoogleAction((api) => api.cancelGoogleConnect()),
          refresh: (connection) => runGoogleAction((api) => api.refreshGoogle(connection)),
          disconnect: () => runGoogleAction((api) => api.disconnectGoogle()),
          setCalendarSelection: (ids) => runGoogleAction((api) => api.setGoogleCalendarSelection(ids)),
          setTaskListSelection: (ids) => runGoogleAction((api) => api.setGoogleTaskListSelection(ids))
        }} />}{!googleConnection && googleConnectionLoadState !== "idle" && <section aria-busy={googleConnectionLoadState !== "error"} id="settings-google" tabIndex={-1} className="settings-group google-connection-tile" data-testid="google-connection-tile" aria-label="Google connection"><div><h2>Google</h2><p>Calendar + Tasks</p></div><p role="status">{googleConnectionLoadState === "error" ? "Google connection status is unavailable. Reopen Settings to try again." : "Loading Google connection…"}</p></section>}
        {spotifyRuntime && <SpotifySettings snapshot={spotifyRuntime} actions={{
          configureClientId: (clientId) => runSpotifyAction((api) => api.configureSpotifyClient(clientId)),
          openDashboard: async () => {
            if (!window.wallTouch) throw new Error("Desktop connection unavailable");
            await window.wallTouch.openSpotifyDeveloperDashboard();
          },
          connect: () => runSpotifyAction((api) => api.connectSpotify()),
          cancel: () => runSpotifyAction((api) => api.cancelSpotifyConnect()),
          refresh: () => runSpotifyAction((api) => api.refreshSpotify()),
          disconnect: () => runSpotifyAction((api) => api.disconnectSpotify())
        }} />}{!spotifyRuntime && spotifyConnectionLoadState !== "idle" && <section aria-busy={spotifyConnectionLoadState !== "error"} id="settings-spotify" tabIndex={-1} className="settings-group spotify-settings" data-testid="spotify-settings" aria-label="Spotify connection"><div><span className="kicker">MUSIC + CONNECT</span><h2>Spotify</h2></div><p role="status">{spotifyConnectionLoadState === "error" ? "Spotify connection status is unavailable. Reopen Settings to try again." : "Loading Spotify connection…"}</p></section>}
        {hueRuntime && <HueSettings snapshot={hueRuntime} actions={{
          discover: (request) => runHueAction((api) => api.discoverHueBridges(request)),
          pair: (request) => runHueAction((api) => api.pairHueBridge(request)),
          refresh: () => runHueAction((api) => api.refreshHue()),
          disconnect: () => runHueAction((api) => api.disconnectHue())
}} />}{!hueRuntime && hueConnectionLoadState !== "idle" && <section aria-busy={hueConnectionLoadState !== "error"} id="settings-hue" tabIndex={-1} className="settings-group hue-settings" data-testid="hue-settings" aria-label="Philips Hue connection"><div><span className="kicker">LIGHTS + SCENES</span><h2>Philips Hue</h2></div><p role="status">{hueConnectionLoadState === "error" ? "Hue connection status is unavailable. Reopen Settings to try again." : "Loading Hue connection…"}</p></section>}
        {robinhoodConnection && <RobinhoodSettings snapshot={robinhoodConnection} actions={{
          connect: () => runRobinhoodAction((api) => api.connectRobinhood()),
          refresh: () => runRobinhoodAction((api) => api.refreshRobinhood()),
          disconnect: () => runRobinhoodAction((api) => api.disconnectRobinhood())
        }} />}{!robinhoodConnection && robinhoodConnectionLoadState !== "idle" && <section aria-busy={robinhoodConnectionLoadState !== "error"} id="settings-portfolio" tabIndex={-1} className="settings-group robinhood-settings" data-testid="robinhood-settings" aria-label="Robinhood connection"><div><span className="kicker">PORTFOLIO</span><h2>Robinhood</h2></div><p role="status">{robinhoodConnectionLoadState === "error" ? "Robinhood connection status is unavailable. Reopen Settings to try again." : "Loading Robinhood connection…"}</p></section>}
        <RecipeImageSettings api={window.wallTouch} onChanged={resetRecipeImages} />{provisioningPhase === "failed" && <section className="settings-group" role="status"><h2>Installation check unavailable</h2><p>Today remains available. Retry the local installation check here in Settings.</p><ActionButton className="secondary-button" onClick={() => void loadProvisioning(true)}>Try again</ActionButton></section>}{installationReviewOpen && provisioning && desktopApi && <InstallationReview onClose={closeInstallationReview} recoveryActive={safeRecoveryActive} busy={installationReviewBusy}><ProvisioningView initialState={provisioning} api={desktopApi} mode={provisioningMode} safeRecoveryActive={safeRecoveryActive} onStateChange={setProvisioning} onBusyChange={setInstallationReviewBusy} onLaunch={closeInstallationReview} onOpenConnections={closeInstallationReview} /></InstallationReview>}<ServiceHealthSettings services={paintedSnapshot.services} onRetry={(service) => { void window.wallTouch?.retryService(service).catch(() => setNotice(`${service === "displayWatcher" ? "Display watcher" : "Audio host"} recovery could not start.`)); }} /><SoundSettingsControl settings={paintedSnapshot.settings} onUpdate={updateSettings} />
        <TouchEffectsSettings settings={paintedSnapshot.settings} onUpdate={updateSettings} suspended={sceneSuspended} safeMode={safeRecoveryActive} />
        <SettingsView suspended={sceneSuspended} settings={paintedSnapshot.settings} candidateState={candidateState} previewPackage={previewPackage} installedRuntimeThemes={installedRuntimeThemes} onRequestAppearanceCandidate={requestAppearanceCandidate} onUpdate={updateSettings} onUpdateNewsFeed={updateNewsFeed} onUpdateAppearance={updateAppearance} onCancelAppearance={cancelAppearanceCandidate} onRetryAppearance={retryAppearance} onChoosePhotos={choosePhotos} onOpenGoogleSettings={() => setSettingsFocus("settings-google")} onCheckInstallation={() => {
          setProvisioningMode("repair");
          setInstallationReviewOpen(true);
          if (provisioning) setProvisioningPhase("setup");
          else void loadProvisioning(true);
        }} /></div>;
      default:
        return <HomeView now={wallClock} snapshot={paintedSnapshot} news={paintedNews} recipes={recipes} onNavigate={navigate} />;
    }
  };

  const flags = featureFlagsFor(buildProfile);
  const currentThemeComposition = runtimeThemeComposition ? packageForTheme(runtimeThemeComposition, renderedAppearance.visualTheme) : null;
  const visibleActive = active;
  const portraitSetupOnly = flags.immersiveInterfaceEnabled && (portraitOrientation === "landscape" || portraitOrientation === "invalid");
  const visibleHomeLayoutState = homeLayoutState.undoAvailableUntilMs !== null && undoNow >= homeLayoutState.undoAvailableUntilMs
    ? { ...homeLayoutState, undoAvailableUntilMs: null }
    : homeLayoutState;
  const openHomeCalendar = (target: HomeCalendarTarget): void => {
    if (!dateOnlySchema.safeParse(target.date).success) return;
    setCalendarDetailReady(false);
    setCalendarCreateRequestNonce(target.create ? ++calendarCreateSequence.current : undefined);
    setCalendarSelectedDate(target.date);
    setCalendarFocus(target.eventId ?? null);
    setCalendarMonth(target.date.slice(0, 7));
    setCalendarMode("month");
    void navigate("calendar");
  };
  const selectHomeCalendarItem = (eventId: string): void => {
    setCalendarCreateRequestNonce(undefined);
    const event = paintedSnapshot.today.calendar.find(item => item.id === eventId);
    setCalendarSelectedDate(undefined);
    setCalendarFocus(eventId);
    setCalendarMode("month");
    if (event) {
      const date = new Date(event.startAt);
      setCalendarMonth(event.allDay ? event.startAt.slice(0, 7) : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`);
    }
    void navigate("calendar");
  };
  const openHomeSpotify = (section?: SpotifyMediaEntryRequest["section"]): void => {
    setSpotifyEntryRequest(section ? { id: ++spotifyEntrySequence.current, section } : undefined);
    void navigate("media");
  };
  const portraitArrange: PortraitArrangeSession | null = arrangeSession ? {
    draft: arrangeSession.draft,
    selectedModuleId: arrangeSession.selectedModuleId,
    addingModuleId: arrangeSession.addingModuleId,
    legalAddDestinations: arrangeSession.legalAddDestinations,
    announcement: arrangeSession.announcement,
    failure: arrangeSession.failure,
    busy: arrangeSession.busy,
    conflictAvailable: arrangeSession.conflictDraft !== null,
    onSelectModule: selectArrangeModule,
    onDragModule: dragArrangeModule,
    onMove: moveArrangeModule,
    onSelectMoveDestination: selectMoveDestination,
    onResize: resizeArrangeModule,
    onRemove: removeArrangeModule,
    onReset: resetArrange,
    onDone: commitArrange,
    onCancel: cancelArrange,
    onRetry: commitArrange,
    onKeepAuthoritative: keepAuthoritativeLayout,
    onRestoreConflict: restoreConflictDraft,
    onSelectAdd: selectArrangeAdd,
    onSelectDestination: selectArrangeDestination
  } : null;
  const appearanceLayer = !portraitSetupOnly && appearanceTransition && <div className="appearance-transition" data-appearance-transition data-from-theme={appearanceTransition.fromTheme} data-to-theme={appearanceTransition.toTheme} aria-hidden="true"><div className="appearance-transition-surface appearance-transition-from">{appearanceTransition.fromSurfaces.map((surface) => <RetainedThemeSurface key={surface.id} surface={surface} owner="transition" qualificationDiagnosticsEnabled={flags.qualificationDiagnosticsEnabled} />)}</div><div className="appearance-transition-surface appearance-transition-to">{appearanceTransition.toSurfaces.map((surface) => <RetainedThemeSurface key={surface.id} surface={surface} owner="transition" qualificationDiagnosticsEnabled={flags.qualificationDiagnosticsEnabled} />)}</div></div>;
  const shell = visibleActive === "photos"
    ? <main className="shell" data-theme={resolveTheme(paintedSnapshot.settings.colorScheme)} data-active-module="photos" data-photo-mode="true" data-interface-version={flags.immersiveInterfaceEnabled ? "2" : "1"}>
      {renderActive()}
      {notice && <div className="notice" role="status"><span>{notice}</span><ActionButton aria-label="Dismiss message" onClick={() => setNotice(null)}><X /></ActionButton></div>}
    </main>
    : flags.immersiveInterfaceEnabled
    ? <><PortraitShell appearanceTransition={appearanceLayer} now={wallClock} snapshot={paintedSnapshot} active={visibleActive} news={paintedNews} recipes={recipes} recipeImage={paintedSnapshot.today.recipe ? recipeImages[recipeImageKey(paintedSnapshot.today.recipe)] ?? null : null} orientation={portraitOrientation} qualificationDiagnosticsEnabled={flags.qualificationDiagnosticsEnabled} themeSurfaces={committedThemeSurfaces} themeComposition={currentThemeComposition} qualificationCaptureState={qualificationCaptureState} suspended={sceneSuspended} moduleContent={visibleActive === "today" ? undefined : renderActive()} homeLayoutState={visibleHomeLayoutState} arrange={portraitArrange} onArrangeStart={startArrange} onUndoHomeLayout={undoHomeLayout} onNavigate={navigate} onSelectHeadline={selectTodayHeadline} onSelectCalendarItem={selectHomeCalendarItem}
      primaryContent={{ remote: renderActive("remote"), media: renderActive("media"), "home-control": renderActive("home-control"), board: renderActive("board"), apps: renderActive("apps") }}
      onSwipeNavigate={async id => { await navigate(id); if (activeRef.current !== id) throw new Error("Page change cancelled. Try again."); }}
      onOpenCalendar={openHomeCalendar} onQuickSettingsOpenChange={setQuickSettingsVisible} onQuickSoundChange={soundFeedback => updateSettings({ soundFeedback })} onOpenConnections={() => { setSettingsFocus("settings-google"); return navigate("settings"); }}
      onSelectReminderItem={(id) => { setTasksMode("reminders"); setTasksFocus({ kind: "reminder", id }); void navigate("tasks"); }}
      onSelectTaskItem={(id) => { setTasksMode("tasks"); setTasksFocus({ kind: "task", id }); void navigate("tasks"); }}
      onOpenTasks={(mode, id) => { setTasksMode(mode); setTasksFocus(id ? { kind: mode === "lists" ? "list" : mode === "reminders" ? "reminder" : "task", id } : null); void navigate("tasks"); }}
      onSelectRecipeItem={(id) => { void navigate("recipes", false, id); }}
      onToggleTask={toggleHomeTask}
      onOpenHueSettings={() => { setSettingsFocus("settings-hue"); void navigate("settings"); }} onHueCommand={(command) => runHueAction((api) => api.sendHueCommand(command))} onOpenSpotify={openHomeSpotify} onRefreshWeather={async () => {
        if (!window.wallTouch?.refreshWeather) throw new Error("Weather refresh unavailable");
        const latest = await window.wallTouch.refreshWeather();
        setSnapshot(current => ({ ...current, today: { ...current.today, weather: latest.today.weather }, connections: { ...current.connections, weather: latest.connections.weather } }));
        if (latest.connections.weather.state !== "live") throw new Error("Weather refresh failed");
      }} onRefreshSpotify={() => runSpotifyAction((api) => api.refreshSpotify())} onSpotifyCommand={(command) => runSpotifyAction((api) => api.sendSpotifyCommand(command))} />
      {!portraitSetupOnly && !arrangeSession && notice && <div className="notice" role="status"><span>{notice}</span><ActionButton aria-label="Dismiss message" onClick={() => setNotice(null)}><X /></ActionButton></div>}
    </>
    : <LegacyShell snapshot={paintedSnapshot} active={active} content={renderActive()} notice={notice} onDismissNotice={() => setNotice(null)} onNavigate={navigate} />;
  return <semanticControlsContext.Provider value={flags.immersiveInterfaceEnabled}>{shell}<VoiceAssistant snapshot={paintedSnapshot} onNavigate={async route => { await navigate(route); if (activeRef.current !== route) throw new Error("Page change cancelled. Finish the current edit first."); }}
    onHue={command => runHueAction(api => api.sendHueCommand(command))}
    onSpotify={command => runSpotifyAction(api => api.sendSpotifyCommand(command))}
    onRefreshWeather={async () => {
      if (!window.wallTouch?.refreshWeather) throw new Error("Weather refresh unavailable");
      const next = await window.wallTouch.refreshWeather();
      setSnapshot(current => ({ ...current, today: { ...current.today, weather: next.today.weather }, connections: { ...current.connections, weather: next.connections.weather } }));
      if (next.connections.weather.state !== "live") throw new Error("Weather could not refresh. Cached weather is still available.");
    }} /><TouchKeyboard /><TouchEffectsLayer scope="app" mode={paintedSnapshot.settings.touchEffects} disabled={safeRecoveryActive || sceneSuspended || (active === "fruitNinja" || active === "dj")} /><InstrumentationSurface touchTrialRuntimeBinding={touchTrialRuntimeBinding} />{!flags.immersiveInterfaceEnabled && appearanceLayer}</semanticControlsContext.Provider>;
}

function rowMajorLayoutItems(layout: HomeLayoutV1): HomeLayoutV1["activeItems"] {
  return [...layout.activeItems].sort((left, right) => left.y - right.y || left.x - right.x || homeModuleIds.indexOf(left.moduleId) - homeModuleIds.indexOf(right.moduleId));
}

function itemOrigin(layout: HomeLayoutV1, moduleId: HomeModuleId): GridOrigin {
  const item = layout.activeItems.find((candidate) => candidate.moduleId === moduleId);
  return item ? { x: item.x, y: item.y } : { x: 0, y: 0 };
}

function LegacyShell({
  snapshot,
  active,
  content,
  notice,
  onDismissNotice,
  onNavigate
}: {
  snapshot: WallTouchSnapshot;
  active: ModuleId;
  content: JSX.Element;
  notice: string | null;
  onDismissNotice: () => void;
  onNavigate: (id: ModuleId) => Promise<void>;
}): JSX.Element {
  return (
    <main className="shell" data-theme={resolveTheme(snapshot.settings.colorScheme)} data-build-input-hash={buildIdentity.fullBuildInputHash}>
      <div className="structural-grid" aria-hidden="true" />
      {content}
      {notice && (
        <div className="notice" role="status">
          <span>{notice}</span>
          <ActionButton aria-label="Dismiss message" onClick={onDismissNotice}><X /></ActionButton>
        </div>
      )}
      {!window.wallTouch && <div className="embedded-dock">
        <DockBar active={active} onNavigate={(id) => void onNavigate(id)} />
      </div>}
    </main>
  );
}

function SafeModeHome({ snapshot }: { snapshot: WallTouchSnapshot }): JSX.Element {
  const navigateHome = (): void => {
    void window.wallTouch?.navigate("today");
  };
  return <main className="shell" data-theme={resolveTheme(snapshot.settings.colorScheme)}><div className="safe-mode-home"><RefreshCw /><span className="kicker">RECOVERY // SAFE HOME</span><h1>WallTouch entered recovery mode</h1><p>The main interface stopped repeatedly. Restart, repair the installation, or keep the local recovery view open.</p><ActionButton className="primary-button" onClick={navigateHome}>Keep Safe Home visible</ActionButton></div>{!window.wallTouch && <div className="embedded-dock"><DockBar active="today" actionsEnabled={false} onNavigate={() => undefined} /></div>}</main>;
}

function HomeView({
  now,
  snapshot,
  news,
  recipes,
  onNavigate
}: {
  now: Date;
  snapshot: WallTouchSnapshot;
  news: NewsSnapshot;
  recipes: Recipe[];
  onNavigate: (id: ModuleId) => Promise<void>;
}): JSX.Element {
  const topNews = news.items.slice(0, 3);

  return (
    <div className="page home-page">
      <header className="system-header">
        <div className="identity">
          <span className="kicker">WALLTOUCH // HOME</span>
          <h1>{now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</h1>
        </div>
        <div className="system-chips">
          <StatusChip icon={snapshot.online ? Wifi : CloudOff} label={snapshot.online ? "Online" : "Offline"} tone={snapshot.online ? "success" : "warning"} />
          <StatusChip icon={Check} label="WallTouch ready" tone="success" />
          <ActionButton className="icon-control" aria-label="Settings" onClick={() => void onNavigate("settings")}><SettingsIcon /></ActionButton>
        </div>
        <time className="clock" dateTime={now.toISOString()}>{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>
      </header>

      <section className="home-grid" aria-label="At a glance">
        <article className="panel today-card">
          <div className="panel-heading">
            <div><span className="kicker">01 // TODAY</span><h2>Calendar + to-do</h2></div>
            <CalendarDays className="panel-icon" />
          </div>
          <div className="today-actions">
            <ActionButton onClick={() => void onNavigate("calendar")}><CalendarDays /> Open calendar</ActionButton>
            <ActionButton onClick={() => void onNavigate("tasks")}><Check /> Open to-do</ActionButton>
          </div>
          <div className="mini-stats">
            <span><b>Calendar</b><small>Google Calendar</small></span>
            <span><b>Tasks</b><small>Local + Google Tasks</small></span>
            <span><b>WallTouch</b><small>Ready</small></span>
          </div>
        </article>

        <ActionButton className="panel photo-card" onClick={() => void onNavigate("photos")}>
          <div className="photo-placeholder"><FolderOpen /><span>Open curated photos</span></div>
          <span className="photo-label"><span className="kicker">02 // PHOTOS</span><strong>Open photos</strong></span>
        </ActionButton>

        <article className="panel news-card">
          <div className="panel-heading"><div><span className="kicker">03 // BRIEFING</span><h2>News</h2></div><span className={`state-label ${news.stale ? "warning" : "success"}`}>{news.stale ? "Stale" : "Current"}</span></div>
          <div className="headline-list">
            {topNews.map((item) => <ActionButton key={item.id} onClick={() => void onNavigate("news")}><strong>{item.title}</strong><small>{item.source}</small></ActionButton>)}
          </div>
          <ActionButton className="text-action" onClick={() => void onNavigate("news")}>Open briefing <ChevronRight /></ActionButton>
        </article>

        <LaunchCard id="robinhood" number="04" state="Official site" onLaunch={onNavigate} description="Explicit external app launch. WallTouch never places trades." />
        <LaunchCard id="recipes" number="05" state={`${recipes.length} saved`} onLaunch={onNavigate} description="Offline library with a large-format cooking mode." />
        <LaunchCard id="chatgpt" number="06" state="Official app" onLaunch={onNavigate} description="Explicit ChatGPT Desktop launch with no shell access." />
        <LaunchCard id="pokemon" number="07" state="Local app" onLaunch={onNavigate} description="Open the custom strategy guide you are developing." />
      </section>
    </div>
  );
}

function LaunchCard({ id, number, state, onLaunch, description }: { id: ModuleId; number: string; state: string; onLaunch: (id: ModuleId) => Promise<void>; description: string }): JSX.Element {
  const meta = moduleMeta[id];
  const Icon = meta.icon;
  return (
    <article className={`panel launch-card launch-${id}`}>
      <div className="launch-top"><span className="kicker">{number} // LAUNCH</span><Icon /></div>
      <h2>{meta.label}</h2>
      <p>{description}</p>
      <div className="launch-footer"><span className="state-label ready">{state}</span><ActionButton onClick={() => void onLaunch(id)}>Open<ChevronRight /></ActionButton></div>
    </article>
  );
}

function PageHeader({ title, kicker, onHome, action }: { title: string; kicker: string; onHome?: () => void; action?: React.ReactNode }): JSX.Element {
  return <header className="page-header"><div>{onHome && <ActionButton className="back-control" onClick={onHome}><ArrowLeft /> Home</ActionButton>}<span className="kicker">{kicker}</span><h1>{title}</h1></div>{action}</header>;
}

function NewsView({ news, selectedNewsItem, onRefresh, onOpenNewsItem }: { news: NewsSnapshot; selectedNewsItem: NewsSnapshot["items"][number] | null; onRefresh: () => Promise<void>; onOpenNewsItem: (newsItemId: string) => Promise<void> }): JSX.Element {
  const orderedItems = selectedNewsItem ? [selectedNewsItem, ...news.items.filter((item) => item.id !== selectedNewsItem.id)] : news.items;
  return <div className="page module-page"><PageHeader kicker="LIVE + CACHED SOURCES" title="News briefing" action={<ActionButton className="primary-button" onClick={() => void onRefresh()}><RefreshCw /> Refresh</ActionButton>} /><div className="module-state-row"><span className={`state-label ${news.stale ? "warning" : "success"}`}>{news.stale ? "Cached or stale" : "Current"}</span><span>Updated {formatUpdated(news.updatedAt)}</span>{news.error && <span>{news.error}</span>}</div><section className="news-list">{orderedItems.length ? orderedItems.map((item) => <article key={item.id} aria-label={item.id === selectedNewsItem?.id ? `Selected story: ${item.title}` : undefined} aria-current={item.id === selectedNewsItem?.id ? "true" : undefined}><div><span>{item.source}</span><time>{formatPublished(item.publishedAt)}</time></div><h2>{item.title}</h2><p>{item.summary || "Open the source to read the full story."}</p><ActionButton onClick={() => void onOpenNewsItem(item.id)}>Read at source <ExternalLink /></ActionButton></article>) : <EmptyState icon={CloudOff} title="No cached news" description="Connect to the internet and refresh the configured RSS source." />}</section></div>;
}

function RecipesView({ feedback, recipes, initialSelectedId = null, images, onImageSettingsChanged, loadError, onRetry, onLoadImage, onOpenSource, onSave, onDelete, onExport, onRestore, onHome, transition }: { feedback: RecipeFeedbackController; recipes: Recipe[]; initialSelectedId?: string | null; images: Readonly<Record<string, RecipeImageResult>>; onImageSettingsChanged: () => void; loadError: string | null; onRetry: () => Promise<void>; onLoadImage: (recipe: Pick<Recipe, "id" | "title">) => Promise<void>; onOpenSource: (id: string) => Promise<void>; onSave: (input: RecipeInput) => Promise<void>; onDelete: (id: string) => Promise<void>; onExport: () => Promise<void>; onRestore: () => Promise<void>; onHome: () => void; transition: (kind: "route" | "sheet", commit: () => void) => Promise<unknown> }): JSX.Element {
  const [selectedId, setSelectedId] = useState(initialSelectedId ?? recipes[0]?.id ?? null);
  const [query, setQuery] = useState("");
  const [underThirty, setUnderThirty] = useState(false);
  const [sort, setSort] = useState<"library" | "time" | "ingredients">("library");
  const [acceptedImages, setAcceptedImages] = useState<Readonly<Record<string, RecipeImageResult>>>({});
  const [selectedIngredients, setSelectedIngredients, ingredientMatch, setIngredientMatch] = useSavedRecipeIngredients();
  const ingredientOptions = useMemo(() => buildIngredientCatalog(recipes), [recipes]);
  const visibleRecipes = useMemo(() => filterRecipes(recipes, query, underThirty, sort, selectedIngredients, ingredientMatch), [recipes, query, underThirty, sort, selectedIngredients, ingredientMatch]);
  const [adding, setAdding] = useState(false);
  const [cooking, setCooking] = useState(false);
  const [confirmation, setConfirmation] = useState<{ kind: "delete"; recipe: Recipe } | { kind: "restore" } | null>(null);
  const [confirmationPending, setConfirmationPending] = useState(false);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const confirmationDialogRef = useRef<HTMLElement>(null);
  const confirmationTriggerRef = useRef<HTMLElement | null>(null);
  const restoreConfirmationFocusRef = useRef(false);
  const selected = visibleRecipes.find((recipe) => recipe.id === selectedId) ?? visibleRecipes[0];
  const selectedImageId = selected?.id;
  const selectedImageTitle = selected?.title;
  useEffect(() => {
    let current = true;
    if (selectedImageId && selectedImageTitle) {
      const recipe = { id: selectedImageId, title: selectedImageTitle };
      if (!images[recipeImageKey(recipe)]) queueMicrotask(() => { if (current) void onLoadImage(recipe); });
    }
    return () => { current = false; };
  }, [onLoadImage, selectedImageId, selectedImageTitle, images]);
  const closeConfirmation = useCallback(() => {
    restoreConfirmationFocusRef.current = true;
    setConfirmation(null);
  }, []);
  const openConfirmation = (next: { kind: "delete"; recipe: Recipe } | { kind: "restore" }, trigger: HTMLElement): void => {
    confirmationTriggerRef.current = trigger;
    setConfirmationError(null);
    setConfirmation(next);
  };
  useLayoutEffect(() => {
    if (confirmation || !restoreConfirmationFocusRef.current) return;
    restoreConfirmationFocusRef.current = false;
    if (confirmationTriggerRef.current?.isConnected) confirmationTriggerRef.current.focus();
  }, [confirmation]);
  useEffect(() => {
    if (!confirmation) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      const dialog = confirmationDialogRef.current;
      if (!dialog) return;
      if (event.key === "Escape") {
        if (confirmationPending) return;
        event.preventDefault();
        closeConfirmation();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')];
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
      } else if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [closeConfirmation, confirmation, confirmationPending]);
  if (cooking && selected) return <CookingView feedback={feedback} recipe={selected} onExit={() => { void transition("route", () => setCooking(false)); }} onHome={onHome} />;

  const confirmDestructiveAction = async (): Promise<void> => {
    if (!confirmation || confirmationPending) return;
    setConfirmationPending(true);
    setConfirmationError(null);
    try {
      if (confirmation.kind === "delete") await onDelete(confirmation.recipe.id);
      else await onRestore();
      closeConfirmation();
    } catch {
      setConfirmationError(confirmation.kind === "delete" ? "The recipe could not be removed." : "The recipe backup could not be restored.");
    } finally {
      setConfirmationPending(false);
    }
  };
  const headerActions = <div className="recipe-header-actions"><ActionButton onClick={() => void onExport()}><Download /> Export</ActionButton><ActionButton onClick={(event) => openConfirmation({ kind: "restore" }, event.currentTarget)}><Upload /> Restore</ActionButton><ActionButton className="primary-button" onClick={() => { void transition("sheet", () => setAdding(true)); }}><Plus /> New recipe</ActionButton></div>;

  return <div className="page module-page recipes-page">
    <div data-recipe-dialog-background inert={confirmation ? true : undefined} aria-hidden={confirmation ? true : undefined}>
      <PageHeader kicker="OFFLINE KITCHEN LIBRARY" title="Recipes" action={headerActions} />
      <div className="recipe-library-controls">
        <label>Search recipes or ingredients<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Recipe, chicken, tomato…" /></label>
        <label>Sort recipes<select value={sort} onChange={event => setSort(event.target.value as typeof sort)}><option value="library">Library order</option><option value="time">Shortest total time</option><option value="ingredients">Fewest ingredients</option></select></label>
        <label className="recipe-quick-filter"><input type="checkbox" checked={underThirty} onChange={event => setUnderThirty(event.target.checked)} />Under 30 minutes</label>
        <span role="status">{visibleRecipes.length} of {recipes.length} recipes</span>
      </div>
      <RecipeIngredientPicker initiallyExpanded={selectedIngredients.length > 0} options={ingredientOptions} selected={selectedIngredients} onChange={setSelectedIngredients} matchMode={ingredientMatch} onMatchModeChange={setIngredientMatch} />
      {selected && images[recipeImageKey(selected)] && images[recipeImageKey(selected)]?.status !== "ready" && <ActionButton className="secondary-button" onClick={onImageSettingsChanged}>Retry recipe image</ActionButton>}
      <div className="recipe-layout">
        <aside className="recipe-list">{visibleRecipes.map((recipe) => <ActionButton className={selected?.id === recipe.id ? "selected" : ""} key={recipe.id} onClick={() => setSelectedId(recipe.id)}><strong>{recipe.title}</strong><span><Clock3 /> {recipe.minutes} min · {recipe.ingredients.length} ingredients · {recipe.servings} servings</span>{recipe.feedback?.rating && <span className="recipe-feedback-summary">★ {recipe.feedback.rating} / 5</span>}</ActionButton>)}</aside>
        {selected ? <article className="recipe-detail"><RecipeDetailImage recipe={selected} image={acceptedImages[recipeImageKey(selected)] ?? images[recipeImageKey(selected)] ?? null} /><div className="recipe-under-photo-tools"><RecipeImageReplacement key={recipeImageKey(selected)} recipe={selected} onAccepted={image => { setAcceptedImages(current => ({ ...current, [recipeImageKey(selected)]: image })); onImageSettingsChanged(); }} />{selected.sourceUrl && <ActionButton className="secondary-button recipe-source-button" aria-label="Open original source" title="Open original source" onClick={() => void onOpenSource(selected.id)}><ExternalLink aria-hidden="true" /><span>Source</span></ActionButton>}</div><div className="recipe-title-row"><div><span className="kicker">RECIPE // {selected.minutes} MIN TOTAL</span><h2>{selected.title}</h2><p>{selected.description}</p><div className="recipe-facts"><span>{selected.minutes} minutes</span><span>{selected.servings} servings</span><span>{selected.steps.length} steps</span></div></div><div className="recipe-actions"><ActionButton className="primary-button" onClick={() => { void transition("route", () => setCooking(true)); }}><CookingPot /> Cooking mode</ActionButton><ActionButton className="danger-button" onClick={(event) => openConfirmation({ kind: "delete", recipe: selected }, event.currentTarget)}><Trash2 /> Remove</ActionButton><RecipeFeedback key={selected.id} recipe={selected} controller={feedback} /><RecipeNutrition recipe={selected} /></div></div><div className="recipe-columns"><section><h3>Ingredients</h3><ul>{selected.ingredients.map((ingredient) => <li key={ingredient}>{ingredient}</li>)}</ul></section><section><h3>Method</h3><ol>{selected.steps.map((step) => <li key={step}>{step}</li>)}</ol></section></div></article> : loadError ? <EmptyState icon={CloudOff} title="Recipe library unavailable" description={loadError} action={<ActionButton className="primary-button" onClick={() => void onRetry()}>Retry recipe library</ActionButton>} /> : recipes.length ? <EmptyState icon={CookingPot} title="No matching recipes" description="No recipe matches your ingredient choices and other filters. Change the matching option or clear filters to see more." action={<ActionButton onClick={() => { setQuery(""); setUnderThirty(false); setSelectedIngredients([]); }}>Clear filters</ActionButton>} /> : <EmptyState icon={CookingPot} title="No recipes yet" description="Add the first recipe to build an offline kitchen library." />}
      </div>
      <RecipeImageSettings api={window.wallTouch} onChanged={onImageSettingsChanged} />
      {adding && <RecipeForm onCancel={() => { void transition("sheet", () => setAdding(false)); }} onSave={async (input) => { await onSave(input); await transition("sheet", () => setAdding(false)); }} />}
    </div>
    {confirmation && <div className="sheet-backdrop"><section ref={confirmationDialogRef} className="recipe-form confirmation-dialog" role="dialog" aria-modal="true" aria-labelledby="recipe-confirmation-title" tabIndex={-1}><header><div><span className="kicker">CONFIRM OWNER ACTION</span><h2 id="recipe-confirmation-title">{confirmation.kind === "delete" ? `Remove ${confirmation.recipe.title}?` : "Replace the recipe library?"}</h2></div></header><p>{confirmation.kind === "delete" ? "This removes the selected local recipe." : "Choose a WallTouch backup next. A valid backup replaces the current recipe library."}</p>{confirmationError && <p role="alert" className="field-error">{confirmationError}</p>}<footer><ActionButton autoFocus disabled={confirmationPending} onClick={closeConfirmation}>Cancel</ActionButton><ActionButton className="danger-button" disabled={confirmationPending} onClick={() => void confirmDestructiveAction()}>{confirmationPending ? "Working" : confirmation.kind === "delete" ? "Remove recipe" : "Choose backup and replace"}</ActionButton></footer></section></div>}
  </div>;
}

function RecipeDetailImage({ recipe, image }: { recipe: Recipe; image: RecipeImageResult | null }): JSX.Element {
  if (image?.status === "ready") {
    return <img className="recipe-detail-image" src={image.assetUrl} alt={`${recipe.title} recipe`} />;
  }
  const message = recipeImageStateCopy(image);
  return <div className="recipe-detail-image-state" role="status"><Soup aria-hidden="true" /><span>{message}</span></div>;
}

function CookingView({ recipe, feedback, onExit, onHome }: { feedback: RecipeFeedbackController; recipe: Recipe; onExit: () => void; onHome: () => void }): JSX.Element {
  const [anchorStep, setAnchorStep] = useState(0);
  const [pages, setPages] = useState<number[][]>(() => recipe.steps.map((_, index) => [index]));
  const viewportRef = useRef<HTMLDivElement>(null);
  const measurementRef = useRef<HTMLOListElement>(null);
  const pageIndex = Math.max(0, pages.findIndex(page => page.includes(anchorStep)));
  const visibleSteps = pages[pageIndex] ?? [];
  const firstStep = visibleSteps[0] ?? 0;
  const lastStep = visibleSteps.at(-1) ?? 0;
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const measurement = measurementRef.current;
    if (!viewport || !measurement) return;
    let frame = 0;
    const scheduleMeasure = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!viewport.clientHeight) return;
        const heights = [...measurement.children].map(child => child.getBoundingClientRect().height);
        const gap = parseFloat(getComputedStyle(measurement).rowGap) || 0;
        const next = paginateCookingSteps(heights, viewport.clientHeight - 2, gap);
        setPages(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
      });
    };
    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(viewport);
    observer.observe(measurement);
    scheduleMeasure();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [recipe.steps]);
  useLayoutEffect(() => { if (viewportRef.current) viewportRef.current.scrollTop = 0; }, [firstStep, lastStep]);
  const [completedIngredients, setCompletedIngredients] = useState<ReadonlySet<string>>(() => new Set());
  const [wakeLockActive, setWakeLockActive] = useState<boolean | null>(() => window.wallTouch ? null : false);
  useEffect(() => {
    let mounted = true;
    const api = window.wallTouch;
    if (!api) return;
    void api.setCookingWakeLock(true).then(
      (result) => { if (mounted) setWakeLockActive(result.active); },
      () => { if (mounted) setWakeLockActive(false); }
    );
    return () => {
      mounted = false;
      void api.setCookingWakeLock(false).catch(() => undefined);
    };
  }, []);
  const renderStep = (index: number): JSX.Element => <li key={index} className="cooking-step" value={index + 1}>
    <span className="cooking-step-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
    <div><h3>Step {index + 1}</h3><p>{recipe.steps[index]}</p></div>
  </li>;
  return <div className="cooking-view">
    <header className="cooking-header">
      <ActionButton onClick={onExit}><ArrowLeft /> Exit cooking</ActionButton>
      <div className="cooking-heading"><span className="kicker">IN THE KITCHEN</span><h1>{recipe.title}</h1>
        <div className="cooking-meta"><span><Clock3 aria-hidden="true" /> {recipe.minutes} min</span><span>{recipe.servings} servings</span>
          <span className={`state-label ${wakeLockActive ? "success" : wakeLockActive === false ? "warning" : ""}`} role="status">{wakeLockActive ? "Display stays awake" : wakeLockActive === false ? "Keep-awake unavailable" : "Starting keep-awake"}</span></div>
      </div>
    </header>
    <div className="cooking-content">
      <aside aria-label="Ingredient checklist"><RecipeFeedback recipe={recipe} controller={feedback} /><div className="cooking-section-heading"><span className="kicker">PREP & GATHER</span><h2>Ingredients</h2><span>{completedIngredients.size} of {recipe.ingredients.length} gathered</span></div>
        {recipe.ingredients.map((item, index) => <label key={index} className={completedIngredients.has(item) ? "is-gathered" : ""}>
          <input className="cooking-ingredient-checkbox" type="checkbox" checked={completedIngredients.has(item)} style={{ minHeight: minimumTargetCssPx, minWidth: minimumTargetCssPx, touchAction: "manipulation" }} onChange={(event) => setCompletedIngredients((current) => { const next = new Set(current); if (event.target.checked) next.add(item); else next.delete(item); return next; })} /><span>{item}</span>
        </label>)}
      </aside>
      <main className="cooking-method"><div className="cooking-section-heading"><span className="kicker">LET’S MAKE IT</span><h2>Method</h2><span className="cooking-progress" aria-live="polite">{firstStep === lastStep ? `Step ${firstStep + 1}` : `Steps ${firstStep + 1}–${lastStep + 1}`} of {recipe.steps.length}</span></div>
        <div className="cooking-steps-viewport" ref={viewportRef} tabIndex={0} role="region" aria-label="Cooking instructions">
          <ol className="cooking-steps" start={firstStep + 1}>{visibleSteps.map(renderStep)}</ol>
          <div className="cooking-measure-bin" aria-hidden="true" inert><ol className="cooking-steps" ref={measurementRef}>{recipe.steps.map((_, index) => renderStep(index))}</ol></div>
        </div>
      </main>
    </div>
    <footer className="cooking-footer">
      <ActionButton aria-label="Return Home from cooking" onClick={onHome}>Home</ActionButton>
      <ActionButton disabled={pageIndex === 0} onClick={() => setAnchorStep(pages[pageIndex - 1][0])}><ChevronLeft /> Previous</ActionButton>
      <span className="cooking-page-count">Page {pageIndex + 1} / {pages.length}</span>
      <ActionButton className="next-step" onClick={() => pageIndex === pages.length - 1 ? onExit() : setAnchorStep(pages[pageIndex + 1][0])}>{pageIndex === pages.length - 1 ? <>Finish cooking <Check /></> : <>Next page <ChevronRight /></>}</ActionButton>
    </footer>
  </div>;
}

function RecipeForm({ onCancel, onSave }: { onCancel: () => void; onSave: (input: RecipeInput) => Promise<void> }): JSX.Element {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [minutes, setMinutes] = useState("30");
  const [servings, setServings] = useState("4");
  const [sourceUrl, setSourceUrl] = useState("");
  const [ingredients, setIngredients] = useState("");
  const [steps, setSteps] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (): Promise<void> => {
    const parsed = recipeInputSchema.safeParse({ title, description, minutes: Number(minutes), servings: Number(servings), ingredients: ingredients.split("\n").map((value) => value.trim()).filter(Boolean), steps: steps.split("\n").map((value) => value.trim()).filter(Boolean), sourceUrl: sourceUrl.trim() });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the recipe details and try again.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onSave(parsed.data);
    } catch {
      setError("The recipe could not be saved. Your entries are still here.");
      setPending(false);
    }
  };
return <div className="sheet-backdrop"><form className="recipe-form" role="dialog" aria-modal="true" aria-labelledby="add-recipe-title" onSubmit={(event) => { event.preventDefault(); void submit(); }}><header><div><span className="kicker">NEW LOCAL RECIPE</span><h2 id="add-recipe-title">Add recipe</h2></div><ActionButton type="button" disabled={pending} onClick={onCancel} aria-label="Close"><X /></ActionButton></header><label>Recipe name<input required value={title} onChange={(event) => setTitle(event.target.value)} /></label><label>Short description<input value={description} onChange={(event) => setDescription(event.target.value)} /></label><div className="recipe-form-metrics"><label>Minutes<input required type="number" inputMode="numeric" min="1" max="1440" value={minutes} onChange={(event) => setMinutes(event.target.value)} /></label><label>Servings<input required type="number" inputMode="numeric" min="1" max="100" value={servings} onChange={(event) => setServings(event.target.value)} /></label></div><label>Source URL<input type="url" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="https://example.com/recipe" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} /></label><label>Ingredients, one per line<textarea aria-label="Ingredients, one per line" required rows={5} value={ingredients} onChange={(event) => setIngredients(event.target.value)} /></label><label>Steps, one per line<textarea aria-label="Steps, one per line" required rows={6} value={steps} onChange={(event) => setSteps(event.target.value)} /></label>{error && <p className="field-error" role="alert">{error}</p>}<footer><ActionButton type="button" disabled={pending} onClick={onCancel}>Cancel</ActionButton><ActionButton className="primary-button" type="submit" disabled={pending}>{pending ? "Saving recipe" : "Save recipe"}</ActionButton></footer></form></div>;
}

export function SoundSettingsControl({ settings, onUpdate }: { settings: WallTouchSettings; onUpdate: (patch: RendererSettingsPatch) => Promise<void> }): JSX.Element {
  const [draft, setDraft] = useState(settings.soundFeedback);
  const [failedChoice, setFailedChoice] = useState<WallTouchSettings["soundFeedback"] | null>(null);
  const [pending, setPending] = useState(false);
  const persist = (soundFeedback: WallTouchSettings["soundFeedback"]): void => {
    setDraft(soundFeedback);
    setFailedChoice(null);
    setPending(true);
    void onUpdate({ soundFeedback }).then(
      () => setPending(false),
      () => {
        setPending(false);
        setFailedChoice(soundFeedback);
      }
    );
  };
  const semanticControlsEnabled = useContext(semanticControlsContext);
  const soundOptions = ["off", "subtle"] as const;
  const soundSelector = semanticControlsEnabled
    ? <SegmentedSelection value={draft} options={soundOptions.map((value) => ({ value, label: value === "off" ? "Off" : "Subtle" }))} onChange={persist} label="Sound feedback" disabled={pending} />
    : <div className="segmented" role="radiogroup" aria-label="Sound feedback">{soundOptions.map((value) => <label className={draft === value ? "selected" : ""} key={value}><input type="radio" name="sound-feedback" value={value} checked={draft === value} disabled={pending} onChange={() => persist(value)} />{draft === value && <Check />}{value === "off" ? "Off" : "Subtle"}</label>)}</div>;
  return <div className="sound-settings-control"><SettingsGroup title="Sound feedback" description="Quiet cues after actions.">{soundSelector}{failedChoice && <><p className="field-error" role="alert">The sound setting could not be saved.</p><ActionButton className="secondary-button" type="button" onClick={() => persist(failedChoice)}>Retry sound setting</ActionButton></>}</SettingsGroup></div>;
}

export function ServiceHealthSettings({ services, onRetry }: { services: WallTouchSnapshot["services"]; onRetry: (service: RecoverableService) => void }): JSX.Element | null {
  const entries = (["displayWatcher", "audioHost"] as const).filter((service) => services[service] !== "ok");
  if (!entries.length) return null;
  return <div className="page module-page settings-page"><div className="settings-grid"><SettingsGroup title="Service recovery" description="Local controls remain available while these fixed-purpose services recover.">{entries.map((service) => {
    const label = service === "displayWatcher" ? "Display watcher" : "Audio host";
    return <div className="service-repair" key={service}><span>{label} {services[service]}</span><ActionButton className="secondary-button" type="button" onClick={() => onRetry(service)}>Retry {service === "displayWatcher" ? "display watcher" : "audio host"}</ActionButton></div>;
  })}</SettingsGroup></div></div>;
}

function SettingsView({ suspended, settings, candidateState, previewPackage, installedRuntimeThemes, onRequestAppearanceCandidate, onUpdate, onUpdateNewsFeed, onUpdateAppearance, onCancelAppearance, onRetryAppearance, onChoosePhotos, onCheckInstallation, onOpenGoogleSettings }: { suspended: boolean; settings: WallTouchSettings; candidateState: CandidateState; previewPackage: ReadyThemePreviewPackage | null; installedRuntimeThemes: readonly VisualThemeId[]; onRequestAppearanceCandidate: (theme: AppearanceDraft["visualTheme"]) => void; onUpdate: (patch: RendererSettingsPatch) => Promise<void>; onUpdateNewsFeed: (newsFeedUrl: string) => Promise<void>; onUpdateAppearance: (draft: AppearanceDraft) => Promise<void>; onCancelAppearance: () => void; onRetryAppearance: () => void; onChoosePhotos: () => Promise<void>; onCheckInstallation: () => void; onOpenGoogleSettings: () => void }): JSX.Element {
  const semanticControlsEnabled = useContext(semanticControlsContext);
  const startupControl = semanticControlsEnabled
    ? <Toggle checked={settings.startAtLogin} onCheckedChange={(startAtLogin) => void onUpdate({ startAtLogin })} label="Start at login" />
    : <label className="toggle-row"><span>Start at login</span><input type="checkbox" checked={settings.startAtLogin} onChange={(event) => void onUpdate({ startAtLogin: event.target.checked })} /></label>;
  return (
    <div className="page module-page settings-page">
      <div className="settings-grid">
        <SettingsGroup id="settings-theme" title="Theme" description="Choose a theme, preview its motion, and apply it when you’re ready.">
          <ThemePicker
            suspended={suspended}
            persisted={{ visualTheme: settings.visualTheme, colorScheme: settings.colorScheme, motionLevel: settings.motionLevel }}
            candidateState={candidateState}
            previewPackage={previewPackage}
            installedThemes={installedRuntimeThemes}
            onRequestCandidate={onRequestAppearanceCandidate}
            onApply={(draft) => void onUpdateAppearance(draft)}
            onCancel={onCancelAppearance}
            onRetry={onRetryAppearance}
          />
        </SettingsGroup>
        <SettingsGroup title="Calendar & Tasks" description="Connected Google calendars and task lists appear inside WallTouch. Local lists and reminders work without an account.">
          <GoogleSettingsShortcut onOpen={onOpenGoogleSettings} />
          <p>Outlook, Microsoft To Do, and Todoist are website shortcuts in Apps. They do not sync into WallTouch.</p>
        </SettingsGroup>
        <SettingsGroup title="News" description="Choose one HTTPS RSS or Atom feed. Full stories open in Edge.">
          <NewsFeedSettingsControl value={settings.newsFeedUrl} onSave={onUpdateNewsFeed} />
        </SettingsGroup>
        <SettingsGroup title="Photos" description={settings.photoFolder ?? "No local folder selected"}>
          <ActionButton className="secondary-button" onClick={() => void onChoosePhotos()}>
            <FolderOpen /> Choose photo folder
          </ActionButton>
          <p>Photos from this folder stay inside WallTouch. Google Photos and OneDrive websites are separate shortcuts in Apps; they do not sync into this library.</p>
        </SettingsGroup>
        <SettingsGroup title="Pokemon app" description="Bundled offline guide">
          <p>The bundled offline guide is managed and verified by WallTouch repair.</p>
        </SettingsGroup>
        <SettingsGroup id="settings-device" title="Device" description="Display inactivity and Windows startup preferences.">
          <DisplayIdleSettings value={settings.displayOffMinutes} onUpdate={onUpdate} />
          {startupControl}
        </SettingsGroup>
        <SettingsGroup title="Installation" description="Review local checks, repair actions, provider confirmations, and support export.">
          <ActionButton className="secondary-button" onClick={onCheckInstallation}>Check installation</ActionButton>
        </SettingsGroup>
      </div>
    </div>
  );
}

function NewsFeedSettingsControl({ value, onSave }: { value: string; onSave: (newsFeedUrl: string) => Promise<void> }): JSX.Element {
  const [draft, setDraft] = useState(value);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const submit = async (): Promise<void> => {
    const parsed = newsFeedUrlSchema.safeParse(draft);
    if (!parsed.success) {
      setSaved(false);
      setError(parsed.error.issues[0]?.message ?? "Use a credential-free HTTPS news feed URL.");
      return;
    }
    setPending(true);
    setSaved(false);
    setError(null);
    try {
      await onSave(parsed.data);
      setSaved(true);
    } catch (caught) {
      setError(caught instanceof NewsFeedRefreshError
        ? "The feed was saved, but it could not be refreshed. Cached stories remain available."
        : "The news feed could not be saved. Your previous setting remains unchanged.");
    } finally {
      setPending(false);
    }
  };
  return <form className="settings-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}><label>News RSS feed<input aria-label="News RSS feed" type="url" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={draft} onChange={(event) => { setDraft(event.target.value); setSaved(false); setError(null); }} /></label>{error && <p className="field-error" role="alert">{error}</p>}{saved && <p className="field-success" role="status">News feed saved and refreshed.</p>}<ActionButton className="secondary-button" type="submit" disabled={pending}>{pending ? "Saving feed" : "Save news feed"}</ActionButton></form>;
}

class NewsFeedRefreshError extends Error {}

function SettingsGroup({ id, title, description, children }: { id?: string; title: string; description: string; children: React.ReactNode }): JSX.Element {
  return <section id={id} tabIndex={id ? -1 : undefined} className="settings-group"><div><h2>{title}</h2><p>{description}</p></div><div className="settings-control">{children}</div></section>;
}

function EmptyState({ icon: Icon, title, description, action }: { icon: React.ComponentType<{ className?: string }>; title: string; description: string; action?: React.ReactNode }): JSX.Element {
  return <div className="empty-state"><Icon /><h2>{title}</h2><p>{description}</p>{action}</div>;
}

function StatusChip({ icon: Icon, label, tone }: { icon: React.ComponentType; label: string; tone: string }): JSX.Element {
  return <span className={`status-chip ${tone}`}><Icon />{label}</span>;
}

function resolveTheme(theme: ColorScheme): "day" | "night" {
  if (theme !== "auto") return theme;
  const hour = new Date().getHours();
  return hour >= 7 && hour < 19 ? "day" : "night";
}

function formatUpdated(value: string | null): string {
  if (!value) return "not yet";
  return new Date(value).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
}

function formatPublished(value: string | null): string {
  if (!value) return "Time unavailable";
  return new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
