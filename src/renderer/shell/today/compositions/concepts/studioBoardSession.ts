import { createEmptyBoardSceneDocument, type BoardSceneDocumentV1, type BoardSnapshot } from "../../../../../shared/board";
import type { ShellApi } from "../../../../../shared/contracts";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import { serializeExcalidrawScene } from "../../../board/BoardCanvas";
import { createBoardSceneController } from "../../../board/boardSceneController";
import { createBoardSceneCapture } from "../../../board/boardSceneCapture";

const sceneId = "scene-studio-home-v1", pageId = "page-studio-home-v1", itemId = "item-studio-home-v1";
type StudioApi = Pick<ShellApi, "getBoard" | "getBoardScene" | "mutateBoard" | "saveBoardScene" | "flushBoard" | "retryBoard">;
interface DrawingCapture { elements: readonly ExcalidrawElement[]; appState: AppState; files: BinaryFiles }

function registered(snapshot: BoardSnapshot): boolean {
  const item = snapshot.document.items.find(candidate => candidate.id === itemId);
  const sceneOwner = snapshot.document.items.find(candidate => candidate.kind === "drawing-region" && candidate.sceneId === sceneId);
  if (item && (item.kind !== "drawing-region" || item.sceneId !== sceneId) || sceneOwner && sceneOwner.id !== itemId) {
    throw new Error("The Studio board identifier belongs to another Board item.");
  }
  return Boolean(item);
}

function createSession(api: StudioApi) {
  let touched = false;
  const controller = createBoardSceneController({
    loadScene: async () => {
      const snapshot = await api.getBoard();
      if (snapshot.recovery === "error" || snapshot.recovery === "read-only") throw new Error("Board storage is unavailable.");
      // An unregistered Studio stays virtual until its first stroke/note. An
      // existing scene must load successfully; never substitute an empty one.
      return registered(snapshot) ? api.getBoardScene(sceneId) : { status: "loaded", scene: createEmptyBoardSceneDocument(sceneId) };
    },
    saveScene: async (scene: BoardSceneDocumentV1) => {
      let snapshot = await api.getBoard();
      if (!registered(snapshot)) {
        if (!touched || !scene.elements.some(element => !element.isDeleted)) return { status: "saved", snapshot };
        const stamp = new Date().toISOString();
        if (!snapshot.document.pages.some(page => page.id === pageId)) {
          const created = await api.mutateBoard({ kind: "page.create", page: { id: pageId, title: "Studio", createdAt: stamp, updatedAt: stamp } });
          if (created.status !== "committed") return created;
        }
        // Re-read after page creation so retries and queued writes cannot create
        // duplicate regions or replace another item with the reserved ID.
        snapshot = await api.getBoard();
        if (!registered(snapshot)) {
          const created = await api.mutateBoard({ kind: "item.create", item: { id: itemId, pageId, kind: "drawing-region", sceneId, rect: { x: 36, y: 36, width: 760, height: 900 }, zIndex: 1, createdAt: stamp, updatedAt: stamp } });
          if (created.status !== "committed") return created;
        }
      }
      return api.saveBoardScene(scene);
    },
    flushBoard: api.flushBoard,
    retryBoard: api.retryBoard
  });
  let pending = false;
  let noteDraft: string | null = null;
  let draftBlocked = false;
  let state: ReturnType<typeof controller.getState> & { pending: boolean; draftBlocked: boolean; noteDraft: string | null } = { ...controller.getState(), pending, draftBlocked, noteDraft };
  const listeners = new Set<() => void>();
  const publish = () => {
    state = { ...controller.getState(), pending, draftBlocked, noteDraft };
    listeners.forEach(listener => listener());
  };
  controller.subscribe(publish);
  const capture = createBoardSceneCapture<DrawingCapture>(controller,
    value => serializeExcalidrawScene(sceneId, value.elements, value.appState, value.files),
    value => { pending = value; publish(); });
  const flush = async () => {
    if (noteDraft?.trim()) { draftBlocked = true; publish(); return false; }
    if (!pending && !controller.getState().unsaved) return true;
    return capture.flush();
  };
  return {
    controller, capture, flush, mounts: 0,
    load: () => capture.select(sceneId),
    getState: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    queue: (value: DrawingCapture) => { touched = true; capture.queue(value); },
    setDraft: (value: string | null) => { noteDraft = value; draftBlocked = false; publish(); }
  };
}
export type StudioBoardSession = ReturnType<typeof createSession>;
const cached = new WeakMap<StudioApi, StudioBoardSession>();
const retained = new Set<StudioBoardSession>();

export function studioBoardSession(api: StudioApi): StudioBoardSession {
  let session = cached.get(api);
  if (!session) { session = createSession(api); cached.set(api, session); }
  return session;
}

export function retainStudioBoardSession(api: StudioApi, session: StudioBoardSession): () => void {
  session.mounts++;
  retained.add(session);
  return () => {
    session.mounts--;
    // Failed edits stay in memory across a theme switch; successful unmounts
    // reload Board next time so edits made in the full Board are picked up.
    void session.flush().then(saved => {
      if (saved && session.mounts === 0) {
        retained.delete(session);
        if (cached.get(api) === session) cached.delete(api);
      }
    });
  };
}

/** Called by the app's existing navigation/close guard as well as Expand. */
export async function flushStudioHomeBoard(): Promise<boolean> {
  for (const session of retained) if (!await session.flush()) return false;
  return true;
}
