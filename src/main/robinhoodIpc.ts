import type { IpcMain } from "electron";
import type { ZodType } from "zod";
import {
  robinhoodConnectionSnapshotSchema,
  robinhoodNoPayloadRequestSchema,
  type RobinhoodConnectionSnapshot,
  type RobinhoodShellApi
} from "../shared/robinhood";

export const robinhoodChannels = [
  "robinhood:get",
  "robinhood:connect",
  "robinhood:refresh",
  "robinhood:disconnect"
] as const;

export type RobinhoodIpcChannel = (typeof robinhoodChannels)[number];
export type RobinhoodIpcOperations = RobinhoodShellApi;

type RobinhoodIpcMain = Pick<IpcMain, "handle" | "removeHandler">;
type RobinhoodIpcEvent = { readonly sender: { readonly id: number } };

export interface RobinhoodIpcDependencies {
  readonly ipcMain: RobinhoodIpcMain;
  readonly trust: (event: RobinhoodIpcEvent, channel: RobinhoodIpcChannel) => void;
  readonly operations: RobinhoodIpcOperations;
}

type Registration = { readonly dispose: () => void };
const activeRegistrations = new WeakMap<object, Registration>();

export function registerRobinhoodIpc(dependencies: RobinhoodIpcDependencies): () => void {
  const key = dependencies.ipcMain as object;
  const existing = activeRegistrations.get(key);
  if (existing) return existing.dispose;
  const operationByChannel: Record<RobinhoodIpcChannel, () => Promise<RobinhoodConnectionSnapshot>> = {
    "robinhood:get": () => dependencies.operations.getRobinhoodConnection(),
    "robinhood:connect": () => dependencies.operations.connectRobinhood(),
    "robinhood:refresh": () => dependencies.operations.refreshRobinhood(),
    "robinhood:disconnect": () => dependencies.operations.disconnectRobinhood()
  };
  for (const channel of robinhoodChannels) {
    register(dependencies.ipcMain, dependencies, channel, robinhoodNoPayloadRequestSchema, operationByChannel[channel], robinhoodConnectionSnapshotSchema);
  }
  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const channel of robinhoodChannels) dependencies.ipcMain.removeHandler(channel);
    if (activeRegistrations.get(key)?.dispose === dispose) activeRegistrations.delete(key);
  };
  activeRegistrations.set(key, { dispose });
  return dispose;
}

function register<Request, Result>(
  ipcMain: RobinhoodIpcMain,
  dependencies: RobinhoodIpcDependencies,
  channel: RobinhoodIpcChannel,
  requestSchema: ZodType<Request>,
  operation: () => Promise<Result>,
  resultSchema: ZodType<Result>
): void {
  ipcMain.handle(channel, async (event, ...rawArguments) => {
    dependencies.trust(event, channel);
    if (rawArguments.length !== 1) throw new Error("Robinhood IPC requires exactly one payload envelope");
    requestSchema.parse(rawArguments[0]);
    return resultSchema.parse(await operation());
  });
}
