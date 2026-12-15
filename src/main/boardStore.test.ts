import { describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BoardStore } from "./boardStore";
import { AtomicJsonStore } from "./storage";
import { boardSceneDocumentV1Schema, createEmptyBoardSceneDocument } from "../shared/board";
import type { BoardDocumentV1, BoardSceneDocumentV1 } from "../shared/board";
import type { AtomicJsonInspection, AtomicJsonWriteOptions } from "./storage";

const timestamp = "2026-09-02T12:00:00.000Z";
const mediaId = "a".repeat(64);

function document(): BoardDocumentV1 {
  return {
    version: 1,
    pages: [{ id: "page-1", title: "Family", createdAt: timestamp, updatedAt: timestamp }],
    items: [{ id: "drawing-1", pageId: "page-1", kind: "drawing-region", rect: { x: 0, y: 0, width: 320, height: 200 }, zIndex: 0, sceneId: "scene-1", createdAt: timestamp, updatedAt: timestamp }]
  };
}

class FakeStorage<T> {
  writes: Array<{ value: T; options: AtomicJsonWriteOptions<T> }> = [];
  failWrites = false;
  beforeWrite: (() => Promise<void>) | undefined;

  constructor(public inspection: AtomicJsonInspection<T>, public value: T) {}

  async inspect(): Promise<AtomicJsonInspection<T>> { return structuredClone(this.inspection); }
  async readWithSource(): Promise<{ source: "primary" | "backup" | "default"; value: T }> {
    return { source: this.inspection.primary.status === "valid" ? "primary" : this.inspection.backup.status === "valid" ? "backup" : "default", value: structuredClone(this.value) };
  }
  async write(value: T, options: AtomicJsonWriteOptions<T> = {}): Promise<void> {
    this.writes.push({ value: structuredClone(value), options: structuredClone(options) });
    await this.beforeWrite?.();
    if (this.failWrites) throw new Error("injected write failure");
    this.value = structuredClone(value);
    this.inspection = { primary: { status: "valid", value: structuredClone(value) }, backup: { status: "missing" } };
  }
}

function primaryStorage(value = document()) {
  return new FakeStorage<BoardDocumentV1>({ primary: { status: "valid", value }, backup: { status: "missing" } }, value);
}

describe("BoardStore", () => {
  it("reloads personal drawing text unchanged from disk in a new store", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-board-text-"));
    const scenePath = join(directory, "scene-1.json");
    const content = "  Recipe: https://example.com/soup\nC:\\Pictures\\Summer\nWi-Fi password=sample-only  \n";
    const scene: BoardSceneDocumentV1 = {
      ...createEmptyBoardSceneDocument("scene-1", new Date(timestamp)),
      elements: [{
        id: "text-one", type: "text", x: 0, y: 0, width: 400, height: 150,
        angle: 0, strokeColor: "#000000", backgroundColor: "transparent", fillStyle: "solid",
        strokeWidth: 1, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [],
        frameId: null, seed: 1, version: 1, versionNonce: 2, isDeleted: false,
        boundElements: null, updated: 1, locked: false, text: content, originalText: content,
        fontSize: 24, fontFamily: 1, textAlign: "left", verticalAlign: "top", lineHeight: 1.25
      }]
    };
    const newStore = () => new BoardStore({
      storage: primaryStorage(),
      sceneStorage: () => new AtomicJsonStore(scenePath, boardSceneDocumentV1Schema, createEmptyBoardSceneDocument("scene-1")),
      now: () => new Date(timestamp)
    });
    try {
      const store = newStore();
      await store.initialize();
      await expect(store.saveScene({ scene })).resolves.toMatchObject({ status: "saved" });
      expect(JSON.parse(await readFile(scenePath, "utf8")).elements[0].text).toBe(content);
      await expect(newStore().loadScene({ sceneId: "scene-1" })).resolves.toMatchObject({
        status: "loaded", scene: { elements: [{ text: content, originalText: content }] }
      });
    } finally {
      await unlink(scenePath).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
      await rmdir(directory);
    }
  });

  it("creates and persists a default page when the manifest has no recoverable document", async () => {
    const storage = new FakeStorage<BoardDocumentV1>({ primary: { status: "missing" }, backup: { status: "missing" } }, document());
    const store = new BoardStore({ storage, sceneStorage: () => primaryStorage() as never, now: () => new Date(timestamp) });

    await expect(store.initialize()).resolves.toMatchObject({ document: { version: 1, pages: [{ title: "Board" }], items: [] }, dirty: false, recovery: "none" });
    expect(storage.writes).toHaveLength(1);
  });

  it("restores a valid manifest backup and refuses mutation when the manifest is unsafe", async () => {
    const backup = document();
    const recovered = new FakeStorage<BoardDocumentV1>({ primary: { status: "json-invalid" }, backup: { status: "valid", value: backup } }, backup);
    const restored = new BoardStore({ storage: recovered, sceneStorage: () => primaryStorage() as never, now: () => new Date(timestamp) });
    await expect(restored.initialize()).resolves.toMatchObject({ document: backup, recovery: "backup", dirty: false });

    const unsafe = new FakeStorage<BoardDocumentV1>({ primary: { status: "io-error" }, backup: { status: "missing" } }, document());
    const readOnly = new BoardStore({ storage: unsafe, sceneStorage: () => primaryStorage() as never, now: () => new Date(timestamp) });
    await expect(readOnly.initialize()).resolves.toMatchObject({ recovery: "read-only" });
    await expect(readOnly.mutate({ kind: "page.rename", pageId: "page-1", title: "Kitchen", updatedAt: timestamp })).resolves.toMatchObject({ status: "rejected", reason: "read-only" });

    const corrupt = new FakeStorage<BoardDocumentV1>({ primary: { status: "json-invalid" }, backup: { status: "missing" } }, document());
    const corruptManifest = new BoardStore({ storage: corrupt, sceneStorage: () => primaryStorage() as never, now: () => new Date(timestamp) });
    await expect(corruptManifest.initialize()).resolves.toMatchObject({ recovery: "read-only" });
  });

  it("serializes mutations, keeps a failed edit dirty, and retries it without discarding the in-memory document", async () => {
    const storage = primaryStorage();
    storage.failWrites = true;
    const store = new BoardStore({ storage, sceneStorage: () => primaryStorage() as never, now: () => new Date(timestamp) });
    await store.initialize();

    await expect(store.mutate({ kind: "page.rename", pageId: "page-1", title: "Kitchen", updatedAt: timestamp })).resolves.toMatchObject({ status: "rejected", reason: "write-failed", snapshot: { dirty: true, document: { pages: [{ title: "Kitchen" }] } } });
    expect(store.snapshot()).toMatchObject({ dirty: true, recovery: "error", document: { pages: [{ title: "Kitchen" }] } });
    storage.failWrites = false;
    await expect(store.retry()).resolves.toMatchObject({ status: "flushed", snapshot: { dirty: false, recovery: "none" } });
  });

  it("returns a scene-local corruption result without making the manifest unavailable", async () => {
    const storage = primaryStorage();
    const corruptScene = new FakeStorage<BoardSceneDocumentV1>({ primary: { status: "json-invalid" }, backup: { status: "missing" } }, { version: 1, sceneId: "scene-1", elements: [], appState: {}, imageFileIds: [mediaId], updatedAt: timestamp });
    const store = new BoardStore({ storage, sceneStorage: () => corruptScene, now: () => new Date(timestamp) });
    await store.initialize();

    await expect(store.loadScene({ sceneId: "scene-1" })).resolves.toEqual({ status: "rejected", reason: "corrupt", sceneId: "scene-1" });
    expect(store.snapshot()).toMatchObject({ recovery: "none", document: document() });
  });

  it("retains a failed scene save for retry without treating the manifest as corrupt", async () => {
    const storage = primaryStorage();
    const sceneStorage = new FakeStorage<BoardSceneDocumentV1>({ primary: { status: "missing" }, backup: { status: "missing" } }, { version: 1, sceneId: "scene-1", elements: [], appState: {}, imageFileIds: [mediaId], updatedAt: timestamp });
    sceneStorage.failWrites = true;
    const store = new BoardStore({ storage, sceneStorage: () => sceneStorage, now: () => new Date(timestamp) });
    await store.initialize();

    await expect(store.saveScene({ scene: { version: 1, sceneId: "scene-1", elements: [], appState: {}, imageFileIds: [mediaId], updatedAt: timestamp } })).resolves.toMatchObject({ status: "rejected", reason: "write-failed", snapshot: { dirty: true, recovery: "error" } });
    await expect(store.loadScene({ sceneId: "scene-1" })).resolves.toMatchObject({ status: "loaded", scene: { sceneId: "scene-1", imageFileIds: [mediaId] } });
    sceneStorage.failWrites = false;
    await expect(store.retry()).resolves.toMatchObject({ status: "flushed", snapshot: { dirty: false, recovery: "none" } });
    expect(sceneStorage.writes).toHaveLength(2);
  });

  it("rejects unsafe scene data before it reaches the per-scene store", async () => {
    const storage = primaryStorage();
    const sceneStorage = new FakeStorage<BoardSceneDocumentV1>({ primary: { status: "missing" }, backup: { status: "missing" } }, { version: 1, sceneId: "scene-1", elements: [], appState: {}, imageFileIds: [], updatedAt: timestamp });
    const store = new BoardStore({ storage, sceneStorage: () => sceneStorage, now: () => new Date(timestamp) });
    await store.initialize();

    await expect(store.saveScene({ scene: { version: 1, sceneId: "scene-1", elements: [], appState: { providerPayload: { token: "secret" } }, imageFileIds: [], updatedAt: timestamp } })).resolves.toMatchObject({ status: "rejected", reason: "invalid-request" });
    expect(sceneStorage.writes).toEqual([]);
  });

  it("returns typed invalid-request rejections for semantic conflicts and continues processing the queue", async () => {
    const storage = primaryStorage();
    const store = new BoardStore({ storage, sceneStorage: () => primaryStorage() as never, now: () => new Date(timestamp) });
    await store.initialize();

    await expect(store.mutate({ kind: "page.create", page: document().pages[0] })).resolves.toMatchObject({ status: "rejected", reason: "invalid-request" });
    await expect(store.mutate({ kind: "item.create", item: { id: "note-2", pageId: "missing-page", kind: "note", title: "Weekend", body: "Pack rain jackets.", rect: { x: 0, y: 0, width: 320, height: 200 }, zIndex: 1, createdAt: timestamp, updatedAt: timestamp } })).resolves.toMatchObject({ status: "rejected", reason: "invalid-request" });
    await expect(store.mutate({ kind: "item.update", item: { ...document().items[0], pageId: "missing-page" } })).resolves.toMatchObject({ status: "rejected", reason: "invalid-request" });
    await expect(store.mutate({ kind: "page.rename", pageId: "page-1", title: "Kitchen", updatedAt: timestamp })).resolves.toMatchObject({ status: "committed", snapshot: { document: { pages: [{ title: "Kitchen" }] } } });
  });

  it("serializes concurrent mutations into ordered durable writes", async () => {
    const storage = primaryStorage();
    let releaseWrite!: () => void;
    const writeGate = new Promise<void>((resolve) => { releaseWrite = resolve; });
    storage.beforeWrite = () => writeGate;
    const store = new BoardStore({ storage, sceneStorage: () => primaryStorage() as never, now: () => new Date(timestamp) });
    await store.initialize();
    storage.beforeWrite = () => writeGate;

    const first = store.mutate({ kind: "page.rename", pageId: "page-1", title: "Kitchen", updatedAt: timestamp });
    const second = store.mutate({ kind: "page.rename", pageId: "page-1", title: "Bedroom", updatedAt: "2026-09-02T12:01:00.000Z" });
    await vi.waitFor(() => expect(storage.writes).toHaveLength(1));
    releaseWrite();

    await expect(first).resolves.toMatchObject({ status: "committed", snapshot: { document: { pages: [{ title: "Kitchen" }] } } });
    await expect(second).resolves.toMatchObject({ status: "committed", snapshot: { document: { pages: [{ title: "Bedroom" }] } } });
    expect(storage.writes.map(({ value }) => value.pages[0].title)).toEqual(["Kitchen", "Bedroom"]);
    expect(storage.writes[1].options.backup).toMatchObject({ pages: [{ title: "Kitchen" }] });
  });
});
