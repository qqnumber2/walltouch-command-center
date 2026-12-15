import {
  GoogleConnectionFacadeService,
  type GoogleAccountConnectionPort,
  type GoogleInformationStatePort,
  type GoogleProviderCoordinatorPort
} from "./googleConnectionFacade";
import type { InformationIpcOperations } from "./informationIpc";

type GoogleConnectionOperation =
  | "getGoogleConnection"
  | "configureGoogleClientId"
  | "connectGoogle"
  | "cancelGoogleConnect"
  | "refreshGoogle"
  | "disconnectGoogle"
  | "setGoogleCalendarSelection"
  | "setGoogleTaskListSelection";

export type GoogleConnectionIpcOperations = Pick<InformationIpcOperations, GoogleConnectionOperation>;

export interface GoogleConnectionRuntimeOptions {
  readonly accountService: GoogleAccountConnectionPort;
  readonly coordinator: GoogleProviderCoordinatorPort;
  readonly informationService: GoogleInformationStatePort & GoogleInformationSelectionRuntimePort;
}

export interface GoogleInformationSelectionRuntimePort {
  snapshot(): {
    readonly calendars: ReadonlyArray<{ readonly id: string; readonly selected: boolean }>;
    readonly taskLists: ReadonlyArray<{ readonly id: string; readonly selected: boolean }>;
  };
  setCalendarSelection(ids: readonly string[]): Promise<void>;
  setTaskListSelection(ids: readonly string[]): Promise<void>;
}

export function createGoogleConnectionIpcOperations(
  options: GoogleConnectionRuntimeOptions
): GoogleConnectionIpcOperations {
  const facade = new GoogleConnectionFacadeService({
    ...options,
    informationService: options.informationService,
    calendarSelection: {
      snapshot: () => options.informationService.snapshot().calendars
        .filter(({ selected }) => selected)
        .map(({ id }) => id),
      setCalendarSelection: (ids) => options.informationService.setCalendarSelection(ids)
    },
    taskListSelection: {
      snapshot: () => options.informationService.snapshot().taskLists
        .filter(({ selected }) => selected)
        .map(({ id }) => id),
      setTaskListSelection: (ids) => options.informationService.setTaskListSelection(ids)
    }
  });

  return {
    getGoogleConnection: () => facade.snapshot(),
    configureGoogleClientId: (clientId) => facade.configureClientId(clientId),
    connectGoogle: () => facade.connect(),
    cancelGoogleConnect: () => facade.cancel(),
    refreshGoogle: (connection) => facade.refresh(connection),
    disconnectGoogle: () => facade.disconnect(),
    setGoogleCalendarSelection: (ids) => facade.setCalendarSelection(ids),
    setGoogleTaskListSelection: (ids) => facade.setTaskListSelection(ids)
  };
}
