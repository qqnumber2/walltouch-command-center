import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX, type PointerEvent as ReactPointerEvent } from "react";
import { Download, Plus, Trash2 } from "lucide-react";
import type {
  BoardItem,
  BoardMutationResult,
  BoardPage,
  BoardRectangle,
  BoardResolvedItemSummary,
  BoardServiceMutationRequest,
  BoardSnapshot
} from "../../../shared/board";
import type { Recipe, ShellApi } from "../../../shared/contracts";
import { Pressable } from "../../shared/interaction/Pressable";
import { BoardCanvas } from "./BoardCanvas";
import { BoardItemCard } from "./BoardItemCard";
import { BoardDrawingPreview } from "./BoardDrawingPreview";
import {
  PORTRAIT_BOARD_WORKSPACE,
  clampBoardMove,
  clampBoardResize,
  createPortraitBoardRectangle,
  promoteBoardItem,
  type BoardPoint
} from "./boardLayout";
import "./board.css";

export type BoardViewApi = Pick<ShellApi,
  "mutateBoard" | "retryBoard" | "exportBoardBundle" |
  "getBoardScene" | "saveBoardScene" | "flushBoard" | "exportBoardImage"
>;

export interface BoardPinSource {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
}

export interface BoardPinSources {
  readonly tasks: readonly BoardPinSource[];
  readonly reminders: readonly BoardPinSource[];
  readonly recipes: readonly BoardPinSource[];
  readonly photos: readonly BoardPinSource[];
  readonly hueScenes: readonly BoardPinSource[];
  readonly spotifyShortcuts: readonly BoardPinSource[];
}

export interface BoardViewProps {
  readonly snapshot: BoardSnapshot;
  readonly api: BoardViewApi;
  readonly sources?: BoardPinSources;
  readonly recipes?: readonly Recipe[];
  readonly sourceActions?: BoardSourceActions;
  readonly registerBeforeLeave?: (handler: () => Promise<boolean>, cancel?: () => void) => () => void;
  readonly initialPageId?: string;
  readonly initialSceneId?: string;
}

export interface BoardSourceActions {
  readonly hue: { readonly available: boolean; readonly activate: (sceneId: string) => Promise<void> };
  readonly spotify: { readonly available: boolean; readonly play: (shortcutId: string) => Promise<void> };
}

type BoardMode = "select" | "draw" | "pan";
type AddSheet = "closed" | "add" | "pin" | `pin-${LinkedKind}`;
type LinkedKind = "task" | "reminder" | "recipe" | "photo" | "hue-scene" | "spotify-shortcut";
const MAX_BOARD_PAGES = 32;

const emptySources: BoardPinSources = {
  tasks: [], reminders: [], recipes: [], photos: [], hueScenes: [], spotifyShortcuts: []
};

const pinKinds: readonly { readonly kind: LinkedKind; readonly label: string }[] = [
  { kind: "task", label: "Task" },
  { kind: "reminder", label: "Reminder" },
  { kind: "recipe", label: "Recipe" },
  { kind: "photo", label: "Photo" },
  { kind: "hue-scene", label: "Hue scene" },
  { kind: "spotify-shortcut", label: "Spotify" }
];

interface PointerInteraction {
  readonly original: BoardItem;
  readonly item: BoardItem;
  readonly operation: "move" | "resize";
  readonly start: BoardPoint;
  latest: BoardItem;
}

interface PendingMutation {
  readonly request: BoardServiceMutationRequest;
  readonly optimistic: boolean;
  phase: "sending" | "unapplied" | "possibly-applied";
  settled: boolean;
  needsCorrection?: boolean;
  readonly resolve: (result: BoardMutationResult) => void;
}

export function BoardView({ snapshot, api, sources = emptySources, recipes = [], sourceActions, registerBeforeLeave, initialPageId, initialSceneId }: BoardViewProps): JSX.Element {
  const entryPage = snapshot.document.pages.find(page => page.id === initialPageId) ?? snapshot.document.pages[0]!;
  const entryDrawing = snapshot.document.items.find(item => item.kind === "drawing-region" && item.pageId === entryPage.id && item.sceneId === initialSceneId);
  const entrySceneId = entryDrawing?.kind === "drawing-region" ? entryDrawing.sceneId : null;
  const [working, setWorking] = useState(snapshot);
  const [selectedPageId, setSelectedPageId] = useState(entryPage.id);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [pageName, setPageName] = useState(entryPage.title);
  const [mode, setMode] = useState<BoardMode>("select");
  const [sheet, setSheet] = useState<AddSheet>("closed");
  const [readingRecipeId, setReadingRecipeId] = useState<string | null>(null);
  const [drawingSceneId, setDrawingSceneId] = useState<string | null>(entrySceneId);
  const [initialDrawingTool, setInitialDrawingTool] = useState<"freedraw" | undefined>(entrySceneId ? "freedraw" : undefined);
  const [deleteCandidate, setDeleteCandidate] = useState<BoardItem | null>(null);
  const [deletePageCandidate, setDeletePageCandidate] = useState<BoardPage | null>(null);
  const [deletingPageId, setDeletingPageId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [capacityError, setCapacityError] = useState<"page-full" | "page-limit" | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [pendingSourceAction, setPendingSourceAction] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const leavePromise = useRef<Promise<boolean> | null>(null);
  const leaveGeneration = useRef(0);
  const draftFlushers = useRef(new Set<() => boolean>());
  const canvasBeforeLeave = useRef<(() => Promise<boolean>) | null>(null);
  const activeMutationDrain = useRef<Promise<void> | null>(null);
  const registerDraftFlush = useCallback((handler: () => boolean) => {
    draftFlushers.current.add(handler);
    return () => { draftFlushers.current.delete(handler); };
  }, []);
  const registerCanvasBeforeLeave = useCallback((handler: () => Promise<boolean>) => {
    canvasBeforeLeave.current = handler;
    return () => { if (canvasBeforeLeave.current === handler) canvasBeforeLeave.current = null; };
  }, []);
  const retainOptimistic = useRef(false);
  const workingRef = useRef(snapshot);
  const pendingMutations = useRef<PendingMutation[]>([]);
  const processingMutations = useRef(false);
  const mutationBlocked = useRef(false);
  const pointerInteraction = useRef<PointerInteraction | null>(null);
  const pointerCleanup = useRef<(() => void) | null>(null);
  const pointerCancel = useRef<(() => void) | null>(null);
  const pageEditing = useRef(false);
  const rootRef = useRef<HTMLElement | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);

  const selectedPage = working.document.pages.find((page) => page.id === selectedPageId) ?? working.document.pages[0]!;
  const pageItems = useMemo(
    () => working.document.items.filter((item) => item.pageId === selectedPage.id),
    [selectedPage.id, working.document.items]
  );
  const selectedItem = pageItems.find((item) => item.id === selectedItemId) ?? null;

  useEffect(() => {
    setWorking((current) => {
      const next = retainOptimistic.current || pendingMutations.current.length > 0
        ? { ...snapshot, document: current.document, dirty: current.dirty || snapshot.dirty }
        : snapshot;
      const visible = pointerInteraction.current ? overlayBoardGeometry(next, pointerInteraction.current.latest) : next;
      workingRef.current = visible;
      return visible;
    });
  }, [snapshot]);

  const readingRecipe = recipes.find((recipe) => recipe.id === readingRecipeId);
  const readingRecipeAvailable = readingRecipe !== undefined;
  const modalOpen = sheet !== "closed" || deleteCandidate !== null || deletePageCandidate !== null || readingRecipeId !== null;
  useEffect(() => { pointerCancel.current?.(); }, [mode, selectedPageId, drawingSceneId, modalOpen]);
  useEffect(() => () => { pointerCleanup.current?.(); }, []);
  useEffect(() => {
    if (!modalOpen) return;
    const root = rootRef.current;
    const modal = modalRef.current;
    if (!root || !modal) return;
    const background = [...root.children].filter((element) => element !== modal);
    background.forEach((element) => {
      element.setAttribute("inert", "");
      element.setAttribute("aria-hidden", "true");
    });
    const focusable = () => [...modal.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])")];
    focusable()[0]?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeModal();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items.at(-1)!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      background.forEach((element) => {
        element.removeAttribute("inert");
        element.removeAttribute("aria-hidden");
      });
    };
  }, [modalOpen, sheet, deleteCandidate, deletePageCandidate, readingRecipeId, readingRecipeAvailable]);

  useEffect(() => {
    if (modalOpen || !restoreFocusRef.current) return;
    const target = restoreFocusRef.current;
    restoreFocusRef.current = null;
    queueMicrotask(() => {
      if (target.isConnected && rootRef.current?.contains(target)) target.focus();
      else rootRef.current?.querySelector<HTMLElement>("#board-heading")?.focus();
    });
  }, [modalOpen]);

  useEffect(() => {
    const next = working.document.pages.find((page) => page.id === selectedPageId) ?? working.document.pages[0]!;
    let current = true;
    queueMicrotask(() => {
      if (!current) return;
      if (next.id !== selectedPageId) setSelectedPageId(next.id);
      if (!pageEditing.current) setPageName(next.title);
    });
    return () => { current = false; };
  }, [selectedPageId, working.document.pages]);

  const setWorkingSnapshot = (next: BoardSnapshot): void => {
    const visible = pointerInteraction.current ? overlayBoardGeometry(next, pointerInteraction.current.latest) : next;
    workingRef.current = visible;
    setWorking(visible);
  };

  const settleMutation = (mutation: PendingMutation, result: BoardMutationResult): void => {
    if (mutation.settled) return;
    mutation.settled = true;
    mutation.resolve(result);
  };

  useEffect(() => {
    mountedRef.current = true;
    mutationBlocked.current = false;
    const queue = pendingMutations.current;
    return () => {
      mountedRef.current = false;
      mutationBlocked.current = true;
      const terminal: BoardMutationResult = { status: "rejected", reason: "write-failed", snapshot: workingRef.current };
      for (const mutation of queue.splice(0)) settleMutation(mutation, terminal);
    };
  }, []);

  const projectPending = (base: BoardSnapshot): BoardSnapshot => pendingMutations.current.reduce(
    (current, mutation) => mutation.optimistic ? applyOptimisticMutation(current, mutation.request) : current,
    base
  );

  const runMutationQueue = async (): Promise<void> => {
    if (processingMutations.current || mutationBlocked.current) return;
    processingMutations.current = true;
    try {
      while (!mutationBlocked.current && pendingMutations.current.length > 0) {
        const mutation = pendingMutations.current[0]!;
        mutation.phase = "sending";
        let result: BoardMutationResult;
        try {
          result = await api.mutateBoard(mutation.request);
        } catch {
          result = { status: "rejected", reason: "write-failed", snapshot: workingRef.current };
        }
        if (!mountedRef.current) return;
        if (result.status === "committed") {
          pendingMutations.current.shift();
          setWorkingSnapshot(projectPending(result.snapshot));
          settleMutation(mutation, result);
          if (pendingMutations.current.length === 0) retainOptimistic.current = false;
          continue;
        }
        if (result.reason === "invalid-request" || result.reason === "not-found") {
          if (mutation.request.kind === "item.update" || mutation.request.kind === "page.rename") {
            // Keep editable content available for correction. Dropping this
            // request would make a successful later flush hide a rejected edit.
            mutation.needsCorrection = true;
            mutation.phase = "unapplied";
            mutationBlocked.current = true;
            settleMutation(mutation, result);
            setSaveError("That Board change could not be applied. Your visible work remains here; correct the edit or retry saving.");
            continue;
          }
          pendingMutations.current.shift();
          setWorkingSnapshot(projectPending(result.snapshot));
          settleMutation(mutation, result);
          setSaveError("That Board change could not be applied.");
          if (pendingMutations.current.length === 0) retainOptimistic.current = false;
          continue;
        }
        mutation.phase = result.reason === "read-only" ? "unapplied" : "possibly-applied";
        mutationBlocked.current = true;
        const visible = { ...workingRef.current, dirty: true, recovery: result.snapshot.recovery };
        setWorkingSnapshot(visible);
        setSaveError(result.reason === "read-only"
          ? "Board is read-only. Your visible changes were not saved."
          : "Board changes were not saved. Your visible work remains here.");
      }
    } finally {
      processingMutations.current = false;
    }
  };

  const processMutationQueue = (): Promise<void> => {
    if (activeMutationDrain.current) return activeMutationDrain.current;
    const drain = runMutationQueue().finally(() => {
      if (activeMutationDrain.current === drain) activeMutationDrain.current = null;
    });
    activeMutationDrain.current = drain;
    return drain;
  };

  const mutate = (request: BoardServiceMutationRequest, optimistic = true): Promise<BoardMutationResult> => {
    const failed = pendingMutations.current[0];
    if (failed?.needsCorrection && (
      (failed.request.kind === "item.update" && request.kind === "item.update" && failed.request.item.id === request.item.id)
      || (failed.request.kind === "page.rename" && request.kind === "page.rename" && failed.request.pageId === request.pageId)
    )) {
      pendingMutations.current.shift();
      mutationBlocked.current = false;
    }
    retainOptimistic.current = retainOptimistic.current || optimistic;
    if (optimistic) setWorkingSnapshot(applyOptimisticMutation(workingRef.current, request));
    setSaveError(null);
    const result = new Promise<BoardMutationResult>((resolve) => {
      pendingMutations.current.push({ request, optimistic, phase: "unapplied", settled: false, resolve });
    });
    void processMutationQueue();
    return result;
  };

  const createPage = (): void => {
    if (workingRef.current.document.pages.length >= MAX_BOARD_PAGES) {
      setCapacityError("page-limit");
      return;
    }
    setCapacityError(null);
    const now = new Date().toISOString();
    const page: BoardPage = {
      id: createBoardId("page"),
      title: `Board ${working.document.pages.length + 1}`,
      createdAt: now,
      updatedAt: now
    };
    setSelectedPageId(page.id);
    setPageName(page.title);
    setSelectedItemId(null);
    void mutate({ kind: "page.create", page });
  };

  const renamePage = (): void => {
    const title = pageName.trim();
    if (!title || title === selectedPage.title) {
      setPageName(selectedPage.title);
      return;
    }
    void mutate({ kind: "page.rename", pageId: selectedPage.id, title, updatedAt: new Date().toISOString() });
  };

  const beforeLeave = (): Promise<boolean> => {
    if (leavePromise.current) return leavePromise.current;
    const generation = ++leaveGeneration.current;
    const isCurrent = () => generation === leaveGeneration.current;
    // Lock synchronously while saving. The shell commits the departure directly
    // after this promise resolves, before another user input can arrive.
    rootRef.current?.setAttribute("inert", "");
    setLeaving(true);
    const save = async (): Promise<boolean> => {
      try {
        for (const flush of draftFlushers.current) {
          if (!flush()) {
            setSaveError("Finish the current Board text edit before leaving. Your visible work remains here.");
            return false;
          }
        }
        if (pageEditing.current) renamePage();
        await processMutationQueue();
        if (!isCurrent()) return false;
        if (mutationBlocked.current || pendingMutations.current.length > 0) return false;
        if (canvasBeforeLeave.current && !await canvasBeforeLeave.current()) return false;
        if (!isCurrent()) return false;
        const result = await api.flushBoard();
        if (!isCurrent()) return false;
        const saved = result.status === "flushed" && !result.snapshot.dirty
          && result.snapshot.recovery !== "read-only" && result.snapshot.recovery !== "error";
        if (!saved) setSaveError("Board changes were not saved. Your visible work remains here.");
        return saved;
      } catch {
        if (isCurrent()) setSaveError("Board changes were not saved. Your visible work remains here.");
        return false;
      } finally {
        if (isCurrent()) {
          rootRef.current?.removeAttribute("inert");
          setLeaving(false);
        }
      }
    };
    const pending = save().then((saved) => {
      if (isCurrent()) leavePromise.current = null;
      return saved;
    });
    leavePromise.current = pending;
    return pending;
  };
  const beforeLeaveRef = useRef(beforeLeave);
  const cancelBeforeLeave = useCallback(() => {
    // Retire the UI barrier, not in-flight writes or retained drafts. A late
    // completion must never unlock or acknowledge a newer leave attempt.
    leaveGeneration.current += 1;
    leavePromise.current = null;
    rootRef.current?.removeAttribute("inert");
    setLeaving(false);
  }, []);
  useLayoutEffect(() => { beforeLeaveRef.current = beforeLeave; });
  useEffect(() => registerBeforeLeave?.(() => beforeLeaveRef.current(), cancelBeforeLeave), [registerBeforeLeave, cancelBeforeLeave]);

  const transitionWithinBoard = async (transition: () => void | Promise<void>): Promise<void> => {
    // Page and drawing transitions unmount the same draft editors as shell
    // navigation. Keep them visible until their shared save barrier succeeds.
    if (leavePromise.current) return;
    if (await beforeLeave() && mountedRef.current) await transition();
  };

  const placeItem = (kind: BoardItem["kind"]): BoardRectangle | null => {
    try {
      const rectangle = createPortraitBoardRectangle(kind, pageItems);
      setCapacityError(null);
      return rectangle;
    } catch {
      setSheet("closed");
      setCapacityError("page-full");
      return null;
    }
  };

  const createStructuredItem = async (kind: "note" | "checklist" | "drawing-region"): Promise<{ item: BoardItem; result: BoardMutationResult } | null> => {
    const rect = placeItem(kind);
    if (!rect) return null;
    const now = new Date().toISOString();
    const shared = {
      id: createBoardId("item"),
      pageId: selectedPage.id,
      rect,
      zIndex: Math.min(10_000, Math.max(0, ...pageItems.map((item) => item.zIndex)) + 1),
      createdAt: now,
      updatedAt: now
    };
    const item: BoardItem = kind === "note"
      ? { ...shared, kind, title: "New note", body: "" }
      : kind === "checklist"
        ? { ...shared, kind, title: "New checklist", entries: [{ id: createBoardId("entry"), text: "New item", completed: false }] }
        : { ...shared, kind, sceneId: createBoardId("scene") };
    setSelectedItemId(item.id);
    setSheet("closed");
    const result = await mutate({ kind: "item.create", item });
    return { item, result };
  };

  const enterDrawMode = async (): Promise<void> => {
    const existing = (selectedItem?.kind === "drawing-region" ? selectedItem : pageItems.find((item) => item.kind === "drawing-region"));
    if (existing?.kind === "drawing-region") {
      setMode("draw");
      setInitialDrawingTool("freedraw");
      setDrawingSceneId(existing.sceneId);
      return;
    }
    const created = await createStructuredItem("drawing-region");
    if (created?.item.kind === "drawing-region" && created.result.status === "committed") {
      setMode("draw");
      setInitialDrawingTool("freedraw");
      setDrawingSceneId(created.item.sceneId);
    }
  };

  const sourceList = (kind: LinkedKind): readonly BoardPinSource[] => kind === "task" ? sources.tasks
    : kind === "reminder" ? sources.reminders
      : kind === "recipe" ? sources.recipes
        : kind === "photo" ? sources.photos
          : kind === "hue-scene" ? sources.hueScenes
            : sources.spotifyShortcuts;

  const pinSource = (kind: LinkedKind, source: BoardPinSource): void => {
    const rect = placeItem(kind);
    if (!rect) return;
    const now = new Date().toISOString();
    const shared = {
      id: createBoardId("item"),
      pageId: selectedPage.id,
      rect,
      zIndex: Math.min(10_000, Math.max(0, ...pageItems.map((item) => item.zIndex)) + 1),
      createdAt: now,
      updatedAt: now
    };
    setSheet("closed");
    setSelectedItemId(shared.id);
    if (kind === "photo") {
      void mutate({ kind: "photo.pin", photoId: source.id, item: { ...shared, kind } }, false);
      return;
    }
    const item = { ...shared, kind, reference: { kind, id: source.id } } as BoardItem;
    void mutate({ kind: "item.create", item });
  };

  const updateItem = (item: BoardItem): void => {
    const interaction = pointerInteraction.current;
    // A content save must not persist an unfinished drag. Its geometry is
    // committed on pointer-up, or restored on cancellation.
    const updated = interaction?.original.id === item.id
      ? { ...item, rect: interaction.original.rect, zIndex: interaction.original.zIndex }
      : item;
    void mutate({ kind: "item.update", item: updated });
  };

  const selectItem = (item: BoardItem): void => {
    if (selectedItemId === item.id) return;
    setSelectedItemId(item.id);
    const promoted = promoteBoardItem(item, pageItems, new Date().toISOString());
    void mutate({ kind: "item.update", item: promoted });
  };

  const nudgeItem = (item: BoardItem, delta: BoardPoint, operation: "move" | "resize"): void => {
    setSelectedItemId(item.id);
    const rect = operation === "move" ? clampBoardMove(item.rect, delta) : clampBoardResize(item.rect, delta);
    updateItem(promoteBoardItem({ ...item, rect }, pageItems, new Date().toISOString()));
  };

  const startPointerInteraction = (event: ReactPointerEvent<HTMLButtonElement>, item: BoardItem, operation: "move" | "resize"): void => {
    if (mode !== "select" || pointerInteraction.current || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const pointerId = event.pointerId;
    const handle = event.currentTarget;
    const promoted = promoteBoardItem(item, pageItems, new Date().toISOString());
    setSelectedItemId(item.id);
    const interaction: PointerInteraction = {
      original: item,
      item: promoted,
      operation,
      start: { x: event.clientX, y: event.clientY },
      latest: promoted
    };
    pointerInteraction.current = interaction;
    setWorkingSnapshot(replaceBoardItem(workingRef.current, promoted));

    const onMove = (pointerEvent: PointerEvent): void => {
      if (pointerInteraction.current !== interaction || pointerEvent.pointerId !== pointerId) return;
      const delta = { x: pointerEvent.clientX - interaction.start.x, y: pointerEvent.clientY - interaction.start.y };
      const rect = interaction.operation === "move"
        ? clampBoardMove(interaction.item.rect, delta)
        : clampBoardResize(interaction.item.rect, delta);
      interaction.latest = { ...interaction.item, rect, updatedAt: new Date().toISOString() } as BoardItem;
      setWorkingSnapshot(workingRef.current);
    };
    const cleanup = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("blur", onBlur);
      handle.removeEventListener("lostpointercapture", onCancel);
      pointerInteraction.current = null;
      pointerCleanup.current = null;
      pointerCancel.current = null;
      if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
    };
    const cancel = (): void => {
      cleanup();
      setWorkingSnapshot(overlayBoardGeometry(workingRef.current, item));
    };
    const onEnd = (pointerEvent: PointerEvent): void => {
      if (pointerInteraction.current !== interaction || pointerEvent.pointerId !== pointerId) return;
      onMove(pointerEvent);
      const finalItem = workingRef.current.document.items.find((current) => current.id === item.id);
      cleanup();
      // Geometry is visible optimistic work just like inline edits: retain and
      // replay it through failed writes, stale snapshots and retry recovery.
      if (finalItem) void mutate({ kind: "item.update", item: finalItem });
    };
    const onCancel = (pointerEvent: PointerEvent): void => {
      if (pointerInteraction.current === interaction && pointerEvent.pointerId === pointerId) cancel();
    };
    const onBlur = (blurEvent: FocusEvent): void => {
      if (!(blurEvent.target instanceof Element)) cancel();
    };
    pointerCleanup.current = cleanup;
    pointerCancel.current = cancel;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("blur", onBlur);
    handle.addEventListener("lostpointercapture", onCancel);
    handle.setPointerCapture?.(pointerId);
  };

  const confirmDelete = (): void => {
    if (!deleteCandidate) return;
    const itemId = deleteCandidate.id;
    setDeleteCandidate(null);
    setSelectedItemId(null);
    void mutate({ kind: "item.delete", itemId });
  };

  const confirmPageDelete = async (): Promise<void> => {
    if (!deletePageCandidate || deletingPageId || leaving) return;
    const pageId = deletePageCandidate.id;
    setDeletePageCandidate(null);
    await transitionWithinBoard(async () => {
      const current = workingRef.current;
      if (current.document.pages.length <= 1 || !current.document.pages.some((page) => page.id === pageId)
        || current.recovery === "read-only" || current.recovery === "error") return;
      setDeletingPageId(pageId);
      // Keep the page and its saved contents visible until persistence confirms
      // deletion. A failed write stays in the queue for Retry save to reconcile.
      const result = await mutate({ kind: "page.delete", pageId }, false);
      if (!mountedRef.current) return;
      setDeletingPageId(null);
      if (result.status !== "committed") return;
      const remainingPage = result.snapshot.document.pages[0]!;
      pageEditing.current = false;
      setSelectedPageId(remainingPage.id);
      setPageName(remainingPage.title);
      setSelectedItemId(null);
      setCapacityError(null);
      setActionMessage("Page deleted.");
      rootRef.current?.querySelector<HTMLElement>("#board-heading")?.focus();
    });
  };

  const retrySave = async (): Promise<void> => {
    try {
      const result = await api.retryBoard();
      if (!mountedRef.current) return;
      if (result.status === "flushed") {
        const first = pendingMutations.current[0];
        if (first?.phase === "possibly-applied" && mutationAlreadyApplied(result.snapshot, first.request)) {
          pendingMutations.current.shift();
          settleMutation(first, { status: "committed", snapshot: result.snapshot });
        }
        else if (first) first.phase = "unapplied";
        mutationBlocked.current = false;
        retainOptimistic.current = pendingMutations.current.some((mutation) => mutation.optimistic);
        setWorkingSnapshot(projectPending(result.snapshot));
        setSaveError(null);
        if (pendingMutations.current.length > 0) void processMutationQueue();
        else setActionMessage("Board saved.");
      } else setSaveError("Board is still not saved. Your visible work remains here.");
    } catch {
      setSaveError("Board is still not saved. Your visible work remains here.");
    }
  };

  const exportBackup = async (): Promise<void> => {
    try {
      // Publish current editors into the optimistic document even if disk saving
      // is blocked. A recovery backup must not depend on that disk write working.
      for (const flush of draftFlushers.current) {
        if (!flush()) {
          setActionMessage("Finish or correct the current Board text edit before exporting. Your visible work remains here.");
          return;
        }
      }
      const result = await api.exportBoardBundle(workingRef.current.document);
      setActionMessage(result.status === "saved" ? `Backup saved as ${result.filename}.` : result.status === "canceled" ? "Backup canceled."
        : result.reason === "content-unavailable" ? "Backup not saved: a drawing or photo could not be read. Open the affected item to check it, then retry. Your Board is unchanged."
          : "Backup could not be saved.");
    } catch {
      setActionMessage("Backup could not be saved.");
    }
  };

  const runSourceAction = async (item: Extract<BoardItem, { kind: "hue-scene" | "spotify-shortcut" }>): Promise<void> => {
    const key = `${item.kind}:${item.id}`;
    if (pendingSourceAction) return;
    const action = item.kind === "hue-scene" ? sourceActions?.hue : sourceActions?.spotify;
    if (!action?.available) return;
    setPendingSourceAction(key);
    setActionMessage(null);
    try {
      if (item.kind === "hue-scene") await sourceActions!.hue.activate(item.reference.id);
      else await sourceActions!.spotify.play(item.reference.id);
      setActionMessage(item.kind === "hue-scene" ? "Hue scene activated." : "Spotify playback started.");
    } catch {
      setActionMessage(item.kind === "hue-scene" ? "Hue scene could not be activated." : "Spotify playback could not start.");
    } finally {
      setPendingSourceAction(null);
    }
  };

  const rememberFocus = (): void => {
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  };

  const openSheet = (next: AddSheet): void => {
    if (sheet === "closed") rememberFocus();
    setSheet(next);
  };

  const openDelete = (item: BoardItem): void => {
    rememberFocus();
    setDeleteCandidate(item);
  };

  function closeModal(): void {
    setSheet("closed");
    setDeleteCandidate(null);
    setDeletePageCandidate(null);
    setReadingRecipeId(null);
  }

  if (drawingSceneId) {
    return <BoardCanvas sceneId={drawingSceneId} initialTool={initialDrawingTool} api={api} onDone={() => setDrawingSceneId(null)}
      registerBeforeLeave={registerCanvasBeforeLeave} rootRef={rootRef} leaving={leaving} leaveError={saveError} />;
  }

  const persistenceProblem = saveError || working.recovery === "read-only" || working.recovery === "error";
  const pageControlsDisabled = leaving || deletingPageId !== null;
  const canDeletePage = !pageControlsDisabled && working.document.pages.length > 1
    && working.recovery !== "read-only" && working.recovery !== "error";
  const deletePageItemCount = working.document.items.filter((item) => item.pageId === deletePageCandidate?.id).length;
  const selectedPinKind = sheet.startsWith("pin-") && sheet !== "pin" ? sheet.slice(4) as LinkedKind : null;
  const pinChoices = selectedPinKind ? sourceList(selectedPinKind) : [];

  return (
    <section ref={rootRef} inert={leaving} aria-busy={leaving || (deletingPageId !== null && !persistenceProblem)} className="board-view" aria-labelledby="board-heading" data-board-mode={mode}>
      <header className="board-view__header">
        <div>
          <span className="kicker">LOCAL HOUSEHOLD CANVAS</span>
          <h1 id="board-heading" tabIndex={-1}>Board</h1>
        </div>
        <div className="board-view__header-actions">
          <Pressable aria-label="Export backup" onClick={() => void exportBackup()}><Download aria-hidden="true" /><span>Export backup</span></Pressable>
          <Pressable disabled={pageControlsDisabled} aria-label="Add to Board" className="board-view__add" onClick={() => openSheet("add")}><Plus aria-hidden="true" /><span>Add to Board</span></Pressable>
        </div>
      </header>

      <nav className="board-page-rail" aria-label="Board pages">
        {working.document.pages.map((page) => (
          <Pressable
            key={page.id}
            disabled={pageControlsDisabled}
            aria-pressed={page.id === selectedPage.id}
            onClick={() => {
              if (page.id === selectedPage.id) return;
              void transitionWithinBoard(() => { setSelectedPageId(page.id); setPageName(page.title); setSelectedItemId(null); setCapacityError(null); });
            }}
          >{page.title}</Pressable>
        ))}
        <Pressable disabled={pageControlsDisabled} onClick={() => void transitionWithinBoard(createPage)}>New page</Pressable>
      </nav>

      <div className="board-view__page-tools">
        <label>Page name<input disabled={pageControlsDisabled} aria-label="Page name" value={pageName} onFocus={() => { pageEditing.current = true; }} onChange={(event) => setPageName(event.currentTarget.value)} onBlur={() => { pageEditing.current = false; renamePage(); }} /></label>
        <Pressable disabled={!canDeletePage} aria-label="Delete page" feedback="failure" onClick={() => { rememberFocus(); setDeletePageCandidate(selectedPage); }}><Trash2 aria-hidden="true" /> Delete page</Pressable>
        <div className="board-mode-strip" role="group" aria-label="Board mode">
          {(["select", "draw", "pan"] as const).map((nextMode) => (
            <Pressable key={nextMode} disabled={pageControlsDisabled} aria-pressed={mode === nextMode} onClick={() => nextMode === "draw" ? void transitionWithinBoard(enterDrawMode) : setMode(nextMode)}>
              {nextMode[0].toUpperCase() + nextMode.slice(1)}
            </Pressable>
          ))}
        </div>
      </div>

      {capacityError && (
        <div className="board-view__recovery" role="alert">
          <span>{capacityError === "page-full" ? "This page is full. Move or resize items to make room, or use another page." : "Board has reached its limit of 32 pages. Use an existing page."}
            {capacityError === "page-full" && working.document.pages.length >= MAX_BOARD_PAGES && " Board already has 32 pages; choose an existing page."}</span>
          {working.document.pages.length < MAX_BOARD_PAGES && <Pressable disabled={pageControlsDisabled} onClick={() => void transitionWithinBoard(createPage)}>New page</Pressable>}
        </div>
      )}
      {persistenceProblem && (
        <div className="board-view__recovery" role="alert">
          <span>{saveError ?? (working.recovery === "read-only" ? "Board is read-only. Visible content remains available." : "Board recovery is needed. Visible content remains available.")}</span>
          <Pressable onClick={() => void retrySave()}>Retry save</Pressable>
          <Pressable onClick={() => void exportBackup()}>Export backup</Pressable>
        </div>
      )}
      {!persistenceProblem && working.dirty && <p className="board-view__status" role="status">Board has changes waiting to save.</p>}
      {!persistenceProblem && deletingPageId && <p className="board-view__status" role="status">Deleting page…</p>}
      {actionMessage && <p className="board-view__status" role="status">{actionMessage}</p>}

      <div className="board-workspace-scroll" data-board-scroll-owner inert={deletingPageId !== null}>
        <div
          className="board-workspace"
          data-testid="board-workspace"
          aria-label={`${selectedPage.title} workspace`}
          style={{ width: `${PORTRAIT_BOARD_WORKSPACE.width}px`, height: `${PORTRAIT_BOARD_WORKSPACE.height}px`, touchAction: "pan-x pan-y" }}
        >
          {pageItems.map((item) => (
            <BoardItemCard
              key={item.id}
              item={item}
              drawingPreview={item.kind === "drawing-region" ? <BoardDrawingPreview sceneId={item.sceneId} loadScene={api.getBoardScene} /> : undefined}
              summary={working.resolvedItems?.find((summary) => summary.itemId === item.id)}
              selected={selectedItemId === item.id}
              interactive={mode === "select" && !pageControlsDisabled}
              registerDraftFlush={registerDraftFlush}
              sourceAction={(item.kind === "hue-scene" || item.kind === "spotify-shortcut") ? {
                available: (item.kind === "hue-scene" ? sourceActions?.hue.available === true : sourceActions?.spotify.available === true)
                  && sourceList(item.kind).some((source) => source.id === item.reference.id),
                disabled: pendingSourceAction !== null && pendingSourceAction !== `${item.kind}:${item.id}`,
                pending: pendingSourceAction === `${item.kind}:${item.id}`,
                onActivate: () => void runSourceAction(item)
              } : undefined}
              onSelect={selectItem}
              onUpdate={updateItem}
              onComplete={(candidate, completed) => void mutate({ kind: "item.complete", itemId: candidate.id, completed }, false)}
              onOpenDrawing={(sceneId) => void transitionWithinBoard(() => {
                setInitialDrawingTool(undefined);
                setDrawingSceneId(sceneId);
              })}
              onReadRecipe={item.kind === "recipe" && recipes.some((recipe) => recipe.id === item.reference.id)
                ? () => { rememberFocus(); setReadingRecipeId(item.reference.id); }
                : undefined}
              onMovePointerDown={(event, candidate) => startPointerInteraction(event, candidate, "move")}
              onResizePointerDown={(event, candidate) => startPointerInteraction(event, candidate, "resize")}
              onNudge={nudgeItem}
            />
          ))}
          {pageItems.length === 0 && <p className="board-workspace__empty">Tap Add to place a note, list, pin, or drawing here.</p>}
        </div>
      </div>

      {selectedItem && mode === "select" && !deletingPageId && (
        <aside className="board-inspector" role="region" aria-label="Item actions">
          <strong>{itemLabel(selectedItem, working.resolvedItems)}</strong>
          <div className="board-inspector__actions">
            <Pressable aria-label="Move left" onClick={() => nudgeItem(selectedItem, { x: -24, y: 0 }, "move")}>←</Pressable>
            <Pressable aria-label="Move up" onClick={() => nudgeItem(selectedItem, { x: 0, y: -24 }, "move")}>↑</Pressable>
            <Pressable aria-label="Move down" onClick={() => nudgeItem(selectedItem, { x: 0, y: 24 }, "move")}>↓</Pressable>
            <Pressable aria-label="Move right" onClick={() => nudgeItem(selectedItem, { x: 24, y: 0 }, "move")}>→</Pressable>
            <Pressable aria-label="Make narrower" onClick={() => nudgeItem(selectedItem, { x: -24, y: 0 }, "resize")}>Narrower</Pressable>
            <Pressable aria-label="Make wider" onClick={() => nudgeItem(selectedItem, { x: 24, y: 0 }, "resize")}>Wider</Pressable>
            <Pressable aria-label="Make shorter" onClick={() => nudgeItem(selectedItem, { x: 0, y: -24 }, "resize")}>Shorter</Pressable>
            <Pressable aria-label="Make taller" onClick={() => nudgeItem(selectedItem, { x: 0, y: 24 }, "resize")}>Taller</Pressable>
            <Pressable feedback="failure" aria-label="Delete item" onClick={() => openDelete(selectedItem)}>Delete</Pressable>
          </div>
        </aside>
      )}

      {sheet !== "closed" && (
        <div ref={modalRef} className="board-sheet" role="dialog" aria-modal="true" aria-label="Add to Board">
          <header><strong>{sheet === "add" ? "Add to Board" : sheet === "pin" ? "Pin existing" : `Choose ${pinKinds.find(({ kind }) => sheet === `pin-${kind}`)?.label ?? "item"}`}</strong><Pressable aria-label="Close add menu" onClick={closeModal}>Close</Pressable></header>
          {sheet === "add" && <div className="board-sheet__grid">
            <Pressable onClick={() => void createStructuredItem("note")}>New note</Pressable>
            <Pressable onClick={() => void createStructuredItem("checklist")}>New checklist</Pressable>
            <Pressable onClick={() => void createStructuredItem("drawing-region")}>New drawing</Pressable>
            <Pressable onClick={() => openSheet("pin")}>Pin existing</Pressable>
          </div>}
          {sheet === "pin" && <div className="board-sheet__grid">
            {pinKinds.map(({ kind, label }) => <Pressable key={kind} onClick={() => openSheet(`pin-${kind}`)}>{label}</Pressable>)}
          </div>}
          {selectedPinKind && (pinChoices.length > 0
            ? <div className="board-sheet__sources">{pinChoices.map((source) => <Pressable key={source.id} aria-label={source.title} onClick={() => pinSource(selectedPinKind, source)}><strong>{source.title}</strong><span>{source.detail}</span></Pressable>)}</div>
            : <p>No existing items are available from this source.</p>)}
        </div>
      )}

      {readingRecipeId !== null && (
        <div ref={modalRef} className="board-sheet board-recipe-reader" role="dialog" aria-modal="true" aria-label={readingRecipe?.title ?? "Recipe unavailable"}>
          <header>
            <div><span className="kicker">PINNED RECIPE</span><h2>{readingRecipe?.title ?? "Recipe unavailable"}</h2></div>
            <Pressable aria-label="Close recipe" onClick={closeModal}>Close</Pressable>
          </header>
          {readingRecipe ? <div className="board-recipe-reader__content" tabIndex={0} aria-label="Recipe instructions">
            <p>{readingRecipe.minutes} min · {readingRecipe.servings} servings</p>
            {readingRecipe.description && <p>{readingRecipe.description}</p>}
            <section><h3>Ingredients</h3><ul>{readingRecipe.ingredients.map((ingredient, index) => <li key={index}>{ingredient}</li>)}</ul></section>
            <section><h3>Method</h3><ol>{readingRecipe.steps.map((step, index) => <li key={index}>{step}</li>)}</ol></section>
          </div> : <p role="status">Recipe unavailable. It may have been removed or the library could not be loaded. Your Board pin is still here.</p>}
        </div>
      )}

      {deletePageCandidate && (
        <div ref={modalRef} className="board-confirm" role="alertdialog" aria-modal="true" aria-label={`Delete ${deletePageCandidate.title}?`} aria-describedby="board-delete-page-description">
          <strong>Delete {deletePageCandidate.title}?</strong>
          <p id="board-delete-page-description">This page and its {deletePageItemCount} {deletePageItemCount === 1 ? "item" : "items"} will be removed. Linked tasks, reminders, and other source records will remain. This cannot be undone.</p>
          <div>
            <Pressable onClick={closeModal}>Cancel</Pressable>
            <Pressable feedback="failure" onClick={() => void confirmPageDelete()}>Delete {deletePageCandidate.title}</Pressable>
          </div>
        </div>
      )}

      {deleteCandidate && (
        <div ref={modalRef} className="board-confirm" role="alertdialog" aria-modal="true" aria-label={`Delete ${itemLabel(deleteCandidate, working.resolvedItems)}?`}>
          <strong>Delete {itemLabel(deleteCandidate, working.resolvedItems)}?</strong>
          <p>This removes the pin or Board content, not its linked source record.</p>
          <div>
            <Pressable onClick={closeModal}>Keep item</Pressable>
            <Pressable feedback="failure" onClick={confirmDelete}>Delete {itemLabel(deleteCandidate, working.resolvedItems)}</Pressable>
          </div>
        </div>
      )}
    </section>
  );
}

function overlayBoardGeometry(snapshot: BoardSnapshot, geometry: BoardItem): BoardSnapshot {
  return {
    ...snapshot,
    document: {
      ...snapshot.document,
      items: snapshot.document.items.map((item) => item.id === geometry.id
        ? { ...item, rect: geometry.rect, zIndex: geometry.zIndex, updatedAt: item.updatedAt > geometry.updatedAt ? item.updatedAt : geometry.updatedAt }
        : item)
    }
  };
}

function replaceBoardItem(snapshot: BoardSnapshot, item: BoardItem): BoardSnapshot {
  return {
    ...snapshot,
    document: { ...snapshot.document, items: snapshot.document.items.map((candidate) => candidate.id === item.id ? item : candidate) }
  };
}

function applyOptimisticMutation(snapshot: BoardSnapshot, request: BoardServiceMutationRequest): BoardSnapshot {
  const document = structuredClone(snapshot.document);
  if (request.kind === "page.create") document.pages.push(request.page);
  else if (request.kind === "page.rename") document.pages = document.pages.map((page) => page.id === request.pageId ? { ...page, title: request.title, updatedAt: request.updatedAt } : page);
  else if (request.kind === "page.delete") document.pages = document.pages.filter((page) => page.id !== request.pageId);
  else if (request.kind === "item.create") document.items.push(request.item);
  else if (request.kind === "item.update") document.items = document.items.map((item) => item.id === request.item.id ? request.item : item);
  else if (request.kind === "item.delete") document.items = document.items.filter((item) => item.id !== request.itemId);
  return { ...snapshot, document, dirty: true };
}

function mutationAlreadyApplied(snapshot: BoardSnapshot, request: BoardServiceMutationRequest): boolean {
  const { document } = snapshot;
  if (request.kind === "page.create") return document.pages.some((page) => JSON.stringify(page) === JSON.stringify(request.page));
  if (request.kind === "page.rename") return document.pages.some((page) => page.id === request.pageId && page.title === request.title && page.updatedAt === request.updatedAt);
  if (request.kind === "page.delete") return !document.pages.some((page) => page.id === request.pageId);
  if (request.kind === "item.create") return document.items.some((item) => JSON.stringify(item) === JSON.stringify(request.item));
  if (request.kind === "item.update") return document.items.some((item) => JSON.stringify(item) === JSON.stringify(request.item));
  if (request.kind === "item.delete") return !document.items.some((item) => item.id === request.itemId);
  if (request.kind === "item.complete") {
    const summary = snapshot.resolvedItems?.find((item) => item.itemId === request.itemId);
    return summary?.status === "available"
      && (summary.kind === "task" || summary.kind === "reminder")
      && summary.completed === request.completed;
  }
  return request.kind === "photo.pin" && document.items.some((item) => item.id === request.item.id && item.kind === "photo");
}

function itemLabel(item: BoardItem, summaries: readonly BoardResolvedItemSummary[] | undefined): string {
  if (item.kind === "note" || item.kind === "checklist") return item.title;
  return summaries?.find((summary) => summary.itemId === item.id)?.title
    ?? (item.kind === "drawing-region" ? "Drawing region" : item.kind.replaceAll("-", " "));
}

function createBoardId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}
