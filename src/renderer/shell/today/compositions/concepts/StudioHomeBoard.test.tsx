import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppState, BinaryFiles, ExcalidrawProps } from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { boardSceneDocumentV1Schema, boardServiceMutationRequestSchema, createDefaultBoardDocument, createEmptyBoardSceneDocument, type BoardSceneDocumentV1, type BoardSnapshot } from "../../../../../shared/board";
import type { ShellApi } from "../../../../../shared/contracts";
import { TouchKeyboard } from "../../../../shared/keyboard/TouchKeyboard";

// The external drawing engine is isolated; real serialization, persistence,
// scene registration, keyboard and save/error lifecycle remain under test.
const drawing = vi.hoisted(() => ({ props: null as ExcalidrawProps | null, elements: [] as readonly OrderedExcalidrawElement[], appState: {} as AppState, files: {} as BinaryFiles, tool: "freedraw" }));
vi.mock("@excalidraw/excalidraw", async () => {
  const { useEffect, useRef } = await import("react");
  return {
    Excalidraw: (props: ExcalidrawProps) => {
      drawing.props = props;
      const initial = useRef(props);
      useEffect(() => {
        const initialProps = initial.current;
        let mounted = true;
        Promise.resolve(typeof initialProps.initialData === "function" ? initialProps.initialData() : initialProps.initialData).then(data => {
          if (!mounted || !data) return;
          drawing.elements = (data.elements ?? []) as readonly OrderedExcalidrawElement[];
          drawing.appState = { zoom: { value: 1 }, scrollX: 0, scrollY: 0, ...data.appState } as AppState;
          initialProps.excalidrawAPI?.({
            getSceneElementsIncludingDeleted: () => drawing.elements,
            getSceneElements: () => drawing.elements.filter(element => !element.isDeleted),
            getAppState: () => drawing.appState, getFiles: () => drawing.files,
            setActiveTool: ({ type }: { type: string }) => { drawing.tool = type; },
            updateScene: (next: { elements?: readonly OrderedExcalidrawElement[]; appState?: Partial<AppState> }) => {
              drawing.elements = next.elements ?? drawing.elements;
              drawing.appState = { ...drawing.appState, ...next.appState };
              drawing.props?.onChange?.(drawing.elements, drawing.appState, drawing.files);
            },
            history: { clear: () => {} }
          } as never);
          initialProps.onChange?.(drawing.elements, drawing.appState, drawing.files);
        });
        return () => { mounted = false; };
      }, []);
      return <canvas aria-label="Test drawing engine" />;
    },
    convertToExcalidrawElements: (elements: { type: string; text: string; x: number; y: number; strokeColor: string }[]) => elements.map((element, index) => ({ ...elementBase(`note-${index}`, element.type), ...element, width: 220, height: 80, originalText: element.text, fontSize: 24, fontFamily: 2, textAlign: "left", verticalAlign: "top", containerId: null, autoResize: true, lineHeight: 1.25 }))
  };
});

import { flushStudioHomeBoard, StudioHomeBoard } from "./StudioHomeBoard";

const stamp = "2026-09-15T16:00:00.000Z";
function elementBase(id: string, type = "freedraw") {
  return { id, type, x: 20, y: 30, width: 60, height: 40, angle: 0, strokeColor: "#315b8a", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 3, strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [], frameId: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: Date.parse(stamp), locked: false, index: null, link: null, roundness: null };
}
const ink = () => ({ ...elementBase("stroke-one"), points: [[0, 0], [30, 15], [60, 40]], pressures: [0.3, 0.65, 0.8], simulatePressure: false, lastCommittedPoint: null }) as unknown as OrderedExcalidrawElement;

function fixture(existing = false) {
  let snapshot: BoardSnapshot = { document: createDefaultBoardDocument(new Date(stamp)), dirty: false, recovery: "none" };
  const scenes = new Map<string, BoardSceneDocumentV1>();
  let rejectSave = false;
  let rejectLoad = false;
  const changes: unknown[] = [];
  const api = {
    getBoard: async () => structuredClone(snapshot),
    getBoardScene: async (sceneId: string) => rejectLoad ? { status: "rejected", reason: "corrupt", sceneId } : { status: "loaded", scene: structuredClone(scenes.get(sceneId) ?? createEmptyBoardSceneDocument(sceneId)) },
    mutateBoard: async (raw: unknown) => {
      const request = boardServiceMutationRequestSchema.parse(raw);
      changes.push(request);
      if (request.kind === "page.create") snapshot.document.pages.push(request.page);
      if (request.kind === "item.create") snapshot.document.items.push(request.item);
      return { status: "committed", snapshot: structuredClone(snapshot) };
    },
    saveBoardScene: async (scene: BoardSceneDocumentV1) => {
      if (rejectSave) return { status: "rejected", reason: "write-failed", snapshot: structuredClone(snapshot) };
      scenes.set(scene.sceneId, boardSceneDocumentV1Schema.parse(structuredClone(scene)));
      return { status: "saved", snapshot: structuredClone(snapshot) };
    },
    flushBoard: async () => ({ status: "flushed", snapshot: structuredClone(snapshot) }),
    retryBoard: async () => ({ status: "flushed", snapshot: structuredClone(snapshot) })
  } as ShellApi;
  if (existing) {
    snapshot = { ...snapshot, document: { ...snapshot.document, pages: [...snapshot.document.pages, { id: "page-studio-home-v1", title: "Studio", createdAt: stamp, updatedAt: stamp }], items: [{ id: "item-studio-home-v1", pageId: "page-studio-home-v1", kind: "drawing-region", sceneId: "scene-studio-home-v1", rect: { x: 36, y: 36, width: 760, height: 900 }, zIndex: 1, createdAt: stamp, updatedAt: stamp }] } };
    scenes.set("scene-studio-home-v1", boardSceneDocumentV1Schema.parse({ ...createEmptyBoardSceneDocument("scene-studio-home-v1"), elements: [ink()] }));
  }
  vi.stubGlobal("wallTouch", api);
  return { api, scenes, changes, snapshot: () => snapshot, failSave: (value: boolean) => { rejectSave = value; }, failLoad: () => { rejectLoad = true; } };
}

async function ready() {
  await screen.findByLabelText("Test drawing engine");
  await waitFor(() => expect(screen.getByRole("button", { name: "Blue ink" })).toBeEnabled());
}
async function stroke() {
  const canvas = screen.getByLabelText("Test drawing engine");
  fireEvent.pointerDown(canvas, { pointerId: 4, pointerType: "touch", clientX: 20, clientY: 30 });
  act(() => { drawing.elements = [...drawing.elements, ink()]; drawing.props?.onChange?.(drawing.elements, drawing.appState, drawing.files); });
  fireEvent.pointerUp(canvas, { pointerId: 4, pointerType: "touch", clientX: 80, clientY: 70 });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}

beforeEach(() => { drawing.props = null; drawing.elements = []; drawing.files = {}; drawing.tool = "freedraw"; });
afterEach(async () => { cleanup(); await flushStudioHomeBoard(); vi.unstubAllGlobals(); });

describe("Studio Home whiteboard", () => {
  it("renders existing ink in a dark instrument without changing its saved colors or geometry", async () => {
    const data = fixture(true);
    const original = structuredClone(data.scenes.get("scene-studio-home-v1")!.elements);
    render(<StudioHomeBoard appearance="dark" onOpenBoard={() => {}} />);
    await ready();
    expect(drawing.props?.theme).toBe("dark");
    expect(drawing.appState.theme).toBe("dark");
    expect(drawing.elements).toEqual(original);
    await act(async () => { await flushStudioHomeBoard(); });
    expect(data.scenes.get("scene-studio-home-v1")!.elements).toEqual(original);
  });
  it.each(["item", "scene"])("refuses a reserved %s ownership collision without replacing older ink", async collision => {
    const data = fixture(true);
    const owner = data.snapshot().document.items[0];
    if (owner.kind !== "drawing-region") throw new Error("Expected drawing fixture");
    if (collision === "item") owner.sceneId = "scene-other-board";
    else owner.id = "item-other-board";
    const original = structuredClone(data.scenes.get("scene-studio-home-v1"));
    render(<StudioHomeBoard onOpenBoard={() => {}} />);
    await screen.findByRole("button", { name: "Retry loading" });
    expect(screen.queryByLabelText("Test drawing engine")).not.toBeInTheDocument();
    expect(data.changes).toEqual([]);
    expect(data.scenes.get("scene-studio-home-v1")).toEqual(original);
  });

  it("rechecks scene ownership before saving edits made after the drawing loaded", async () => {
    const data = fixture(true);
    const original = structuredClone(data.scenes.get("scene-studio-home-v1"));
    const open = vi.fn();
    render(<StudioHomeBoard onOpenBoard={open} />); await ready();
    const owner = data.snapshot().document.items[0];
    owner.id = "item-other-board";
    await stroke();
    await act(async () => { expect(await flushStudioHomeBoard()).toBe(false); });
    expect(data.scenes.get("scene-studio-home-v1")).toEqual(original);
    expect(data.changes).toEqual([]);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Open full Board" })); });
    expect(open).not.toHaveBeenCalled();
    owner.id = "item-studio-home-v1";
    await act(async () => { expect(await flushStudioHomeBoard()).toBe(true); });
  });

  it("keeps a cancelled touch stroke undoable without erasing preexisting ink", async () => {
    const data = fixture(true);
    render(<StudioHomeBoard onOpenBoard={() => {}} />); await ready();
    const canvas = screen.getByLabelText("Test drawing engine");
    fireEvent.pointerDown(canvas, { pointerId: 4, pointerType: "touch" });
    act(() => {
      drawing.elements = [...drawing.elements, { ...ink(), id: "cancelled-stroke" }];
      drawing.props?.onChange?.(drawing.elements, drawing.appState, drawing.files);
    });
    fireEvent.pointerCancel(canvas, { pointerId: 4, pointerType: "touch" });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await act(async () => { expect(await flushStudioHomeBoard()).toBe(true); });
    expect(data.scenes.get("scene-studio-home-v1")?.elements.map(element => element.id)).toEqual(["stroke-one"]);
  });

  it("lets native drawing-engine move and up listeners receive the complete touch stroke", async () => {
    fixture(); render(<StudioHomeBoard onOpenBoard={() => {}} />); await ready();
    const events: string[] = [];
    const received = (event: Event) => events.push(event.type);
    window.addEventListener("pointermove", received);
    window.addEventListener("pointerup", received);
    try {
      const canvas = screen.getByLabelText("Test drawing engine");
      fireEvent.pointerDown(canvas, { pointerId: 4, pointerType: "touch" });
      fireEvent.pointerMove(canvas, { pointerId: 4, pointerType: "touch" });
      fireEvent.pointerUp(canvas, { pointerId: 4, pointerType: "touch" });
      expect(events).toEqual(["pointermove", "pointerup"]);
    } finally {
      window.removeEventListener("pointermove", received);
      window.removeEventListener("pointerup", received);
    }
  });

  it("does not create or save a Board scene merely by mounting or selecting ink", async () => {
    const data = fixture();
    render(<StudioHomeBoard onOpenBoard={() => {}} />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Coral ink" }));
    await act(async () => { await flushStudioHomeBoard(); });
    expect(data.changes).toEqual([]);
    expect(data.scenes.size).toBe(0);
  });

  it("persists touch ink in a separate discoverable Board drawing and reloads it", async () => {
    const data = fixture();
    const view = render(<StudioHomeBoard onOpenBoard={() => {}} />);
    await ready(); await stroke();
    await act(async () => { expect(await flushStudioHomeBoard()).toBe(true); });
    expect(data.snapshot().document.pages.map(page => page.title)).toEqual(["Board", "Studio"]);
    const region = data.snapshot().document.items.find(item => item.kind === "drawing-region");
    expect(region).toMatchObject({ kind: "drawing-region", pageId: "page-studio-home-v1" });
    const saved = data.scenes.get("scene-studio-home-v1")!;
    expect(saved.elements[0]).toMatchObject({ type: "freedraw", points: [[0, 0], [30, 15], [60, 40]], pressures: [0.3, 0.65, 0.8] });
    view.unmount();
    render(<StudioHomeBoard onOpenBoard={() => {}} />); await ready();
    expect(drawing.elements[0].id).toBe("stroke-one");
  });

  it("retains failed saves and blocks expanding until retry persists the visible ink", async () => {
    const data = fixture(); data.failSave(true);
    const open = vi.fn(); render(<StudioHomeBoard onOpenBoard={open} />);
    await ready(); await stroke();
    await act(async () => { expect(await flushStudioHomeBoard()).toBe(false); });
    expect(screen.getByRole("alert")).toHaveTextContent(/not saved/i);
    fireEvent.click(screen.getByRole("button", { name: "Open full Board" }));
    await act(async () => { await Promise.resolve(); });
    expect(open).not.toHaveBeenCalled(); expect(drawing.elements[0].id).toBe("stroke-one");
    data.failSave(false); fireEvent.click(screen.getByRole("button", { name: "Retry save" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(data.scenes.get("scene-studio-home-v1")?.elements).toHaveLength(1);
    expect(data.snapshot().document.items).toHaveLength(1);
  });

  it("never replaces a corrupt existing Studio scene with a fresh empty one", async () => {
    const data = fixture(true); data.failLoad();
    render(<StudioHomeBoard onOpenBoard={() => {}} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not be loaded/i);
    expect(screen.queryByLabelText("Test drawing engine")).not.toBeInTheDocument();
    expect(data.changes).toEqual([]);
    expect(data.scenes.get("scene-studio-home-v1")?.elements).toHaveLength(1);
  });

  it("retains an unfinished typed note across remount and blocks leaving until it is saved or canceled", async () => {
    fixture();
    const view = render(<StudioHomeBoard onOpenBoard={() => {}} />); await ready();
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Note text" }), { target: { value: "Still writing this" } });
    await act(async () => { expect(await flushStudioHomeBoard()).toBe(false); });
    view.unmount();
    render(<StudioHomeBoard onOpenBoard={() => {}} />); await ready();
    expect(screen.getByRole("textbox", { name: "Note text" })).toHaveValue("Still writing this");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => { expect(await flushStudioHomeBoard()).toBe(true); });
  });

  it("does not discard a typed draft when Add note is tapped again", async () => {
    fixture(); render(<StudioHomeBoard onOpenBoard={() => {}} />); await ready();
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Note text" }), { target: { value: "Keep this draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(screen.getByRole("textbox", { name: "Note text" })).toHaveValue("Keep this draft");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  });

  it("adds user-entered notes through the global keyboard and undoes without erasing older ink", async () => {
    const data = fixture(true);
    render(<><TouchKeyboard /><StudioHomeBoard onOpenBoard={() => {}} /></>); await ready();
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    const input = screen.getByRole("textbox", { name: "Note text" });
    fireEvent.focusIn(input);
    expect(await screen.findByRole("region", { name: "On-screen keyboard" })).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "Buy paint\nfor Saturday" } });
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Note text" })).not.toBeInTheDocument());
    await act(async () => { await flushStudioHomeBoard(); });
    expect(data.scenes.get("scene-studio-home-v1")?.elements.find(element => element.type === "text")?.text).toBe("Buy paint\nfor Saturday");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await act(async () => { await flushStudioHomeBoard(); });
    expect(data.scenes.get("scene-studio-home-v1")?.elements.filter(element => !element.isDeleted).map(element => element.id)).toEqual(["stroke-one"]);
  });
});
