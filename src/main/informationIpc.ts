import type { IpcMain } from "electron";
import type { ZodType } from "zod";
import {
  calendarDetailRequestSchema,
  calendarDetailSnapshotSchema,
  configureGoogleOAuthClientIdRequestSchema,
  googleDesktopCredentialsImportResultSchema,
  googleCalendarSelectionRequestSchema,
  googleConnectionSnapshotSchema,
  googleRefreshRequestSchema,
  googleSetupPageRequestSchema,
  googleTaskListSelectionRequestSchema,
  informationMutationRequestSchema,
  informationMutationResultSchema,
  informationNoPayloadRequestSchema,
  informationProviderItemOpenRequestSchema,
  informationProviderItemOpenResultSchema,
  tasksDetailRequestSchema,
  tasksDetailSnapshotSchema,
  type CalendarDetailRequest,
  type CalendarDetailSnapshot,
  type GoogleConnectionSnapshot,
  type GoogleDesktopCredentialsImportResult,
  type GoogleSetupPage,
  type InformationMutationRequest,
  type InformationMutationResult,
  type TasksDetailRequest,
  type TasksDetailSnapshot
} from "../shared/contracts";

export const informationChannels = [
  "information:calendar:get",
  "information:tasks:get",
  "information:mutate",
  "google:get",
  "google:client-id:configure",
  "google:credentials:import",
  "google:setup:open",
  "google:connect",
  "google:connect:cancel",
  "google:refresh",
  "google:disconnect",
  "google:calendar-selection:set",
  "google:task-list-selection:set",
  "information:provider-item:open"
] as const;

export type InformationIpcChannel = (typeof informationChannels)[number];

type MaybePromise<T> = T | Promise<T>;

export interface InformationIpcOperations {
  getCalendarDetail(request: CalendarDetailRequest): MaybePromise<CalendarDetailSnapshot>;
  getTasksDetail(request: TasksDetailRequest): MaybePromise<TasksDetailSnapshot>;
  applyInformationMutation(request: InformationMutationRequest): MaybePromise<InformationMutationResult>;
  getGoogleConnection(): MaybePromise<GoogleConnectionSnapshot>;
  configureGoogleClientId(clientId: string | null): MaybePromise<GoogleConnectionSnapshot>;
  importGoogleCredentials(): MaybePromise<GoogleDesktopCredentialsImportResult>;
  openGoogleSetupPage(page: GoogleSetupPage): MaybePromise<void>;
  connectGoogle(): MaybePromise<GoogleConnectionSnapshot>;
  cancelGoogleConnect(): MaybePromise<GoogleConnectionSnapshot>;
  refreshGoogle(connection: "calendar" | "tasks"): MaybePromise<GoogleConnectionSnapshot>;
  disconnectGoogle(): MaybePromise<GoogleConnectionSnapshot>;
  setGoogleCalendarSelection(calendarIds: readonly string[]): MaybePromise<GoogleConnectionSnapshot>;
  setGoogleTaskListSelection(taskListIds: readonly string[]): MaybePromise<GoogleConnectionSnapshot>;
  openInformationProviderItem(itemId: string): MaybePromise<void>;
}

type InformationIpcMain = Pick<IpcMain, "handle" | "removeHandler">;
type InformationIpcEvent = { readonly sender: { readonly id: number } };

export interface InformationIpcDependencies {
  readonly ipcMain: InformationIpcMain;
  readonly trust: (event: InformationIpcEvent, channel: InformationIpcChannel) => void;
  readonly operations: InformationIpcOperations;
}

type Registration = { readonly dispose: () => void };
const activeRegistrations = new WeakMap<object, Registration>();

export function registerInformationIpc(dependencies: InformationIpcDependencies): () => void {
  const registrationKey = dependencies.ipcMain as object;
  const existing = activeRegistrations.get(registrationKey);
  if (existing) return existing.dispose;

  const { ipcMain, operations } = dependencies;
  register(ipcMain, dependencies, "information:calendar:get", calendarDetailRequestSchema,
    (request) => operations.getCalendarDetail(request), calendarDetailSnapshotSchema);
  register(ipcMain, dependencies, "information:tasks:get", tasksDetailRequestSchema,
    (request) => operations.getTasksDetail(request), tasksDetailSnapshotSchema);
  register(ipcMain, dependencies, "information:mutate", informationMutationRequestSchema,
    (request) => operations.applyInformationMutation(request), informationMutationResultSchema);
  register(ipcMain, dependencies, "google:get", informationNoPayloadRequestSchema,
    () => operations.getGoogleConnection(), googleConnectionSnapshotSchema);
  register(ipcMain, dependencies, "google:client-id:configure", configureGoogleOAuthClientIdRequestSchema,
    ({ clientId }) => operations.configureGoogleClientId(clientId), googleConnectionSnapshotSchema);
  register(ipcMain, dependencies, "google:credentials:import", informationNoPayloadRequestSchema,
    () => operations.importGoogleCredentials(), googleDesktopCredentialsImportResultSchema);
  register(ipcMain, dependencies, "google:setup:open", googleSetupPageRequestSchema,
    ({ page }) => operations.openGoogleSetupPage(page), informationProviderItemOpenResultSchema);
  register(ipcMain, dependencies, "google:connect", informationNoPayloadRequestSchema,
    () => operations.connectGoogle(), googleConnectionSnapshotSchema);
  register(ipcMain, dependencies, "google:connect:cancel", informationNoPayloadRequestSchema,
    () => operations.cancelGoogleConnect(), googleConnectionSnapshotSchema);
  register(ipcMain, dependencies, "google:refresh", googleRefreshRequestSchema,
    ({ connection }) => operations.refreshGoogle(connection), googleConnectionSnapshotSchema);
  register(ipcMain, dependencies, "google:disconnect", informationNoPayloadRequestSchema,
    () => operations.disconnectGoogle(), googleConnectionSnapshotSchema);
  register(ipcMain, dependencies, "google:calendar-selection:set", googleCalendarSelectionRequestSchema,
    ({ calendarIds }) => operations.setGoogleCalendarSelection(calendarIds), googleConnectionSnapshotSchema);
  register(ipcMain, dependencies, "google:task-list-selection:set", googleTaskListSelectionRequestSchema,
    ({ taskListIds }) => operations.setGoogleTaskListSelection(taskListIds), googleConnectionSnapshotSchema);
  register(ipcMain, dependencies, "information:provider-item:open", informationProviderItemOpenRequestSchema,
    ({ itemId }) => operations.openInformationProviderItem(itemId), informationProviderItemOpenResultSchema);

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const channel of informationChannels) ipcMain.removeHandler(channel);
    if (activeRegistrations.get(registrationKey)?.dispose === dispose) activeRegistrations.delete(registrationKey);
  };
  activeRegistrations.set(registrationKey, { dispose });
  return dispose;
}

function register<Request, Result>(
  ipcMain: InformationIpcMain,
  dependencies: InformationIpcDependencies,
  channel: InformationIpcChannel,
  requestSchema: ZodType<Request>,
  operation: (request: Request) => MaybePromise<Result>,
  resultSchema: ZodType<Result>
): void {
  ipcMain.handle(channel, async (event, ...rawArguments) => {
    dependencies.trust(event, channel);
    if (rawArguments.length !== 1) throw new Error("Information IPC requires exactly one payload envelope");
    const request = requestSchema.parse(rawArguments[0]);
    return resultSchema.parse(await operation(request));
  });
}
