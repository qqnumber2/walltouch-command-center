import type { BoardSceneDocumentV1 } from "../../../shared/board";
import type { ExcalidrawElement, NonDeleted } from "@excalidraw/excalidraw/element/types";
import { createExcalidrawInitialData } from "./BoardCanvas";

export async function renderBoardDrawingPreview(scene: BoardSceneDocumentV1): Promise<string | null> {
  if (!scene.elements.some((element) => !element.isDeleted)) return null;
  const [{ exportToCanvas }, restored] = await Promise.all([
    import("@excalidraw/excalidraw"),
    createExcalidrawInitialData(scene)
  ]);
  const canvas = await exportToCanvas({
    elements: restored.elements.filter((element): element is NonDeleted<ExcalidrawElement> => !element.isDeleted),
    files: restored.files,
    appState: { ...restored.appState, exportBackground: true, exportWithDarkMode: scene.appState.theme === "dark", viewBackgroundColor: scene.appState.viewBackgroundColor ?? "#ffffff" },
    maxWidthOrHeight: 640,
    exportPadding: 24
  });
  // A data URL works with the shell's existing image policy and owns no file or
  // object-URL lifetime. The editable scene remains the only source of truth.
  return canvas.toDataURL("image/png");
}
