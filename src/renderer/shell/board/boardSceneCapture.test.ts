import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createEmptyBoardSceneDocument, createDefaultBoardDocument, type BoardFlushResult, type BoardSceneSaveResult } from "../../../shared/board";
import { createBoardSceneController } from "./boardSceneController";
import { createBoardSceneCapture } from "./boardSceneCapture";

const snapshot = { document: createDefaultBoardDocument(new Date("2026-09-10T00:00:00Z")), dirty: false, recovery: "none" as const };
const flushed: BoardFlushResult = { status: "flushed", snapshot };
const saved: BoardSceneSaveResult = { status: "saved", snapshot };
const scene = (scrollX: number) => ({ ...createEmptyBoardSceneDocument("scene-one"), appState: { scrollX } });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("saves input received in the controller's second scene-switch flush", async () => {
  let resolveSecondFlush!: (result: BoardFlushResult) => void;
  const flushBoard = vi.fn().mockResolvedValueOnce(flushed)
    .mockImplementationOnce(() => new Promise<BoardFlushResult>((resolve) => { resolveSecondFlush = resolve; }))
    .mockResolvedValue(flushed);
  const saveScene = vi.fn(async () => saved);
  const controller = createBoardSceneController({
    loadScene: async (sceneId) => ({ status: "loaded", scene: createEmptyBoardSceneDocument(sceneId) }),
    saveScene, flushBoard, retryBoard: async () => flushed
  });
  const capture = createBoardSceneCapture(controller, (value: ReturnType<typeof scene>) => value, () => {});
  await capture.select("scene-one");
  capture.queue(scene(7));
  const switching = capture.select("scene-two");
  await vi.waitFor(() => expect(flushBoard).toHaveBeenCalledTimes(2));
  capture.queue(scene(42));
  resolveSecondFlush(flushed);
  await switching;
  expect(saveScene).toHaveBeenLastCalledWith(expect.objectContaining({ sceneId: "scene-one", appState: { scrollX: 42 } }));
  expect(controller.getState().sceneId).toBe("scene-two");
});

it("keeps new stroke input deferred when a previous autosave finishes", async () => {
  let resolveSave!: (result: BoardSceneSaveResult) => void;
  const saveScene = vi.fn()
    .mockImplementationOnce(() => new Promise<BoardSceneSaveResult>((resolve) => { resolveSave = resolve; }))
    .mockResolvedValue(saved);
  const flushBoard = vi.fn(async () => flushed);
  const controller = createBoardSceneController({
    loadScene: async (sceneId) => ({ status: "loaded", scene: createEmptyBoardSceneDocument(sceneId) }),
    saveScene, flushBoard, retryBoard: async () => flushed
  });
  const serialize = vi.fn((value: ReturnType<typeof scene>) => value);
  const capture = createBoardSceneCapture(controller, serialize, () => {});
  await capture.select("scene-one");
  capture.queue(scene(7));
  await vi.advanceTimersByTimeAsync(650);
  capture.queue(scene(42));
  await vi.advanceTimersByTimeAsync(100);
  resolveSave(saved);
  await vi.advanceTimersByTimeAsync(0);
  expect(serialize).toHaveBeenCalledTimes(1);
  expect(saveScene).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(549);
  expect(saveScene).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(saveScene).toHaveBeenLastCalledWith(expect.objectContaining({ appState: { scrollX: 42 } }));
  expect(saveScene).toHaveBeenCalledTimes(2);
});
