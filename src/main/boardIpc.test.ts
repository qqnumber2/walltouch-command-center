import { describe, expect, it, vi } from "vitest";
import { boardChannels, registerBoardIpc } from "./boardIpc";

const timestamp = "2026-09-02T12:00:00.000Z";
const snapshot = {
  document: { version: 1 as const, pages: [{ id: "page-1", title: "Board", createdAt: timestamp, updatedAt: timestamp }], items: [] },
  dirty: false,
  recovery: "none" as const,
  resolvedItems: []
};

function harness() {
  const handlers = new Map<string, (event: { sender: { id: number } }, ...args: unknown[]) => unknown>();
  const ipcMain = {
    handle: vi.fn((channel: string, handler: (event: { sender: { id: number } }, ...args: unknown[]) => unknown) => handlers.set(channel, handler)),
    removeHandler: vi.fn((channel: string) => handlers.delete(channel))
  };
  const operations = {
    getBoard: vi.fn(async () => snapshot),
    mutateBoard: vi.fn(async () => ({ status: "committed" as const, snapshot })),
    getBoardScene: vi.fn(async () => ({ status: "rejected" as const, reason: "not-found" as const, sceneId: "scene-1" })),
    saveBoardScene: vi.fn(async () => ({ status: "saved" as const, snapshot })),
    flushBoard: vi.fn(async () => ({ status: "flushed" as const, snapshot })),
    retryBoard: vi.fn(async () => ({ status: "flushed" as const, snapshot })),
    exportBoardBundle: vi.fn(async () => ({ status: "canceled" as const })),
    exportBoardImage: vi.fn(async () => ({ status: "saved" as const, format: "png" as const, filename: "Board.png" }))
  };
  const trust = vi.fn((event: { sender: { id: number } }) => {
    if (event.sender.id !== 7) throw new Error("Untrusted IPC sender");
  });
  return { handlers, ipcMain, operations, trust };
}

describe("registerBoardIpc", () => {
  it("registers only the eight semantic channels and disposes each handler", () => {
    const setup = harness();
    const dispose = registerBoardIpc(setup);

    expect([...setup.handlers.keys()]).toEqual(boardChannels);
    dispose();
    expect(setup.ipcMain.removeHandler.mock.calls.map(([channel]) => channel)).toEqual(boardChannels);
    dispose();
    expect(setup.ipcMain.removeHandler).toHaveBeenCalledTimes(8);
  });

  it("accepts exactly one strict envelope and checks shell trust before operations", async () => {
    const setup = harness();
    registerBoardIpc(setup);
    const get = setup.handlers.get("board:get")!;
    const mutate = setup.handlers.get("board:mutate")!;
    const scene = setup.handlers.get("board:scene:get")!;
    const exportBundle = setup.handlers.get("board:export-bundle")!;

    await expect(get({ sender: { id: 7 } }, {})).resolves.toEqual(snapshot);
    await expect(mutate({ sender: { id: 7 } }, { kind: "page.rename", pageId: "page-1", title: "Kitchen", updatedAt: timestamp })).resolves.toMatchObject({ status: "committed" });
    await expect(get({ sender: { id: 7 } })).rejects.toThrow("exactly one payload envelope");
    await expect(get({ sender: { id: 7 } }, {}, {})).rejects.toThrow("exactly one payload envelope");
    await expect(get({ sender: { id: 7 } }, { path: "C:/private.json" })).rejects.toThrow();
    await expect(scene({ sender: { id: 7 } }, { sceneId: "../private" })).rejects.toThrow();
    await expect(mutate({ sender: { id: 7 } }, { kind: "item.delete", itemId: "item-1", providerPayload: {} })).rejects.toThrow();
    await expect(exportBundle({ sender: { id: 7 } }, { document: snapshot.document })).resolves.toEqual({ status: "canceled" });
    expect(setup.operations.exportBoardBundle).toHaveBeenCalledWith(snapshot.document);
    await expect(exportBundle({ sender: { id: 7 } }, { document: snapshot.document, path: "C:/private.json" })).rejects.toThrow();
    await expect(get({ sender: { id: 99 } }, {})).rejects.toThrow("Untrusted IPC sender");
    expect(setup.operations.getBoard).toHaveBeenCalledTimes(1);
    expect(setup.operations.getBoardScene).not.toHaveBeenCalled();
  });

  it("rejects malformed operation responses before they cross into the renderer", async () => {
    const setup = harness();
    setup.operations.getBoard.mockResolvedValueOnce({ ...snapshot, executable: "calc.exe" } as never);
    registerBoardIpc(setup);

    await expect(setup.handlers.get("board:get")!({ sender: { id: 7 } }, {})).rejects.toThrow();
  });
});
