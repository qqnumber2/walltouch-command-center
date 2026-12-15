import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BoardFlushResult,
  BoardSceneDocumentV1,
  BoardSceneLoadResult,
  BoardSceneSaveResult,
  BoardSnapshot
} from "../../../shared/board";
import { createBoardSceneController } from "./boardSceneController";

const timestamp = "2026-09-02T16:00:00.000Z";

const snapshot: BoardSnapshot = {
  document: {
    version: 1,
    pages: [{ id: "page-default", title: "Board", createdAt: timestamp, updatedAt: timestamp }],
    items: []
  },
  dirty: false,
  recovery: "none"
};

function scene(sceneId = "scene-one", scrollX = 0): BoardSceneDocumentV1 {
  return {
    version: 1,
    sceneId,
    elements: [],
    appState: { scrollX },
    imageFileIds: [],
    updatedAt: timestamp
  };
}

function loaded(value: BoardSceneDocumentV1): BoardSceneLoadResult {
  return { status: "loaded", scene: value };
}

function saved(): BoardSceneSaveResult {
  return { status: "saved", snapshot };
}

function flushed(): BoardFlushResult {
  return { status: "flushed", snapshot };
}

function setup(overrides: Partial<{
  loadScene: (sceneId: string) => Promise<BoardSceneLoadResult>;
  saveScene: (value: BoardSceneDocumentV1) => Promise<BoardSceneSaveResult>;
  flushBoard: () => Promise<BoardFlushResult>;
  retryBoard: () => Promise<BoardFlushResult>;
}> = {}) {
  const loadScene = vi.fn(overrides.loadScene ?? (async (sceneId: string) => loaded(scene(sceneId))));
  const saveScene = vi.fn(overrides.saveScene ?? (async () => saved()));
  const flushBoard = vi.fn(overrides.flushBoard ?? (async () => flushed()));
  const retryBoard = vi.fn(overrides.retryBoard ?? (async () => flushed()));
  return {
    loadScene,
    saveScene,
    flushBoard,
    retryBoard,
    controller: createBoardSceneController({ loadScene, saveScene, flushBoard, retryBoard })
  };
}

describe("boardSceneController", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("loads exactly once for the current scene selection", async () => {
    const { controller, loadScene } = setup();

    await controller.select("scene-one");
    await controller.select("scene-one");
    await controller.select("scene-two");

    expect(loadScene).toHaveBeenCalledTimes(2);
    expect(loadScene).toHaveBeenNthCalledWith(1, "scene-one");
    expect(loadScene).toHaveBeenNthCalledWith(2, "scene-two");
  });

  it("uses a 650 ms trailing autosave", async () => {
    const { controller, saveScene } = setup();
    await controller.select("scene-one");

    controller.change(scene("scene-one", 1));
    await vi.advanceTimersByTimeAsync(649);
    expect(saveScene).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(saveScene).toHaveBeenCalledTimes(1);
    expect(saveScene).toHaveBeenCalledWith(scene("scene-one", 1));
  });

  it("coalesces rapid changes to the newest scene", async () => {
    const { controller, saveScene } = setup();
    await controller.select("scene-one");

    controller.change(scene("scene-one", 1));
    await vi.advanceTimersByTimeAsync(400);
    controller.change(scene("scene-one", 2));
    await vi.advanceTimersByTimeAsync(649);
    expect(saveScene).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(saveScene).toHaveBeenCalledTimes(1);
    expect(saveScene).toHaveBeenCalledWith(scene("scene-one", 2));
  });

  it.each(["done", "routeChange"] as const)("flushes pending edits immediately for %s", async (action) => {
    const { controller, saveScene, flushBoard } = setup();
    await controller.select("scene-one");
    controller.change(scene("scene-one", 3));

    const result = await controller[action]();

    expect(result).toBe(true);
    expect(saveScene).toHaveBeenCalledWith(scene("scene-one", 3));
    expect(flushBoard).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(650);
    expect(saveScene).toHaveBeenCalledTimes(1);
  });

  it("retries a rejected save without discarding the newest in-memory scene", async () => {
    const saveScene = vi.fn()
      .mockResolvedValueOnce({ status: "rejected", reason: "write-failed", snapshot } satisfies BoardSceneSaveResult)
      .mockResolvedValueOnce(saved());
    const { controller, retryBoard } = setup({ saveScene });
    await controller.select("scene-one");
    const latest = scene("scene-one", 9);

    controller.change(latest);
    await vi.advanceTimersByTimeAsync(650);

    expect(controller.getState()).toMatchObject({ status: "save-failed", scene: latest, unsaved: true });
    expect(await controller.retry()).toBe(true);
    expect(retryBoard).toHaveBeenCalledTimes(1);
    expect(saveScene).toHaveBeenNthCalledWith(2, latest);
    expect(controller.getState()).toMatchObject({ status: "ready", scene: latest, unsaved: false });
  });

  it("keeps a newer edit queued when an older save is still in flight", async () => {
    let resolveFirst!: (value: BoardSceneSaveResult) => void;
    const firstSave = new Promise<BoardSceneSaveResult>((resolve) => { resolveFirst = resolve; });
    const saveScene = vi.fn().mockReturnValueOnce(firstSave).mockResolvedValueOnce(saved());
    const { controller } = setup({ saveScene });
    await controller.select("scene-one");

    controller.change(scene("scene-one", 1));
    await vi.advanceTimersByTimeAsync(650);
    controller.change(scene("scene-one", 2));
    await vi.advanceTimersByTimeAsync(650);
    expect(saveScene).toHaveBeenCalledTimes(1);

    resolveFirst(saved());
    await vi.runAllTimersAsync();

    expect(saveScene).toHaveBeenCalledTimes(2);
    expect(saveScene).toHaveBeenLastCalledWith(scene("scene-one", 2));
    expect(controller.getState()).toMatchObject({ scene: scene("scene-one", 2), unsaved: false });
  });

  it("blocks Done after an edit cannot be serialized", async () => {
    const { controller, flushBoard } = setup();
    await controller.select("scene-one");

    controller.rejectChange();

    expect(controller.getState()).toMatchObject({ status: "serialization-failed", sceneId: "scene-one", unsaved: true });
    await expect(controller.done()).resolves.toBe(false);
    expect(flushBoard).not.toHaveBeenCalled();
  });

  it("awaits the previous scene save and flush before loading a prop-selected scene", async () => {
    let resolveSave!: (value: BoardSceneSaveResult) => void;
    const saveScene = vi.fn(() => new Promise<BoardSceneSaveResult>((resolve) => { resolveSave = resolve; }));
    const { controller, loadScene, flushBoard } = setup({ saveScene });
    await controller.select("scene-one");
    controller.change(scene("scene-one", 7));

    const switching = controller.select("scene-two");
    await Promise.resolve();

    expect(saveScene).toHaveBeenCalledWith(scene("scene-one", 7));
    expect(loadScene).toHaveBeenCalledTimes(1);
    resolveSave(saved());
    await switching;

    expect(flushBoard).toHaveBeenCalledTimes(1);
    expect(loadScene).toHaveBeenLastCalledWith("scene-two");
    expect(controller.getState()).toMatchObject({ sceneId: "scene-two", unsaved: false });
  });

  it("keeps the previous selection and edit when its route flush fails", async () => {
    const saveScene = vi.fn(async () => ({ status: "rejected", reason: "write-failed", snapshot } as const));
    const { controller, loadScene } = setup({ saveScene });
    await controller.select("scene-one");
    const pending = scene("scene-one", 8);
    controller.change(pending);

    await controller.select("scene-two");

    expect(loadScene).toHaveBeenCalledTimes(1);
    expect(controller.getState()).toMatchObject({ status: "save-failed", sceneId: "scene-one", scene: pending, unsaved: true });
  });

  it("keeps the latest rapid selection when overlapping flushes settle out of order", async () => {
    let resolveSceneTwoFlush!: (value: BoardFlushResult) => void;
    let resolveSceneThreeFlush!: (value: BoardFlushResult) => void;
    const sceneTwoFlush = new Promise<BoardFlushResult>((resolve) => { resolveSceneTwoFlush = resolve; });
    const sceneThreeFlush = new Promise<BoardFlushResult>((resolve) => { resolveSceneThreeFlush = resolve; });
    const flushBoard = vi.fn()
      .mockReturnValueOnce(sceneTwoFlush)
      .mockReturnValueOnce(sceneThreeFlush);
    const { controller, loadScene } = setup({ flushBoard });
    await controller.select("scene-one");

    const selectingTwo = controller.select("scene-two");
    await Promise.resolve();
    const selectingThree = controller.select("scene-three");
    await Promise.resolve();
    expect(flushBoard).toHaveBeenCalledTimes(2);

    resolveSceneThreeFlush(flushed());
    await selectingThree;
    expect(controller.getState()).toMatchObject({ status: "ready", sceneId: "scene-three" });

    resolveSceneTwoFlush(flushed());
    await selectingTwo;
    expect(controller.getState()).toMatchObject({ status: "ready", sceneId: "scene-three" });
    expect(loadScene).toHaveBeenCalledTimes(2);
    expect(loadScene).not.toHaveBeenCalledWith("scene-two");
  });

  it("ignores a stale scene load while the latest rapid selection is still flushing", async () => {
    let resolveSceneTwoLoad!: (value: BoardSceneLoadResult) => void;
    let resolveSceneThreeLoad!: (value: BoardSceneLoadResult) => void;
    let resolveSceneThreeFlush!: (value: BoardFlushResult) => void;
    const loadScene = vi.fn((sceneId: string) => {
      if (sceneId === "scene-one") return Promise.resolve(loaded(scene(sceneId)));
      if (sceneId === "scene-two") return new Promise<BoardSceneLoadResult>((resolve) => { resolveSceneTwoLoad = resolve; });
      return new Promise<BoardSceneLoadResult>((resolve) => { resolveSceneThreeLoad = resolve; });
    });
    const flushBoard = vi.fn()
      .mockResolvedValueOnce(flushed())
      .mockReturnValueOnce(new Promise<BoardFlushResult>((resolve) => { resolveSceneThreeFlush = resolve; }));
    const { controller } = setup({ loadScene, flushBoard });
    await controller.select("scene-one");

    const selectingTwo = controller.select("scene-two");
    await vi.waitFor(() => expect(loadScene).toHaveBeenCalledWith("scene-two"));
    const selectingThree = controller.select("scene-three");
    await vi.waitFor(() => expect(flushBoard).toHaveBeenCalledTimes(2));
    resolveSceneTwoLoad(loaded(scene("scene-two")));
    await Promise.resolve();
    expect(controller.getState()).not.toMatchObject({ status: "ready", sceneId: "scene-two" });

    resolveSceneThreeFlush(flushed());
    await vi.waitFor(() => expect(loadScene).toHaveBeenCalledWith("scene-three"));
    resolveSceneThreeLoad(loaded(scene("scene-three")));
    await Promise.all([selectingTwo, selectingThree]);
    expect(controller.getState()).toMatchObject({ status: "ready", sceneId: "scene-three" });
  });

  it("keeps the loaded scene when it is reselected while another switch is flushing", async () => {
    let resolveSwitchFlush!: (value: BoardFlushResult) => void;
    const flushBoard = vi.fn(() => new Promise<BoardFlushResult>((resolve) => { resolveSwitchFlush = resolve; }));
    const { controller, loadScene } = setup({ flushBoard });
    await controller.select("scene-one");

    const selectingTwo = controller.select("scene-two");
    await vi.waitFor(() => expect(flushBoard).toHaveBeenCalledTimes(1));
    await controller.select("scene-one");

    expect(controller.getState()).toMatchObject({ status: "ready", sceneId: "scene-one", unsaved: false });
    expect(loadScene).toHaveBeenCalledTimes(1);
    resolveSwitchFlush(flushed());
    await selectingTwo;
    expect(controller.getState()).toMatchObject({ status: "ready", sceneId: "scene-one", unsaved: false });
    expect(loadScene).toHaveBeenCalledTimes(1);
  });

  it("saves an edit made during a switch flush before loading the next scene", async () => {
    let resolveFirstFlush!: (value: BoardFlushResult) => void;
    const firstFlush = new Promise<BoardFlushResult>((resolve) => { resolveFirstFlush = resolve; });
    const flushBoard = vi.fn().mockReturnValueOnce(firstFlush).mockResolvedValueOnce(flushed());
    const { controller, saveScene, loadScene } = setup({ flushBoard });
    await controller.select("scene-one");

    const switching = controller.select("scene-two");
    await vi.waitFor(() => expect(flushBoard).toHaveBeenCalledTimes(1));
    const latest = scene("scene-one", 42);
    controller.change(latest);
    resolveFirstFlush(flushed());
    await switching;

    expect(saveScene).toHaveBeenCalledWith(latest);
    expect(flushBoard).toHaveBeenCalledTimes(2);
    expect(loadScene).toHaveBeenLastCalledWith("scene-two");
    expect(controller.getState()).toMatchObject({ status: "ready", sceneId: "scene-two", unsaved: false });
  });

  it("blocks a switch when serialization fails during its flush and retains the loaded scene", async () => {
    let resolveSwitchFlush!: (value: BoardFlushResult) => void;
    const flushBoard = vi.fn(() => new Promise<BoardFlushResult>((resolve) => { resolveSwitchFlush = resolve; }));
    const { controller, loadScene } = setup({ flushBoard });
    await controller.select("scene-one");

    const switching = controller.select("scene-two");
    await vi.waitFor(() => expect(flushBoard).toHaveBeenCalledTimes(1));
    controller.rejectChange();
    resolveSwitchFlush(flushed());
    await switching;

    expect(loadScene).toHaveBeenCalledTimes(1);
    expect(controller.getState()).toMatchObject({
      status: "serialization-failed",
      sceneId: "scene-one",
      scene: scene("scene-one"),
      unsaved: true
    });
  });

  it("does not let an older valid save clear a serialization failure during a switch flush", async () => {
    let resolveSwitchFlush!: (value: BoardFlushResult) => void;
    let resolveSave!: (value: BoardSceneSaveResult) => void;
    const flushBoard = vi.fn(() => new Promise<BoardFlushResult>((resolve) => { resolveSwitchFlush = resolve; }));
    const saveScene = vi.fn(() => new Promise<BoardSceneSaveResult>((resolve) => { resolveSave = resolve; }));
    const { controller, loadScene } = setup({ flushBoard, saveScene });
    await controller.select("scene-one");

    const switching = controller.select("scene-two");
    await vi.waitFor(() => expect(flushBoard).toHaveBeenCalledTimes(1));
    controller.change(scene("scene-one", 43));
    await vi.advanceTimersByTimeAsync(650);
    await vi.waitFor(() => expect(saveScene).toHaveBeenCalledTimes(1));
    controller.rejectChange();

    resolveSave(saved());
    await Promise.resolve();
    expect(controller.getState()).toMatchObject({
      status: "serialization-failed",
      sceneId: "scene-one",
      scene: scene("scene-one", 43),
      unsaved: true
    });

    resolveSwitchFlush(flushed());
    await switching;
    expect(loadScene).toHaveBeenCalledTimes(1);
    expect(controller.getState()).toMatchObject({
      status: "serialization-failed",
      sceneId: "scene-one",
      scene: scene("scene-one", 43),
      unsaved: true
    });
  });
});
