import type { IpcMain } from "electron";
import type { ZodType } from "zod";
import {
  spotifyCollectionRequestSchema,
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
  spotifySearchResultSchema,
  spotifySurfaceRequestSchema,
  spotifySurfaceResultSchema,
  spotifySetupOpenResultSchema,
  type SpotifyShellApi
} from "../shared/spotify";

export const spotifyChannels = [
  "spotify:setup:open",
  "spotify:content:open",
  "spotify:get",
  "spotify:client-id:configure",
  "spotify:connect",
  "spotify:connect:cancel",
  "spotify:disconnect",
  "spotify:refresh",
  "spotify:command",
  "spotify:search",
  "spotify:playlists",
  "spotify:collection",
  "spotify:surface:set"
] as const;

export type SpotifyIpcChannel = (typeof spotifyChannels)[number];
export type SpotifyIpcOperations = SpotifyShellApi;

type SpotifyIpcMain = Pick<IpcMain, "handle" | "removeHandler">;
type SpotifyIpcEvent = { readonly sender: { readonly id: number } };

export interface SpotifyIpcDependencies {
  readonly ipcMain: SpotifyIpcMain;
  readonly trust: (event: SpotifyIpcEvent, channel: SpotifyIpcChannel) => void;
  readonly operations: SpotifyIpcOperations;
}

type Registration = { readonly dispose: () => void };
const activeRegistrations = new WeakMap<object, Registration>();

export function registerSpotifyIpc(dependencies: SpotifyIpcDependencies): () => void {
  const registrationKey = dependencies.ipcMain as object;
  const existing = activeRegistrations.get(registrationKey);
  if (existing) return existing.dispose;

  const { ipcMain, operations } = dependencies;
  register(ipcMain, dependencies, "spotify:setup:open", spotifyNoPayloadRequestSchema,
    () => operations.openSpotifyDeveloperDashboard(), spotifySetupOpenResultSchema);
  register(ipcMain, dependencies, "spotify:content:open", spotifyContentOpenRequestSchema,
    ({ uri }) => {
      if (!operations.openSpotifyContent) throw new Error("Spotify content opening unavailable");
      return operations.openSpotifyContent(uri);
    }, spotifyContentOpenResultSchema);
  register(ipcMain, dependencies, "spotify:get", spotifyNoPayloadRequestSchema,
    () => operations.getSpotifyConnection(), spotifyConnectionResultSchema);
  register(ipcMain, dependencies, "spotify:client-id:configure", spotifyConfigureClientRequestSchema,
    ({ clientId }) => operations.configureSpotifyClient(clientId), spotifyConfigureClientResultSchema);
  register(ipcMain, dependencies, "spotify:connect", spotifyNoPayloadRequestSchema,
    () => operations.connectSpotify(), spotifyConnectResultSchema);
  register(ipcMain, dependencies, "spotify:connect:cancel", spotifyNoPayloadRequestSchema,
    () => operations.cancelSpotifyConnect(), spotifyCancelConnectResultSchema);
  register(ipcMain, dependencies, "spotify:disconnect", spotifyNoPayloadRequestSchema,
    () => operations.disconnectSpotify(), spotifyDisconnectResultSchema);
  register(ipcMain, dependencies, "spotify:refresh", spotifyNoPayloadRequestSchema,
    () => operations.refreshSpotify(), spotifyRefreshResultSchema);
  register(ipcMain, dependencies, "spotify:command", spotifyCommandRequestSchema,
    ({ command }) => operations.sendSpotifyCommand(command), spotifyCommandResultSchema);
  register(ipcMain, dependencies, "spotify:search", spotifySearchRequestSchema,
    (request) => operations.searchSpotify(request), spotifySearchResultSchema);
  register(ipcMain, dependencies, "spotify:playlists", spotifyPlaylistsRequestSchema,
    ({ offset }) => operations.loadSpotifyPlaylists(offset), spotifyPlaylistsResultSchema);
  register(ipcMain, dependencies, "spotify:collection", spotifyCollectionRequestSchema,
    request => {
      if (!operations.browseSpotifyCollection) throw new Error("Collection browsing unavailable");
      return operations.browseSpotifyCollection(request);
    }, spotifyConnectionResultSchema);
  register(ipcMain, dependencies, "spotify:surface:set", spotifySurfaceRequestSchema,
    async ({ surface }) => operations.setSpotifySurface(surface), spotifySurfaceResultSchema);

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const channel of spotifyChannels) ipcMain.removeHandler(channel);
    if (activeRegistrations.get(registrationKey)?.dispose === dispose) activeRegistrations.delete(registrationKey);
  };
  activeRegistrations.set(registrationKey, { dispose });
  return dispose;
}

function register<Request, Result>(
  ipcMain: SpotifyIpcMain,
  dependencies: SpotifyIpcDependencies,
  channel: SpotifyIpcChannel,
  requestSchema: ZodType<Request>,
  operation: (request: Request) => Promise<Result>,
  resultSchema: ZodType<Result>
): void {
  ipcMain.handle(channel, async (event, ...rawArguments) => {
    dependencies.trust(event, channel);
    if (rawArguments.length !== 1) throw new Error("Spotify IPC requires exactly one payload envelope");
    const request = requestSchema.parse(rawArguments[0]);
    return resultSchema.parse(await operation(request));
  });
}
