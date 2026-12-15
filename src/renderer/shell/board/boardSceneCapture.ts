import type { BoardSceneDocumentV1 } from "../../../shared/board";
import { BOARD_SCENE_AUTOSAVE_MS, type BoardSceneController } from "./boardSceneController";

/** Keep full-scene copying and validation outside Excalidraw's paint callback. */
export function createBoardSceneCapture<T>(
  controller: BoardSceneController,
  serialize: (snapshot: T) => BoardSceneDocumentV1 | null,
  onPendingChange: (pending: boolean) => void
) {
  let pending: { snapshot: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let selectionGeneration = 0;
  let switchesInProgress = 0;

  const commitPending = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (!pending) return;
    const { snapshot } = pending;
    pending = null;
    const scene = serialize(snapshot);
    if (scene) controller.change(scene);
    else controller.rejectChange();
    onPendingChange(false);
  };

  const flushWith = async (persist: () => Promise<boolean>): Promise<boolean> => {
    do {
      commitPending();
      if (!await persist()) return false;
      // Input can arrive while an IPC save or disk flush is in flight.
    } while (pending);
    return true;
  };
  const flush = (): Promise<boolean> => flushWith(controller.done);

  return {
    queue: (snapshot: T): void => {
      const wasPending = pending !== null;
      pending = { snapshot };
      if (timer !== null) clearTimeout(timer);
      if (!wasPending) onPendingChange(true);
      if (switchesInProgress) {
        // The controller also flushes during selection. Hand late input to its
        // pending-scene loop before it can finish that flush and replace the scene.
        commitPending();
      } else {
        timer = setTimeout(() => {
          commitPending();
          // Further input owns its own quiet-period timer. Only explicit leave
          // operations drain captures that arrive while the save is in flight.
          void controller.done();
        }, BOARD_SCENE_AUTOSAVE_MS);
      }
    },
    flush,
    retry: (): Promise<boolean> => flushWith(controller.retry),
    select: async (sceneId: string): Promise<void> => {
      const generation = ++selectionGeneration;
      const currentSceneId = controller.getState().sceneId;
      const switching = currentSceneId !== null && currentSceneId !== sceneId;
      if (switching) switchesInProgress++;
      try {
        if (switching && !await flush()) return;
        if (generation === selectionGeneration) await controller.select(sceneId);
      } finally {
        if (switching) switchesInProgress--;
      }
    }
  };
}
