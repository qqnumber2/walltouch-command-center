import type { ScreenBrightness } from "./screenControls";
import { z } from "zod";
import { recipeNutritionSchema } from "./recipeNutrition";
import type { JarvisChatApi } from "./jarvisChat";
import type { ShellCloseCancellation, ShellCloseRequest, ShellCloseResult } from "./shellCloseContracts";
export { visualThemeIds, visualThemeIdSchema, type VisualThemeId } from "./themeContracts";
export type { QualificationInputApi } from "./inputWorkloadContracts";
export type { QualificationTrialsApi } from "./touchTrialContracts";
import { visualThemeIdSchema } from "./themeContracts";
import { homeLayoutSchema, type HomeLayoutV1 } from "./homeLayout";
export {
  boardCachedMediaIdSchema,
  boardDocumentV1Schema,
  boardExportBundleRequestSchema,
  boardExportResultSchema,
  boardExportImageRequestSchema,
  boardFlushResultSchema,
  boardItemSchema,
  boardMutationRequestSchema,
  boardMutationResultSchema,
  boardNoPayloadRequestSchema,
  boardPhotoPinRequestSchema,
  boardPageSchema,
  boardRectangleSchema,
  boardRecoverySchema,
  boardSceneDocumentV1Schema,
  boardSceneLoadRequestSchema,
  boardSceneLoadResultSchema,
  boardSceneSaveRequestSchema,
  boardSceneSaveResultSchema,
  boardSnapshotSchema,
  boardResolvedItemSummarySchema,
  boardServiceMutationRequestSchema,
  MAX_BOARD_IMAGE_BYTES,
  createDefaultBoardDocument,
  type BoardCachedMediaId,
  type BoardDocumentV1,
  type BoardExportBundleRequest,
  type BoardExportResult,
  type BoardExportImageRequest,
  type BoardFlushResult,
  type BoardItem,
  type BoardMutationRequest,
  type BoardMutationResult,
  type BoardResolvedItemSummary,
  type BoardServiceMutationRequest,
  type BoardPage,
  type BoardRectangle,
  type BoardRecovery,
  type BoardSceneDocumentV1,
  type BoardSceneLoadRequest,
  type BoardSceneLoadResult,
  type BoardSceneSaveRequest,
  type BoardSceneSaveResult,
  type BoardSnapshot
} from "./board";
import { boardSnapshotSchema, type BoardDocumentV1, type BoardExportResult, type BoardFlushResult, type BoardMutationResult, type BoardSceneDocumentV1, type BoardSceneLoadResult, type BoardSceneSaveResult, type BoardServiceMutationRequest, type BoardSnapshot } from "./board";
import type { DisplayMetricsSnapshot, InteractionCancellation } from "./displayContracts";
import type { WakeGeneration } from "./wakeGuardContracts";
import type { RobinhoodShellApi } from "./robinhood";
import { robinhoodHoldingSchema, robinhoodHoldingsStateSchema } from "./robinhood";
import type { HomeWidgetsApi } from "./homeWidgets";
import type { VoiceShellApi } from "./voice";
import type { AskAiShellApi } from "./askAi";
import type { AudioEvent, AudioHostCommand, AudioHostStatus } from "./audioContracts";
import type { ProviderTransitionPrepare } from "./transitionContracts";
import type { EmbeddedLocalAppStatus, EmbeddedLocalViewport } from "./embeddedLocalApps";
import type { HueShellApi } from "./hue";
import type { SpotifyShellApi } from "./spotify";
import {
  providerOnboardingIdSchema,
  provisioningStepIdSchema,
  provisioningStepInputSchema,
  type ProviderOnboardingId,
  type ProvisioningSnapshot,
  type ProvisioningStepId,
  type ProvisioningStepInput
} from "./provisioning";
import { weatherCategorySchema, weatherSnapshotSchema, type WeatherLocationChoice } from "./weather";
import { moduleIdSchema, type ModuleId } from "./navigation";
import {
  dateOnlySchema,
  googleConnectionSnapshotSchema,
  informationReasonSchema,
  informationSourceSchema,
  type CalendarDetailRequest,
  type CalendarDetailSnapshot,
  type GoogleConnectionSnapshot,
  type InformationMutationRequest,
  type InformationMutationResult,
  type TasksDetailRequest,
  type TasksDetailSnapshot
} from "./information";
export {
  calendarDetailRequestSchema,
  calendarDetailSnapshotSchema,
  googleCalendarSelectionRequestSchema,
  googleConnectionSnapshotSchema,
  googleTaskListSelectionRequestSchema,
  informationMutationRequestSchema,
  informationMutationResultSchema,
  informationProviderItemOpenRequestSchema,
  tasksDetailRequestSchema,
  tasksDetailSnapshotSchema,
  type CalendarDetailRequest,
  type CalendarDetailSnapshot,
  type GoogleConnectionSnapshot,
  type InformationMutationRequest,
  type InformationMutationResult,
  type TasksDetailRequest,
  type TasksDetailSnapshot
} from "./information";
export {
  detailRouteIds,
  moduleIds,
  moduleIds as foundationModuleIds,
  moduleIdSchema,
  moduleIdSchema as foundationModuleIdSchema,
  primaryDestinationIds,
  primaryDestinationIdSchema,
  type ModuleId,
  type ModuleId as FoundationModuleId,
  type PrimaryDestinationId
} from "./navigation";

export const launchModeSchema = z.enum(["externalEdge", "embeddedLocal", "desktopApplication"]);
export type LaunchMode = z.infer<typeof launchModeSchema>;

export const colorSchemeSchema = z.enum(["auto", "day", "night"]);
export type ColorScheme = z.infer<typeof colorSchemeSchema>;

export const newsFeedUrlSchema = z.string().trim().max(2048).superRefine((value, context) => {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && isPublicNewsHostname(url.hostname)) return;
  } catch {
    // The validation issue below is intentionally generic.
  }
  context.addIssue({ code: "custom", message: "Use a credential-free HTTPS news feed URL on the public internet." });
});

export function isPublicNewsHostname(value: string): boolean {
  const hostname = value.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname.endsWith(".home.arpa")) return false;

  const ipv4 = parseIpv4(hostname);
  if (ipv4) return isPublicIpv4(ipv4);
  if (hostname.includes(":")) return isPublicIpv6(hostname);
  return hostname.includes(".");
}

function parseIpv4(hostname: string): [number, number, number, number] | null {
  const parts = hostname.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part))) return null;
  const bytes = parts.map(Number);
  if (bytes.some((part) => part > 255)) return null;
  return bytes as [number, number, number, number];
}

function isPublicIpv4([first, second, third]: [number, number, number, number]): boolean {
  if (first === 0 || first === 10 || first === 127 || first >= 224) return false;
  if (first === 100 && second >= 64 && second <= 127) return false;
  if (first === 169 && second === 254) return false;
  if (first === 172 && second >= 16 && second <= 31) return false;
  if (first === 192 && second === 168) return false;
  if (first === 192 && second === 0 && (third === 0 || third === 2)) return false;
  if (first === 192 && second === 88 && third === 99) return false;
  if (first === 198 && (second === 18 || second === 19)) return false;
  if (first === 198 && second === 51 && third === 100) return false;
  if (first === 203 && second === 0 && third === 113) return false;
  return true;
}

function isPublicIpv6(hostname: string): boolean {
  const groups = expandIpv6(hostname);
  if (!groups) return false;
  const first = groups[0] ?? 0;
  if (groups.every((group) => group === 0) || groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return false;
  if ((first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00) return false;
  if (first === 0x2001 && groups[1] === 0x0db8) return false;
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    return isPublicIpv4([groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff]);
  }
  if ((first & 0xe000) !== 0x2000) return false;
  if (first === 0x2001 && groups[1] < 0x0200) return false;
  if (first === 0x2002) return false;
  if (first === 0x3fff && (groups[1] & 0xf000) === 0) return false;
  return true;
}

function expandIpv6(hostname: string): number[] | null {
  const halves = hostname.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = halves.length === 2 ? 8 - left.length - right.length : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;
  const rawGroups = [...left, ...Array.from({ length: missing }, () => "0"), ...right];
  if (rawGroups.length !== 8 || rawGroups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  return rawGroups.map((group) => Number.parseInt(group, 16));
}

export const recipeSourceUrlSchema = z.union([
  z.literal(""),
  z.string().trim().max(2048).superRefine((value, context) => {
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && !url.username && !url.password) return;
    } catch {
      // The validation issue below is intentionally generic.
    }
    context.addIssue({ code: "custom", message: "Use a credential-free HTTPS recipe source URL." });
  })
]);

export const pokemonUrlSchema = z.string().max(2048).superRefine((value, context) => {
  try {
    const url = new URL(value);
    const hasCredentials = Boolean(url.username || url.password);
    const isHttps = url.protocol === "https:";
    const isLocalhost = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) && /^\d{2,5}$/.test(url.port);
    if (!hasCredentials && (isHttps || isLocalhost)) return;
  } catch {
    // The validation issue below is intentionally generic.
  }
  context.addIssue({ code: "custom", message: "Use HTTPS or localhost with an explicit port and no embedded credentials." });
});

export const settingsV1Schema = z.strictObject({
  version: z.literal(1),
  theme: colorSchemeSchema,
  startAtLogin: z.boolean(),
  newsFeedUrl: newsFeedUrlSchema,
  photoFolder: z.string().nullable(),
  pokemonUrl: pokemonUrlSchema,
  calendarProvider: z.enum(["outlook", "google"]),
  taskProvider: z.enum(["microsoft", "todoist", "google"]),
  photoProvider: z.enum(["local", "onedrive", "google"]),
  displayOffMinutes: z.number().int().min(10).max(120),
  ambientPhotoSeconds: z.number().int().min(15).max(600)
});

export type WallTouchSettingsV1 = z.infer<typeof settingsV1Schema>;

const settingsV2Shape = {
  version: z.literal(2),
  visualTheme: visualThemeIdSchema,
  colorScheme: colorSchemeSchema,
  soundFeedback: z.enum(["off", "subtle"]),
  motionLevel: z.enum(["still", "ambient", "cinematic"]),
  startAtLogin: z.boolean(),
  newsFeedUrl: newsFeedUrlSchema,
  photoFolder: z.string().nullable(),
  pokemonUrl: pokemonUrlSchema,
  calendarProvider: z.enum(["outlook", "google"]),
  taskProvider: z.enum(["microsoft", "todoist", "google"]),
  photoProvider: z.enum(["local", "onedrive", "google"]),
  displayOffMinutes: z.number().int().min(10).max(120),
  ambientPhotoSeconds: z.number().int().min(15).max(600)
} as const;

const settingsV2ObjectSchema = z.strictObject(settingsV2Shape);
export const settingsV2Schema = settingsV2ObjectSchema;
export type WallTouchSettingsV2 = z.infer<typeof settingsV2Schema>;

const settingsV3Shape = {
  version: z.literal(3),
  visualTheme: visualThemeIdSchema,
  colorScheme: colorSchemeSchema,
  soundFeedback: z.enum(["off", "subtle"]),
  motionLevel: z.enum(["still", "ambient", "cinematic"]),
  startAtLogin: z.boolean(),
  newsFeedUrl: newsFeedUrlSchema,
  photoFolder: z.string().nullable(),
  pokemonUrl: pokemonUrlSchema,
  calendarProvider: z.enum(["outlook", "google"]),
  taskProvider: z.enum(["microsoft", "todoist", "google"]),
  photoProvider: z.enum(["local", "onedrive", "google"]),
  displayOffMinutes: z.number().int().min(10).max(120),
  ambientPhotoSeconds: z.number().int().min(15).max(600)
} as const;

export const settingsV3Schema = z.strictObject(settingsV3Shape);
export type WallTouchSettingsV3 = z.infer<typeof settingsV3Schema>;

export const googleOAuthClientIdSchema = z.string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9-]+\.apps\.googleusercontent\.com$/)
  .nullable();

export const applicationCatalogIdSchema = z.string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/);

const shelfIdsSchema = z.array(applicationCatalogIdSchema).max(64)
  .refine(ids => new Set(ids).size === ids.length, "App IDs must be unique.");
export const appsShelfPreferencesSchema = z.strictObject({
  pinnedIds: shelfIdsSchema,
  hiddenIds: shelfIdsSchema
});
export type AppsShelfPreferences = z.infer<typeof appsShelfPreferencesSchema>;

const settingsV4Shape = {
  ...settingsV3Shape,
  version: z.literal(4),
  // Zero means Never; historical settings retain their timed-only contract.
  displayOffMinutes: z.union([z.literal(0), z.number().int().min(10).max(120)]),
  googleOAuthClientId: googleOAuthClientIdSchema,
  appsShelf: appsShelfPreferencesSchema.optional(),
  // Missing means Off; do not rewrite historical preferences just to add it.
  touchEffects: z.enum(["off", "subtle", "lightning", "ink", "silver"]).optional()
} as const;

export const settingsV4Schema = z.strictObject(settingsV4Shape);
export const settingsSchema = settingsV4Schema;
export type WallTouchSettings = z.infer<typeof settingsV4Schema>;

export const defaultSettings: WallTouchSettings = {
  version: 4,
  visualTheme: "open-house",
  colorScheme: "auto",
  soundFeedback: "off",
  motionLevel: "ambient",
  startAtLogin: false,
  newsFeedUrl: "https://feeds.bbci.co.uk/news/rss.xml",
  photoFolder: null,
  pokemonUrl: "http://localhost:3000/",
  calendarProvider: "outlook",
  taskProvider: "microsoft",
  photoProvider: "local",
  displayOffMinutes: 15,
  ambientPhotoSeconds: 45,
  googleOAuthClientId: null
};

export const provisioningDefaults = {
  calendarProvider: "google",
  taskProvider: "google",
  photoProvider: "google",
  startAtLogin: true
} as const satisfies Partial<WallTouchSettings>;

const settingsPatchObjectSchema = z.strictObject(settingsV4Shape).partial().omit({ version: true, googleOAuthClientId: true });
export const settingsPatchSchema = settingsPatchObjectSchema;
export const rendererSettingsPatchSchema = settingsPatchObjectSchema.omit({ photoFolder: true, pokemonUrl: true });
export type RendererSettingsPatch = z.infer<typeof rendererSettingsPatchSchema>;

export const configureGoogleOAuthClientIdRequestSchema = z.strictObject({ clientId: googleOAuthClientIdSchema });
export const googleSetupPageRequestSchema = z.strictObject({ page: z.enum(["project", "calendar-api", "tasks-api", "branding", "audience", "clients"]) });
export type GoogleSetupPage = z.infer<typeof googleSetupPageRequestSchema>["page"];
export const googleDesktopCredentialsImportResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("canceled") }),
  z.strictObject({ status: z.literal("configured"), connection: googleConnectionSnapshotSchema })
]);
export type GoogleDesktopCredentialsImportResult = z.infer<typeof googleDesktopCredentialsImportResultSchema>;
export const informationNoPayloadRequestSchema = z.strictObject({});
export const googleRefreshRequestSchema = z.strictObject({ connection: z.enum(["calendar", "tasks"]) });
export const informationProviderItemOpenResultSchema = z.undefined();

const safeNonnegativeIntegerSchema = z.number().int().nonnegative().safe();

export const homeLayoutRecoverySchema = z.enum(["none", "backup", "canonical", "safe-home", "newer-version"]);
export type HomeLayoutRecovery = z.infer<typeof homeLayoutRecoverySchema>;

export const homeLayoutStateSchema = z.strictObject({
  layout: homeLayoutSchema,
  layoutVersion: safeNonnegativeIntegerSchema,
  undoAvailableUntilMs: z.union([safeNonnegativeIntegerSchema, z.null()]),
  recovery: homeLayoutRecoverySchema
});
export type HomeLayoutState = z.infer<typeof homeLayoutStateSchema>;

export const homeLayoutGetRequestSchema = z.strictObject({});
export const homeLayoutPreviewRequestSchema = z.strictObject({ layout: z.unknown() });
export const homeLayoutCommitRequestSchema = z.strictObject({
  layout: z.unknown(),
  expectedLayoutVersion: safeNonnegativeIntegerSchema
});
export const homeLayoutUndoRequestSchema = z.strictObject({ expectedLayoutVersion: safeNonnegativeIntegerSchema });
export const homeLayoutResetRequestSchema = z.strictObject({});

export type HomeLayoutGetRequest = z.infer<typeof homeLayoutGetRequestSchema>;
export type HomeLayoutPreviewRequest = z.infer<typeof homeLayoutPreviewRequestSchema>;
export type HomeLayoutCommitRequest = z.infer<typeof homeLayoutCommitRequestSchema>;
export type HomeLayoutUndoRequest = z.infer<typeof homeLayoutUndoRequestSchema>;
export type HomeLayoutResetRequest = z.infer<typeof homeLayoutResetRequestSchema>;

const homeLayoutOkResultSchema = z.strictObject({ status: z.literal("ok"), state: homeLayoutStateSchema });
const homeLayoutRejectedResultSchema = <TReasons extends readonly [string, ...string[]]>(reasons: TReasons) => z.strictObject({
  status: z.literal("rejected"),
  reason: z.enum(reasons),
  state: homeLayoutStateSchema
});

export const homeLayoutGetResultSchema = homeLayoutOkResultSchema;
export const homeLayoutPreviewResultSchema = z.union([
  homeLayoutOkResultSchema,
  homeLayoutRejectedResultSchema(["invalid-proposal"])
]);
export const homeLayoutCommitResultSchema = z.union([
  homeLayoutOkResultSchema,
  homeLayoutRejectedResultSchema(["invalid-proposal", "stale-version", "write-failed", "read-only"])
]);
export const homeLayoutUndoResultSchema = z.union([
  homeLayoutOkResultSchema,
  homeLayoutRejectedResultSchema(["stale-version", "undo-expired", "write-failed", "read-only"])
]);
export const homeLayoutResetResultSchema = z.union([
  homeLayoutOkResultSchema,
  homeLayoutRejectedResultSchema(["read-only"])
]);

export type HomeLayoutGetResult = z.infer<typeof homeLayoutGetResultSchema>;
export type HomeLayoutPreviewResult = z.infer<typeof homeLayoutPreviewResultSchema>;
export type HomeLayoutCommitResult = z.infer<typeof homeLayoutCommitResultSchema>;
export type HomeLayoutUndoResult = z.infer<typeof homeLayoutUndoResultSchema>;
export type HomeLayoutResetResult = z.infer<typeof homeLayoutResetResultSchema>;

export const homeLayoutOperationRequestSchemas = {
  get: homeLayoutGetRequestSchema,
  preview: homeLayoutPreviewRequestSchema,
  commit: homeLayoutCommitRequestSchema,
  undo: homeLayoutUndoRequestSchema,
  reset: homeLayoutResetRequestSchema
} as const;

export const homeLayoutOperationResultSchemas = {
  get: homeLayoutGetResultSchema,
  preview: homeLayoutPreviewResultSchema,
  commit: homeLayoutCommitResultSchema,
  undo: homeLayoutUndoResultSchema,
  reset: homeLayoutResetResultSchema
} as const;

export type HomeLayoutProposal = HomeLayoutV1;

export type EdgeProviderId = Extract<ModuleId, "calendar" | "tasks" | "photos" | "chatgpt" | "robinhood" | "edge">;

export interface ExternalEdgeProvider {
  id: EdgeProviderId;
  label: string;
  private: boolean;
  launchMode: "externalEdge";
  url: string;
}

export type EmbeddedLocalAppProvider =
  | {
    id: "trafficLab";
    label: string;
    private: false;
    launchMode: "embeddedLocal";
  }
  | {
    id: "pokemon";
    label: string;
    private: false;
    launchMode: "embeddedLocal";
  };

export interface DesktopApplicationProvider {
  id: "chatgpt";
  label: string;
  private: true;
  launchMode: "desktopApplication";
  applicationId: "chatgptDesktop";
}

export type ProviderDescriptor = ExternalEdgeProvider | EmbeddedLocalAppProvider | DesktopApplicationProvider;

export interface NewsItem {
  id: string;
  title: string;
  source: string;
  publishedAt: string | null;
  url: string;
  summary: string;
}

export interface NewsSnapshot {
  items: NewsItem[];
  updatedAt: string | null;
  stale: boolean;
  error?: string;
}

export interface PhotoItem {
  id: string;
  name: string;
  url: string;
}

export const recipeIdSchema = z.string()
  .min(1)
  .max(80)
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/)
  .refine((id) => !/^(?:cmd|powershell|pwsh|start-process|invoke-expression|delete-all)(?:-|$)/i.test(id));

export const recipeFeedbackInputSchema = z.strictObject({
  rating: z.number().int().min(1).max(5).nullable(),
  notes: z.string().max(6000)
});
export type RecipeFeedbackInput = z.infer<typeof recipeFeedbackInputSchema>;

export const recipeSchema = z.strictObject({
  feedback: recipeFeedbackInputSchema.extend({ updatedAt: z.string().max(35).datetime({ offset: true }) }).optional(),
  nutrition: recipeNutritionSchema.optional(),
  id: recipeIdSchema,
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(280),
  minutes: z.number().int().min(1).max(1440),
  servings: z.number().int().min(1).max(100),
  ingredients: z.array(z.string().trim().min(1).max(200)).min(1).max(100),
  steps: z.array(z.string().trim().min(1).max(1000)).min(1).max(100),
  sourceUrl: recipeSourceUrlSchema,
  updatedAt: z.string().max(35).datetime({ offset: true })
});

export type Recipe = z.infer<typeof recipeSchema>;

export const recipeInputSchema = recipeSchema.omit({ id: true, updatedAt: true });
export type RecipeInput = z.infer<typeof recipeInputSchema>;

export const provisioningNoPayloadRequestSchema = z.undefined();
export const provisioningRunStepRequestSchema = z.strictObject({
  id: provisioningStepIdSchema,
  input: provisioningStepInputSchema.optional()
});
export const provisioningRetryStepRequestSchema = z.strictObject({ id: provisioningStepIdSchema });
export const provisioningProviderRequestSchema = z.strictObject({ id: providerOnboardingIdSchema });
export const provisioningProviderConfirmationRequestSchema = z.strictObject({
  id: providerOnboardingIdSchema,
  confirmed: z.boolean()
});
export const provisioningWeatherSearchRequestSchema = z.strictObject({
  query: z.string().trim().min(2).max(160)
});
export const provisioningSettingsPageSchema = z.enum([
  "display", "security", "power", "accounts", "apps", "signIn", "otherUsers", "encryption", "recovery"
]);
export const provisioningSettingsRequestSchema = z.strictObject({ page: provisioningSettingsPageSchema });
export const provisioningReportExportResultSchema = z.union([
  z.strictObject({ status: z.literal("canceled") }),
  z.strictObject({ status: z.literal("saved"), filename: z.literal("WallTouch-provisioning-report.json") })
]);
export const chatGptDesktopLaunchResultSchema = z.strictObject({ status: z.literal("launched") });
export const cookingWakeLockResultSchema = z.strictObject({ active: z.boolean() });
export type CookingWakeLockResult = z.infer<typeof cookingWakeLockResultSchema>;
const recipeTransferFilenameSchema = z.string().min(1).max(255).regex(/\.json$/i);
export const recipeExportResultSchema = z.union([
  z.strictObject({ status: z.literal("canceled") }),
  z.strictObject({ status: z.literal("saved"), filename: recipeTransferFilenameSchema, recipeCount: z.number().int().nonnegative() })
]);
export const recipeRestoreResultSchema = z.union([
  z.strictObject({ status: z.literal("canceled") }),
  z.strictObject({ status: z.literal("restored"), filename: recipeTransferFilenameSchema, recipeCount: z.number().int().nonnegative() })
]);
export type RecipeExportResult = z.infer<typeof recipeExportResultSchema>;
export type RecipeRestoreResult = z.infer<typeof recipeRestoreResultSchema>;

export const snapshotIdSchema = z.string().trim().min(1).max(120);
const snapshotLabelSchema = z.string().trim().min(1).max(160);
const snapshotSummarySchema = z.string().trim().max(320);
const snapshotTimestampSchema = z.string().max(35).datetime({ offset: true });

export const spotifyPlayableUriSchema = z.string().regex(/^spotify:(?:track|episode):[A-Za-z0-9]{22}$/);

export const cachedMediaReferenceSchema = z.string().trim().min(1).max(256).superRefine((value, context) => {
  try {
    const url = new URL(value);
    const validHost = ["photo", "artwork", "board", "spotify", "recipe"].includes(url.hostname);
    const validPath = url.hostname === "spotify" || url.hostname === "recipe"
      ? /^\/[a-f0-9]{64}$/.test(url.pathname)
      : /^\/[A-Za-z0-9](?:[A-Za-z0-9_-]{0,126}[A-Za-z0-9])?$/.test(url.pathname);
    if (url.protocol === "walltouch-media:" && validHost && validPath && !url.username && !url.password && !url.port && !url.search && !url.hash) return;
  } catch {
    // The validation issue below is intentionally generic.
  }
  context.addIssue({ code: "custom", message: "Use a bounded local WallTouch media reference." });
});

export const publisherUrlSchema = z.string().trim().min(1).max(2048).superRefine((value, context) => {
  try {
    const url = new URL(value);
    if (["http:", "https:"].includes(url.protocol) && url.hostname && !url.username && !url.password) return;
  } catch {
    // The validation issue below is intentionally generic.
  }
  context.addIssue({ code: "custom", message: "Use a credential-free HTTP or HTTPS publisher URL." });
});

export const connectionStateSchema = z.enum([
  "disconnected",
  "connecting",
  "live",
  "stale",
  "offline",
  "needs-action",
  "error"
]);
export type ConnectionState = z.infer<typeof connectionStateSchema>;

export const connectionStatusSchema = z.strictObject({
  state: connectionStateSchema,
  updatedAt: snapshotTimestampSchema.nullable(),
  message: z.string().trim().min(1).max(160).optional(),
  reason: informationReasonSchema.optional()
});

export const recipeImageResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("ready"), assetUrl: cachedMediaReferenceSchema }),
  z.strictObject({ status: z.literal("missing-key") }),
  z.strictObject({ status: z.literal("no-image") }),
  z.strictObject({ status: z.literal("invalid-key") }),
  z.strictObject({ status: z.literal("rate-limited") }),
  z.strictObject({ status: z.literal("provider-unavailable") }),
  z.strictObject({ status: z.literal("image-unavailable") }),
  z.strictObject({ status: z.literal("error") })
]).superRefine((result, context) => {
  if (result.status !== "ready") return;
  try {
    if (new URL(result.assetUrl).hostname === "recipe") return;
  } catch {
    // The validation issue below is intentionally generic.
  }
  context.addIssue({ code: "custom", path: ["assetUrl"], message: "Use a local recipe image capability." });
});
export type RecipeImageResult = z.infer<typeof recipeImageResultSchema>;

export const recipeImageSettingsSchema = z.strictObject({
  configured: z.boolean(),
  source: z.enum(["saved", "environment", "none"])
}).refine(value => value.configured === (value.source !== "none"), "Recipe image configuration source is inconsistent.");
export type RecipeImageSettings = z.infer<typeof recipeImageSettingsSchema>;
export const recipeImageKeySchema = z.string().trim().min(1).max(4096);
export const configureRecipeImageKeyRequestSchema = z.strictObject({ key: recipeImageKeySchema.nullable() });

export const calendarBriefSchema = z.strictObject({
  id: snapshotIdSchema,
  title: snapshotLabelSchema,
  startAt: snapshotTimestampSchema,
  endAt: snapshotTimestampSchema,
  allDay: z.boolean(),
  location: z.string().trim().min(1).max(160).nullable()
});

export const taskBriefSchema = z.strictObject({
  id: snapshotIdSchema,
  title: snapshotLabelSchema,
  dueDate: dateOnlySchema.nullable(),
  completed: z.boolean(),
  important: z.boolean(),
  source: informationSourceSchema
});

export const reminderBriefSchema = z.strictObject({
  id: snapshotIdSchema,
  title: snapshotLabelSchema,
  dueAt: snapshotTimestampSchema
});

export const newsItemSchema = z.strictObject({
  id: snapshotIdSchema,
  title: snapshotLabelSchema,
  source: z.string().trim().min(1).max(120),
  publishedAt: snapshotTimestampSchema.nullable(),
  url: publisherUrlSchema,
  summary: snapshotSummarySchema
});

export const portfolioBriefSchema = z.strictObject({
  value: z.number().finite(),
  holdings: z.array(robinhoodHoldingSchema).max(500).optional(),
  holdingsState: robinhoodHoldingsStateSchema.optional(),
  buyingPower: z.number().finite().optional(),
  assetClassValues: z.array(z.strictObject({
    assetClass: z.string().trim().min(1).max(80),
    value: z.number().finite()
  })).min(1).max(32).optional(),
  change: z.number().finite().nullable(),
  changePercent: z.number().finite().nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  asOf: snapshotTimestampSchema
});

export const photoItemSchema = z.strictObject({
  id: snapshotIdSchema,
  title: snapshotLabelSchema,
  assetUrl: cachedMediaReferenceSchema,
  capturedAt: snapshotTimestampSchema.nullable()
});

export const recipeBriefSchema = z.strictObject({
  id: recipeIdSchema,
  title: snapshotLabelSchema,
  description: z.string().trim().max(280),
  minutes: z.number().int().min(1).max(1440),
  servings: z.number().int().min(1).max(100),
  sourceUrl: recipeSourceUrlSchema
});

export const householdBriefSchema = z.strictObject({
  summary: snapshotLabelSchema,
  peopleHome: z.number().int().min(0).max(32),
  lightsOn: z.number().int().min(0).max(512)
});

export const todaySnapshotSchema = z.strictObject({
  generatedAt: snapshotTimestampSchema,
  locale: z.string().trim().min(2).max(35),
  timeZone: z.string().trim().min(1).max(120),
  weather: weatherSnapshotSchema.extend({ category: weatherCategorySchema }).nullable(),
  calendar: z.array(calendarBriefSchema).max(8),
  tasks: z.array(taskBriefSchema).max(8),
  reminders: z.array(reminderBriefSchema).max(8),
  headlines: z.array(newsItemSchema).max(6),
  portfolio: portfolioBriefSchema.nullable(),
  photo: photoItemSchema.nullable(),
  recipe: recipeBriefSchema.nullable(),
  household: householdBriefSchema
});
export type TodaySnapshot = z.infer<typeof todaySnapshotSchema>;

export const hueXyColorSchema = z.strictObject({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1)
}).superRefine((color, context) => {
  if (color.x + color.y <= 1) return;
  context.addIssue({ code: "custom", message: "Hue xy color coordinates must remain inside the xy color space." });
});

const smartHomeBridgeSchema = z.strictObject({
  id: snapshotIdSchema,
  name: snapshotLabelSchema,
  reachable: z.boolean()
});
const smartHomeGroupSchema = z.strictObject({
  id: snapshotIdSchema,
  name: snapshotLabelSchema,
  lightIds: z.array(snapshotIdSchema).max(64),
  reachable: z.boolean().optional(),
  on: z.boolean().optional(),
  brightnessPercent: z.number().int().min(0).max(100).optional(),
  groupedLightId: snapshotIdSchema.optional()
});
const smartHomeLightSchema = z.strictObject({
  id: snapshotIdSchema,
  name: snapshotLabelSchema,
  reachable: z.boolean(),
  on: z.boolean(),
  brightnessPercent: z.number().int().min(0).max(100),
  colorTemperatureMirek: z.number().int().min(153).max(500).optional(),
  minimumColorTemperatureMirek: z.number().int().min(153).max(500).optional(),
  maximumColorTemperatureMirek: z.number().int().min(153).max(500).optional(),
  color: hueXyColorSchema.optional()
});
export const hueSceneSwatchSchema = z.union([
  z.strictObject({ xy: hueXyColorSchema }),
  z.strictObject({ mirek: z.number().int().min(153).max(500) })
]);
const smartHomeSceneSchema = z.strictObject({
  id: snapshotIdSchema,
  name: snapshotLabelSchema,
  roomId: snapshotIdSchema.nullable(),
  groupId: snapshotIdSchema.nullable().optional(),
  groupKind: z.enum(["room", "zone"]).nullable().optional(),
  palette: z.array(hueSceneSwatchSchema).max(10).optional()
});
const smartHomeCommandSchema = z.strictObject({
  id: snapshotIdSchema,
  summary: snapshotLabelSchema,
  status: z.enum(["pending", "succeeded", "failed"]),
  issuedAt: snapshotTimestampSchema
});

export const smartHomeSnapshotSchema = z.strictObject({
  bridges: z.array(smartHomeBridgeSchema).max(8),
  rooms: z.array(smartHomeGroupSchema).max(32),
  zones: z.array(smartHomeGroupSchema).max(32),
  lights: z.array(smartHomeLightSchema).max(128),
  scenes: z.array(smartHomeSceneSchema).max(128),
  recentCommands: z.array(smartHomeCommandSchema).max(20)
});
export type SmartHomeSnapshot = z.infer<typeof smartHomeSnapshotSchema>;

export const mediaItemSchema = z.strictObject({
  id: snapshotIdSchema,
  title: snapshotLabelSchema,
  subtitle: z.string().trim().max(160),
  artworkUrl: cachedMediaReferenceSchema.nullable(),
  durationSeconds: z.number().finite().nonnegative().max(86_400),
  kind: z.enum(["track", "episode"]).optional(),
  uri: spotifyPlayableUriSchema.optional()
});
export const mediaDeviceSchema = z.strictObject({
  id: snapshotIdSchema,
  name: snapshotLabelSchema,
  available: z.boolean(),
  active: z.boolean(),
  restricted: z.boolean().optional(),
  supportsVolume: z.boolean().optional()
});
export const mediaSelectedDeviceSchema = mediaDeviceSchema.extend({
  id: snapshotIdSchema.nullable()
});
const savedContentSummarySchema = z.strictObject({
  id: snapshotIdSchema,
  title: snapshotLabelSchema,
  kind: z.enum(["album", "artist", "playlist", "show", "episode"]),
  subtitle: z.string().trim().max(160)
});

export const mediaSnapshotSchema = z.strictObject({
  currentItem: mediaItemSchema.nullable(),
  playbackState: z.enum(["stopped", "playing", "paused"]),
  progressSeconds: z.number().finite().nonnegative().max(86_400),
  volumePercent: z.number().int().min(0).max(100),
  queuePreview: z.array(mediaItemSchema).max(10),
  selectedDevice: mediaSelectedDeviceSchema.nullable(),
  savedContent: z.array(savedContentSummarySchema).max(24),
  devices: z.array(mediaDeviceSchema).max(16).optional(),
  shuffle: z.boolean().optional(),
  repeat: z.enum(["off", "context", "track"]).optional(),
  restrictions: z.array(z.enum([
    "play",
    "pause",
    "seek",
    "skip-next",
    "skip-previous",
    "shuffle",
    "repeat",
    "volume",
    "queue",
    "transfer-device"
  ])).max(10).optional(),
  confirmedAt: snapshotTimestampSchema.optional(),
  stale: z.boolean().optional()
});
export type MediaSnapshot = z.infer<typeof mediaSnapshotSchema>;

export const applicationCatalogKindSchema = z.enum([
  "native",
  "embeddedLocal",
  "desktopApplication",
  "externalUrl"
]);

const applicationSummarySchema = z.strictObject({
  id: applicationCatalogIdSchema,
  route: moduleIdSchema.nullable(),
  name: snapshotLabelSchema,
  kind: applicationCatalogKindSchema,
  availability: z.enum(["available", "unavailable", "needs-action"]),
  pinned: z.boolean(),
  canLaunch: z.boolean(),
  custom: z.boolean().optional()
});

export const applicationCatalogSnapshotSchema = z.strictObject({
  applications: z.array(applicationSummarySchema).max(64)
});
export type ApplicationCatalogSnapshot = z.infer<typeof applicationCatalogSnapshotSchema>;
export const applicationCatalogLaunchRequestSchema = z.strictObject({ applicationId: applicationCatalogIdSchema });
export const applicationCatalogLaunchResultSchema = z.undefined();

export const connectionSnapshotSchema = z.strictObject({
  weather: connectionStatusSchema,
  news: connectionStatusSchema,
  calendar: connectionStatusSchema,
  tasks: connectionStatusSchema,
  portfolio: connectionStatusSchema,
  photos: connectionStatusSchema,
  hue: connectionStatusSchema,
  spotify: connectionStatusSchema
}).superRefine((snapshot, context) => {
  for (const connection of ["calendar", "tasks"] as const) {
    if (snapshot[connection].message !== undefined) {
      context.addIssue({ code: "custom", path: [connection, "message"], message: "Calendar and Tasks publish reason codes, not provider messages." });
    }
  }
});
export type ConnectionSnapshot = z.infer<typeof connectionSnapshotSchema>;

export const serviceHealthStateSchema = z.enum(["ok", "recovering", "failed"]);
export const serviceHealthSchema = z.strictObject({
  displayWatcher: serviceHealthStateSchema,
  audioHost: serviceHealthStateSchema
});
export const recoverableServiceSchema = z.enum(["displayWatcher", "audioHost"]);
export type RecoverableService = z.infer<typeof recoverableServiceSchema>;

export const wallTouchSnapshotSchema = z.strictObject({
  version: z.literal(1),
  settings: settingsSchema,
  online: z.boolean(),
  activeRoute: moduleIdSchema,
  recovery: z.enum(["none", "safe-home", "newer-version"]),
  services: serviceHealthSchema,
  today: todaySnapshotSchema,
  smartHome: smartHomeSnapshotSchema,
  media: mediaSnapshotSchema,
  board: boardSnapshotSchema,
  applications: applicationCatalogSnapshotSchema,
  connections: connectionSnapshotSchema
});
export type WallTouchSnapshot = z.infer<typeof wallTouchSnapshotSchema>;

export const wallTouchDockSnapshotSchema = wallTouchSnapshotSchema.extend({ actionsEnabled: z.boolean() });
export type WallTouchDockSnapshot = z.infer<typeof wallTouchDockSnapshotSchema>;

import type { TvRemoteApi } from "./tvRemote";

export interface ShellApi extends HueShellApi, SpotifyShellApi, RobinhoodShellApi, HomeWidgetsApi, AskAiShellApi, VoiceShellApi, JarvisChatApi {
  getScreenBrightness?(): Promise<ScreenBrightness>;
  setScreenBrightness?(percent: number): Promise<ScreenBrightness>;
  tvRemote?: TvRemoteApi;
  getSnapshot(): Promise<WallTouchSnapshot>;
  getHomeLayout(): Promise<HomeLayoutGetResult>;
  previewHomeLayout(layout: HomeLayoutV1): Promise<HomeLayoutPreviewResult>;
  commitHomeLayout(layout: HomeLayoutV1, expectedLayoutVersion: number): Promise<HomeLayoutCommitResult>;
  undoHomeLayout(expectedLayoutVersion: number): Promise<HomeLayoutUndoResult>;
  resetHomeLayout(): Promise<HomeLayoutResetResult>;
  getDisplayMetrics(): Promise<DisplayMetricsSnapshot>;
  navigate(moduleId: ModuleId): Promise<void>;
  setEmbeddedLocalViewport(viewport: EmbeddedLocalViewport): Promise<void>;
  onEmbeddedLocalAppStatus(callback: (status: EmbeddedLocalAppStatus) => void): () => void;
  updateSettings(patch: RendererSettingsPatch): Promise<WallTouchSettings>;
  choosePhotoFolder(): Promise<string | null>;
  listPhotos(): Promise<PhotoItem[]>;
  getNews(): Promise<NewsSnapshot>;
  refreshNews(): Promise<NewsSnapshot>;
  refreshWeather?(): Promise<WallTouchSnapshot>;
  openNewsItem(newsItemId: string): Promise<void>;
  listRecipes(): Promise<Recipe[]>;
  getRecipeImage(recipeId: string, action?: "current" | "preview" | "accept" | "discard", previewUrl?: string): Promise<RecipeImageResult>;
  getRecipeImageSettings(): Promise<RecipeImageSettings>;
  configureRecipeImageKey(key: string | null): Promise<RecipeImageSettings>;
  openRecipeImageSetup(): Promise<void>;
  openRecipeSource(recipeId: string): Promise<void>;
  saveRecipe(recipe: RecipeInput): Promise<Recipe[]>;
  saveRecipeFeedback(recipeId: string, feedback: RecipeFeedbackInput): Promise<Recipe[]>;
  deleteRecipe(id: string): Promise<Recipe[]>;
  exportRecipes(): Promise<RecipeExportResult>;
  restoreRecipes(): Promise<RecipeRestoreResult>;
  setCookingWakeLock(active: boolean): Promise<CookingWakeLockResult>;
  activity(): void;
  onCloseRequested(callback: (request: ShellCloseRequest) => void): () => void;
  onCloseCancelled(callback: (cancellation: ShellCloseCancellation) => void): () => void;
  respondToCloseRequest(result: ShellCloseResult): void;
  onNavigate(callback: (moduleId: ModuleId) => void): () => void;
  onSnapshot(callback: (snapshot: WallTouchSnapshot) => void): () => void;
  onDisplayMetrics(callback: (snapshot: DisplayMetricsSnapshot) => void): () => void;
  onInteractionCancellation(callback: (cancellation: InteractionCancellation) => void): () => void;
  onWakeGeneration(callback: (generation: WakeGeneration) => void): () => void;
  requestAudioFeedback(event: AudioEvent): Promise<void>;
  onProviderTransitionPrepare(callback: (request: ProviderTransitionPrepare) => void): () => void;
  acknowledgeProviderTransition(generation: number): Promise<void>;
  retryService(service: RecoverableService): Promise<void>;
  getProvisioning(): Promise<ProvisioningSnapshot>;
  runProvisioningStep(id: ProvisioningStepId, input?: ProvisioningStepInput): Promise<ProvisioningSnapshot>;
  repairProvisioning(): Promise<ProvisioningSnapshot>;
  launchProvisioningProvider(id: ProviderOnboardingId): Promise<ProvisioningSnapshot>;
  confirmProvisioningProvider(id: ProviderOnboardingId, confirmed: boolean): Promise<ProvisioningSnapshot>;
  retryProvisioningStep(id: ProvisioningStepId): Promise<ProvisioningSnapshot>;
  searchWeatherLocations(query: string): Promise<WeatherLocationChoice[]>;
  openProvisioningSettings(page: ProvisioningSettingsPage): Promise<void>;
  exportProvisioningReport(): Promise<ProvisioningReportExportResult>;
  launchChatGptDesktop(): Promise<{ status: "launched" }>;
  launchApplication(applicationId: string): Promise<void>;
  addWebsiteApplication(input: { name: string; url: string }): Promise<ApplicationCatalogSnapshot>;
  pickDesktopApplication(): Promise<ApplicationCatalogSnapshot | null>;
  removeCustomApplication(applicationId: string): Promise<ApplicationCatalogSnapshot>;
  getCalendarDetail(request: CalendarDetailRequest): Promise<CalendarDetailSnapshot>;
  getTasksDetail(request: TasksDetailRequest): Promise<TasksDetailSnapshot>;
  applyInformationMutation(request: InformationMutationRequest): Promise<InformationMutationResult>;
  getGoogleConnection(): Promise<GoogleConnectionSnapshot>;
  configureGoogleClientId(clientId: string | null): Promise<GoogleConnectionSnapshot>;
  importGoogleCredentials(): Promise<GoogleDesktopCredentialsImportResult>;
  openGoogleSetupPage(page: GoogleSetupPage): Promise<void>;
  connectGoogle(): Promise<GoogleConnectionSnapshot>;
  cancelGoogleConnect(): Promise<GoogleConnectionSnapshot>;
  refreshGoogle(connection: "calendar" | "tasks"): Promise<GoogleConnectionSnapshot>;
  disconnectGoogle(): Promise<GoogleConnectionSnapshot>;
  setGoogleCalendarSelection(calendarIds: readonly string[]): Promise<GoogleConnectionSnapshot>;
  setGoogleTaskListSelection(taskListIds: readonly string[]): Promise<GoogleConnectionSnapshot>;
  openInformationProviderItem(itemId: string): Promise<void>;
  getBoard(): Promise<BoardSnapshot>;
  mutateBoard(request: BoardServiceMutationRequest): Promise<BoardMutationResult>;
  getBoardScene(sceneId: string): Promise<BoardSceneLoadResult>;
  saveBoardScene(scene: BoardSceneDocumentV1): Promise<BoardSceneSaveResult>;
  flushBoard(): Promise<BoardFlushResult>;
  retryBoard(): Promise<BoardFlushResult>;
  exportBoardBundle(document?: BoardDocumentV1): Promise<BoardExportResult>;
  exportBoardImage(format: "png" | "svg", bytes: Uint8Array): Promise<BoardExportResult>;
  onBoardSnapshot(callback: (snapshot: BoardSnapshot) => void): () => void;
}

export interface DockApi {
  navigate(moduleId: ModuleId): Promise<void>;
  launchChatGptDesktop(): Promise<{ status: "launched" }>;
  getSnapshot(): Promise<WallTouchDockSnapshot>;
  getDisplayMetrics(): Promise<DisplayMetricsSnapshot>;
  activity(): void;
  onSnapshot(callback: (snapshot: WallTouchDockSnapshot) => void): () => void;
  onDisplayMetrics(callback: (snapshot: DisplayMetricsSnapshot) => void): () => void;
  onInteractionCancellation(callback: (cancellation: InteractionCancellation) => void): () => void;
  onWakeGeneration(callback: (generation: WakeGeneration) => void): () => void;
  requestAudioFeedback(event: AudioEvent): Promise<void>;
}

export type ProvisioningSettingsPage = z.infer<typeof provisioningSettingsPageSchema>;
export type ProvisioningReportExportResult = z.infer<typeof provisioningReportExportResultSchema>;

export interface ProvisioningApi {
  getSnapshot(): Promise<ProvisioningSnapshot>;
  runStep(id: ProvisioningStepId, input?: ProvisioningStepInput): Promise<ProvisioningSnapshot>;
  repairInstallation(): Promise<ProvisioningSnapshot>;
  launchProvider(id: ProviderOnboardingId): Promise<ProvisioningSnapshot>;
  confirmProvider(id: ProviderOnboardingId, confirmed: boolean): Promise<ProvisioningSnapshot>;
  retryStep(id: ProvisioningStepId): Promise<ProvisioningSnapshot>;
  searchWeatherLocations(query: string): Promise<WeatherLocationChoice[]>;
  openProvisioningSettings(page: ProvisioningSettingsPage): Promise<void>;
  exportProvisioningReport(): Promise<ProvisioningReportExportResult>;
}

export interface AudioApi {
  onAudioCommand(callback: (command: AudioHostCommand) => void): () => void;
  reportStatus(status: AudioHostStatus): void;
}
