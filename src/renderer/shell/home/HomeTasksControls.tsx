import { useEffect, useRef, useState, type ContextType, type FormEvent, type JSX } from "react";
import { Bell, Check, ChevronRight, Circle, ListChecks, Plus, X } from "lucide-react";
import { homeTasksModeLabels, homeTasksModes } from "../../../shared/homeWidgets";
import type { InformationMutationRequest } from "../../../shared/information";
import { Pressable } from "../../shared/interaction/Pressable";
import type { TodayViewModel } from "../today/TodayViewModel";
import type { TodayInteractions } from "../today/TodayInteractions";
import { formatDateOnly } from "../information/informationPresentation";
import { HomeTasksWidgetContext } from "./HomeTasksWidgetContext";
import "./home-tasks-controls.css";

type WidgetState = NonNullable<ContextType<typeof HomeTasksWidgetContext>>;
type Creator = { kind: "task" | "list" | "reminder" } | { kind: "item"; checklistId: string };

export function HomeTasksControls({ widget, tasks, interactions }: {
  widget: WidgetState; tasks: TodayViewModel["tasks"]; interactions: TodayInteractions;
}): JSX.Element {
  const { mode, detail } = widget;
  const [creator, setCreator] = useState<Creator | null>(null);
  const [notice, setNotice] = useState("");
  const label = homeTasksModeLabels[mode];
  const kind = mode === "tasks" ? "task" : mode === "lists" ? "list" : "reminder";
  const disabled = widget.disabled || widget.busy;
  const open = (id?: string): void => {
    if (interactions.openTasks) interactions.openTasks(mode, id);
    else if (id && mode === "tasks") interactions.selectTaskItem(id);
    else if (id && mode === "reminders") interactions.selectReminderItem?.(id);
    else interactions.openRoute("tasks");
  };
  const entries = detail?.tasks.map(task => ({ ...task, meta: `${task.taskListLabel}${task.dueDate ? ` · ${formatDateOnly(task.dueDate)}` : ""}` })) ?? tasks.entries;
  const done = async (request: InformationMutationRequest): Promise<void> => {
    setNotice("");
    if (await widget.mutate(request)) setNotice("Updated");
  };
  return <>
    <header className="home-tasks-toolbar" role="group" aria-label="Home task controls">
      <span className="home-tasks-heading-icon" aria-hidden="true">{mode === "tasks" ? <Circle /> : mode === "lists" ? <ListChecks /> : <Bell />}</span>
      <select className="today-task-mode-picker" aria-label="Home tasks widget shows" value={mode} disabled={disabled || Boolean(creator)} onChange={event => { setNotice(""); widget.changeMode(event.target.value as typeof mode); }}>
        {homeTasksModes.map(value => <option key={value} value={value}>{homeTasksModeLabels[value]}</option>)}
      </select>
      <Pressable className="home-task-add" type="button" aria-label={`Add ${kind} on Home`} title={`Add ${kind}`} disabled={disabled || !widget.canMutate || (mode === "tasks" && !detail)} onClick={() => { setNotice(""); setCreator({ kind }); }}><Plus aria-hidden="true" /></Pressable>
    </header>
    <div className="home-tasks-rows" aria-label={`${label} on Home`}>
      {mode === "tasks" && entries.map(entry => <article className="home-task-row" key={entry.id} data-task-completed={entry.completed || undefined}>
        <Pressable className="home-task-check" type="button" aria-label={`Mark ${entry.title} ${entry.completed ? "incomplete" : "complete"}`} aria-pressed={entry.completed} disabled={disabled || Boolean(detail && !widget.canMutate)} onClick={() => {
          const task = detail?.tasks.find(item => item.id === entry.id);
          if (task) void done({ kind: "task.complete", source: task.source, taskId: task.id, completed: !task.completed });
          else interactions.toggleTask(entry.id);
        }}>{entry.completed ? <Check aria-hidden="true" /> : <Circle aria-hidden="true" />}</Pressable>
        <Pressable className="home-task-copy" type="button" aria-label={`Open task ${entry.title}`} onClick={() => open(entry.id)}><strong>{entry.title}</strong><small>{entry.meta}</small></Pressable>
      </article>)}
      {mode === "reminders" && detail?.reminders.map(item => <article className="home-task-row" key={item.id} data-task-completed={item.completed || undefined}>
        <Pressable className="home-task-check" type="button" aria-label={item.completed ? `${item.title} completed` : `Mark ${item.title} complete`} aria-pressed={item.completed} disabled={disabled || !widget.canMutate || item.completed} onClick={() => void done({ kind: "reminder.complete", source: "local", reminderId: item.id })}>{item.completed ? <Check aria-hidden="true" /> : <Circle aria-hidden="true" />}</Pressable>
        <Pressable className="home-task-copy" type="button" aria-label={`Open reminder ${item.title}`} onClick={() => open(item.id)}><strong>{item.title}</strong><small>{new Date(item.dueAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</small></Pressable>
      </article>)}
      {mode === "lists" && detail?.checklists.map(list => <div className="home-task-checklist" key={list.id}>
        <div className="home-task-list-heading"><Pressable className="home-task-copy" type="button" aria-label={`Open list ${list.title}`} onClick={() => open(list.id)}><strong>{list.title}</strong><small>{list.completedItemCount} of {list.itemCount} complete</small></Pressable><Pressable className="home-task-add" type="button" aria-label={`Add item to ${list.title}`} disabled={disabled || !widget.canMutate} onClick={() => setCreator({ kind: "item", checklistId: list.id })}><Plus aria-hidden="true" /></Pressable></div>
        {detail.checklistItems.filter(item => item.checklistId === list.id).map(item => <article className="home-task-row" key={item.id} data-task-completed={item.completed || undefined}>
          <Pressable className="home-task-check" type="button" aria-label={`Mark ${item.title} ${item.completed ? "incomplete" : "complete"}`} aria-pressed={item.completed} disabled={disabled || !widget.canMutate} onClick={() => void done({ kind: "checklist-item.complete", source: "local", checklistItemId: item.id, completed: !item.completed })}>{item.completed ? <Check aria-hidden="true" /> : <Circle aria-hidden="true" />}</Pressable>
          <span className="home-task-item-title">{item.title}</span>
        </article>)}
      </div>)}
      {!widget.loading && (mode === "tasks" ? entries.length === 0 : mode === "lists" ? !detail?.checklists.length : !detail?.reminders.length) && <p className="home-tasks-empty">No {label.toLowerCase()} yet. Tap + to add one.</p>}
    </div>
    <footer className="home-tasks-footer">
      <Pressable type="button" className="home-tasks-view-all" aria-label={`Open ${label}`} onClick={() => open()}>View all<ChevronRight aria-hidden="true" /></Pressable>
      <span role="status" title={widget.error ?? (mode === "tasks" ? `${tasks.state.label}${tasks.state.ageLabel ? ` · ${tasks.state.ageLabel}` : ""}` : "Saved on this device")}>{widget.busy ? "Saving…" : widget.loading ? "Loading…" : widget.error ? "Refresh unavailable" : notice || (detail?.total ? `${detail.total > 100 ? "100+" : detail.total} items` : "")}</span>
    </footer>
    {widget.mutationError && !creator && <p className="home-tasks-error" role="alert">{widget.mutationError}</p>}
    {creator && <HomeTaskCreator creator={creator} widget={widget} onClose={() => setCreator(null)} onSaved={() => { setCreator(null); setNotice(creator.kind === "item" ? "List item added" : `${kind[0].toUpperCase()}${kind.slice(1)} added`); }} />}
  </>;
}

function HomeTaskCreator({ creator, widget, onClose, onSaved }: { creator: Creator; widget: WidgetState; onClose(): void; onSaved(): void }): JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const writableLists = widget.detail?.taskLists.filter(list => list.source === "local" || list.selected) ?? [];
  const [listId, setListId] = useState(() => writableLists.find(list => list.source === "google" && list.selected)?.id ?? writableLists[0]?.id ?? "");
  const name = creator.kind === "item" ? "list item" : creator.kind;
  useEffect(() => {
    const panel = dialog.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (panel) {
      if (typeof panel.showModal === "function") panel.showModal(); else panel.open = true;
      // Keep the dialog stable until the user taps the field to open the keyboard.
      panel.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    }
    return () => { if (panel?.open && typeof panel.close === "function") panel.close(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (widget.busy || !title.trim()) return;
    setError(null); setSubmitted(true);
    let request: InformationMutationRequest;
    if (creator.kind === "task") {
      const list = writableLists.find(item => item.id === listId);
      if (!list) { setError("Choose a task list before saving."); return; }
      request = { kind: "task.create", source: list.source, taskListId: list.id, title: title.trim(), notes: "", dueDate: due || null, important: false };
    } else if (creator.kind === "reminder") {
      const timestamp = new Date(due);
      if (!due || !Number.isFinite(timestamp.getTime())) { setError("Choose a valid reminder time."); return; }
      request = { kind: "reminder.create", source: "local", title: title.trim(), notes: "", dueAt: timestamp.toISOString(), checklistId: null };
    } else if (creator.kind === "item") request = { kind: "checklist-item.create", source: "local", checklistId: creator.checklistId, title: title.trim() };
    else request = { kind: "checklist.create", source: "local", title: title.trim(), notes: "" };
    if (await widget.mutate(request)) onSaved();
  };
  const fieldLabel = creator.kind === "task" ? "Task title" : creator.kind === "reminder" ? "Reminder title" : creator.kind === "item" ? "Item title" : "List title";
  return <dialog ref={dialog} className="home-task-creator" data-modal-sheet aria-label={`New ${name}`} onCancel={event => { event.preventDefault(); if (!widget.busy) onClose(); }}>
    <header><div><small>ADD FROM HOME</small><h2>New {name}</h2></div><Pressable type="button" aria-label="Cancel new item" disabled={widget.busy} onClick={onClose}><X aria-hidden="true" /></Pressable></header>
    <form onSubmit={event => void submit(event)}>
      <label>{fieldLabel}<input aria-label={fieldLabel} required maxLength={160} value={title} disabled={widget.busy} autoComplete="off" onChange={event => setTitle(event.target.value)} placeholder={`What needs doing?`} /></label>
      {creator.kind === "task" && <><label>Save task in<select aria-label="Save task in" value={listId} disabled={widget.busy} onChange={event => setListId(event.target.value)}>{writableLists.map(list => <option key={list.id} value={list.id}>{list.source === "google" ? "Google" : "WallTouch"} · {list.title}</option>)}</select></label><label>Due date (optional)<input aria-label="Task due date" type="date" value={due} disabled={widget.busy} onChange={event => setDue(event.target.value)} /></label></>}
      {creator.kind === "reminder" && <label>Reminder time<input aria-label="Reminder time" type="datetime-local" required value={due} disabled={widget.busy} onChange={event => setDue(event.target.value)} /></label>}
      {(error || submitted && widget.mutationError) && <p className="home-tasks-error" role="alert">{error || widget.mutationError}</p>}
      <div className="home-task-creator-actions"><Pressable type="button" disabled={widget.busy} onClick={onClose}>Cancel</Pressable><Pressable type="submit" disabled={widget.busy || !title.trim() || creator.kind === "task" && !listId || creator.kind === "reminder" && !due}>{widget.busy ? "Saving…" : `Add ${name}`}</Pressable></div>
    </form>
  </dialog>;
}
