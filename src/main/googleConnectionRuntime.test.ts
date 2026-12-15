import type { GoogleAccountSnapshot } from "../shared/information";
import type { GoogleAccountConnectionPort } from "./googleConnectionFacade";
import { createGoogleConnectionIpcOperations } from "./googleConnectionRuntime";
import { ProviderCoordinator, type ProviderAdapter } from "./providerCoordinator";

describe("Google connection runtime composition", () => {
  it("persists Calendar and Task-list selection through the information repository", async () => {
    let account: GoogleAccountSnapshot = {
      state: "disconnected",
      accountLabel: null,
      updatedAt: null
    };
    const accountService: GoogleAccountConnectionPort = {
      snapshot: () => account,
      configureClientId: vi.fn(async () => account),
      connect: vi.fn(async () => {
        account = {
          state: "connected",
          accountLabel: "owner@example.com",
          updatedAt: "2026-09-02T22:00:00.000Z"
        };
        return account;
      }),
      cancel: vi.fn(async () => account),
      disconnect: vi.fn(async () => {
        account = { state: "disconnected", accountLabel: null, updatedAt: null };
        return account;
      })
    };
    const coordinator = new ProviderCoordinator();
    const calendarAdapter: ProviderAdapter = {
      id: "calendar",
      refresh: vi.fn(async () => ({ state: "live" as const, updatedAt: "2026-09-02T22:00:01.000Z" }))
    };
    coordinator.register(calendarAdapter);
    let selectedCalendarIds: readonly string[] = [];
    let selectedTaskListIds: readonly string[] = [];
    const informationService = {
      clearGoogleState: vi.fn(async () => { selectedCalendarIds = []; selectedTaskListIds = []; }),
      snapshot: () => ({
        calendars: selectedCalendarIds.map((id) => ({ id, selected: true })),
        taskLists: selectedTaskListIds.map((id) => ({ id, selected: true }))
      }),
      setCalendarSelection: vi.fn(async (ids: readonly string[]) => { selectedCalendarIds = [...ids]; }),
      setTaskListSelection: vi.fn(async (ids: readonly string[]) => { selectedTaskListIds = [...ids]; })
    };
    const operations = createGoogleConnectionIpcOperations({
      accountService,
      coordinator,
      informationService
    });

    expect(await operations.getGoogleConnection()).toEqual({
      account: {
        state: "disconnected",
        accountLabel: null,
        updatedAt: null
      },
      calendar: { state: "disconnected", updatedAt: null },
      tasks: { state: "disconnected", updatedAt: null },
      selectedCalendarIds: [],
      selectedTaskListIds: []
    });

    const connected = await operations.connectGoogle();
    expect(connected.account).toEqual({
      state: "connected",
      accountLabel: "owner@example.com",
      updatedAt: "2026-09-02T22:00:00.000Z"
    });
    expect(connected.calendar).toEqual({ state: "live", updatedAt: "2026-09-02T22:00:01.000Z" });
    expect(connected.tasks.state).toBe("disconnected");

    const selected = await operations.setGoogleCalendarSelection(["calendar-family"]);
    expect(selected.selectedCalendarIds).toEqual(["calendar-family"]);
    expect(informationService.setCalendarSelection).toHaveBeenCalledWith(["calendar-family"]);
    await expect(operations.setGoogleTaskListSelection(["tasks-inbox"])).resolves.toEqual(
      expect.objectContaining({ selectedTaskListIds: ["tasks-inbox"] })
    );
    expect(informationService.setTaskListSelection).toHaveBeenCalledWith(["tasks-inbox"]);

    await expect(operations.disconnectGoogle()).resolves.toEqual(expect.objectContaining({
      account: expect.objectContaining({ state: "disconnected" }),
      selectedCalendarIds: [],
      selectedTaskListIds: []
    }));
  });
});
