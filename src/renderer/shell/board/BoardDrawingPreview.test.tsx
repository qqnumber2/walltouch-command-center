import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createEmptyBoardSceneDocument, type BoardSceneLoadResult } from "../../../shared/board";

const renderPreview = vi.hoisted(() => vi.fn());
vi.mock("./renderBoardDrawingPreview", () => ({ renderBoardDrawingPreview: renderPreview }));
import { BoardDrawingPreview } from "./BoardDrawingPreview";

describe("BoardDrawingPreview", () => {
  it("shows the saved scene as a local image", async () => {
    const scene = createEmptyBoardSceneDocument("scene-one");
    renderPreview.mockResolvedValueOnce("data:image/png;base64,c2tldGNo");
    render(<BoardDrawingPreview sceneId="scene-one" loadScene={async () => ({ status: "loaded", scene })} />);
    expect(await screen.findByRole("img", { name: "Saved drawing preview" })).toHaveAttribute("src", "data:image/png;base64,c2tldGNo");
    expect(renderPreview).toHaveBeenLastCalledWith(scene);
  });

  it("describes an empty drawing without inventing artwork", async () => {
    renderPreview.mockResolvedValueOnce(null);
    render(<BoardDrawingPreview sceneId="scene-empty" loadScene={async () => ({ status: "loaded", scene: createEmptyBoardSceneDocument("scene-empty") })} />);
    expect(await screen.findByText("Start with a sketch")).toBeVisible();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it.each(["load", "render"])("keeps a failed %s preview separate from the saved drawing", async (failure) => {
    const loadScene = async (): Promise<BoardSceneLoadResult> => {
      if (failure === "load") throw new Error("read failed");
      return { status: "loaded", scene: createEmptyBoardSceneDocument("scene-one") };
    };
    if (failure === "render") renderPreview.mockRejectedValueOnce(new Error("render failed"));
    render(<BoardDrawingPreview sceneId="scene-one" loadScene={loadScene} />);
    expect(await screen.findByText("Preview unavailable · open drawing to continue")).toBeVisible();
  });

  it("does not replace a new scene with an older request that finishes late", async () => {
    let finish!: (value: BoardSceneLoadResult) => void;
    const first = new Promise<BoardSceneLoadResult>((resolve) => { finish = resolve; });
    const loadScene = async (id: string): Promise<BoardSceneLoadResult> => id === "scene-old" ? first : { status: "loaded", scene: createEmptyBoardSceneDocument(id) };
    renderPreview.mockResolvedValueOnce("data:image/png;base64,bmV3");
    const view = render(<BoardDrawingPreview sceneId="scene-old" loadScene={loadScene} />);
    view.rerender(<BoardDrawingPreview sceneId="scene-new" loadScene={loadScene} />);
    expect(await screen.findByRole("img")).toHaveAttribute("src", "data:image/png;base64,bmV3");
    await act(async () => { finish({ status: "loaded", scene: createEmptyBoardSceneDocument("scene-old") }); });
    expect(screen.getByRole("img")).toHaveAttribute("src", "data:image/png;base64,bmV3");
  });
});
