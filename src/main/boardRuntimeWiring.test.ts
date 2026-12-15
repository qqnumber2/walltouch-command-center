import { describe, expect, it, vi } from "vitest";
import {
  BoardRuntimeWiring,
  findBoardReminderById,
  findBoardTaskById,
  handleBoardMediaProtocolRequest
} from "./boardRuntimeWiring";

const timestamp = "2026-09-02T12:00:00.000Z";

function task(id: string) {
  return {
    id,
    source: "local" as const,
    taskListId: "local-inbox",
    taskListLabel: "Inbox",
    title: `Task ${id}`,
    notes: "",
    dueDate: null,
    completed: false,
    important: false,
    canEdit: true,
    canDelete: true,
    canReorder: true,
    syncState: "local" as const
  };
}

function reminder(id: string) {
  return {
    id,
    source: "local" as const,
    title: `Reminder ${id}`,
    notes: "",
    dueAt: timestamp,
    completed: false,
    checklistId: null,
    canEdit: true,
    canDelete: true,
    syncState: "local" as const
  };
}

describe("Board information reference pagination", () => {
  it("continues through bounded task pages until a stable id is found", () => {
    const requests: Array<{ mode: string; offset: number; limit: number }> = [];
    const information = {
      tasksSnapshot: vi.fn((request: { mode: "tasks" | "reminders" | "lists"; offset: number; limit: number }) => {
        requests.push(request);
        return {
          generatedAt: timestamp,
          tasks: request.offset === 100 ? [task("task-150")] : Array.from({ length: 100 }, (_, index) => task(`task-${index}`)),
          reminders: [],
          taskLists: [],
          checklists: [],
          checklistItems: [],
          total: 151
        };
      })
    };

    expect(findBoardTaskById(information, "task-150")).toMatchObject({ id: "task-150" });
    expect(requests).toEqual([
      { mode: "tasks", offset: 0, limit: 100 },
      { mode: "tasks", offset: 100, limit: 100 }
    ]);
  });

  it("continues through reminder pages and stops when the declared total is exhausted", () => {
    const requests: Array<{ mode: string; offset: number; limit: number }> = [];
    const information = {
      tasksSnapshot: vi.fn((request: { mode: "tasks" | "reminders" | "lists"; offset: number; limit: number }) => {
        requests.push(request);
        return {
          generatedAt: timestamp,
          tasks: [],
          reminders: request.offset === 100 ? [reminder("reminder-101")] : Array.from({ length: 100 }, (_, index) => reminder(`reminder-${index}`)),
          taskLists: [],
          checklists: [],
          checklistItems: [],
          total: 101
        };
      })
    };

    expect(findBoardReminderById(information, "reminder-101")).toMatchObject({ id: "reminder-101" });
    expect(findBoardReminderById({ tasksSnapshot: () => ({ ...information.tasksSnapshot({ mode: "reminders", offset: 0, limit: 100 }), reminders: [], total: 100 }) }, "missing")).toBeNull();
    expect(requests.slice(0, 2)).toEqual([
      { mode: "reminders", offset: 0, limit: 100 },
      { mode: "reminders", offset: 100, limit: 100 }
    ]);
  });
});

describe("Board media protocol", () => {
  const registeredId = "a".repeat(64);
  const unknownId = "b".repeat(64);

  it("serves only an exact registered Board capability", async () => {
    const readMedia = vi.fn(async (id: string) => id === registeredId
      ? { bytes: Uint8Array.from([1, 2, 3]), contentType: "image/png" }
      : null);

    const served = await handleBoardMediaProtocolRequest(`walltouch-media://board/${registeredId}`, readMedia);
    const missing = await handleBoardMediaProtocolRequest(`walltouch-media://board/${unknownId}`, readMedia);

    expect(served?.status).toBe(200);
    expect(new Uint8Array(await served!.arrayBuffer())).toEqual(Uint8Array.from([1, 2, 3]));
    expect(served?.headers.get("Content-Type")).toBe("image/png");
    expect(missing?.status).toBe(404);
    expect(readMedia.mock.calls.map(([id]) => id)).toEqual([registeredId, unknownId]);
  });

  it.each([
    `walltouch-media://user:password@board/${registeredId}`,
    `walltouch-media://board:123/${registeredId}`,
    `walltouch-media://board/${registeredId}?download=1`,
    `walltouch-media://board/${registeredId}#fragment`,
    `walltouch-media://board/${registeredId}/extra`,
    `walltouch-media://board/${registeredId.toUpperCase()}`,
    "walltouch-media://board/../private",
    "https://board/" + registeredId
  ])("rejects malformed capability URL %s before reading media", async (url) => {
    const readMedia = vi.fn();

    const response = await handleBoardMediaProtocolRequest(url, readMedia);

    expect(response?.status).toBe(404);
    expect(readMedia).not.toHaveBeenCalled();
  });

  it("returns null for non-Board media hosts so existing protocol routes can continue", async () => {
    await expect(handleBoardMediaProtocolRequest(`walltouch-media://photo/${registeredId}`, vi.fn())).resolves.toBeNull();
  });
});

describe("BoardRuntimeWiring", () => {
  function runtimeHarness() {
    const events: string[] = [];
    const board = {
      initialize: vi.fn(async () => { events.push("board-initialized"); }),
      flush: vi.fn(async () => { events.push("board-flushed"); }),
      refresh: vi.fn(async () => { events.push("board-refreshed"); })
    };
    const diagnostic = vi.fn((code: string) => { events.push(code); });
    return { events, board, diagnostic, runtime: new BoardRuntimeWiring({ board, diagnostic, flushTimeoutMs: 100 }) };
  }

  it("initializes Board before registering runtime listeners", async () => {
    const setup = runtimeHarness();

    await setup.runtime.initialize(() => {
      setup.events.push("listeners-registered");
      return [() => setup.events.push("listeners-disposed")];
    });

    expect(setup.events).toEqual(["board-initialized", "listeners-registered"]);
  });

  it("flushes on route departure from Board but not on entry or same-route navigation", async () => {
    const setup = runtimeHarness();
    await setup.runtime.initialize(() => []);

    await setup.runtime.routeChanged("today", "board");
    await setup.runtime.routeChanged("board", "board");
    await setup.runtime.routeChanged("board", "today");

    expect(setup.board.flush).toHaveBeenCalledTimes(1);
  });

  it("flushes on suspend and once on reentrant shutdown while disposing listeners once", async () => {
    const setup = runtimeHarness();
    const dispose = vi.fn();
    await setup.runtime.initialize(() => [dispose]);

    await setup.runtime.suspend();
    await Promise.all([setup.runtime.shutdown(), setup.runtime.shutdown()]);

    expect(setup.board.flush).toHaveBeenCalledTimes(2);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("contains source refresh failures behind a bounded diagnostic code", async () => {
    const setup = runtimeHarness();
    setup.board.refresh.mockRejectedValueOnce(new Error("provider secret: token-123"));

    await expect(setup.runtime.refreshFromSource()).resolves.toBeUndefined();

    expect(setup.diagnostic).toHaveBeenCalledExactlyOnceWith("BOARD_REFERENCE_REFRESH_FAILED");
    expect(JSON.stringify(setup.diagnostic.mock.calls)).not.toContain("token-123");
  });
});
