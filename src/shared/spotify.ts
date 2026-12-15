import { z } from "zod";
import {
  cachedMediaReferenceSchema,
  mediaDeviceSchema,
  mediaSelectedDeviceSchema,
  mediaSnapshotSchema,
  snapshotIdSchema,
  spotifyPlayableUriSchema,
  type MediaSnapshot
} from "./contracts";

export { spotifyPlayableUriSchema } from "./contracts";

const spotifyTimestampSchema = z.string().max(35).datetime({ offset: true });
const spotifyLabelSchema = z.string().trim().min(1).max(160);
const spotifyResourceIdSchema = z.string().trim().min(1).max(120);

export const spotifyClientIdSchema = z.string().trim().regex(/^[A-Za-z0-9]{32}$/);
export const spotifyContextUriSchema = z.string().regex(/^spotify:(?:album|artist|playlist|show):[A-Za-z0-9]{22}$/);
export const spotifyResourceUriSchema = z.string().regex(/^spotify:(?:album|artist|episode|playlist|show|track|audiobook):[A-Za-z0-9]{22}$/);

export const spotifySurfaceSchema = z.enum(["hidden", "today", "media"]);
export type SpotifySurface = z.infer<typeof spotifySurfaceSchema>;

export const spotifyConnectionStateSchema = z.enum([
  "unconfigured",
  "authorizing",
  "connected",
  "offline",
  "premium-required",
  "access-denied",
  "needs-action",
  "error"
]);

export const spotifyAccountSummarySchema = z.strictObject({
  id: spotifyResourceIdSchema,
  displayName: spotifyLabelSchema
});

export const spotifyConnectionSnapshotSchema = z.strictObject({
  state: spotifyConnectionStateSchema,
  clientIdConfigured: z.boolean(),
  account: spotifyAccountSummarySchema.nullable(),
  authorizationExpiresAt: spotifyTimestampSchema.nullable(),
  message: z.string().trim().min(1).max(160).nullable(),
  updatedAt: spotifyTimestampSchema.nullable()
}).superRefine((snapshot, context) => {
  if (snapshot.state === "authorizing" && snapshot.authorizationExpiresAt === null) {
    context.addIssue({ code: "custom", path: ["authorizationExpiresAt"], message: "Spotify authorization requires a deadline." });
  }
  if (snapshot.state !== "authorizing" && snapshot.authorizationExpiresAt !== null) {
    context.addIssue({ code: "custom", path: ["authorizationExpiresAt"], message: "Only Spotify authorization may publish a deadline." });
  }
  if (snapshot.state === "unconfigured" && snapshot.clientIdConfigured) {
    context.addIssue({ code: "custom", path: ["clientIdConfigured"], message: "An unconfigured Spotify connection cannot have a client ID." });
  }
  if (snapshot.state !== "unconfigured" && !snapshot.clientIdConfigured) {
    context.addIssue({ code: "custom", path: ["clientIdConfigured"], message: "Spotify must be configured before it can connect." });
  }
  if (snapshot.state === "unconfigured" && snapshot.account !== null) {
    context.addIssue({ code: "custom", path: ["account"], message: "An unconfigured Spotify connection cannot publish an account." });
  }
  if (snapshot.state === "connected" && snapshot.account === null) {
    context.addIssue({ code: "custom", path: ["account"], message: "A connected Spotify session requires an account summary." });
  }
});
export type SpotifyConnectionSnapshot = z.infer<typeof spotifyConnectionSnapshotSchema>;

export const spotifyDeviceSchema = mediaDeviceSchema.extend({
  kind: z.enum(["computer", "phone", "speaker", "tv", "other"]),
  restricted: z.boolean(),
  supportsVolume: z.boolean(),
  volumePercent: z.number().int().min(0).max(100).nullable()
});
export type SpotifyDevice = z.infer<typeof spotifyDeviceSchema>;

export const spotifyPlaybackDeviceSchema = mediaSelectedDeviceSchema.extend({
  kind: z.enum(["computer", "phone", "speaker", "tv", "other"]),
  restricted: z.boolean(),
  supportsVolume: z.boolean(),
  volumePercent: z.number().int().min(0).max(100).nullable()
});
export type SpotifyPlaybackDevice = z.infer<typeof spotifyPlaybackDeviceSchema>;

export const spotifyPlaylistSummarySchema = z.strictObject({
  ownerId: spotifyResourceIdSchema.optional(),
  ownerName: z.string().max(160).optional(),
  id: spotifyResourceIdSchema,
  uri: z.string().regex(/^spotify:playlist:[A-Za-z0-9]{22}$/),
  title: spotifyLabelSchema,
  subtitle: z.string().trim().max(160),
  artworkUrl: cachedMediaReferenceSchema.nullable(),
  itemCount: z.number().int().nonnegative().max(100_000)
});
export type SpotifyPlaylistSummary = z.infer<typeof spotifyPlaylistSummarySchema>;

export const spotifyPlaylistOffsetSchema = z.number().int().nonnegative().max(100_000);
export const spotifyPlaylistsRequestSchema = z.strictObject({ offset: spotifyPlaylistOffsetSchema.default(0) });
export const spotifyPlaylistPageSchema = z.strictObject({
  offset: spotifyPlaylistOffsetSchema,
  total: z.number().int().nonnegative().max(1_000_000),
  nextOffset: spotifyPlaylistOffsetSchema.nullable(),
  previousOffset: spotifyPlaylistOffsetSchema.nullable()
}).superRefine((page, context) => {
  if (page.nextOffset !== null && (page.nextOffset !== page.offset + 24 || page.nextOffset >= page.total)) {
    context.addIssue({ code: "custom", path: ["nextOffset"], message: "Invalid Spotify next page." });
  }
  if (page.previousOffset !== null && (page.previousOffset !== Math.max(0, page.offset - 24) || page.previousOffset >= page.offset)) {
    context.addIssue({ code: "custom", path: ["previousOffset"], message: "Invalid Spotify previous page." });
  }
});
export type SpotifyPlaylistPage = z.infer<typeof spotifyPlaylistPageSchema>;
export type SpotifyPlaylistResult = SpotifyPlaylistPage & { readonly items: readonly SpotifyPlaylistSummary[] };

export const spotifySearchItemSchema = z.strictObject({
  id: spotifyResourceIdSchema,
  uri: spotifyResourceUriSchema,
  kind: z.enum(["album", "artist", "episode", "playlist", "show", "track", "audiobook"]),
  playable: z.boolean().optional(),
  resumePositionMs: z.number().int().min(0).max(86_400_000).optional(),
  title: spotifyLabelSchema,
  subtitle: z.string().trim().max(160),
  artworkUrl: cachedMediaReferenceSchema.nullable()
});
export type SpotifySearchItem = z.infer<typeof spotifySearchItemSchema>;

export const spotifySearchTypeSchema = z.enum(["album", "artist", "episode", "playlist", "show", "track", "audiobook"]);
export const spotifySearchRequestSchema = z.strictObject({
  query: z.string().trim().min(1).max(120),
  types: z.array(spotifySearchTypeSchema).min(1).max(7),
  limit: z.number().int().min(1).max(10),
  offset: z.number().int().nonnegative().max(1_000)
}).superRefine((request, context) => {
  if (new Set(request.types).size !== request.types.length) {
    context.addIssue({ code: "custom", path: ["types"], message: "Spotify search types must be unique." });
  }
});
export type SpotifySearchRequest = z.infer<typeof spotifySearchRequestSchema>;

export const spotifySearchSnapshotSchema = z.strictObject({
  query: z.string().trim().min(1).max(120),
  items: z.array(spotifySearchItemSchema).max(70),
  updatedAt: spotifyTimestampSchema,
  request: spotifySearchRequestSchema.optional()
});
export type SpotifySearchSnapshot = z.infer<typeof spotifySearchSnapshotSchema>;

export const spotifyCollectionRequestSchema = z.strictObject({
  uri: z.string().regex(/^spotify:(?:album|playlist|show|audiobook):[A-Za-z0-9]{22}$/),
  offset: z.number().int().min(0).max(100_000).default(0)
});
export type SpotifyCollectionRequest = z.infer<typeof spotifyCollectionRequestSchema>;
export const spotifyCollectionSchema = z.strictObject({
  uri: spotifyCollectionRequestSchema.shape.uri,
  title: spotifyLabelSchema,
  offset: spotifyCollectionRequestSchema.shape.offset,
  total: z.number().int().min(0).max(100_000),
  items: z.array(spotifySearchItemSchema).max(24)
});
export type SpotifyCollection = z.infer<typeof spotifyCollectionSchema>;

export type SpotifyCommand =
  | { readonly kind: "play"; readonly contextUri?: string; readonly uris?: readonly string[]; readonly positionMs?: number }
  | { readonly kind: "pause" | "next" | "previous" }
  | { readonly kind: "seek"; readonly positionMs: number }
  | { readonly kind: "volume"; readonly volumePercent: number }
  | { readonly kind: "shuffle"; readonly enabled: boolean }
  | { readonly kind: "repeat"; readonly mode: "off" | "context" | "track" }
  | { readonly kind: "transfer-device"; readonly deviceId: string; readonly play: boolean }
  | { readonly kind: "add-to-queue"; readonly uri: string };

const spotifyPositionMsSchema = z.number().int().min(0).max(86_400_000);
const spotifyPlayCommandSchema = z.strictObject({
  kind: z.literal("play"),
  contextUri: spotifyContextUriSchema.optional(),
  uris: z.array(spotifyPlayableUriSchema).min(1).max(10).optional(),
  positionMs: spotifyPositionMsSchema.optional()
}).superRefine((command, context) => {
  if (command.contextUri !== undefined && command.uris !== undefined) {
    context.addIssue({ code: "custom", message: "Spotify play accepts a context URI or item URIs, not both." });
  }
});

export const spotifyCommandSchema: z.ZodType<SpotifyCommand> = z.discriminatedUnion("kind", [
  spotifyPlayCommandSchema,
  z.strictObject({ kind: z.literal("pause") }),
  z.strictObject({ kind: z.literal("next") }),
  z.strictObject({ kind: z.literal("previous") }),
  z.strictObject({ kind: z.literal("seek"), positionMs: spotifyPositionMsSchema }),
  z.strictObject({ kind: z.literal("volume"), volumePercent: z.number().int().min(0).max(100) }),
  z.strictObject({ kind: z.literal("shuffle"), enabled: z.boolean() }),
  z.strictObject({ kind: z.literal("repeat"), mode: z.enum(["off", "context", "track"]) }),
  z.strictObject({ kind: z.literal("transfer-device"), deviceId: snapshotIdSchema, play: z.boolean() }),
  z.strictObject({ kind: z.literal("add-to-queue"), uri: spotifyPlayableUriSchema })
]);

export const spotifyCommandStatusSchema = z.strictObject({
  id: snapshotIdSchema,
  kind: z.enum(["play", "pause", "next", "previous", "seek", "volume", "shuffle", "repeat", "transfer-device", "add-to-queue"]),
  status: z.enum(["pending", "succeeded", "failed"]),
  issuedAt: spotifyTimestampSchema,
  message: z.string().trim().min(1).max(160).nullable()
});
export type SpotifyCommandStatus = z.infer<typeof spotifyCommandStatusSchema>;

export const spotifyMediaSnapshotSchema = mediaSnapshotSchema.extend({
  selectedDevice: spotifyPlaybackDeviceSchema.nullable(),
  devices: z.array(spotifyDeviceSchema).max(16),
  shuffle: z.boolean(),
  repeat: z.enum(["off", "context", "track"]),
  restrictions: mediaSnapshotSchema.shape.restrictions.unwrap(),
  confirmedAt: spotifyTimestampSchema,
  stale: z.boolean()
});
export type SpotifyMediaSnapshot = MediaSnapshot & z.infer<typeof spotifyMediaSnapshotSchema>;

export const spotifyRuntimeSnapshotSchema = z.strictObject({
  recentSelections: z.array(spotifySearchItemSchema).max(24).optional(),
  collection: spotifyCollectionSchema.nullable().optional(),
  collectionError: z.string().max(160).nullable().optional(),
  connection: spotifyConnectionSnapshotSchema,
  media: spotifyMediaSnapshotSchema,
  devices: z.array(spotifyDeviceSchema).max(16),
  playlists: z.array(spotifyPlaylistSummarySchema).max(24),
  playlistPage: spotifyPlaylistPageSchema.optional(),
  playlistError: z.string().trim().min(1).max(160).nullable().optional(),
  searchError: z.string().trim().min(1).max(160).nullable().optional(),
  search: spotifySearchSnapshotSchema.nullable(),
  commands: z.array(spotifyCommandStatusSchema).max(20)
});
export type SpotifyRuntimeSnapshot = z.infer<typeof spotifyRuntimeSnapshotSchema>;

export const spotifyNoPayloadRequestSchema = z.strictObject({});
export const spotifyConfigureClientRequestSchema = z.strictObject({ clientId: spotifyClientIdSchema.nullable() });
export const spotifyCommandRequestSchema = z.strictObject({ command: spotifyCommandSchema });
export const spotifyContentOpenRequestSchema = z.strictObject({ uri: spotifyResourceUriSchema });
export const spotifyContentOpenResultSchema = z.undefined();
export const spotifySurfaceRequestSchema = z.strictObject({ surface: spotifySurfaceSchema });

export const spotifyConnectionResultSchema = spotifyRuntimeSnapshotSchema;
export const spotifyConfigureClientResultSchema = spotifyRuntimeSnapshotSchema;
export const spotifyConnectResultSchema = spotifyRuntimeSnapshotSchema;
export const spotifyCancelConnectResultSchema = spotifyRuntimeSnapshotSchema;
export const spotifyDisconnectResultSchema = spotifyRuntimeSnapshotSchema;
export const spotifyRefreshResultSchema = spotifyRuntimeSnapshotSchema;
export const spotifyCommandResultSchema = spotifyRuntimeSnapshotSchema;
export const spotifySearchResultSchema = spotifyRuntimeSnapshotSchema;
export const spotifyPlaylistsResultSchema = spotifyRuntimeSnapshotSchema;
export const spotifySurfaceResultSchema = z.undefined();
export const spotifySetupOpenResultSchema = z.undefined();

export interface SpotifyShellApi {
  browseSpotifyCollection?(request: SpotifyCollectionRequest): Promise<SpotifyRuntimeSnapshot>;
  openSpotifyContent?(uri: string): Promise<void>;
  openSpotifyDeveloperDashboard(): Promise<void>;
  getSpotifyConnection(): Promise<SpotifyRuntimeSnapshot>;
  configureSpotifyClient(clientId: string | null): Promise<SpotifyRuntimeSnapshot>;
  connectSpotify(): Promise<SpotifyRuntimeSnapshot>;
  cancelSpotifyConnect(): Promise<SpotifyRuntimeSnapshot>;
  disconnectSpotify(): Promise<SpotifyRuntimeSnapshot>;
  refreshSpotify(): Promise<SpotifyRuntimeSnapshot>;
  sendSpotifyCommand(command: SpotifyCommand): Promise<SpotifyRuntimeSnapshot>;
  searchSpotify(request: SpotifySearchRequest): Promise<SpotifyRuntimeSnapshot>;
  loadSpotifyPlaylists(offset?: number): Promise<SpotifyRuntimeSnapshot>;
  setSpotifySurface(surface: SpotifySurface): Promise<void>;
}
