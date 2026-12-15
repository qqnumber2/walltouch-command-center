import { useEffect, useState, type JSX } from "react";
import type { BoardSceneLoadResult } from "../../../shared/board";
import { renderBoardDrawingPreview } from "./renderBoardDrawingPreview";

interface BoardDrawingPreviewProps {
  readonly sceneId: string;
  readonly loadScene: (sceneId: string) => Promise<BoardSceneLoadResult>;
}

export function BoardDrawingPreview({ sceneId, loadScene }: BoardDrawingPreviewProps): JSX.Element {
  const [preview, setPreview] = useState<{ sceneId: string; image: string | null; failed: boolean } | null>(null);
  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const loaded = await loadScene(sceneId);
        if (!current) return;
        if (loaded.status !== "loaded") throw new Error("Drawing unavailable");
        const image = await renderBoardDrawingPreview(loaded.scene);
        if (current) setPreview({ sceneId, image, failed: false });
      } catch {
        if (current) setPreview({ sceneId, image: null, failed: true });
      }
    })();
    return () => { current = false; };
  }, [sceneId, loadScene]);
  const visible = preview?.sceneId === sceneId ? preview : null;
  return <div className="board-drawing-preview">
    {visible?.image
      ? <img src={visible.image} alt="Saved drawing preview" draggable={false} />
      : <span>{!visible ? "Loading sketch…" : visible.failed ? "Preview unavailable · open drawing to continue" : "Start with a sketch"}</span>}
  </div>;
}
