import type { IpcMain } from "electron";
import type { ZodType } from "zod";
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
  hueRuntimeSnapshotSchema,
  type HueShellApi
} from "../shared/hue";

export const hueChannels = [
  "hue:get",
  "hue:discover",
  "hue:pair",
  "hue:disconnect",
  "hue:refresh",
  "hue:command"
] as const;

export type HueIpcChannel = (typeof hueChannels)[number];
export type HueIpcOperations = HueShellApi;

type HueIpcMain = Pick<IpcMain, "handle" | "removeHandler">;
type HueIpcEvent = { readonly sender: { readonly id: number } };

export interface HueIpcDependencies {
  readonly ipcMain: HueIpcMain;
  readonly trust: (event: HueIpcEvent, channel: HueIpcChannel) => void;
  readonly operations: HueIpcOperations;
}

type Registration = { readonly dispose: () => void };
const activeRegistrations = new WeakMap<object, Registration>();

export function registerHueIpc(dependencies: HueIpcDependencies): () => void {
  const registrationKey = dependencies.ipcMain as object;
  const existing = activeRegistrations.get(registrationKey);
  if (existing) return existing.dispose;

  const { ipcMain, operations } = dependencies;
  register(ipcMain, dependencies, "hue:get", hueRefreshRequestSchema,
    () => operations.getHueConnection(), hueRuntimeSnapshotSchema);
  register(ipcMain, dependencies, "hue:discover", hueDiscoverRequestSchema,
    (request) => operations.discoverHueBridges(request), hueDiscoverResultSchema);
  register(ipcMain, dependencies, "hue:pair", huePairRequestSchema,
    (request) => operations.pairHueBridge(request), huePairResultSchema);
  register(ipcMain, dependencies, "hue:disconnect", hueDisconnectRequestSchema,
    () => operations.disconnectHue(), hueDisconnectResultSchema);
  register(ipcMain, dependencies, "hue:refresh", hueRefreshRequestSchema,
    () => operations.refreshHue(), hueRefreshResultSchema);
  register(ipcMain, dependencies, "hue:command", hueCommandRequestSchema,
    ({ command }) => operations.sendHueCommand(command), hueCommandResultSchema);

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const channel of hueChannels) ipcMain.removeHandler(channel);
    if (activeRegistrations.get(registrationKey)?.dispose === dispose) activeRegistrations.delete(registrationKey);
  };
  activeRegistrations.set(registrationKey, { dispose });
  return dispose;
}

function register<Request, Result>(
  ipcMain: HueIpcMain,
  dependencies: HueIpcDependencies,
  channel: HueIpcChannel,
  requestSchema: ZodType<Request>,
  operation: (request: Request) => Promise<Result>,
  resultSchema: ZodType<Result>
): void {
  ipcMain.handle(channel, async (event, ...rawArguments) => {
    dependencies.trust(event, channel);
    if (rawArguments.length !== 1) throw new Error("Hue IPC requires exactly one payload envelope");
    const request = requestSchema.parse(rawArguments[0]);
    return resultSchema.parse(await operation(request));
  });
}
