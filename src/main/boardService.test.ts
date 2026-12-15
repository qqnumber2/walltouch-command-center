import { describe, expect, it, vi } from "vitest";
import type {
  BoardFlushResult,
  BoardItem,
  BoardMutationResult,
  BoardSceneLoadResult,
  BoardSceneSaveResult,
  BoardSnapshot
} from "../shared/board";
import { BoardService } from "./boardService";

const timestamp = "2026-09-02T12:00:00.000Z";

function storedSnapshot(): BoardSnapshot {
  const base = { pageId: "page-1", rect: { x: 0, y: 0, width: 320, height: 180 }, zIndex: 0, createdAt: timestamp, updatedAt: timestamp };
  return {
    document: {
      version: 1,
      pages: [{ id: "page-1", title: "Family", createdAt: timestamp, updatedAt: timestamp }],
      items: [
        { ...base, id: "task-card", kind: "task", reference: { kind: "task", id: "task-1" } },
        { ...base, id: "reminder-card", kind: "reminder", reference: { kind: "reminder", id: "missing-reminder" } },
        { ...base, id: "recipe-card", kind: "recipe", reference: { kind: "recipe", id: "recipe-1" } },
        { ...base, id: "hue-card", kind: "hue-scene", reference: { kind: "hue-scene", id: "scene-1" } },
        { ...base, id: "spotify-card", kind: "spotify-shortcut", reference: { kind: "spotify-shortcut", id: "playlist-1" } }
      ]
    },
    dirty: false,
    recovery: "none"
  };
}

function fakeStore(snapshot = storedSnapshot()) {
  return {
    initialize: vi.fn(async () => snapshot),
    snapshot: vi.fn(() => snapshot),
    mutate: vi.fn(async (request: unknown): Promise<BoardMutationResult> => {
      void request;
      return { status: "committed", snapshot };
    }),
    loadScene: vi.fn(async (): Promise<BoardSceneLoadResult> => ({ status: "rejected", reason: "not-found", sceneId: "scene-1" })),
    saveScene: vi.fn(async (): Promise<BoardSceneSaveResult> => ({ status: "saved", snapshot })),
    flush: vi.fn(async (): Promise<BoardFlushResult> => ({ status: "flushed", snapshot })),
    retry: vi.fn(async (): Promise<BoardFlushResult> => ({ status: "flushed", snapshot }))
  };
}

describe("BoardService", () => {
  it("loads a valid empty scene when a registered drawing region has no scene file yet", async () => {
    const drawingSnapshot: BoardSnapshot = {
      ...storedSnapshot(),
      document: {
        ...storedSnapshot().document,
        items: [{
          id: "drawing-card",
          pageId: "page-1",
          kind: "drawing-region",
          sceneId: "scene-new",
          rect: { x: 0, y: 0, width: 760, height: 520 },
          zIndex: 1,
          createdAt: timestamp,
          updatedAt: timestamp
        }]
      }
    };
    const store = fakeStore(drawingSnapshot);
    store.loadScene.mockResolvedValueOnce({ status: "rejected", reason: "not-found", sceneId: "scene-new" });
    const service = new BoardService({ store, references: emptyReferences() });

    const result = await service.loadScene({ sceneId: "scene-new" });

    expect(result).toEqual({
      status: "loaded",
      scene: { version: 1, sceneId: "scene-new", elements: [], appState: {}, imageFileIds: [], updatedAt: expect.any(String) }
    });
  });

  it("resolves stored references from live injected sources and bounds missing targets", async () => {
    const store = fakeStore();
    const service = new BoardService({
      store,
      references: {
        task: async (id) => id === "task-1" ? { title: "Pay power bill", detail: "Due 2026-09-04", completed: false, source: "local" } : null,
        reminder: async () => null,
        recipe: async (id) => id === "recipe-1" ? { title: "Tomato soup", detail: "35 min · Serves 4" } : null,
        hueScene: async (id) => id === "scene-1" ? { title: "Dinner", detail: "Kitchen scene" } : null,
        spotifyShortcut: async (id) => id === "playlist-1" ? { title: "Evening jazz", detail: "Playlist" } : null,
        completeTask: vi.fn()
      }
    });

    const snapshot = await service.initialize();

    expect(snapshot.resolvedItems).toEqual([
      { itemId: "task-card", kind: "task", status: "available", title: "Pay power bill", detail: "Due 2026-09-04", completed: false },
      { itemId: "reminder-card", kind: "reminder", status: "unavailable", title: "Unavailable", detail: "This pinned item is no longer available." },
      { itemId: "recipe-card", kind: "recipe", status: "available", title: "Tomato soup", detail: "35 min · Serves 4" },
      { itemId: "hue-card", kind: "hue-scene", status: "available", title: "Dinner", detail: "Kitchen scene" },
      { itemId: "spotify-card", kind: "spotify-shortcut", status: "available", title: "Evening jazz", detail: "Playlist" }
    ]);
  });

  it("delegates linked task completion to the information mutation and publishes the live result", async () => {
    const store = fakeStore();
    const completeTask = vi.fn(async () => ({ status: "committed" as const }));
    const service = new BoardService({
      store,
      references: {
        task: async () => ({ title: "Pay power bill", detail: "Due 2026-09-04", completed: false, source: "google" }),
        reminder: async () => null,
        recipe: async () => null,
        hueScene: async () => null,
        spotifyShortcut: async () => null,
        completeTask
      }
    });
    await service.initialize();

    const result = await service.mutate({ kind: "item.complete", itemId: "task-card", completed: true });

    expect(completeTask).toHaveBeenCalledExactlyOnceWith({ kind: "task.complete", source: "google", taskId: "task-1", completed: true });
    expect(store.mutate).toHaveBeenCalledWith({ kind: "item.complete", itemId: "task-card", completed: true });
    expect(result.status).toBe("committed");
    expect(result.snapshot.resolvedItems).toContainEqual(expect.objectContaining({ itemId: "task-card", kind: "task" }));
  });

  it("delegates linked local reminder completion to its semantic information mutation", async () => {
    const store = fakeStore();
    const completeReminder = vi.fn(async () => ({ status: "committed" as const }));
    const service = new BoardService({
      store,
      references: {
        task: async () => null,
        reminder: async () => ({ title: "Water herbs", detail: "Tonight", completed: false, source: "local" }),
        recipe: async () => null,
        hueScene: async () => null,
        spotifyShortcut: async () => null,
        completeTask: vi.fn(),
        completeReminder
      }
    });
    await service.initialize();

    const result = await service.mutate({ kind: "item.complete", itemId: "reminder-card", completed: true });

    expect(completeReminder).toHaveBeenCalledExactlyOnceWith({ kind: "reminder.complete", source: "local", reminderId: "missing-reminder" });
    expect(store.mutate).toHaveBeenCalledWith({ kind: "item.complete", itemId: "reminder-card", completed: true });
    expect(result.status).toBe("committed");
    expect(result.snapshot.resolvedItems).toContainEqual(expect.objectContaining({ itemId: "reminder-card", kind: "reminder", completed: false }));
  });

  it("serializes mutation projection so an older slow resolver cannot publish after a newer result", async () => {
    let resolveSlow!: (value: { title: string; detail: string }) => void;
    const slowSummary = new Promise<{ title: string; detail: string }>((resolve) => { resolveSlow = resolve; });
    const firstItem: BoardItem = { ...storedSnapshot().document.items[0]!, kind: "task", reference: { kind: "task", id: "task-slow" } };
    const secondItem: BoardItem = { ...firstItem, reference: { kind: "task", id: "task-fast" }, updatedAt: "2026-09-02T12:01:00.000Z" };
    const firstSnapshot: BoardSnapshot = { ...storedSnapshot(), document: { ...storedSnapshot().document, items: [firstItem] } };
    const secondSnapshot: BoardSnapshot = { ...storedSnapshot(), document: { ...storedSnapshot().document, items: [secondItem] } };
    const store = fakeStore();
    store.mutate
      .mockResolvedValueOnce({ status: "committed", snapshot: firstSnapshot })
      .mockResolvedValueOnce({ status: "committed", snapshot: secondSnapshot });
    const service = new BoardService({
      store,
      references: {
        ...emptyReferences(),
        task: async (id) => id === "task-slow" ? slowSummary : { title: "Fast", detail: "Latest" }
      }
    });
    const published: BoardSnapshot[] = [];
    service.subscribe((next) => published.push(next));

    const first = service.mutate({ kind: "item.update", item: firstItem });
    await vi.waitFor(() => expect(store.mutate).toHaveBeenCalledTimes(1));
    const second = service.mutate({ kind: "item.update", item: secondItem });
    await Promise.resolve();

    expect(store.mutate).toHaveBeenCalledTimes(1);
    resolveSlow({ title: "Slow", detail: "Older" });
    await Promise.all([first, second]);
    expect(published.map((next) => next.resolvedItems?.[0]?.title)).toEqual(["Slow", "Fast"]);
    expect(service.snapshot().resolvedItems?.[0]?.title).toBe("Fast");
  });

  it("serializes a source-triggered refresh projection before a newer mutation projection", async () => {
    let resolveRefresh!: (value: { title: string; detail: string }) => void;
    const refreshSummary = new Promise<{ title: string; detail: string }>((resolve) => { resolveRefresh = resolve; });
    const refreshedItem: BoardItem = { ...storedSnapshot().document.items[0]!, kind: "task", reference: { kind: "task", id: "task-refresh" } };
    const mutatedItem: BoardItem = { ...refreshedItem, reference: { kind: "task", id: "task-new" }, updatedAt: "2026-09-02T12:02:00.000Z" };
    const refreshSnapshot: BoardSnapshot = { ...storedSnapshot(), document: { ...storedSnapshot().document, items: [refreshedItem] } };
    const mutateSnapshot: BoardSnapshot = { ...storedSnapshot(), document: { ...storedSnapshot().document, items: [mutatedItem] } };
    const store = fakeStore(refreshSnapshot);
    store.mutate.mockResolvedValueOnce({ status: "committed", snapshot: mutateSnapshot });
    const resolveTask = vi.fn(async (id: string) => id === "task-refresh" ? refreshSummary : { title: "Newest", detail: "Mutation" });
    const service = new BoardService({
      store,
      references: {
        ...emptyReferences(),
        task: resolveTask
      }
    });
    const published: BoardSnapshot[] = [];
    service.subscribe((next) => published.push(next));

    const refresh = service.refresh();
    await vi.waitFor(() => expect(resolveTask).toHaveBeenCalledWith("task-refresh"));
    const mutation = service.mutate({ kind: "item.update", item: mutatedItem });
    await Promise.resolve();

    expect(store.mutate).not.toHaveBeenCalled();
    resolveRefresh({ title: "Refreshed", detail: "Source" });
    await Promise.all([refresh, mutation]);
    expect(published.map((next) => next.resolvedItems?.[0]?.title)).toEqual(["Refreshed", "Newest"]);
    expect(service.snapshot().resolvedItems?.[0]?.title).toBe("Newest");
  });

  it("does not complete a linked task when the Board store rejects the request", async () => {
    const store = fakeStore();
    store.mutate.mockResolvedValueOnce({ status: "rejected", reason: "read-only", snapshot: storedSnapshot() });
    const completeTask = vi.fn(async () => ({ status: "committed" as const }));
    const service = new BoardService({
      store,
      references: {
        task: async () => ({ title: "Pay power bill", detail: "Due 2026-09-04", completed: false, source: "local" }),
        reminder: async () => null,
        recipe: async () => null,
        hueScene: async () => null,
        spotifyShortcut: async () => null,
        completeTask
      }
    });
    await service.initialize();

    await expect(service.mutate({ kind: "item.complete", itemId: "task-card", completed: true })).resolves.toMatchObject({ status: "rejected", reason: "read-only" });
    expect(completeTask).not.toHaveBeenCalled();
  });

  it("never writes a mutable resolver payload into the Board document", async () => {
    const store = fakeStore();
    const service = new BoardService({
      store,
      references: {
        task: async () => ({ title: "Provider title", detail: "Provider notes", completed: false, source: "local", providerPayload: { accessToken: "secret" } }),
        reminder: async () => null,
        recipe: async () => null,
        hueScene: async () => null,
        spotifyShortcut: async () => null,
        completeTask: vi.fn()
      }
    });
    await service.initialize();
    const item = storedSnapshot().document.items[0]!;

    await service.mutate({ kind: "item.update", item });

    expect(store.mutate).toHaveBeenCalledExactlyOnceWith({ kind: "item.update", item });
    expect(JSON.stringify(store.mutate.mock.calls[0]?.[0])).not.toContain("Provider title");
    expect(JSON.stringify(store.mutate.mock.calls[0]?.[0])).not.toContain("accessToken");
  });

  it("exports a validated visible recovery document instead of the unchanged store snapshot", async () => {
    const store = fakeStore();
    const service = new BoardService({ store, references: emptyReferences() });
    const visible = structuredClone(storedSnapshot().document);
    visible.items = [{
      id: "visible-note", pageId: "page-1", kind: "note", title: "Recovery", body: "Unsaved visible work",
      rect: { x: 0, y: 0, width: 320, height: 180 }, zIndex: 0, createdAt: timestamp, updatedAt: timestamp
    }];

    const bundle = await service.exportBundle(new Date(timestamp), visible);

    expect(bundle.document).toEqual(visible);
    expect(bundle.document).not.toEqual(store.snapshot().document);
    await expect(service.exportBundle(new Date(timestamp), { ...visible, path: "C:/private.json" })).rejects.toThrow();
  });

  it("does not export a drawing region while silently omitting its corrupt scene", async () => {
    const snapshot = storedSnapshot();
    snapshot.document.items = [{ id: "drawing", pageId: "page-1", kind: "drawing-region", sceneId: "scene-1", rect: { x: 0, y: 0, width: 320, height: 180 }, zIndex: 0, createdAt: timestamp, updatedAt: timestamp }];
    const store = fakeStore(snapshot);
    store.loadScene.mockResolvedValue({ status: "rejected", reason: "corrupt", sceneId: "scene-1" });
    const service = new BoardService({ store, references: emptyReferences() });
    await expect(service.exportBundle(new Date(timestamp))).rejects.toMatchObject({ name: "BoardBackupContentError" });
    expect(store.mutate).not.toHaveBeenCalled();
  });

  it.each(["absent", "unreadable"])("does not export a photo without its %s media bytes", async kind => {
    const snapshot = storedSnapshot();
    snapshot.document.items = [{ id: "photo", pageId: "page-1", kind: "photo", mediaId: "a".repeat(64), rect: { x: 0, y: 0, width: 320, height: 180 }, zIndex: 0, createdAt: timestamp, updatedAt: timestamp }];
    const media = kind === "absent" ? undefined : { store: vi.fn(), read: vi.fn(async () => { throw new Error("Media file missing"); }) };
    const service = new BoardService({ store: fakeStore(snapshot), references: emptyReferences(), media });
    await expect(service.exportBundle(new Date(timestamp))).rejects.toMatchObject({ name: "BoardBackupContentError" });
  });

  it("copies a selected session photo into Board-owned media and persists only its content hash", async () => {
    const store = fakeStore();
    const mediaId = "b".repeat(64);
    const media = {
      store: vi.fn(async () => mediaId),
      read: vi.fn()
    };
    const service = new BoardService({
      store,
      media,
      references: {
        task: async () => null,
        reminder: async () => null,
        recipe: async () => null,
        hueScene: async () => null,
        spotifyShortcut: async () => null,
        photo: async () => ({ title: "private-filename.jpg", bytes: Uint8Array.from([0xff, 0xd8, 0xff]), contentType: "image/jpeg" }),
        completeTask: vi.fn()
      }
    });
    await service.initialize();

    await service.mutate({
      kind: "photo.pin",
      photoId: "session-photo-1",
      item: { id: "photo-card", pageId: "page-1", kind: "photo", rect: { x: 0, y: 0, width: 320, height: 180 }, zIndex: 1, createdAt: timestamp, updatedAt: timestamp }
    });

    expect(media.store).toHaveBeenCalledWith(Uint8Array.from([0xff, 0xd8, 0xff]), "image/jpeg");
    expect(store.mutate).toHaveBeenCalledWith({
      kind: "item.create",
      item: expect.objectContaining({ id: "photo-card", kind: "photo", mediaId })
    });
    const persisted = JSON.stringify(store.mutate.mock.calls[0]?.[0]);
    expect(persisted).not.toContain("session-photo-1");
    expect(persisted).not.toContain("private-filename.jpg");
  });
});

function emptyReferences() {
  return {
    task: async () => null,
    reminder: async () => null,
    recipe: async () => null,
    hueScene: async () => null,
    spotifyShortcut: async () => null,
    completeTask: vi.fn()
  };
}
