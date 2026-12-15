import type { ConnectionSnapshot } from "../shared/contracts";
import {
  googleConnectionSnapshotSchema,
  type GoogleConnectionSnapshot
} from "../shared/information";
import type { GoogleConnectionService } from "./googleConnectionService";
import type { ConnectionStatus } from "./providerCoordinator";

type GoogleConnectionId = "calendar" | "tasks";

export interface GoogleConnectionFacade {
  snapshot(): GoogleConnectionSnapshot;
  configureClientId(clientId: string | null): Promise<GoogleConnectionSnapshot>;
  connect(): Promise<GoogleConnectionSnapshot>;
  cancel(): Promise<GoogleConnectionSnapshot>;
  refresh(connection: GoogleConnectionId): Promise<GoogleConnectionSnapshot>;
  disconnect(): Promise<GoogleConnectionSnapshot>;
  setCalendarSelection(ids: readonly string[]): Promise<GoogleConnectionSnapshot>;
  setTaskListSelection(ids: readonly string[]): Promise<GoogleConnectionSnapshot>;
}

export type GoogleAccountConnectionPort = Pick<
  GoogleConnectionService,
  "snapshot" | "configureClientId" | "connect" | "cancel" | "disconnect"
>;

export interface GoogleProviderCoordinatorPort {
  snapshot(): Pick<ConnectionSnapshot, GoogleConnectionId>;
  refresh(connection: GoogleConnectionId): Promise<ConnectionStatus>;
  setStatus(connection: GoogleConnectionId, status: ConnectionStatus): ConnectionStatus;
}

export interface GoogleInformationStatePort {
  clearGoogleState(): Promise<unknown>;
}

export interface GoogleCalendarSelectionPort {
  snapshot(): readonly string[];
  setCalendarSelection(ids: readonly string[]): Promise<void>;
}

export interface GoogleTaskListSelectionPort {
  snapshot(): readonly string[];
  setTaskListSelection(ids: readonly string[]): Promise<void>;
}

export interface GoogleConnectionFacadeOptions {
  readonly accountService: GoogleAccountConnectionPort;
  readonly coordinator: GoogleProviderCoordinatorPort;
  readonly informationService: GoogleInformationStatePort;
  readonly calendarSelection: GoogleCalendarSelectionPort;
  readonly taskListSelection: GoogleTaskListSelectionPort;
}

export class GoogleConnectionFacadeService implements GoogleConnectionFacade {
  private readonly accountService: GoogleAccountConnectionPort;
  private readonly coordinator: GoogleProviderCoordinatorPort;
  private readonly informationService: GoogleInformationStatePort;
  private readonly calendarSelection: GoogleCalendarSelectionPort;
  private readonly taskListSelection: GoogleTaskListSelectionPort;

  constructor(options: GoogleConnectionFacadeOptions) {
    this.accountService = options.accountService;
    this.coordinator = options.coordinator;
    this.informationService = options.informationService;
    this.calendarSelection = options.calendarSelection;
    this.taskListSelection = options.taskListSelection;
  }

  snapshot(): GoogleConnectionSnapshot {
    const providers = this.coordinator.snapshot();
    return immutableClone(googleConnectionSnapshotSchema.parse({
      account: this.accountService.snapshot(),
      calendar: rendererHealth(providers.calendar),
      tasks: rendererHealth(providers.tasks),
      selectedCalendarIds: this.calendarSelection.snapshot(),
      selectedTaskListIds: this.taskListSelection.snapshot()
    }));
  }

  async configureClientId(clientId: string | null): Promise<GoogleConnectionSnapshot> {
    await this.accountService.configureClientId(clientId);
    return this.snapshot();
  }

  async cancel(): Promise<GoogleConnectionSnapshot> {
    await this.accountService.cancel();
    return this.snapshot();
  }

  async connect(): Promise<GoogleConnectionSnapshot> {
    const account = await this.accountService.connect();
    if (account.state === "connected") {
      await Promise.all([
        this.coordinator.refresh("calendar"),
        this.coordinator.refresh("tasks")
      ]);
    }
    return this.snapshot();
  }

  async refresh(connection: GoogleConnectionId): Promise<GoogleConnectionSnapshot> {
    await this.coordinator.refresh(connection);
    return this.snapshot();
  }

  async disconnect(): Promise<GoogleConnectionSnapshot> {
    await this.accountService.disconnect();
    await this.informationService.clearGoogleState();
    const disconnected: ConnectionStatus = { state: "disconnected", updatedAt: null };
    this.coordinator.setStatus("calendar", disconnected);
    this.coordinator.setStatus("tasks", disconnected);
    return this.snapshot();
  }

  async setCalendarSelection(ids: readonly string[]): Promise<GoogleConnectionSnapshot> {
    await this.calendarSelection.setCalendarSelection(ids);
    return this.snapshot();
  }

  async setTaskListSelection(ids: readonly string[]): Promise<GoogleConnectionSnapshot> {
    const previous = new Set(this.taskListSelection.snapshot());
    await this.taskListSelection.setTaskListSelection(ids);
    if (this.accountService.snapshot().state === "connected"
      && this.taskListSelection.snapshot().some(id => !previous.has(id))) {
      await this.coordinator.refresh("tasks");
    }
    return this.snapshot();
  }
}

function rendererHealth(status: ConnectionStatus): GoogleConnectionSnapshot[GoogleConnectionId] {
  return {
    state: status.state,
    updatedAt: status.updatedAt,
    ...(status.reason === undefined ? {} : { reason: status.reason })
  };
}

function immutableClone<T>(value: T): T {
  return deepFreeze(structuredClone(value));
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
