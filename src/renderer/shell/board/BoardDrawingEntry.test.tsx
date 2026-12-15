import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExcalidrawProps } from "@excalidraw/excalidraw/types";
import { boardSceneDocumentV1Schema, type BoardSceneAppState, type BoardSnapshot } from "../../../shared/board";
import { BoardView, type BoardViewApi } from "./BoardView";

let editorProps: ExcalidrawProps | null = null;

// jsdom has no graphics context. Keep both Board components and scene restoration
// real; observe the initialization contract delivered to the external editor.
vi.mock("@excalidraw/excalidraw", () => ({
  Excalidraw: (props: ExcalidrawProps) => {
    editorProps = props;
    return null;
  }
}));

afterEach(() => {
  cleanup();
  editorProps = null;
});

const timestamp = "2026-09-11T18:00:00.000Z";

function board(existingDrawing: boolean): BoardSnapshot {
  return {
    document: {
      version: 1,
      pages: [{ id: "page-one", title: "Family", createdAt: timestamp, updatedAt: timestamp }],
      items: existingDrawing ? [{
        id: "drawing-one", pageId: "page-one", kind: "drawing-region", sceneId: "scene-one",
        rect: { x: 36, y: 36, width: 760, height: 520 }, zIndex: 1,
        createdAt: timestamp, updatedAt: timestamp
      }] : []
    },
    dirty: false,
    recovery: "none"
  };
}

function api(initial: BoardSnapshot, appState: BoardSceneAppState): BoardViewApi {
  let current = structuredClone(initial);
  return {
    mutateBoard: async (request) => {
      if (request.kind === "item.create") {
        current = { ...current, document: { ...current.document, items: [...current.document.items, request.item] } };
      }
      return { status: "committed", snapshot: structuredClone(current) };
    },
    getBoardScene: async (sceneId) => ({ status: "loaded", scene: {
      version: 1, sceneId, elements: [], appState, imageFileIds: [], updatedAt: timestamp
    } }),
    saveBoardScene: async () => ({ status: "saved", snapshot: current }),
    flushBoard: async () => ({ status: "flushed", snapshot: current }),
    retryBoard: async () => ({ status: "flushed", snapshot: current }),
    exportBoardBundle: async () => ({ status: "canceled" }),
    exportBoardImage: async () => ({ status: "canceled" })
  };
}

describe("Board drawing entry", () => {
  it("opens the requested saved Studio scene and returns to its owning page", async () => {
    const snapshot = board(false);
    snapshot.document.pages.push({ id: "page-studio-home-v1", title: "Studio", createdAt: timestamp, updatedAt: timestamp });
    snapshot.document.items.push({ id: "item-studio-home-v1", pageId: "page-studio-home-v1", kind: "drawing-region", sceneId: "scene-studio-home-v1", rect: { x: 36, y: 36, width: 760, height: 900 }, zIndex: 1, createdAt: timestamp, updatedAt: timestamp });
    const service = api(snapshot, {});
    const savedScene = boardSceneDocumentV1Schema.parse({
      version: 1, sceneId: "scene-studio-home-v1", appState: {}, imageFileIds: [], updatedAt: timestamp,
      elements: [{
        id: "studio-stroke", type: "freedraw", x: 30, y: 40, width: 45, height: 30, angle: 0,
        points: [[0, 0], [45, 30]], pressures: [], simulatePressure: true,
        strokeColor: "#1745a2", backgroundColor: "transparent", fillStyle: "solid",
        strokeWidth: 2, strokeStyle: "solid", roughness: 0, opacity: 100,
        groupIds: [], frameId: null, seed: 1, version: 1, versionNonce: 1,
        isDeleted: false, boundElements: null, updated: Date.parse(timestamp), locked: false
      }]
    });
    service.getBoardScene = async sceneId => ({ status: "loaded", scene: { ...savedScene, sceneId } });
    render(<BoardView snapshot={snapshot} api={service} initialPageId="page-studio-home-v1" initialSceneId="scene-studio-home-v1" />);
    await waitFor(() => expect(editorProps).not.toBeNull());
    const restored = await (editorProps!.initialData as () => Promise<{ elements: unknown[] }>)();
    expect(restored.elements).toEqual(savedScene.elements);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Done" })));
    expect(await screen.findByRole("button", { name: "Studio", pressed: true })).toBeVisible();
  });

  // Dropping the Draw entry intent at either component boundary makes these
  // fail: the real editor would receive selection/hand for its first contact.
  it.each([
    { label: "a newly created drawing", existing: false, stored: undefined },
    { label: "a drawing last saved in Select", existing: true, stored: "selection" as const },
    { label: "a drawing last saved in Pan", existing: true, stored: "hand" as const }
  ])("initializes freehand on the first Draw entry into $label", async ({ existing, stored }) => {
    const snapshot = board(existing);
    render(<BoardView snapshot={snapshot} api={api(snapshot, stored ? { activeTool: { type: stored } } : {})} />);
    await act(async () => {
      fireEvent.click(within(screen.getByRole("group", { name: "Board mode" })).getByRole("button", { name: "Draw" }));
    });

    await waitFor(() => expect(editorProps).not.toBeNull());
    const initialData = editorProps!.initialData;
    expect(typeof initialData).toBe("function");
    const restored = await (initialData as () => Promise<{ appState: { activeTool?: { type: string } } }>)();
    expect(restored.appState.activeTool?.type).toBe("freedraw");
    expect(within(screen.getByRole("group", { name: "Drawing mode" })).getByRole("button", { name: "Draw" })).toHaveAttribute("aria-pressed", "true");
  });

  it.each(["selection", "hand"] as const)("preserves saved %s when entering through Open drawing", async (stored) => {
    const snapshot = board(true);
    render(<BoardView snapshot={snapshot} api={api(snapshot, { activeTool: { type: stored } })} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Open drawing" })); });

    await waitFor(() => expect(editorProps).not.toBeNull());
    const restored = await (editorProps!.initialData as () => Promise<{ appState: { activeTool?: { type: string } } }>)();
    expect(restored.appState.activeTool?.type).toBe(stored);
    expect(within(screen.getByRole("group", { name: "Drawing mode" })).getByRole("button", { name: stored === "selection" ? "Select" : "Pan" })).toHaveAttribute("aria-pressed", "true");
  });

  it("does not force Draw over later tool changes or leak its entry intent into Open drawing", async () => {
    const snapshot = board(true);
    render(<BoardView snapshot={snapshot} api={api(snapshot, { activeTool: { type: "hand" } })} />);
    await act(async () => {
      fireEvent.click(within(screen.getByRole("group", { name: "Board mode" })).getByRole("button", { name: "Draw" }));
    });
    await waitFor(() => expect(editorProps).not.toBeNull());
    const modes = screen.getByRole("group", { name: "Drawing mode" });
    expect(within(modes).getByRole("button", { name: "Draw" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(modes).getByRole("button", { name: "Pan" }));
    expect(within(modes).getByRole("button", { name: "Pan" })).toHaveAttribute("aria-pressed", "true");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });

    fireEvent.click(within(screen.getByRole("group", { name: "Board mode" })).getByRole("button", { name: "Select" }));
    editorProps = null;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Open drawing" })); });
    await waitFor(() => expect(editorProps).not.toBeNull());
    const restored = await (editorProps!.initialData as () => Promise<{ appState: { activeTool?: { type: string } } }>)();
    expect(restored.appState.activeTool?.type).toBe("hand");
    expect(within(screen.getByRole("group", { name: "Drawing mode" })).getByRole("button", { name: "Pan" })).toHaveAttribute("aria-pressed", "true");
  });
});
