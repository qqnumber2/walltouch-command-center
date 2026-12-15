import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type JSX } from "react";
import { Eraser, Expand, Pencil, Plus, Undo2 } from "lucide-react";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { BoardModuleErrorBoundary, BoardModuleLoading, createExcalidrawInitialData } from "../../../board/BoardCanvas";
import { retainStudioBoardSession, studioBoardSession } from "./studioBoardSession";
import "./StudioHomeBoard.css";
export { flushStudioHomeBoard } from "./studioBoardSession";

const createDrawingEngine = () => lazy(async () => {
  await import("@excalidraw/excalidraw/index.css");
  return { default: (await import("@excalidraw/excalidraw")).Excalidraw };
});
const InitialDrawingEngine = createDrawingEngine();
const inkColors = [{ name: "Blue", color: "#1745a2" }, { name: "Coral", color: "#d95539" }, { name: "Yellow", color: "#b47b00" }] as const;
const uiOptions = { canvasActions: { loadScene: false, saveToActiveFile: false, export: false, clearCanvas: false, changeViewBackgroundColor: false, toggleTheme: false, saveAsImage: false }, tools: { image: false } } as const;
interface Props {
  onOpenBoard: () => void;
  appearance?: "light" | "dark";
  registerBeforeLeave?: (handler: () => Promise<boolean>) => () => void;
}

export function StudioHomeBoard(props: Props): JSX.Element {
  const api = window.wallTouch;
  if (!api?.getBoard || !api.getBoardScene || !api.saveBoardScene || !api.mutateBoard) {
    return <section className="studio-home-board" data-studio-board aria-label="Studio whiteboard"><p role="alert">The Board is unavailable. Open Board to check its connection.</p><button type="button" onClick={props.onOpenBoard}>Open full Board</button></section>;
  }
  return <StudioBoardEditor {...props} api={api} />;
}

function StudioBoardEditor({ onOpenBoard, registerBeforeLeave, appearance = "light", api }: Props & { api: NonNullable<Window["wallTouch"]> }): JSX.Element {
  const session = useMemo(() => studioBoardSession(api), [api]);
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  const editor = useRef<ExcalidrawImperativeAPI | null>(null);
  const recording = useRef(false);
  const beforeStroke = useRef<readonly ExcalidrawElement[] | null>(null);
  const undo = useRef<Array<readonly ExcalidrawElement[]>>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [ready, setReady] = useState(false);
  const [ink, setInk] = useState<string>(inkColors[0].color);
  const [tool, setTool] = useState<"freedraw" | "eraser">("freedraw");
  const [note, setNote] = useState<string | null>(() => session.getState().noteDraft);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [DrawingEngine, setDrawingEngine] = useState(() => InitialDrawingEngine);
  const addingNote = useRef(false);
  const [noteSaving, setNoteSaving] = useState(false);
  const noteInput = useRef<HTMLTextAreaElement | null>(null);
  const finishTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { void session.load(); return retainStudioBoardSession(api, session); }, [api, session]);
  useEffect(() => registerBeforeLeave?.(session.flush), [registerBeforeLeave, session]);
  const noteOpen = note !== null;
  useEffect(() => { if (noteOpen) noteInput.current?.focus(); }, [noteOpen]);
  useEffect(() => () => { if (finishTimer.current !== null) clearTimeout(finishTimer.current); }, []);

  const initialData = useCallback(async () => {
    const restored = await createExcalidrawInitialData(session.controller.getState().scene!);
    return { ...restored, appState: { ...restored.appState, viewBackgroundColor: "transparent", theme: appearance, activeTool: { type: "freedraw" as const, customType: null, locked: true, lastActiveTool: null }, currentItemStrokeColor: inkColors[0].color, currentItemStrokeWidth: 2, currentItemRoughness: 0 } };
  }, [session, appearance]);
  const initialized = useCallback((value: ExcalidrawImperativeAPI) => { editor.current = value; setReady(true); }, []);
  const captureCurrent = () => {
    const current = editor.current;
    if (current) session.queue({ elements: current.getSceneElementsIncludingDeleted(), appState: current.getAppState(), files: current.getFiles() });
  };
  const changed = useCallback((elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
    // A pointer callback keeps only the newest references. The shared capture
    // serializes later, never cloning/validating the scene for each ink point.
    if (recording.current) session.queue({ elements, appState, files });
  }, [session]);
  const remember = (elements: readonly ExcalidrawElement[]) => {
    undo.current.push(elements);
    if (undo.current.length > 40) undo.current.shift();
    setUndoCount(undo.current.length);
  };
  const startStroke = () => {
    if (!editor.current || beforeStroke.current) return;
    beforeStroke.current = structuredClone(editor.current.getSceneElementsIncludingDeleted());
    recording.current = true;
  };
  const finishStroke = () => {
    if (finishTimer.current !== null) clearTimeout(finishTimer.current);
    // Excalidraw completes its native pointer handler before we capture its
    // final pressure samples and create one Undo entry for the whole contact.
    finishTimer.current = setTimeout(() => {
      finishTimer.current = null;
      const previous = beforeStroke.current;
      beforeStroke.current = null;
      if (previous && editor.current && JSON.stringify(previous) !== JSON.stringify(editor.current.getSceneElementsIncludingDeleted())) {
        remember(previous); captureCurrent(); void session.flush();
      }
      recording.current = false;
    }, 0);
  };
  const chooseInk = (color: string) => {
    setInk(color); setTool("freedraw");
    editor.current?.updateScene({ appState: { currentItemStrokeColor: color } });
    editor.current?.setActiveTool({ type: "freedraw", locked: true });
  };
  const erase = () => { setTool("eraser"); editor.current?.setActiveTool({ type: "eraser" }); };
  const undoLast = () => {
    const previous = undo.current.pop();
    if (!previous || !editor.current) return;
    editor.current.updateScene({ elements: previous, captureUpdate: "NEVER" });
    setUndoCount(undo.current.length); captureCurrent(); void session.flush();
  };
  const editNote = (value: string | null) => { setNote(value); session.setDraft(value); setNoteError(null); };
  const saveNote = async () => {
    if (!note?.trim() || !editor.current || addingNote.current) return;
    addingNote.current = true; setNoteSaving(true);
    try {
      const current = editor.current;
      const { convertToExcalidrawElements } = await import("@excalidraw/excalidraw");
      const previous = structuredClone(current.getSceneElementsIncludingDeleted());
      const appState = current.getAppState();
      const offset = previous.filter(element => element.type === "text" && !element.isDeleted).length % 6 * 28;
      const added = convertToExcalidrawElements([{ type: "text", text: note.trim(), x: -appState.scrollX + 28 + offset, y: -appState.scrollY + 40 + offset, strokeColor: ink, fontSize: 24, fontFamily: 2, textAlign: "left" }]);
      remember(previous);
      current.updateScene({ elements: [...previous, ...added], captureUpdate: "NEVER" });
      editNote(null); captureCurrent(); await session.flush();
    } catch { setNoteError("The note could not be added. Your text is still here; try again."); }
    finally { addingNote.current = false; setNoteSaving(false); }
  };
  const expand = async () => { if (await session.flush()) onOpenBoard(); };
  const failed = state.status === "save-failed" || state.status === "serialization-failed";
  return <section className="studio-home-board" data-studio-board aria-label="Studio whiteboard">
    <button type="button" className="studio-home-board__expand" aria-label="Open full Board" onClick={() => void expand()}><Expand aria-hidden="true" /></button>
    {state.status === "loading" && <p className="studio-home-board__status" role="status">Loading board…</p>}
    {state.status === "load-failed" && <div className="studio-home-board__notice" role="alert"><span>The Studio board could not be loaded. Your saved drawing has not been replaced.</span><button type="button" onClick={() => void session.capture.retry()}>Retry loading</button></div>}
    {failed && <div className="studio-home-board__notice" role="alert"><span>Drawing not saved. Your changes remain here.</span><button type="button" onClick={() => void session.capture.retry()}>Retry save</button></div>}
    {state.draftBlocked && <p className="studio-home-board__notice" role="alert">Save or cancel your note before leaving the board.</p>}
    {/* Stop a new page gesture, but let move/up reach Excalidraw's native
        window listeners so it can paint and finish the current stroke. */}
    <div className="studio-home-board__canvas" inert={noteOpen} data-wt-contact-owner="studio-home-drawing" onPointerDownCapture={startStroke} onPointerUpCapture={finishStroke} onPointerCancelCapture={finishStroke} onLostPointerCapture={finishStroke} onPointerDown={event => event.stopPropagation()} onContextMenu={event => event.preventDefault()}>
      {state.scene && <BoardModuleErrorBoundary onRetry={() => { setReady(false); setDrawingEngine(() => createDrawingEngine()); }}><Suspense fallback={<BoardModuleLoading />}><DrawingEngine initialData={initialData} excalidrawAPI={initialized} onChange={changed} UIOptions={uiOptions} autoFocus={false} handleKeyboardGlobally={false} zenModeEnabled theme={appearance} /></Suspense></BoardModuleErrorBoundary>}
    </div>
    <div className="studio-home-board__toolbar" role="toolbar" aria-label="Whiteboard tools">
      <button type="button" className="studio-home-board__pen" aria-label="Draw with pen" aria-pressed={tool === "freedraw"} disabled={!ready} onClick={() => chooseInk(ink)}><Pencil aria-hidden="true" /></button>
      <div className="studio-home-board__inks" role="group" aria-label="Ink color">{inkColors.map(color => <button type="button" key={color.name} aria-label={`${color.name} ink`} aria-pressed={tool === "freedraw" && ink === color.color} disabled={!ready} onClick={() => chooseInk(color.color)}><span style={{ backgroundColor: color.color }} /></button>)}</div>
      <button type="button" aria-pressed={tool === "eraser"} disabled={!ready} onClick={erase}><Eraser aria-hidden="true" /><span>Eraser</span></button>
      <button type="button" aria-label="Undo" disabled={!ready || undoCount === 0} onClick={undoLast}><Undo2 aria-hidden="true" /><span>Undo</span></button>
      <button type="button" className="studio-home-board__add" aria-label="Add note" disabled={!ready || noteOpen} onClick={() => editNote("")}><Plus aria-hidden="true" /><span>Note</span></button>
    </div>
    {note !== null && <form className="studio-home-board__note" aria-label="Add a board note" onSubmit={event => { event.preventDefault(); void saveNote(); }}><label>Note text<textarea ref={noteInput} aria-label="Note text" value={note} maxLength={1000} rows={4} readOnly={noteSaving} onChange={event => editNote(event.target.value)} /></label>{noteError && <p role="alert">{noteError}</p>}<div><button type="button" disabled={noteSaving} onClick={() => editNote(null)}>Cancel</button><button type="submit" disabled={!note.trim() || noteSaving}>Save note</button></div></form>}
    {!failed && state.status !== "loading" && <p className="studio-home-board__save-state" role="status" aria-live="polite">{state.status === "saving" || state.pending || state.unsaved ? "Saving…" : ready ? "Changes save to Board" : ""}</p>}
  </section>;
}
