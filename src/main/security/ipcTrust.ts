import { z } from "zod";
import { homeWidgetsSchema, type HomeWidgets } from "../../shared/homeWidgets";
import type { IpcMain } from "electron";
import {
  recoverableServiceSchema,
  recipeIdSchema,
  recipeInputSchema,
  recipeFeedbackInputSchema,
  type RecipeFeedbackInput,
  recipeImageSettingsSchema,
  configureRecipeImageKeyRequestSchema,
  rendererSettingsPatchSchema,
  homeLayoutGetRequestSchema,
  homeLayoutGetResultSchema,
  homeLayoutPreviewRequestSchema,
  homeLayoutPreviewResultSchema,
  homeLayoutCommitRequestSchema,
  homeLayoutCommitResultSchema,
  homeLayoutUndoRequestSchema,
  homeLayoutUndoResultSchema,
  homeLayoutResetRequestSchema,
  homeLayoutResetResultSchema,
  type RecipeInput,
  type RendererSettingsPatch
} from "../../shared/contracts";
import { legacyNavigationRequestSchema, type ModuleId } from "../../shared/navigation";
import { embeddedLocalViewportSchema, type EmbeddedLocalViewport } from "../../shared/embeddedLocalApps";

export const privilegedIpcChannels = [
  "app:get-snapshot",
  "display:get-metrics",
  "app:navigate",
  "embedded-local-app:viewport",
  "settings:update",
  "app:activity",
  "photos:choose-folder",
  "photos:list",
  "news:get",
  "news:refresh",
  "weather:refresh",
  "news:open-item",
  "recipes:list",
  "recipes:image:get",
  "recipes:image:settings:get",
  "recipes:image:key:configure",
  "recipes:image:setup:open",
  "recipes:open-source",
  "recipes:save",
  "recipes:feedback:save",
  "recipes:delete",
  "recipes:export",
  "recipes:restore",
  "cooking:set-wake-lock",
  "home-layout:get",
  "home-layout:preview",
  "home-layout:commit",
  "home-layout:undo",
  "home-layout:reset",
  "home-widgets:get",
  "home-widgets:save",
  "service:retry"
] as const;

export type PrivilegedIpcChannel = (typeof privilegedIpcChannels)[number];
export type TrustedRendererRole = "shell" | "dock";
export type TrustedRendererIdResolver = () => Readonly<{ shellId: number | undefined; dockId: number | undefined }>;

export interface PrivilegedIpcOperations {
  getSnapshot(): unknown;
  getDisplayMetrics(role: TrustedRendererRole): unknown;
  navigate(moduleId: ModuleId): unknown;
  setEmbeddedLocalViewport(viewport: EmbeddedLocalViewport): unknown;
  updateSettings(patch: RendererSettingsPatch): unknown;
  activity(): unknown;
  choosePhotoFolder(): unknown;
  listPhotos(): unknown;
  getNews(): unknown;
  refreshNews(): unknown;
  refreshWeather(): unknown;
  openNewsItem(newsItemId: string): unknown;
  listRecipes(): unknown;
  getRecipeImage(recipeId: string, action?: "current" | "preview" | "accept" | "discard", previewUrl?: string): unknown;
  getRecipeImageSettings(): unknown;
  configureRecipeImageKey(key: string | null): unknown;
  openRecipeImageSetup(): unknown;
  openRecipeSource(recipeId: string): unknown;
  saveRecipe(recipe: RecipeInput): unknown;
  saveRecipeFeedback(recipeId: string, feedback: RecipeFeedbackInput): unknown;
  deleteRecipe(recipeId: string): unknown;
  exportRecipes(): unknown;
  restoreRecipes(): unknown;
  setCookingWakeLock(active: boolean): unknown;
  getHomeLayout(): unknown;
  previewHomeLayout(layout: unknown): unknown;
  commitHomeLayout(layout: unknown, expectedLayoutVersion: number): unknown;
  undoHomeLayout(expectedLayoutVersion: number): unknown;
  resetHomeLayout(): unknown;
  getHomeWidgets(): unknown;
  saveHomeWidgets(layout: HomeWidgets): unknown;
  retryService(service: "displayWatcher" | "audioHost"): unknown;
}

const sharedChannels = new Set<string>([
  "app:get-snapshot",
  "display:get-metrics",
  "app:navigate",
  "app:activity"
]);

const emptyPayloadSchema = z.strictObject({});
const payloadSchemas = {
  "app:get-snapshot": emptyPayloadSchema,
  "display:get-metrics": emptyPayloadSchema,
  "app:navigate": legacyNavigationRequestSchema,
  "embedded-local-app:viewport": embeddedLocalViewportSchema,
  "settings:update": z.strictObject({ patch: rendererSettingsPatchSchema }),
  "app:activity": emptyPayloadSchema,
  "photos:choose-folder": emptyPayloadSchema,
  "photos:list": emptyPayloadSchema,
  "news:get": emptyPayloadSchema,
  "news:refresh": emptyPayloadSchema,
  "weather:refresh": emptyPayloadSchema,
  "news:open-item": z.strictObject({ newsItemId: z.string().regex(/^[a-f0-9]{20}$/) }),
  "recipes:list": emptyPayloadSchema,
  "recipes:image:get": z.strictObject({ recipeId: recipeIdSchema, action: z.enum(["current", "preview", "accept", "discard"]).optional(), previewUrl: z.string().regex(/^walltouch-media:\/\/recipe\/[a-f0-9]{64}$/).optional() }),
  "home-widgets:get": z.strictObject({}),
  "home-widgets:save": homeWidgetsSchema,
  "recipes:image:settings:get": emptyPayloadSchema,
  "recipes:image:key:configure": configureRecipeImageKeyRequestSchema,
  "recipes:image:setup:open": emptyPayloadSchema,
  "recipes:open-source": z.strictObject({ recipeId: recipeIdSchema }),
  "recipes:save": z.strictObject({ recipe: recipeInputSchema }),
  "recipes:feedback:save": z.strictObject({ recipeId: recipeIdSchema, feedback: recipeFeedbackInputSchema }),
  "recipes:delete": z.strictObject({ recipeId: recipeIdSchema }),
  "recipes:export": emptyPayloadSchema,
  "recipes:restore": emptyPayloadSchema,
  "cooking:set-wake-lock": z.strictObject({ active: z.boolean() }),
  "home-layout:get": homeLayoutGetRequestSchema,
  "home-layout:preview": homeLayoutPreviewRequestSchema,
  "home-layout:commit": homeLayoutCommitRequestSchema,
  "home-layout:undo": homeLayoutUndoRequestSchema,
  "home-layout:reset": homeLayoutResetRequestSchema,
  "service:retry": z.strictObject({ service: recoverableServiceSchema })
} as const satisfies Record<PrivilegedIpcChannel, z.ZodType>;

export function assertTrustedSender(
  senderId: number,
  channel: string,
  resolveTrustedRendererIds: TrustedRendererIdResolver
): TrustedRendererRole {
  const { shellId, dockId } = resolveTrustedRendererIds();
  if (shellId !== undefined && senderId === shellId) return "shell";
  if (sharedChannels.has(channel) && dockId !== undefined && senderId === dockId) return "dock";
  throw new Error("Untrusted IPC sender");
}

export function parsePrivilegedIpcPayload<C extends PrivilegedIpcChannel>(
  channel: C,
  rawPayload: unknown
): z.output<(typeof payloadSchemas)[C]> {
  if (!Object.hasOwn(payloadSchemas, channel)) throw new Error("Unknown privileged IPC channel");
  return payloadSchemas[channel].parse(rawPayload) as z.output<(typeof payloadSchemas)[C]>;
}

export function authorizeIpcRequest<C extends PrivilegedIpcChannel>(
  channel: C,
  senderId: number,
  rawArguments: readonly unknown[],
  resolveTrustedRendererIds: TrustedRendererIdResolver
): z.output<(typeof payloadSchemas)[C]> {
  assertTrustedSender(senderId, channel, resolveTrustedRendererIds);
  if (rawArguments.length !== 1) throw new Error("Privileged IPC requires exactly one payload envelope");
  return parsePrivilegedIpcPayload(channel, rawArguments[0]);
}

export function registerPrivilegedIpcHandlers(
  ipc: Pick<IpcMain, "handle" | "on">,
  resolveTrustedRendererIds: TrustedRendererIdResolver,
  operations: PrivilegedIpcOperations
): void {
  ipc.handle("app:get-snapshot", (event, ...rawArguments) => {
    authorizeIpcRequest("app:get-snapshot", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.getSnapshot();
  });
  ipc.handle("display:get-metrics", (event, ...rawArguments) => {
    const role = assertTrustedSender(event.sender.id, "display:get-metrics", resolveTrustedRendererIds);
    if (rawArguments.length !== 1) throw new Error("Privileged IPC requires exactly one payload envelope");
    parsePrivilegedIpcPayload("display:get-metrics", rawArguments[0]);
    return operations.getDisplayMetrics(role);
  });
  ipc.handle("app:navigate", (event, ...rawArguments) => {
    const { moduleId } = authorizeIpcRequest("app:navigate", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.navigate(moduleId);
  });
  ipc.handle("embedded-local-app:viewport", (event, ...rawArguments) => {
    const viewport = authorizeIpcRequest("embedded-local-app:viewport", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.setEmbeddedLocalViewport(viewport);
  });
  ipc.handle("settings:update", (event, ...rawArguments) => {
    const { patch } = authorizeIpcRequest("settings:update", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.updateSettings(patch);
  });
  ipc.on("app:activity", (event, ...rawArguments) => {
    authorizeIpcRequest("app:activity", event.sender.id, rawArguments, resolveTrustedRendererIds);
    operations.activity();
  });
  ipc.handle("photos:choose-folder", (event, ...rawArguments) => {
    authorizeIpcRequest("photos:choose-folder", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.choosePhotoFolder();
  });
  ipc.handle("photos:list", (event, ...rawArguments) => {
    authorizeIpcRequest("photos:list", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.listPhotos();
  });
  ipc.handle("news:get", (event, ...rawArguments) => {
    authorizeIpcRequest("news:get", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.getNews();
  });
  ipc.handle("news:refresh", (event, ...rawArguments) => {
    authorizeIpcRequest("news:refresh", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.refreshNews();
  });
  ipc.handle("weather:refresh", (event, ...rawArguments) => {
    authorizeIpcRequest("weather:refresh", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.refreshWeather();
  });
  ipc.handle("news:open-item", (event, ...rawArguments) => {
    const { newsItemId } = authorizeIpcRequest("news:open-item", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.openNewsItem(newsItemId);
  });
  ipc.handle("recipes:list", (event, ...rawArguments) => {
    authorizeIpcRequest("recipes:list", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.listRecipes();
  });
  ipc.handle("recipes:image:get", (event, ...rawArguments) => {
    const { recipeId, action, previewUrl } = authorizeIpcRequest("recipes:image:get", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.getRecipeImage(recipeId, action, previewUrl);
  });
  ipc.handle("recipes:image:settings:get", async (event, ...rawArguments) => {
    authorizeIpcRequest("recipes:image:settings:get", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return recipeImageSettingsSchema.parse(await operations.getRecipeImageSettings());
  });
  ipc.handle("recipes:image:key:configure", async (event, ...rawArguments) => {
    const { key } = authorizeIpcRequest("recipes:image:key:configure", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return recipeImageSettingsSchema.parse(await operations.configureRecipeImageKey(key));
  });
  ipc.handle("recipes:image:setup:open", async (event, ...rawArguments) => {
    authorizeIpcRequest("recipes:image:setup:open", event.sender.id, rawArguments, resolveTrustedRendererIds);
    await operations.openRecipeImageSetup();
  });
  ipc.handle("recipes:open-source", (event, ...rawArguments) => {
    const { recipeId } = authorizeIpcRequest("recipes:open-source", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.openRecipeSource(recipeId);
  });
  ipc.handle("recipes:save", (event, ...rawArguments) => {
    const { recipe } = authorizeIpcRequest("recipes:save", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.saveRecipe(recipe);
  });
  ipc.handle("recipes:feedback:save", (event, ...rawArguments) => {
    const { recipeId, feedback } = authorizeIpcRequest("recipes:feedback:save", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.saveRecipeFeedback(recipeId, feedback);
  });
  ipc.handle("recipes:delete", (event, ...rawArguments) => {
    const { recipeId } = authorizeIpcRequest("recipes:delete", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.deleteRecipe(recipeId);
  });
  ipc.handle("recipes:export", (event, ...rawArguments) => {
    authorizeIpcRequest("recipes:export", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.exportRecipes();
  });
  ipc.handle("recipes:restore", (event, ...rawArguments) => {
    authorizeIpcRequest("recipes:restore", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.restoreRecipes();
  });
  ipc.handle("cooking:set-wake-lock", (event, ...rawArguments) => {
    const { active } = authorizeIpcRequest("cooking:set-wake-lock", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.setCookingWakeLock(active);
  });
  ipc.handle("home-layout:get", async (event, ...rawArguments) => {
    authorizeIpcRequest("home-layout:get", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return homeLayoutGetResultSchema.parse(await operations.getHomeLayout());
  });
  ipc.handle("home-layout:preview", async (event, ...rawArguments) => {
    const { layout } = authorizeIpcRequest("home-layout:preview", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return homeLayoutPreviewResultSchema.parse(await operations.previewHomeLayout(layout));
  });
  ipc.handle("home-layout:commit", async (event, ...rawArguments) => {
    const { layout, expectedLayoutVersion } = authorizeIpcRequest("home-layout:commit", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return homeLayoutCommitResultSchema.parse(await operations.commitHomeLayout(layout, expectedLayoutVersion));
  });
  ipc.handle("home-layout:undo", async (event, ...rawArguments) => {
    const { expectedLayoutVersion } = authorizeIpcRequest("home-layout:undo", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return homeLayoutUndoResultSchema.parse(await operations.undoHomeLayout(expectedLayoutVersion));
  });
  ipc.handle("home-layout:reset", async (event, ...rawArguments) => {
    authorizeIpcRequest("home-layout:reset", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return homeLayoutResetResultSchema.parse(await operations.resetHomeLayout());
  });
  ipc.handle("home-widgets:get", async (event, ...rawArguments) => {
    authorizeIpcRequest("home-widgets:get", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return homeWidgetsSchema.parse(await operations.getHomeWidgets());
  });
  ipc.handle("home-widgets:save", async (event, ...rawArguments) => {
    const layout = authorizeIpcRequest("home-widgets:save", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return homeWidgetsSchema.parse(await operations.saveHomeWidgets(layout));
  });
  ipc.handle("service:retry", (event, ...rawArguments) => {
    const { service } = authorizeIpcRequest("service:retry", event.sender.id, rawArguments, resolveTrustedRendererIds);
    return operations.retryService(service);
  });
}

export function resolveHttpsNewsItemUrl(
  items: readonly Readonly<{ id: string; url: string }>[],
  newsItemId: string
): string {
  const item = items.find(({ id }) => id === newsItemId);
  if (!item) throw new Error("Unknown news item");

  let url: URL;
  try {
    url = new URL(item.url);
  } catch {
    throw new Error("Invalid news source URL");
  }
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Invalid news source URL");
  return url.toString();
}
