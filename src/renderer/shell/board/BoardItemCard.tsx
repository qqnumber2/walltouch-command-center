import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type JSX, type ReactNode } from "react";
import { Check, Move, Maximize2, Trash2 } from "lucide-react";
import type { BoardItem, BoardResolvedItemSummary } from "../../../shared/board";
import { boardItemSchema } from "../../../shared/board";
import { Pressable } from "../../shared/interaction/Pressable";

export interface BoardItemCardProps {
  readonly item: BoardItem;
  readonly summary?: BoardResolvedItemSummary;
  readonly drawingPreview?: ReactNode;
  readonly selected: boolean;
  readonly interactive?: boolean;
  readonly registerDraftFlush?: (handler: () => boolean) => () => void;
  readonly sourceAction?: {
    readonly available: boolean;
    readonly disabled: boolean;
    readonly pending: boolean;
    readonly onActivate: () => void;
  };
  readonly onSelect: (item: BoardItem) => void;
  readonly onUpdate: (item: BoardItem) => void;
  readonly onComplete: (item: BoardItem, completed: boolean) => void;
  readonly onOpenDrawing: (sceneId: string) => void;
  readonly onReadRecipe?: () => void;
  readonly onMovePointerDown: (event: ReactPointerEvent<HTMLButtonElement>, item: BoardItem) => void;
  readonly onResizePointerDown: (event: ReactPointerEvent<HTMLButtonElement>, item: BoardItem) => void;
  readonly onNudge: (item: BoardItem, delta: { readonly x: number; readonly y: number }, operation: "move" | "resize") => void;
}

const kindLabels: Readonly<Record<BoardItem["kind"], string>> = {
  note: "Note",
  checklist: "Checklist",
  task: "Task",
  reminder: "Reminder",
  recipe: "Recipe",
  photo: "Photo",
  "hue-scene": "Hue scene",
  "spotify-shortcut": "Spotify shortcut",
  "drawing-region": "Drawing region"
};

function focusingChecklistAction(event: FocusEvent<HTMLInputElement>): boolean {
  return event.relatedTarget instanceof HTMLElement
    && event.relatedTarget.hasAttribute("data-board-checklist-action")
    && event.currentTarget.closest(".board-item-card")?.contains(event.relatedTarget) === true;
}

export function BoardItemCard({
  item,
  summary,
  drawingPreview,
  selected,
  interactive = true,
  registerDraftFlush,
  sourceAction,
  onSelect,
  onUpdate,
  onComplete,
  onOpenDrawing,
  onReadRecipe,
  onMovePointerDown,
  onResizePointerDown,
  onNudge
}: BoardItemCardProps): JSX.Element {
  const [draft, setDraft] = useState(item);
  const [composing, setComposing] = useState(false);
  const validationId = useId();
  const draftErrors = useMemo(() => {
    const errors = new Map<string, string>();
    if (composing || (draft.kind !== "note" && draft.kind !== "checklist")) return errors;
    const parsed = boardItemSchema.safeParse(draft);
    if (parsed.success) return errors;
    for (const issue of parsed.error.issues) {
      const field = issue.path.join(".");
      const name = field === "title" ? "Title" : field === "body" ? "Note body"
        : issue.path[0] === "entries" && issue.path[2] === "text" ? "Checklist items" : null;
      const message = name && issue.code === "too_small"
        ? `${name}: text is required.`
        : name && issue.code === "too_big"
          ? `${name}: use at most ${Number(issue.maximum).toLocaleString("en-US")} characters.`
          : issue.message;
      errors.set(field, message);
    }
    return errors;
  }, [draft, composing]);
  const validationAttributes = (field: string) => draftErrors.has(field)
    ? { "aria-invalid": true as const, "aria-describedby": validationId } : {};
  const validationMessage = draftErrors.size > 0 && <p id={validationId} className="board-item-card__validation" role="status">
    Not saved: {[...new Set(draftErrors.values())].join(" ")} Your text remains here.
  </p>;
  const entryCounter = useRef(0);
  const editing = useRef(false);
  const lastPublished = useRef(item);
  const latestDraft = useRef(draft);
  useLayoutEffect(() => { latestDraft.current = draft; }, [draft]);
  const composingRef = useRef(false);
  useEffect(() => {
    const previous = lastPublished.current;
    lastPublished.current = item;
    setDraft((current) => editing.current || !sameBoardItemContent(current, previous)
      ? { ...current, rect: item.rect, zIndex: item.zIndex } : item);
  }, [item]);

  const label = draft.kind === "note" || draft.kind === "checklist"
    ? draft.title
    : summary?.title ?? kindLabels[draft.kind];

  const publish = useCallback((next: BoardItem): void => {
    if (composingRef.current) return;
    if (!boardItemSchema.safeParse(next).success) return;
    if (sameBoardItemContent(next, lastPublished.current)) return;
    const updated = { ...next, updatedAt: new Date().toISOString() } as BoardItem;
    lastPublished.current = updated;
    setDraft(updated);
    onUpdate(updated);
  }, [onUpdate]);

  useEffect(() => registerDraftFlush?.(() => {
    const next = latestDraft.current;
    if (composingRef.current || !boardItemSchema.safeParse(next).success) return false;
    publish(next);
    return true;
  }), [registerDraftFlush, publish]);

  useEffect(() => {
    if (!interactive || composing || (draft.kind !== "note" && draft.kind !== "checklist")) return;
    if (sameBoardItemContent(draft, lastPublished.current)) return;
    const timer = window.setTimeout(() => publish(draft), 600);
    return () => window.clearTimeout(timer);
  }, [draft, interactive, composing, publish]);

  const handleKeyboard = (event: KeyboardEvent<HTMLElement>): void => {
    if (!interactive) return;
    if (!(event.target instanceof HTMLElement) || event.target !== event.currentTarget) return;
    const delta = event.key === "ArrowLeft" ? { x: -24, y: 0 }
      : event.key === "ArrowRight" ? { x: 24, y: 0 }
        : event.key === "ArrowUp" ? { x: 0, y: -24 }
          : event.key === "ArrowDown" ? { x: 0, y: 24 }
            : null;
    if (!delta) return;
    event.preventDefault();
    onNudge(draft, delta, event.altKey ? "resize" : "move");
  };

  return (
    <article
      className="board-item-card"
      aria-label={label}
      data-board-kind={draft.kind}
      data-board-selected={selected ? "true" : undefined}
      data-board-interactive={interactive ? "true" : "false"}
      onCompositionStart={() => { composingRef.current = true; setComposing(true); }}
      onCompositionEnd={() => { composingRef.current = false; setComposing(false); }}
      onClick={(event) => { if (interactive && event.target === event.currentTarget) onSelect(draft); }}
      onKeyDown={handleKeyboard}
      tabIndex={interactive ? 0 : -1}
      style={{
        left: `${draft.rect.x}px`,
        top: `${draft.rect.y}px`,
        width: `${draft.rect.width}px`,
        height: `${draft.rect.height}px`,
        zIndex: draft.zIndex
      }}
    >
      <header className="board-item-card__header">
        <span className="board-item-card__kind">{kindLabels[draft.kind]}</span>
        <div className="board-item-card__handles">
          <button
            type="button"
            className="board-item-card__handle"
            aria-label={`Move ${label}`}
            disabled={!interactive}
            onPointerDown={(event) => onMovePointerDown(event, draft)}
            style={{ minHeight: "72px", minWidth: "72px" }}
          ><Move aria-hidden="true" /></button>
          <button
            type="button"
            className="board-item-card__handle"
            aria-label={`Resize ${label}`}
            disabled={!interactive}
            onPointerDown={(event) => onResizePointerDown(event, draft)}
            style={{ minHeight: "72px", minWidth: "72px" }}
          ><Maximize2 aria-hidden="true" /></button>
        </div>
      </header>

      {draft.kind === "note" && (
        <div className="board-item-card__editor">
          {validationMessage}
          <input
            aria-label="Note title"
            {...validationAttributes("title")}
            readOnly={!interactive}
            value={draft.title}
            onFocus={() => { editing.current = true; }}
            onChange={(event) => setDraft({ ...draft, title: event.currentTarget.value })}
            onBlur={() => { editing.current = false; if (draft.title.trim()) publish({ ...draft, title: draft.title.trim() }); }}
          />
          <textarea
            aria-label="Note body"
            {...validationAttributes("body")}
            readOnly={!interactive}
            value={draft.body}
            onFocus={() => { editing.current = true; }}
            onChange={(event) => setDraft({ ...draft, body: event.currentTarget.value })}
            onBlur={() => { editing.current = false; publish({ ...draft, body: draft.body.trim() }); }}
          />
        </div>
      )}

      {draft.kind === "checklist" && (
        <div className="board-item-card__editor board-item-card__checklist">
          {validationMessage}
          <input
            aria-label="Checklist title"
            {...validationAttributes("title")}
            readOnly={!interactive}
            value={draft.title}
            onFocus={() => { editing.current = true; }}
            onChange={(event) => setDraft({ ...draft, title: event.currentTarget.value })}
            onBlur={(event) => {
              editing.current = false;
              // The action saves the combined edit. Publishing during its pointer
              // contact can make a saving parent disable the button before release.
              if (!focusingChecklistAction(event) && draft.title.trim()) publish({ ...draft, title: draft.title.trim() });
            }}
          />
          <div className="board-item-card__entries">
            {draft.entries.map((entry, index) => (
              <div className="board-item-card__entry" key={entry.id}>
                <label className="board-checklist-toggle">
                  <input
                    type="checkbox"
                    data-board-checklist-action
                    aria-label={entry.text.trim() || `Checklist item ${index + 1}`}
                    checked={entry.completed}
                    disabled={!interactive || composing}
                    onChange={(event) => {
                      const next = { ...draft, entries: draft.entries.map((candidate) => candidate.id === entry.id ? { ...candidate, completed: event.currentTarget.checked } : candidate) };
                      setDraft(next);
                      publish(next);
                    }}
                  />
                  <span className="board-checklist-mark" aria-hidden="true"><Check /></span>
                </label>
                <input
                  aria-label={`Checklist item ${index + 1}`}
                  {...validationAttributes(`entries.${index}.text`)}
                  readOnly={!interactive}
                  value={entry.text}
                  onFocus={() => { editing.current = true; }}
                  onChange={(event) => setDraft({
                    ...draft,
                    entries: draft.entries.map((candidate) => candidate.id === entry.id ? { ...candidate, text: event.currentTarget.value } : candidate)
                  })}
                  onBlur={(event) => {
                    editing.current = false;
                    if (focusingChecklistAction(event)) return;
                    const current = draft.entries.find((candidate) => candidate.id === entry.id);
                    if (current?.text.trim()) publish({
                      ...draft,
                      entries: draft.entries.map((candidate) => candidate.id === entry.id ? { ...candidate, text: current.text.trim() } : candidate)
                    });
                  }}
                />
                <Pressable data-board-checklist-action disabled={!interactive || composing} aria-label={`Remove ${entry.text || `checklist item ${index + 1}`}`} title="Remove item" onClick={() => {
                  const next = { ...draft, entries: draft.entries.filter((candidate) => candidate.id !== entry.id) };
                  setDraft(next);
                  publish(next);
                }}><Trash2 aria-hidden="true" /></Pressable>
              </div>
            ))}
          </div>
          <Pressable data-board-checklist-action disabled={!interactive} onClick={() => {
            entryCounter.current += 1;
            publish({
              ...draft,
              entries: [...draft.entries, { id: `entry-${Date.now()}-${entryCounter.current}`, text: "New item", completed: false }]
            });
          }}>Add checklist item</Pressable>
        </div>
      )}

      {draft.kind === "photo" && summary && (
        <div className="board-item-card__summary">
          {summary.assetUrl && <img src={summary.assetUrl} alt={summary.title} />}
          <strong>{summary.title}</strong>
          <span>{summary.detail}</span>
        </div>
      )}

      {draft.kind !== "note" && draft.kind !== "checklist" && draft.kind !== "photo" && draft.kind !== "drawing-region" && (
        <div className="board-item-card__summary" data-reference-status={summary?.status ?? "unavailable"}>
          <strong>{summary?.title ?? "Unavailable"}</strong>
          <span>{summary?.detail ?? "This pinned item is no longer available."}</span>
          {draft.kind === "recipe" && summary?.status === "available" && onReadRecipe && (
            <Pressable disabled={!interactive} aria-label={`Read ${summary.title}`} onClick={onReadRecipe}>Read recipe</Pressable>
          )}
          {(draft.kind === "task" || (draft.kind === "reminder" && !summary?.completed)) && summary?.status === "available" && (
            <Pressable disabled={!interactive} onClick={() => onComplete(draft, !summary.completed)}>
              {draft.kind === "task" && summary.completed ? `Reopen ${summary.title}` : `Complete ${summary.title}`}
            </Pressable>
          )}
          {(draft.kind === "hue-scene" || draft.kind === "spotify-shortcut") && summary?.status === "available" && sourceAction && (
            <Pressable
              aria-label={`${draft.kind === "hue-scene" ? "Activate" : "Play"} ${summary.title}`}
              disabled={!interactive || !sourceAction.available || sourceAction.disabled || sourceAction.pending}
              onClick={sourceAction.onActivate}
            >
              {sourceAction.pending ? (draft.kind === "hue-scene" ? "Activating…" : "Starting…") : (draft.kind === "hue-scene" ? "Activate scene" : "Play")}
            </Pressable>
          )}
        </div>
      )}

      {draft.kind === "drawing-region" && (
        <div className="board-item-card__drawing">
          {drawingPreview ?? <span>Ink, shapes, and ideas</span>}
          <Pressable disabled={!interactive} onClick={() => onOpenDrawing(draft.sceneId)}>Open drawing</Pressable>
        </div>
      )}

    </article>
  );
}

function sameBoardItemContent(left: BoardItem, right: BoardItem): boolean {
  // Compare the persisted form without rewriting the focused field. Otherwise
  // trimmed labels echoed by storage can cause repeated autosaves of one draft.
  const parsedLeft = boardItemSchema.safeParse(left);
  const parsedRight = boardItemSchema.safeParse(right);
  return JSON.stringify({ ...(parsedLeft.success ? parsedLeft.data : left), updatedAt: "" })
    === JSON.stringify({ ...(parsedRight.success ? parsedRight.data : right), updatedAt: "" });
}
