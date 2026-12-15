import type { IpcMain } from "electron";
import type { ZodType } from "zod";
import {
  boardExportImageRequestSchema,
  boardExportBundleRequestSchema,
  boardExportResultSchema,
  boardFlushResultSchema,
  boardMutationResultSchema,
  boardNoPayloadRequestSchema,
  boardSceneLoadRequestSchema,
  boardSceneLoadResultSchema,
  boardSceneSaveRequestSchema,
  boardSceneSaveResultSchema,
  boardServiceMutationRequestSchema,
  boardSnapshotSchema,
  type BoardExportImageRequest,
  type BoardExportBundleRequest,
  type BoardExportResult,
  type BoardFlushResult,
  type BoardMutationResult,
  type BoardSceneDocumentV1,
  type BoardSceneLoadResult,
  type BoardSceneSaveResult,
  type BoardServiceMutationRequest,
  type BoardSnapshot
} from "../shared/board";

export const boardChannels = [
  "board:get",
  "board:mutate",
  "board:scene:get",
  "board:scene:save",
  "board:flush",
  "board:retry",
  "board:export-bundle",
  "board:export-image"
] as const;
export type BoardIpcChannel = (typeof boardChannels)[number];

type MaybePromise<T> = T | Promise<T>;

export interface BoardIpcOperations {
  getBoard(): MaybePromise<BoardSnapshot>;
  mutateBoard(request: BoardServiceMutationRequest): MaybePromise<BoardMutationResult>;
  getBoardScene(sceneId: string): MaybePromise<BoardSceneLoadResult>;
  saveBoardScene(scene: BoardSceneDocumentV1): MaybePromise<BoardSceneSaveResult>;
  flushBoard(): MaybePromise<BoardFlushResult>;
  retryBoard(): MaybePromise<BoardFlushResult>;
  exportBoardBundle(document?: BoardExportBundleRequest["document"]): MaybePromise<BoardExportResult>;
  exportBoardImage(request: BoardExportImageRequest): MaybePromise<BoardExportResult>;
}

type BoardIpcMain = Pick<IpcMain, "handle" | "removeHandler">;
type BoardIpcEvent = { readonly sender: { readonly id: number } };

export interface BoardIpcDependencies {
  readonly ipcMain: BoardIpcMain;
  readonly trust: (event: BoardIpcEvent, channel: BoardIpcChannel) => void;
  readonly operations: BoardIpcOperations;
}

type Registration = { readonly dispose: () => void };
const activeRegistrations = new WeakMap<object, Registration>();

export function registerBoardIpc(dependencies: BoardIpcDependencies): () => void {
  const registrationKey = dependencies.ipcMain as object;
  const existing = activeRegistrations.get(registrationKey);
  if (existing) return existing.dispose;
  const { ipcMain, operations } = dependencies;

  register(ipcMain, dependencies, "board:get", boardNoPayloadRequestSchema, () => operations.getBoard(), boardSnapshotSchema);
  register(ipcMain, dependencies, "board:mutate", boardServiceMutationRequestSchema, (request) => operations.mutateBoard(request), boardMutationResultSchema);
  register(ipcMain, dependencies, "board:scene:get", boardSceneLoadRequestSchema, ({ sceneId }) => operations.getBoardScene(sceneId), boardSceneLoadResultSchema);
  register(ipcMain, dependencies, "board:scene:save", boardSceneSaveRequestSchema, ({ scene }) => operations.saveBoardScene(scene), boardSceneSaveResultSchema);
  register(ipcMain, dependencies, "board:flush", boardNoPayloadRequestSchema, () => operations.flushBoard(), boardFlushResultSchema);
  register(ipcMain, dependencies, "board:retry", boardNoPayloadRequestSchema, () => operations.retryBoard(), boardFlushResultSchema);
  register(ipcMain, dependencies, "board:export-bundle", boardExportBundleRequestSchema, ({ document }) => operations.exportBoardBundle(document), boardExportResultSchema);
  register(ipcMain, dependencies, "board:export-image", boardExportImageRequestSchema, (request) => operations.exportBoardImage(request), boardExportResultSchema);

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const channel of boardChannels) ipcMain.removeHandler(channel);
    if (activeRegistrations.get(registrationKey)?.dispose === dispose) activeRegistrations.delete(registrationKey);
  };
  activeRegistrations.set(registrationKey, { dispose });
  return dispose;
}

function register<Request, Result>(
  ipcMain: BoardIpcMain,
  dependencies: BoardIpcDependencies,
  channel: BoardIpcChannel,
  requestSchema: ZodType<Request>,
  operation: (request: Request) => MaybePromise<Result>,
  resultSchema: ZodType<Result>
): void {
  ipcMain.handle(channel, async (event, ...rawArguments) => {
    dependencies.trust(event, channel);
    if (rawArguments.length !== 1) throw new Error("Board IPC requires exactly one payload envelope");
    const request = requestSchema.parse(rawArguments[0]);
    return resultSchema.parse(await operation(request));
  });
}
