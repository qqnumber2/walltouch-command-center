import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardSceneDocumentV1, BoardSnapshot } from "../../../shared/board";
import type { ShellApi } from "../../../shared/contracts";
import { BoardService } from "../../../main/boardService";

const updateScene = vi.fn();
const exportToBlob = vi.fn();
const exportToSvg = vi.fn();
let excalidrawProps: Record<string, unknown> | null = null;

vi.mock("@excalidraw/excalidraw", () => ({
  Excalidraw: (props: Record<string, unknown>) => {
    excalidrawProps = props;
    const initialize = props.excalidrawAPI as ((api: { updateScene: typeof updateScene; getSceneElements: () => unknown[]; getAppState: () => Record<string, unknown>; getFiles: () => Record<string, unknown> }) => void) | undefined;
    initialize?.({ updateScene, getSceneElements: () => [], getAppState: () => ({}), getFiles: () => ({}) });
    return <div data-testid="excalidraw-surface">Drawing surface</div>;
  },
  exportToBlob,
  exportToSvg
}));

import {
  BoardCanvas,
  BoardModuleErrorBoundary,
  BoardModuleLoading,
  createExcalidrawInitialData,
  serializeExcalidrawScene
} from "./BoardCanvas";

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
const loadedScene: BoardSceneDocumentV1 = {
  version: 1,
  sceneId: "scene-one",
  elements: [],
  appState: {},
  imageFileIds: [],
  updatedAt: timestamp
};
const mediaId = "a".repeat(64);

function elementBase(id: string, type: string) {
  return {
    id,
    type,
    x: 10,
    y: 20,
    width: 120,
    height: 80,
    angle: 0,
    strokeColor: "#1e1e1e",
    backgroundColor: "transparent",
    fillStyle: "hachure",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    seed: 1,
    version: 1,
    versionNonce: 2,
    isDeleted: false,
    boundElements: null,
    updated: 1_788_369_600_000,
    locked: false,
    roundness: null,
    index: "a0",
    link: null
  };
}

function api(overrides: Partial<Pick<ShellApi, "getBoardScene" | "saveBoardScene" | "flushBoard" | "retryBoard" | "exportBoardImage">> = {}) {
  return {
    getBoardScene: vi.fn(async () => ({ status: "loaded", scene: loadedScene } as const)),
    saveBoardScene: vi.fn(async () => ({ status: "saved", snapshot } as const)),
    flushBoard: vi.fn(async () => ({ status: "flushed", snapshot } as const)),
    retryBoard: vi.fn(async () => ({ status: "flushed", snapshot } as const)),
    exportBoardImage: vi.fn(async (format: "png" | "svg") => ({ status: "saved", format, filename: `board.${format}` } as const)),
    ...overrides
  };
}

describe("BoardCanvas", () => {
  it("keeps scene traversal out of stroke callbacks and autosaves only the latest points", async () => {
    const boardApi = api();
    render(<BoardCanvas sceneId="scene-one" api={boardApi} onDone={vi.fn()} />);
    await screen.findByTestId("excalidraw-surface");
    vi.useFakeTimers();
    let pointReads = 0;
    let points = [[0, 0], [20, 15]];
    const stroke = {
      ...elementBase("stroke-one", "freedraw"),
      get points() { pointReads++; return points; },
      pressures: [], simulatePressure: true, lastCommittedPoint: null
    };
    const change = excalidrawProps!.onChange as (elements: unknown[], appState: object, files: object) => void;
    act(() => {
      for (let frame = 0; frame < 60; frame++) {
        points = [[0, 0], [frame, 15]];
        change([stroke], { activeTool: { type: "freedraw" } }, {});
      }
    });
    expect(pointReads).toBe(0);
    expect(screen.getByRole("status")).toHaveTextContent("Changes waiting to save");
    await act(async () => { await vi.advanceTimersByTimeAsync(649); });
    expect(boardApi.saveBoardScene).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(pointReads).toBe(1);
    expect(boardApi.saveBoardScene).toHaveBeenCalledTimes(1);
    expect(boardApi.saveBoardScene).toHaveBeenCalledWith(expect.objectContaining({
      elements: [expect.objectContaining({ points: [[0, 0], [59, 15]] })]
    }));
  });

  it("drains the latest queued stroke before a leave save finishes", async () => {
    let resolveSave!: (value: unknown) => void;
    const boardApi = api({ saveBoardScene: vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSave = resolve; }))
      .mockResolvedValue({ status: "saved", snapshot }) });
    let leave!: () => Promise<boolean>;
    render(<BoardCanvas sceneId="scene-one" api={boardApi} onDone={vi.fn()} registerBeforeLeave={(handler) => { leave = handler; return () => {}; }} />);
    await screen.findByTestId("excalidraw-surface");
    const change = excalidrawProps!.onChange as (elements: unknown[], appState: object, files: object) => void;
    act(() => change([elementBase("rect-one", "rectangle")], { scrollX: 1 }, {}));
    await act(async () => {
      const leaving = leave();
      change([elementBase("rect-one", "rectangle")], { scrollX: 42 }, {});
      resolveSave({ status: "saved", snapshot });
      expect(await leaving).toBe(true);
    });
    expect(boardApi.saveBoardScene).toHaveBeenCalledTimes(2);
    expect(boardApi.saveBoardScene).toHaveBeenLastCalledWith(expect.objectContaining({ appState: expect.objectContaining({ scrollX: 42 }) }));
  });

  it("blocks departure when a newer queued edit is invalid during a save", async () => {
    let resolveSave!: (value: unknown) => void;
    const boardApi = api({ saveBoardScene: vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSave = resolve; })) });
    let leave!: () => Promise<boolean>;
    render(<BoardCanvas sceneId="scene-one" api={boardApi} onDone={vi.fn()} registerBeforeLeave={(handler) => { leave = handler; return () => {}; }} />);
    await screen.findByTestId("excalidraw-surface");
    const change = excalidrawProps!.onChange as (elements: unknown[], appState: object, files: object) => void;
    act(() => change([elementBase("rect-one", "rectangle")], {}, {}));
    await act(async () => {
      const leaving = leave();
      change([elementBase("unsupported", "iframe")], {}, {});
      resolveSave({ status: "saved", snapshot });
      expect(await leaving).toBe(false);
    });
    expect(screen.getByRole("alert")).toHaveTextContent("cannot be saved");
    expect(boardApi.saveBoardScene).toHaveBeenCalledTimes(1);
  });

  it("commits a queued edit before loading a newly selected scene", async () => {
    const boardApi = api({ getBoardScene: vi.fn(async (sceneId: string) => ({ status: "loaded", scene: { ...loadedScene, sceneId } } as const)) });
    const onDone = vi.fn();
    const { rerender } = render(<BoardCanvas sceneId="scene-one" api={boardApi} onDone={onDone} />);
    await screen.findByTestId("excalidraw-surface");
    act(() => {
      (excalidrawProps!.onChange as (elements: unknown[], appState: object, files: object) => void)([elementBase("rect-one", "rectangle")], { scrollX: 23 }, {});
    });
    await act(async () => { rerender(<BoardCanvas sceneId="scene-two" api={boardApi} onDone={onDone} />); });
    expect(boardApi.saveBoardScene).toHaveBeenCalledWith(expect.objectContaining({ sceneId: "scene-one", appState: expect.objectContaining({ scrollX: 23 }) }));
    expect(boardApi.getBoardScene).toHaveBeenLastCalledWith("scene-two");
    expect(vi.mocked(boardApi.saveBoardScene).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(boardApi.getBoardScene).mock.invocationCallOrder[1]!);
  });

  it("registers a leave barrier that saves pending drawing edits and keeps a failed scene mounted", async () => {
    const canvasApi = api();
    vi.mocked(canvasApi.saveBoardScene).mockResolvedValueOnce({ status: "rejected", reason: "write-failed", snapshot } as never);
    let leave!: () => Promise<boolean>;
    const onDone = vi.fn();
    render(<BoardCanvas sceneId="scene-one" api={canvasApi} onDone={onDone} registerBeforeLeave={(handler) => { leave = handler; return () => {}; }} />);
    await screen.findByTestId("excalidraw-surface");
    await act(async () => {
      (excalidrawProps!.onChange as (elements: unknown[], appState: object, files: object) => void)([elementBase("rect-one", "rectangle")], {}, {});
    });
    await act(async () => { expect(await leave()).toBe(false); });
    expect(screen.getByTestId("excalidraw-surface")).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("Drawing not saved");
    await act(async () => { expect(await leave()).toBe(true); });
    expect(canvasApi.saveBoardScene).toHaveBeenLastCalledWith(expect.objectContaining({ elements: [expect.objectContaining({ id: "rect-one" })] }));
    expect(onDone).not.toHaveBeenCalled();
  });

  beforeEach(() => {
    excalidrawProps = null;
    updateScene.mockReset();
    exportToBlob.mockReset();
    exportToSvg.mockReset();
  });

  afterEach(() => vi.useRealTimers());

  it.each([
    "Recipe: https://example.com/soup",
    "Photos: C:\\Pictures\\Summer",
    "file:///C:/Recipes/soup.txt",
    "Wi-Fi password=sample-only",
    "API key: sample-only",
    "  First line\n\n    Indented second line  \n",
    ""
  ])("preserves personal drawing text verbatim through save and restoration: %j", async (content) => {
    const text = {
      ...elementBase("text-one", "text"), text: content, originalText: content,
      fontSize: 24, fontFamily: 1, textAlign: "left", verticalAlign: "top",
      containerId: null, autoResize: true, lineHeight: 1.25
    };
    const frame = { ...elementBase("frame-one", "frame"), name: content };
    const serialized = serializeExcalidrawScene("scene-one", [text, frame] as never, {} as never, {});

    expect(serialized).not.toBeNull();
    const restored = await createExcalidrawInitialData(serialized!);
    expect(restored.elements?.[0]).toMatchObject({ text: content, originalText: content });
    expect(restored.elements?.[1]).toMatchObject({ name: content });
  });

  it("preserves generated drawing identifiers beginning with underscore or hyphen", () => {
    const rectangle = { ...elementBase("_shape", "rectangle"), groupIds: ["-group"], frameId: "_frame", boundElements: [{ id: "-arrow", type: "arrow" }] };
    const serialized = serializeExcalidrawScene("scene-one", [rectangle] as never, { selectedElementIds: { _shape: true } } as never, {});
    expect(serialized?.elements[0]).toMatchObject({ id: "_shape", groupIds: ["-group"], frameId: "_frame", boundElements: [{ id: "-arrow", type: "arrow" }] });
    expect(serialized?.appState.selectedElementIds).toEqual({ _shape: true });
  });

  it("announces that the drawing module itself is loading", () => {
    render(<BoardModuleLoading />);

    expect(screen.getByRole("status")).toHaveTextContent("Loading drawing tools");
  });

  it("surfaces a dynamic module failure with an actionable retry", async () => {
    const user = userEvent.setup();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let shouldThrow = true;
    const retry = vi.fn(() => { shouldThrow = false; });
    const Module = () => {
      if (shouldThrow) throw new Error("chunk unavailable");
      return <div>Drawing tools ready</div>;
    };

    render(<BoardModuleErrorBoundary onRetry={retry}><Module /></BoardModuleErrorBoundary>);
    expect(screen.getByRole("alert")).toHaveTextContent("Drawing tools could not be loaded");
    await user.click(screen.getByRole("button", { name: "Retry drawing tools" }));

    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Drawing tools ready")).toBeVisible();
    consoleError.mockRestore();
  });

  it("announces loading accessibly before the selected scene resolves", () => {
    const pending = new Promise<never>(() => undefined);

    render(<BoardCanvas sceneId="scene-one" api={api({ getBoardScene: vi.fn(() => pending) })} onDone={vi.fn()} />);

    expect(screen.getByRole("status")).toHaveTextContent("Loading drawing");
    expect(screen.getByLabelText("Drawing canvas")).toBeInTheDocument();
  });

  it("shows a dedicated whiteboard heading, save state, and drawing actions", async () => {
    render(<BoardCanvas sceneId="scene-one" api={api()} onDone={vi.fn()} />);

    expect(await screen.findByTestId("excalidraw-surface")).toBeVisible();
    for (const name of ["Select", "Draw", "Pan", "Done", "PNG", "SVG"]) {
      expect(screen.getByRole("button", { name })).toBeVisible();
    }
    expect(screen.getByRole("heading", { name: "Whiteboard" })).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("Drawing saved.");
    expect(screen.getByTestId("board-canvas-host")).toBeVisible();
    expect(excalidrawProps?.UIOptions).toEqual(expect.objectContaining({ tools: { image: false } }));
  });

  it.each([
    ["Select", "selection"],
    ["Draw", "freedraw"],
    ["Pan", "hand"]
  ] as const)("maps %s to the Excalidraw %s tool", async (control, tool) => {
    const user = userEvent.setup();
    render(<BoardCanvas sceneId="scene-one" api={api()} onDone={vi.fn()} />);
    await screen.findByTestId("excalidraw-surface");

    await user.click(screen.getByRole("button", { name: control }));

    expect(updateScene).toHaveBeenCalledWith({ appState: { activeTool: expect.objectContaining({ type: tool }) } });
    expect(screen.getByRole("button", { name: control })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: control })).toHaveClass("board-canvas__mode--active");
  });

  it("flushes before Done returns to the structured Board", async () => {
    const user = userEvent.setup();
    const boardApi = api();
    const onDone = vi.fn();
    render(<BoardCanvas sceneId="scene-one" api={boardApi} onDone={onDone} />);
    await screen.findByTestId("excalidraw-surface");

    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(boardApi.flushBoard).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("exports PNG and SVG bytes only after their explicit actions", async () => {
    const user = userEvent.setup();
    const boardApi = api();
    exportToBlob.mockResolvedValue(new Blob([Uint8Array.from([1, 2, 3])], { type: "image/png" }));
    exportToSvg.mockResolvedValue(Object.assign(document.createElementNS("http://www.w3.org/2000/svg", "svg"), { outerHTML: "<svg><path /></svg>" }));
    render(<BoardCanvas sceneId="scene-one" api={boardApi} onDone={vi.fn()} />);
    await screen.findByTestId("excalidraw-surface");

    expect(exportToBlob).not.toHaveBeenCalled();
    expect(exportToSvg).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "PNG" }));
    await user.click(screen.getByRole("button", { name: "SVG" }));

    expect(exportToBlob).toHaveBeenCalledTimes(1);
    expect(exportToSvg).toHaveBeenCalledTimes(1);
    expect(boardApi.exportBoardImage).toHaveBeenNthCalledWith(1, "png", Uint8Array.from([1, 2, 3]));
    expect(Array.from(vi.mocked(boardApi.exportBoardImage).mock.calls[1]?.[1] ?? [])).toEqual(Array.from(new TextEncoder().encode("<svg></svg>")));
  });

  it("keeps the canvas visible and offers Retry save after autosave fails", async () => {
    vi.useFakeTimers();
    const boardApi = api({
      saveBoardScene: vi.fn()
        .mockResolvedValueOnce({ status: "rejected", reason: "write-failed", snapshot })
        .mockResolvedValueOnce({ status: "saved", snapshot })
    });
    render(<BoardCanvas sceneId="scene-one" api={boardApi} onDone={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByTestId("excalidraw-surface")).toBeVisible();

    act(() => {
      const onChange = excalidrawProps?.onChange as ((elements: unknown[], appState: Record<string, unknown>, files: Record<string, unknown>) => void);
      onChange([], { scrollX: 12 }, {});
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });

    expect(screen.getByRole("alert")).toHaveTextContent("Drawing not saved");
    expect(screen.getByTestId("excalidraw-surface")).toBeVisible();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry save" }));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument();
  });

  it("persists the pressure data required to restore real freehand strokes", async () => {
    vi.useFakeTimers();
    const boardApi = api();
    render(<BoardCanvas sceneId="scene-one" api={boardApi} onDone={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    const stroke = {
      id: "stroke-one",
      type: "freedraw",
      x: 10,
      y: 20,
      width: 40,
      height: 30,
      angle: 0,
      strokeColor: "#1e1e1e",
      backgroundColor: "transparent",
      fillStyle: "hachure",
      strokeWidth: 2,
      strokeStyle: "solid",
      roughness: 1,
      opacity: 100,
      groupIds: [],
      frameId: null,
      seed: 1,
      version: 1,
      versionNonce: 2,
      isDeleted: false,
      boundElements: null,
      updated: 1_788_369_600_000,
      locked: false,
      roundness: null,
      index: "a0",
      link: null,
      points: [[0, 0], [20, 15]],
      pressures: [0.25, 0.75],
      simulatePressure: false,
      lastCommittedPoint: null
    };

    act(() => {
      const onChange = excalidrawProps?.onChange as ((elements: unknown[], appState: Record<string, unknown>, files: Record<string, unknown>) => void);
      onChange([stroke], { scrollX: 0, scrollY: 0 }, {});
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });

    expect(vi.mocked(boardApi.saveBoardScene)).toHaveBeenCalledWith(expect.objectContaining({
      elements: [expect.objectContaining({ pressures: [0.25, 0.75], simulatePressure: false })]
    }));
  });

  it("marks serialization failure as unsaved and refuses to leave on Done", async () => {
    const user = userEvent.setup();
    const boardApi = api();
    const onDone = vi.fn();
    render(<BoardCanvas sceneId="scene-one" api={boardApi} onDone={onDone} />);
    await screen.findByTestId("excalidraw-surface");

    act(() => {
      const onChange = excalidrawProps?.onChange as ((elements: unknown[], appState: Record<string, unknown>, files: Record<string, unknown>) => void);
      onChange([{ ...elementBase("unsafe-one", "iframe") }], { scrollX: 0 }, {});
    });

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("alert")).toHaveTextContent("cannot be saved");
    expect(onDone).not.toHaveBeenCalled();
    expect(boardApi.flushBoard).not.toHaveBeenCalled();
  });

  it("round-trips restoration-required arrow, frame, font, and zoom fields", () => {
    const arrow = {
      ...elementBase("arrow-one", "arrow"),
      points: [[0, 0], [40, 30]],
      lastCommittedPoint: null,
      startBinding: { elementId: "frame-one", focus: 0, gap: 4, fixedPoint: [0.5, 0] },
      endBinding: null,
      startArrowhead: "circle",
      endArrowhead: "triangle_outline",
      elbowed: true,
      fixedSegments: [{ start: [0, 0], end: [40, 0], index: 1 }],
      startIsSpecial: null,
      endIsSpecial: false
    };
    const frame = { ...elementBase("frame-one", "frame"), name: "Planning frame" };
    const text = {
      ...elementBase("text-one", "text"),
      text: "Nine-font note",
      originalText: "Nine-font note",
      fontSize: 28,
      fontFamily: 9,
      textAlign: "left",
      verticalAlign: "top",
      containerId: null,
      autoResize: true,
      lineHeight: 1.25
    };

    const serialized = serializeExcalidrawScene("scene-one", [arrow, frame, text] as never, {
      zoom: { value: 30 },
      activeTool: { type: "arrow" }
    } as never, {});

    expect(serialized).not.toBeNull();
    expect(serialized?.appState).toMatchObject({ zoom: 30, activeTool: { type: "arrow" } });
    expect(serialized?.elements).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: "arrow-one",
        startArrowhead: "circle",
        endArrowhead: "triangle_outline",
        elbowed: true,
        startBinding: expect.objectContaining({ fixedPoint: [0.5, 0] }),
        fixedSegments: [{ start: [0, 0], end: [40, 0], index: 1 }],
        startIsSpecial: null,
        endIsSpecial: false
      }),
      expect.objectContaining({ id: "frame-one", name: "Planning frame" }),
      expect.objectContaining({ id: "text-one", fontFamily: 9 })
    ]));
  });

  it("serializes only the discrete font families supported by Excalidraw 0.18.1", () => {
    const text = (fontFamily: number) => ({
      ...elementBase(`text-${fontFamily}`, "text"),
      text: "Font note",
      originalText: "Font note",
      fontSize: 28,
      fontFamily,
      textAlign: "left",
      verticalAlign: "top",
      containerId: null,
      autoResize: true,
      lineHeight: 1.25
    });

    for (const fontFamily of [1, 2, 3, 5, 6, 7, 8, 9]) {
      expect(serializeExcalidrawScene("scene-one", [text(fontFamily)] as never, {} as never, {}), `font ${fontFamily}`).not.toBeNull();
    }
    expect(serializeExcalidrawScene("scene-one", [text(4)] as never, {} as never, {})).toBeNull();
    expect(serializeExcalidrawScene("scene-one", [], { currentItemFontFamily: 4 } as never, {})?.appState.currentItemFontFamily).toBeUndefined();
  });

  it("restores accepted Board-owned image files and preserves image metadata", async () => {
    const image = {
      ...elementBase("image-one", "image"),
      fileId: mediaId,
      status: "saved",
      scale: [-1, 1],
      crop: { x: 2, y: 3, width: 20, height: 10, naturalWidth: 40, naturalHeight: 20 }
    };
    const serialized = serializeExcalidrawScene("scene-one", [image] as never, {} as never, {
      [mediaId]: { id: mediaId }
    } as never);
    expect(serialized?.elements[0]).toMatchObject({ fileId: mediaId, status: "saved", scale: [-1, 1], crop: image.crop });

    const fetchMedia = vi.fn(async () => new Response(Uint8Array.from([137, 80, 78, 71]), {
      status: 200,
      headers: { "content-type": "image/png" }
    }));
    const initial = await createExcalidrawInitialData(serialized as BoardSceneDocumentV1, fetchMedia);

    expect(fetchMedia).toHaveBeenCalledWith(`walltouch-media://board/${mediaId}`);
    expect(initial.files[mediaId]).toMatchObject({ id: mediaId, mimeType: "image/png" });
    expect(initial.files[mediaId]?.dataURL).toMatch(/^data:image\/png;base64,/);
  });

  it("restores BMP media accepted by the Board media service", async () => {
    const scene = { ...loadedScene, imageFileIds: [mediaId] };
    const fetchMedia = vi.fn(async () => new Response(Uint8Array.from([0x42, 0x4d, 0, 0]), {
      status: 200,
      headers: { "content-type": "image/bmp" }
    }));

    const initial = await createExcalidrawInitialData(scene, fetchMedia);

    expect(initial.files[mediaId]).toMatchObject({ id: mediaId, mimeType: "image/bmp" });
    expect(initial.files[mediaId]?.dataURL).toMatch(/^data:image\/bmp;base64,/);
  });

  it("keeps serializing the loaded scene after a requested scene switch fails", async () => {
    vi.useFakeTimers();
    const saveBoardScene = vi.fn()
      .mockResolvedValueOnce({ status: "rejected", reason: "write-failed", snapshot })
      .mockResolvedValueOnce({ status: "saved", snapshot });
    const boardApi = api({ saveBoardScene });
    const view = render(<BoardCanvas sceneId="scene-one" api={boardApi} onDone={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });

    act(() => {
      const onChange = excalidrawProps?.onChange as ((elements: unknown[], appState: Record<string, unknown>, files: Record<string, unknown>) => void);
      onChange([], { scrollX: 10 }, {});
    });
    await act(async () => {
      view.rerender(<BoardCanvas sceneId="scene-two" api={boardApi} onDone={vi.fn()} />);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Drawing not saved");

    act(() => {
      const onChange = excalidrawProps?.onChange as ((elements: unknown[], appState: Record<string, unknown>, files: Record<string, unknown>) => void);
      onChange([], { scrollX: 20 }, {});
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });

    expect(saveBoardScene).toHaveBeenLastCalledWith(expect.objectContaining({
      sceneId: "scene-one",
      appState: expect.objectContaining({ scrollX: 20 })
    }));
  });

  it("tracks loaded and internal Excalidraw active-tool changes in the mode controls", async () => {
    const drawingScene: BoardSceneDocumentV1 = {
      ...loadedScene,
      appState: { activeTool: { type: "freedraw" } }
    };
    render(<BoardCanvas
      sceneId="scene-one"
      api={api({ getBoardScene: vi.fn(async () => ({ status: "loaded", scene: drawingScene } as const)) })}
      onDone={vi.fn()}
    />);
    await screen.findByTestId("excalidraw-surface");

    expect(screen.getByRole("button", { name: "Draw" })).toHaveAttribute("aria-pressed", "true");
    act(() => {
      const onChange = excalidrawProps?.onChange as ((elements: unknown[], appState: Record<string, unknown>, files: Record<string, unknown>) => void);
      onChange([], { activeTool: { type: "hand" } }, {});
    });
    expect(screen.getByRole("button", { name: "Pan" })).toHaveAttribute("aria-pressed", "true");

    act(() => {
      const onChange = excalidrawProps?.onChange as ((elements: unknown[], appState: Record<string, unknown>, files: Record<string, unknown>) => void);
      onChange([], { activeTool: { type: "arrow" } }, {});
    });
    for (const name of ["Select", "Draw", "Pan"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("shows an actionable load failure without replacing its surrounding structured Board", async () => {
    const user = userEvent.setup();
    const getBoardScene = vi.fn()
      .mockResolvedValueOnce({ status: "rejected", reason: "corrupt", sceneId: "scene-one" })
      .mockResolvedValueOnce({ status: "loaded", scene: loadedScene });

    render(
      <section aria-label="Structured Board">
        <h1>Household Board</h1>
        <BoardCanvas sceneId="scene-one" api={api({ getBoardScene })} onDone={vi.fn()} />
      </section>
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("Drawing could not be loaded");
    expect(screen.getByRole("heading", { name: "Household Board" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Retry drawing" }));
    expect(await screen.findByTestId("excalidraw-surface")).toBeVisible();
    expect(getBoardScene).toHaveBeenCalledTimes(2);
  });

  it("opens and autosaves a newly registered drawing through the real scene controller and Board service", async () => {
    const drawingSnapshot: BoardSnapshot = {
      ...snapshot,
      document: {
        ...snapshot.document,
        items: [{
          id: "drawing-card",
          pageId: "page-default",
          kind: "drawing-region",
          sceneId: "scene-new",
          rect: { x: 0, y: 0, width: 760, height: 520 },
          zIndex: 0,
          createdAt: timestamp,
          updatedAt: timestamp
        }]
      }
    };
    const saveScene = vi.fn(async () => ({ status: "saved", snapshot: drawingSnapshot } as const));
    const store = {
      initialize: vi.fn(async () => drawingSnapshot),
      snapshot: vi.fn(() => drawingSnapshot),
      mutate: vi.fn(),
      loadScene: vi.fn(async () => ({ status: "rejected", reason: "not-found", sceneId: "scene-new" } as const)),
      saveScene,
      flush: vi.fn(async () => ({ status: "flushed", snapshot: drawingSnapshot } as const)),
      retry: vi.fn(async () => ({ status: "flushed", snapshot: drawingSnapshot } as const))
    };
    const service = new BoardService({
      store,
      references: {
        task: async () => null,
        reminder: async () => null,
        recipe: async () => null,
        hueScene: async () => null,
        spotifyShortcut: async () => null,
        completeTask: vi.fn()
      }
    });
    const boardApi = api({
      getBoardScene: (sceneId) => service.loadScene({ sceneId }),
      saveBoardScene: (scene) => service.saveScene({ scene }),
      flushBoard: () => service.flush(),
      retryBoard: () => service.retry()
    });

    render(<BoardCanvas sceneId="scene-new" api={boardApi} onDone={vi.fn()} />);
    expect(await screen.findByTestId("excalidraw-surface")).toBeVisible();
    vi.useFakeTimers();
    act(() => {
      const onChange = excalidrawProps?.onChange as ((elements: unknown[], appState: Record<string, unknown>, files: Record<string, unknown>) => void);
      onChange([], { scrollX: 12 }, {});
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });

    expect(saveScene).toHaveBeenCalledWith(expect.objectContaining({
      scene: expect.objectContaining({ sceneId: "scene-new", elements: [], appState: expect.objectContaining({ scrollX: 12 }) })
    }));
  });
});
