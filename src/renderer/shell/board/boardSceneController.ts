import type {
  BoardFlushResult,
  BoardSceneDocumentV1,
  BoardSceneLoadResult,
  BoardSceneSaveResult
} from "../../../shared/board";

export const BOARD_SCENE_AUTOSAVE_MS = 650;

export type BoardSceneControllerStatus = "idle" | "loading" | "ready" | "saving" | "load-failed" | "save-failed" | "serialization-failed";

export interface BoardSceneControllerState {
  readonly status: BoardSceneControllerStatus;
  readonly sceneId: string | null;
  readonly scene: BoardSceneDocumentV1 | null;
  readonly unsaved: boolean;
}

export interface BoardSceneControllerDependencies {
  readonly loadScene: (sceneId: string) => Promise<BoardSceneLoadResult>;
  readonly saveScene: (scene: BoardSceneDocumentV1) => Promise<BoardSceneSaveResult>;
  readonly flushBoard: () => Promise<BoardFlushResult>;
  readonly retryBoard: () => Promise<BoardFlushResult>;
}

export interface BoardSceneController {
  select(sceneId: string): Promise<void>;
  change(scene: BoardSceneDocumentV1): void;
  rejectChange(): void;
  done(): Promise<boolean>;
  routeChange(): Promise<boolean>;
  retry(): Promise<boolean>;
  getState(): BoardSceneControllerState;
  subscribe(listener: () => void): () => void;
}

export function createBoardSceneController(dependencies: BoardSceneControllerDependencies): BoardSceneController {
  let state: BoardSceneControllerState = { status: "idle", sceneId: null, scene: null, unsaved: false };
  let activeLoad: { readonly sceneId: string; readonly promise: Promise<BoardSceneLoadResult> } | null = null;
  let selectionGeneration = 0;
  let pendingScene: BoardSceneDocumentV1 | null = null;
  let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  let activeSave: Promise<boolean> | null = null;
  let hasSerializationFailure = false;
  const listeners = new Set<() => void>();

  const publish = (next: BoardSceneControllerState): void => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  const cancelAutosave = (): void => {
    if (autosaveTimer !== null) clearTimeout(autosaveTimer);
    autosaveTimer = null;
  };

  const persistLatest = async (): Promise<boolean> => {
    if (activeSave) {
      const saved = await activeSave;
      if (!saved || !pendingScene) return saved;
      return persistLatest();
    }
    if (!pendingScene) return true;

    const candidate = pendingScene;
    publish({ ...state, status: "saving", unsaved: true });
    activeSave = dependencies.saveScene(candidate).then((result) => {
      if (result.status !== "saved") {
        publish({ ...state, status: "save-failed", scene: pendingScene ?? candidate, unsaved: true });
        return false;
      }
      if (pendingScene === candidate) pendingScene = null;
      if (hasSerializationFailure) return true;
      publish({ ...state, status: "ready", scene: pendingScene ?? state.scene, unsaved: pendingScene !== null });
      return true;
    }).catch(() => {
      publish({ ...state, status: "save-failed", scene: pendingScene ?? candidate, unsaved: true });
      return false;
    }).finally(() => {
      activeSave = null;
    });
    return activeSave;
  };

  const flush = async (isCurrent: () => boolean = () => true): Promise<boolean> => {
    while (true) {
      cancelAutosave();
      if (!isCurrent() || hasSerializationFailure) return false;
      if (!await persistLatest()) return false;
      if (!isCurrent() || hasSerializationFailure) return false;
      if (pendingScene) continue;

      let flushed = false;
      try {
        flushed = (await dependencies.flushBoard()).status === "flushed";
      } catch {
        // A failed main-process flush is handled like a rejected scene save below.
      }
      if (!isCurrent() || hasSerializationFailure) return false;
      if (flushed && pendingScene) continue;
      if (flushed) return true;

      if (state.scene) pendingScene = state.scene;
      publish({ ...state, status: "save-failed", unsaved: state.scene !== null });
      return false;
    }
  };

  const loadSelection = async (sceneId: string, force: boolean): Promise<void> => {
    const generation = ++selectionGeneration;
    const isCurrent = (): boolean => generation === selectionGeneration;
    if (!force && state.sceneId === sceneId && state.scene && state.status !== "load-failed") return;
    if (state.sceneId && state.sceneId !== sceneId && !await flush(isCurrent)) return;
    if (!isCurrent()) return;

    cancelAutosave();
    pendingScene = null;
    hasSerializationFailure = false;
    publish({ status: "loading", sceneId, scene: null, unsaved: false });
    const loadPromise = !force && activeLoad?.sceneId === sceneId
      ? activeLoad.promise
      : dependencies.loadScene(sceneId);
    activeLoad = { sceneId, promise: loadPromise };
    try {
      const result = await loadPromise;
      if (!isCurrent()) return;
      if (result.status === "loaded") {
        publish({ status: "ready", sceneId, scene: result.scene, unsaved: false });
      } else {
        publish({ status: "load-failed", sceneId, scene: null, unsaved: false });
      }
    } catch {
      if (isCurrent()) publish({ status: "load-failed", sceneId, scene: null, unsaved: false });
    } finally {
      if (activeLoad?.promise === loadPromise) activeLoad = null;
    }
  };

  return {
    select: (sceneId) => loadSelection(sceneId, false),
    change: (scene) => {
      if (scene.sceneId !== state.sceneId || state.status === "loading" || state.status === "load-failed") return;
      pendingScene = scene;
      hasSerializationFailure = false;
      publish({ ...state, status: "ready", scene, unsaved: true });
      cancelAutosave();
      autosaveTimer = setTimeout(() => {
        autosaveTimer = null;
        void persistLatest();
      }, BOARD_SCENE_AUTOSAVE_MS);
    },
    rejectChange: () => {
      cancelAutosave();
      hasSerializationFailure = true;
      publish({ ...state, status: "serialization-failed", unsaved: true });
    },
    done: flush,
    routeChange: flush,
    retry: async () => {
      if (state.status === "load-failed" && state.sceneId) {
        await loadSelection(state.sceneId, true);
        return state.scene !== null;
      }
      try {
        if ((await dependencies.retryBoard()).status !== "flushed") return false;
      } catch {
        return false;
      }
      return flush();
    },
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
