import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type JSX,
  type Ref,
  type ReactNode
} from "react";
import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawElbowArrowElement,
  FileId,
  FixedPointBinding,
  PointBinding
} from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFileData, BinaryFiles, DataURL, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  boardSceneDocumentV1Schema,
  boardSceneFontFamilySchema,
  type BoardSceneAppState,
  type BoardSceneDocumentV1
} from "../../../shared/board";
import type { ShellApi } from "../../../shared/contracts";
import { createBoardSceneController } from "./boardSceneController";
import { createBoardSceneCapture } from "./boardSceneCapture";
import { attachImmediateInk } from "./immediateInk";
import "./board.css";

declare global {
  interface Window { EXCALIDRAW_ASSET_PATH?: string | string[] }
}

// Use the font assets shipped with WallTouch, including thumbnail exports.
// Set this before the drawing package initializes its font registry.
window.EXCALIDRAW_ASSET_PATH = new URL("./excalidraw/", document.baseURI).href;

async function loadExcalidraw() {
  await import("@excalidraw/excalidraw/index.css");
  const module = await import("@excalidraw/excalidraw");
  return { default: module.Excalidraw };
}

const Excalidraw = lazy(loadExcalidraw);
// Excalidraw compares tools by identity. Recreating this object on each autosave
// update defeats its memoization and feeds onChange back into the parent.
const drawingUIOptions = { canvasActions: { loadScene: false, saveToActiveFile: false, export: false }, tools: { image: false } } as const;

export function BoardModuleLoading(): JSX.Element {
  return <div className="board-canvas__module-loading" role="status" aria-live="polite">Loading drawing tools…</div>;
}

interface BoardModuleErrorBoundaryProps {
  readonly children: ReactNode;
  readonly onRetry: () => void;
}

interface BoardModuleErrorBoundaryState {
  readonly failed: boolean;
}

export class BoardModuleErrorBoundary extends Component<BoardModuleErrorBoundaryProps, BoardModuleErrorBoundaryState> {
  public state: BoardModuleErrorBoundaryState = { failed: false };

  public static getDerivedStateFromError(): BoardModuleErrorBoundaryState {
    return { failed: true };
  }

  private readonly retry = (): void => {
    this.props.onRetry();
    this.setState({ failed: false });
  };

  public render(): ReactNode {
    if (this.state.failed) {
      return (
        <div className="board-canvas__notice board-canvas__module-error" role="alert">
          <span>Drawing tools could not be loaded. Check the connection and try again.</span>
          <button type="button" onClick={this.retry}>Retry drawing tools</button>
        </div>
      );
    }
    return this.props.children;
  }
}

type BoardCanvasApi = Pick<ShellApi, "getBoardScene" | "saveBoardScene" | "flushBoard" | "retryBoard" | "exportBoardImage">;

export interface BoardCanvasProps {
  readonly sceneId: string;
  readonly initialTool?: "freedraw";
  readonly api: BoardCanvasApi;
  readonly onDone: () => void | Promise<void>;
  readonly registerBeforeLeave?: (handler: () => Promise<boolean>) => () => void;
  readonly rootRef?: Ref<HTMLElement>;
  readonly leaving?: boolean;
  readonly leaveError?: string | null;
}

const boardMediaIdPattern = /^[a-f0-9]{64}$/;
const supportedTools = new Set(["selection", "rectangle", "diamond", "ellipse", "line", "arrow", "freedraw", "text", "image", "frame", "hand"]);
const supportedImageMimeTypes = new Set(["image/png", "image/jpeg", "image/gif", "image/svg+xml", "image/webp", "image/bmp"]);
type BoardCanvasMode = "selection" | "freedraw" | "hand";
interface BoardCanvasModeOverride {
  readonly sceneId: string | null;
  readonly mode: BoardCanvasMode | null;
}

interface BoardCanvasSnapshot {
  readonly sceneId: string;
  readonly elements: readonly ExcalidrawElement[];
  readonly appState: AppState;
  readonly files: BinaryFiles;
}

function canvasModeForTool(type: string | undefined): BoardCanvasMode | null {
  return type === "selection" || type === "freedraw" || type === "hand" ? type : null;
}

export function BoardCanvas({ sceneId, initialTool, api, onDone, registerBeforeLeave, rootRef, leaving = false, leaveError }: BoardCanvasProps): JSX.Element {
  const controller = useMemo(() => createBoardSceneController({
    loadScene: api.getBoardScene,
    saveScene: api.saveBoardScene,
    flushBoard: api.flushBoard,
    retryBoard: api.retryBoard
  }), [api]);
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  const excalidrawApi = useRef<ExcalidrawImperativeAPI | null>(null);
  const inkHost = useRef<HTMLDivElement>(null);
  const inkCanvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!inkHost.current || !inkCanvas.current) return;
    return attachImmediateInk(inkHost.current, inkCanvas.current, (event) => {
      const current = excalidrawApi.current?.getAppState();
      return {
        enabled: current?.activeTool?.type === "freedraw" && !current.viewModeEnabled && !current.openDialog
          && !(current.penMode && event.pointerType === "touch"),
        color: current?.currentItemStrokeColor ?? "#1e1e1e",
        width: (current?.currentItemStrokeWidth ?? 2) * 4.25 * (current?.zoom?.value ?? 1),
        opacity: (current?.currentItemOpacity ?? 100) / 100
      };
    });
  }, [sceneId, leaving]);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [modeOverride, setModeOverride] = useState<BoardCanvasModeOverride | null>(null);
  const [capturePending, setCapturePending] = useState(false);
  const capture = useMemo(() => createBoardSceneCapture<BoardCanvasSnapshot>(
    controller,
    (snapshot) => serializeExcalidrawScene(snapshot.sceneId, snapshot.elements, snapshot.appState, snapshot.files),
    setCapturePending
  ), [controller]);
  const loadedMode = initialTool ?? (state.scene
    ? canvasModeForTool(state.scene.appState.activeTool?.type) ?? (state.scene.appState.activeTool ? null : "selection")
    : "selection");
  const mode = modeOverride?.sceneId === state.sceneId ? modeOverride.mode : loadedMode;

  useEffect(() => {
    void capture.select(sceneId);
  }, [capture, sceneId]);

  useEffect(() => () => {
    void capture.flush();
  }, [capture]);

  useEffect(() => registerBeforeLeave?.(capture.flush), [capture, registerBeforeLeave]);

  const onInitialize = useCallback((nextApi: ExcalidrawImperativeAPI): void => {
    excalidrawApi.current = nextApi;
  }, []);

  const onChange = useCallback((elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles): void => {
    const loadedState = controller.getState();
    const loadedSceneId = loadedState.sceneId;
    if (!loadedSceneId || !loadedState.scene) return;
    const nextMode = canvasModeForTool(appState.activeTool?.type);
    setModeOverride((current) => current?.sceneId === loadedSceneId && current.mode === nextMode
      ? current : { sceneId: loadedSceneId, mode: nextMode });
    capture.queue({ sceneId: loadedSceneId, elements, appState, files });
    setActionMessage(null);
  }, [capture, controller]);

  const selectTool = (type: BoardCanvasMode): void => {
    setModeOverride({ sceneId: state.sceneId, mode: type });
    excalidrawApi.current?.updateScene({ appState: { activeTool: { type, customType: null, locked: false, lastActiveTool: null } } });
  };

  const finish = async (): Promise<void> => {
    if (await capture.flush()) await onDone();
  };

  const exportImage = async (format: "png" | "svg"): Promise<void> => {
    const currentApi = excalidrawApi.current;
    if (!currentApi) return;
    setActionMessage(`Preparing ${format.toUpperCase()}…`);
    try {
      const module = await import("@excalidraw/excalidraw");
      const options = {
        elements: currentApi.getSceneElements().filter((element) => !element.isDeleted),
        appState: currentApi.getAppState(),
        files: currentApi.getFiles()
      };
      const bytes = format === "png"
        ? new Uint8Array(await (await module.exportToBlob({ ...options, mimeType: "image/png" })).arrayBuffer())
        : new TextEncoder().encode((await module.exportToSvg(options)).outerHTML);
      const result = await api.exportBoardImage(format, bytes);
      setActionMessage(result.status === "saved" ? `${format.toUpperCase()} saved as ${result.filename}.` : result.status === "canceled" ? "Export canceled." : "Export failed. Try again.");
    } catch {
      setActionMessage("Export failed. Try again.");
    }
  };

  const liveMessage = state.status === "loading"
    ? "Loading drawing…"
    : state.status === "saving"
      ? "Saving drawing…"
      : state.unsaved || capturePending
        ? "Changes waiting to save."
        : state.status === "ready"
          ? "Drawing saved."
          : null;

  const modeButton = (label: string, type: BoardCanvasMode): JSX.Element => (
    <button
      type="button"
      aria-pressed={mode === type}
      className={mode === type ? "board-canvas__mode--active" : undefined}
      onClick={() => selectTool(type)}
    >
      {label}
    </button>
  );

  return (
    <section ref={rootRef} inert={leaving} aria-busy={leaving} className="board-canvas" aria-label="Drawing canvas">
      <header className="board-canvas__heading" data-route-swipe-handle>
        <h1>Whiteboard</h1>
        {liveMessage && <p className="board-canvas__save-state" role="status" aria-live="polite">{liveMessage}</p>}
      </header>
      <div className="board-canvas__toolbar" aria-label="Drawing controls">
        <div className="board-canvas__modes" role="group" aria-label="Drawing mode">
          {modeButton("Select", "selection")}
          {modeButton("Draw", "freedraw")}
          {modeButton("Pan", "hand")}
        </div>
        <div className="board-canvas__actions" role="group" aria-label="Drawing actions">
          <button type="button" onClick={() => void exportImage("png")}>PNG</button>
          <button type="button" onClick={() => void exportImage("svg")}>SVG</button>
          <button type="button" className="board-canvas__done" onClick={() => void finish()}>Done</button>
        </div>
      </div>

      {leaveError && <p className="board-canvas__notice" role="alert">{leaveError}</p>}
      {state.status === "load-failed" && (
        <div className="board-canvas__notice" role="alert">
          <span>Drawing could not be loaded. Your structured Board is still available.</span>
          <button type="button" onClick={() => void capture.retry()}>Retry drawing</button>
        </div>
      )}
      {state.status === "save-failed" && (
        <div className="board-canvas__notice" role="alert">
          <span>Drawing not saved. Your changes remain on this canvas.</span>
          <button type="button" onClick={() => void capture.retry()}>Retry save</button>
        </div>
      )}
      {state.status === "serialization-failed" && (
        <div className="board-canvas__notice" role="alert">
          <span>This drawing cannot be saved yet. Your visible changes remain on this canvas.</span>
        </div>
      )}
      {actionMessage && <p className="board-canvas__status" role="status" aria-live="polite">{actionMessage}</p>}

      <div ref={inkHost} className="board-canvas__host" data-testid="board-canvas-host" data-touch-effects-exclude>
        {state.scene && (
          <BoardModuleErrorBoundary onRetry={() => window.location.reload()}>
            <Suspense fallback={<BoardModuleLoading />}>
              <Excalidraw
                initialData={() => createExcalidrawInitialData(initialTool ? {
                  ...state.scene!,
                  appState: { ...state.scene!.appState, activeTool: { type: initialTool } }
                } : state.scene!)}
                onChange={onChange}
                excalidrawAPI={onInitialize}
                UIOptions={drawingUIOptions}
              />
            </Suspense>
          </BoardModuleErrorBoundary>
        )}
        <canvas ref={inkCanvas} className="board-live-ink" aria-hidden="true" />
      </div>
    </section>
  );
}

export async function createExcalidrawInitialData(
  scene: BoardSceneDocumentV1,
  fetchMedia: typeof fetch = fetch
): Promise<{ elements: readonly ExcalidrawElement[]; appState: Partial<AppState>; files: BinaryFiles }> {
  const zoom = typeof scene.appState.zoom === "number" ? { value: scene.appState.zoom } : undefined;
  const { editingTextElementId, ...storedAppState } = scene.appState;
  const files: BinaryFiles = {};
  await Promise.all(scene.imageFileIds.map(async (id) => {
    const response = await fetchMedia(`walltouch-media://board/${id}`);
    if (!response.ok) throw new Error(`Board image ${id} could not be loaded.`);
    const mimeType = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
    if (!mimeType || !supportedImageMimeTypes.has(mimeType)) throw new Error(`Board image ${id} has an unsupported type.`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const chunks: string[] = [];
    for (let offset = 0; offset < bytes.length; offset += 8_192) {
      chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8_192)));
    }
    files[id] = {
      id: id as FileId,
      mimeType: mimeType as BinaryFileData["mimeType"],
      dataURL: `data:${mimeType};base64,${btoa(chunks.join(""))}` as DataURL,
      created: Date.parse(scene.updatedAt)
    };
  }));
  const editingTextElement = editingTextElementId
    ? scene.elements.find((element) => element.id === editingTextElementId && element.type === "text") ?? null
    : null;
  return {
    elements: scene.elements as unknown as readonly ExcalidrawElement[],
    appState: { ...storedAppState, editingTextElement, zoom } as Partial<AppState>,
    files
  };
}

export function serializeExcalidrawScene(sceneId: string, elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles): BoardSceneDocumentV1 | null {
  const candidate = {
    version: 1,
    sceneId,
    elements: elements.map(serializeElement),
    appState: serializeAppState(appState),
    imageFileIds: Object.keys(files).filter((id) => boardMediaIdPattern.test(id)),
    updatedAt: new Date().toISOString()
  };
  const result = boardSceneDocumentV1Schema.safeParse(candidate);
  return result.success ? result.data : null;
}

function serializeElement(element: ExcalidrawElement): Record<string, unknown> {
  const serialized: Record<string, unknown> = {
    id: element.id,
    type: element.type,
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
    angle: element.angle,
    strokeColor: element.strokeColor,
    backgroundColor: element.backgroundColor,
    fillStyle: element.fillStyle,
    strokeWidth: element.strokeWidth,
    strokeStyle: element.strokeStyle,
    roughness: element.roughness,
    opacity: element.opacity,
    groupIds: [...element.groupIds],
    frameId: element.frameId,
    seed: element.seed,
    version: element.version,
    versionNonce: element.versionNonce,
    isDeleted: element.isDeleted,
    boundElements: element.boundElements ? [...element.boundElements] : null,
    updated: element.updated,
    locked: element.locked,
    index: element.index,
    link: element.link,
    roundness: element.roundness
  };

  if (element.type === "line" || element.type === "arrow") {
    serialized.points = element.points.map((point) => [point[0], point[1]]);
    serialized.lastCommittedPoint = element.lastCommittedPoint ? [element.lastCommittedPoint[0], element.lastCommittedPoint[1]] : null;
    serialized.startBinding = serializeBinding(element.startBinding);
    serialized.endBinding = serializeBinding(element.endBinding);
    serialized.startArrowhead = element.startArrowhead;
    serialized.endArrowhead = element.endArrowhead;
    if (element.type === "arrow") {
      const arrow = element as ExcalidrawArrowElement;
      serialized.elbowed = arrow.elbowed;
      if (arrow.elbowed) {
        const elbowArrow = arrow as ExcalidrawElbowArrowElement;
        serialized.fixedSegments = elbowArrow.fixedSegments?.map((segment) => ({
          start: [segment.start[0], segment.start[1]],
          end: [segment.end[0], segment.end[1]],
          index: segment.index
        })) ?? null;
        serialized.startIsSpecial = elbowArrow.startIsSpecial;
        serialized.endIsSpecial = elbowArrow.endIsSpecial;
      }
    }
  } else if (element.type === "freedraw") {
    serialized.points = element.points.map((point) => [point[0], point[1]]);
    serialized.pressures = [...element.pressures];
    serialized.simulatePressure = element.simulatePressure;
    serialized.lastCommittedPoint = element.lastCommittedPoint ? [element.lastCommittedPoint[0], element.lastCommittedPoint[1]] : null;
  } else if (element.type === "text") {
    serialized.text = element.text;
    serialized.originalText = element.originalText;
    serialized.fontSize = element.fontSize;
    serialized.fontFamily = element.fontFamily;
    serialized.textAlign = element.textAlign;
    serialized.verticalAlign = element.verticalAlign;
    serialized.containerId = element.containerId;
    serialized.autoResize = element.autoResize;
    serialized.lineHeight = element.lineHeight;
  } else if (element.type === "image" && element.fileId && boardMediaIdPattern.test(element.fileId)) {
    serialized.fileId = element.fileId;
    serialized.status = element.status;
    serialized.scale = element.scale;
    serialized.crop = element.crop;
  } else if (element.type === "frame") {
    serialized.name = element.name;
  }
  return serialized;
}

function serializeBinding(binding: PointBinding | FixedPointBinding | null): Record<string, unknown> | null {
  if (!binding) return null;
  return {
    elementId: binding.elementId,
    focus: binding.focus,
    gap: binding.gap,
    ...(Object.prototype.hasOwnProperty.call(binding, "fixedPoint") ? { fixedPoint: (binding as FixedPointBinding).fixedPoint } : {})
  };
}

function serializeAppState(appState: Partial<AppState>): BoardSceneAppState {
  const activeType = appState.activeTool && supportedTools.has(appState.activeTool.type) ? appState.activeTool.type : "selection";
  return {
    viewBackgroundColor: appState.viewBackgroundColor,
    scrollX: appState.scrollX,
    scrollY: appState.scrollY,
    zoom: appState.zoom?.value,
    theme: appState.theme,
    gridSize: appState.gridSize ?? undefined,
    selectedElementIds: appState.selectedElementIds,
    editingTextElementId: appState.editingTextElement?.id ?? null,
    currentItemStrokeColor: appState.currentItemStrokeColor,
    currentItemBackgroundColor: appState.currentItemBackgroundColor,
    currentItemFillStyle: appState.currentItemFillStyle,
    currentItemStrokeWidth: appState.currentItemStrokeWidth,
    currentItemStrokeStyle: appState.currentItemStrokeStyle,
    currentItemRoughness: appState.currentItemRoughness,
    currentItemOpacity: appState.currentItemOpacity,
    currentItemFontFamily: boardSceneFontFamilySchema.safeParse(appState.currentItemFontFamily).data,
    currentItemFontSize: appState.currentItemFontSize,
    currentItemTextAlign: appState.currentItemTextAlign === "center" || appState.currentItemTextAlign === "right" ? appState.currentItemTextAlign : "left",
    currentItemStartArrowhead: appState.currentItemStartArrowhead,
    currentItemEndArrowhead: appState.currentItemEndArrowhead,
    activeTool: { type: activeType as BoardSceneAppState["activeTool"] extends { type: infer T } ? T : never }
  };
}
