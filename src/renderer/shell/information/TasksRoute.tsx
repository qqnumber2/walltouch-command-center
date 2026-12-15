import { useState, type FormEvent, type JSX } from "react";
import type { ConnectionSnapshot } from "../../../shared/contracts";
import type {
  ChecklistItemView,
  ChecklistView,
  InformationMutationRequest,
  ReminderView,
  TaskView,
  TasksDetailSnapshot
} from "../../../shared/information";
import { Pressable } from "../../shared/interaction/Pressable";
import { SegmentedSelection } from "../../shared/interaction/SegmentedSelection";
import { InformationConnectionNotice } from "./InformationConnectionNotice";
import { formatDateOnly, formatReminderTime } from "./informationPresentation";
import "./information.css";

export type TasksRouteMode = "tasks" | "reminders" | "lists";
export type InformationFocus = { readonly kind: "task" | "reminder" | "list"; readonly id: string };

export interface TasksRouteCallbacks {
  readonly setMode: (mode: TasksRouteMode) => void;
  readonly mutate: (request: InformationMutationRequest) => Promise<void> | void;
  readonly openSettings?: () => void;
  readonly retry?: () => void;
  readonly focus?: (record: InformationFocus) => void;
}

export interface TasksRouteProps {
  readonly snapshot: TasksDetailSnapshot;
  readonly connection: ConnectionSnapshot["tasks"];
  readonly activeMode: TasksRouteMode;
  readonly focusedRecord: InformationFocus | null;
  readonly busyOperation: string | null;
  readonly callbacks: TasksRouteCallbacks;
  readonly loadError?: string | null;
}

type Editor =
  | { readonly kind: "task"; readonly record: TaskView | null }
  | { readonly kind: "reminder"; readonly record: ReminderView | null }
  | { readonly kind: "list"; readonly record: ChecklistView | null }
  | { readonly kind: "item"; readonly checklistId: string; readonly record: ChecklistItemView | null };

const modes = [
  { value: "tasks" as const, label: "Tasks" },
  { value: "reminders" as const, label: "Reminders" },
  { value: "lists" as const, label: "Lists" }
];

export function TasksRoute({ snapshot, connection, activeMode, focusedRecord, busyOperation, callbacks, loadError = null }: TasksRouteProps): JSX.Element {
  const [editor, setEditor] = useState<Editor | null>(null);
  const busy = busyOperation !== null;
  const openCreator = (): void => {
    setEditor(activeMode === "tasks"
      ? { kind: "task", record: null }
      : activeMode === "reminders"
        ? { kind: "reminder", record: null }
        : { kind: "list", record: null });
  };

  return (
    <div className="information-route tasks-route" aria-busy={busy}>
      <header className="information-route-header">
        <div><span className="information-kicker">LOCAL + GOOGLE</span><h1>Tasks &amp; Lists</h1></div>
        <p>Plan local work anytime. Connected Google tasks appear alongside it.</p>
      </header>
      <SegmentedSelection value={activeMode} options={modes} onChange={(mode) => { setEditor(null); callbacks.setMode(mode); }} label="Tasks and lists mode" disabled={busy} />
      <InformationConnectionNotice connection={connection} onOpenSettings={callbacks.openSettings} onRetry={callbacks.retry} />
      {loadError && <p className="information-inline-error" role="alert">{loadError}</p>}

      <section className="information-route-content" aria-label={`${modeLabel(activeMode)} content`}>
        {activeMode === "tasks" && <TasksMode snapshot={snapshot} focusedRecord={focusedRecord} busy={busy} callbacks={callbacks} onEdit={(record) => setEditor({ kind: "task", record })} />}
        {activeMode === "reminders" && <RemindersMode snapshot={snapshot} focusedRecord={focusedRecord} busy={busy} callbacks={callbacks} onEdit={(record) => setEditor({ kind: "reminder", record })} />}
        {activeMode === "lists" && <ListsMode snapshot={snapshot} focusedRecord={focusedRecord} busy={busy} callbacks={callbacks} onEditList={(record) => setEditor({ kind: "list", record })} onEditItem={(checklistId, record) => setEditor({ kind: "item", checklistId, record })} />}
        {editor?.kind === "task" && <TaskEditor record={editor.record} taskListId={localTaskListId(snapshot)} busy={busy} onCancel={() => setEditor(null)} onSave={async (request) => { await callbacks.mutate(request); setEditor(null); }} />}
        {editor?.kind === "reminder" && <ReminderEditor record={editor.record} busy={busy} onCancel={() => setEditor(null)} onSave={async (request) => { await callbacks.mutate(request); setEditor(null); }} />}
        {editor?.kind === "list" && <ListEditor record={editor.record} busy={busy} onCancel={() => setEditor(null)} onSave={async (request) => { await callbacks.mutate(request); setEditor(null); }} />}
        {editor?.kind === "item" && <ChecklistItemEditor checklistId={editor.checklistId} record={editor.record} busy={busy} onCancel={() => setEditor(null)} onSave={async (request) => { await callbacks.mutate(request); setEditor(null); }} />}
      </section>

      <section className="information-lower-actions" role="region" aria-label={`${modeLabel(activeMode)} actions`} data-action-placement="lower-half">
        <Pressable className="information-primary-action" disabled={busy} onClick={openCreator}>{creatorLabel(activeMode)}</Pressable>
      </section>
    </div>
  );
}

function TasksMode({ snapshot, focusedRecord, busy, callbacks, onEdit }: {
  snapshot: TasksDetailSnapshot;
  focusedRecord: InformationFocus | null;
  busy: boolean;
  callbacks: TasksRouteCallbacks;
  onEdit: (record: TaskView) => void;
}): JSX.Element {
  if (snapshot.tasks.length === 0) return <EmptyInformation title="No tasks yet" detail="Add a local task to start planning." />;
  return <div className="information-record-list">{snapshot.tasks.map((task) => {
    const localOrder = snapshot.tasks.filter((candidate) => candidate.source === "local" && candidate.taskListId === task.taskListId);
    const localIndex = localOrder.findIndex((candidate) => candidate.id === task.id);
    return <article key={task.id} className="information-record" data-source={task.source} data-completed={String(task.completed)} data-focused={String(focusedRecord?.kind === "task" && focusedRecord.id === task.id)} style={task.indent ? { marginInlineStart: `${task.indent * 24}px` } : undefined}>
      <div className="information-record-copy">
        <span className="information-source">{task.source === "local" ? "Local" : "Google"} · {task.taskListLabel}</span>
        <h2>{task.title}</h2>
        <p><time>{formatDateOnly(task.dueDate)}</time>{task.important && <span> · Important</span>}</p>
        {task.notes && <small>{task.notes}</small>}
      </div>
      <div className="information-row-actions">
        <Pressable disabled={busy} onClick={() => void callbacks.mutate({ kind: "task.complete", source: task.source, taskId: task.id, completed: !task.completed })}>{task.completed ? `Reopen ${task.title}` : `Complete ${task.title}`}</Pressable>
        {task.canEdit && <Pressable disabled={busy} onClick={() => { callbacks.focus?.({ kind: "task", id: task.id }); onEdit(task); }}>Edit {task.title}</Pressable>}
        {task.source === "local" && task.canReorder && <>
          <Pressable disabled={busy || localIndex <= 0} onClick={() => void reorderTask(localOrder, localIndex, -1, callbacks)}>Move {task.title} up</Pressable>
          <Pressable disabled={busy || localIndex < 0 || localIndex >= localOrder.length - 1} onClick={() => void reorderTask(localOrder, localIndex, 1, callbacks)}>Move {task.title} down</Pressable>
        </>}
        {task.canDelete && <Pressable feedback="failure" disabled={busy} onClick={() => void callbacks.mutate({ kind: "task.delete", source: task.source, taskId: task.id })}>Delete {task.title}</Pressable>}
      </div>
    </article>;
  })}</div>;
}

function RemindersMode({ snapshot, focusedRecord, busy, callbacks, onEdit }: {
  snapshot: TasksDetailSnapshot;
  focusedRecord: InformationFocus | null;
  busy: boolean;
  callbacks: TasksRouteCallbacks;
  onEdit: (record: ReminderView) => void;
}): JSX.Element {
  if (snapshot.reminders.length === 0) return <EmptyInformation title="No reminders yet" detail="Add a one-time local reminder." />;
  return <div className="information-record-list">{snapshot.reminders.map((reminder) => <article key={reminder.id} className="information-record" data-source="local" data-completed={String(reminder.completed)} data-focused={String(focusedRecord?.kind === "reminder" && focusedRecord.id === reminder.id)}>
    <div className="information-record-copy"><span className="information-source">Local reminder</span><h2>{reminder.title}</h2><p>{formatReminderTime(reminder.dueAt)}</p>{reminder.notes && <small>{reminder.notes}</small>}</div>
    <div className="information-row-actions">
      {!reminder.completed && <Pressable disabled={busy} onClick={() => void callbacks.mutate({ kind: "reminder.complete", source: "local", reminderId: reminder.id })}>Complete {reminder.title}</Pressable>}
      {reminder.canEdit && <Pressable disabled={busy} onClick={() => { callbacks.focus?.({ kind: "reminder", id: reminder.id }); onEdit(reminder); }}>Edit {reminder.title}</Pressable>}
      {reminder.canDelete && <Pressable feedback="failure" disabled={busy} onClick={() => void callbacks.mutate({ kind: "reminder.delete", source: "local", reminderId: reminder.id })}>Delete {reminder.title}</Pressable>}
    </div>
  </article>)}</div>;
}

function ListsMode({ snapshot, focusedRecord, busy, callbacks, onEditList, onEditItem }: {
  snapshot: TasksDetailSnapshot;
  focusedRecord: InformationFocus | null;
  busy: boolean;
  callbacks: TasksRouteCallbacks;
  onEditList: (record: ChecklistView) => void;
  onEditItem: (checklistId: string, record: ChecklistItemView | null) => void;
}): JSX.Element {
  if (snapshot.checklists.length === 0) return <EmptyInformation title="No lists yet" detail="Add a local checklist or shopping list." />;
  return <div className="information-checklists">{snapshot.checklists.map((list) => {
    const items = snapshot.checklistItems.filter((item) => item.checklistId === list.id);
    return <article key={list.id} className="information-checklist" data-focused={String(focusedRecord?.kind === "list" && focusedRecord.id === list.id)}>
      <header><div><span className="information-source">Local list</span><h2>{list.title}</h2><p>{list.completedItemCount} of {list.itemCount} complete</p></div><div className="information-row-actions">
        {list.canEdit && <Pressable disabled={busy} onClick={() => { callbacks.focus?.({ kind: "list", id: list.id }); onEditList(list); }}>Edit {list.title}</Pressable>}
        <Pressable disabled={busy} onClick={() => onEditItem(list.id, null)}>Add item to {list.title}</Pressable>
        {list.canDelete && <Pressable feedback="failure" disabled={busy} onClick={() => void callbacks.mutate({ kind: "checklist.delete", source: "local", checklistId: list.id })}>Delete {list.title}</Pressable>}
      </div></header>
      {items.length === 0 ? <p className="information-empty-inline">No items in this list.</p> : <ul>{items.map((item, index) => <li key={item.id} data-completed={String(item.completed)}>
        <span>{item.title}</span>
        <div className="information-row-actions">
          <Pressable disabled={busy} onClick={() => void callbacks.mutate({ kind: "checklist-item.complete", source: "local", checklistItemId: item.id, completed: !item.completed })}>{item.completed ? `Reopen ${item.title}` : `Complete ${item.title}`}</Pressable>
          {item.canEdit && <Pressable disabled={busy} onClick={() => onEditItem(list.id, item)}>Edit {item.title}</Pressable>}
          {item.canReorder && <>
            <Pressable disabled={busy || index === 0} onClick={() => void reorderChecklistItem(items, index, -1, list.id, callbacks)}>Move {item.title} up</Pressable>
            <Pressable disabled={busy || index === items.length - 1} onClick={() => void reorderChecklistItem(items, index, 1, list.id, callbacks)}>Move {item.title} down</Pressable>
          </>}
          {item.canDelete && <Pressable feedback="failure" disabled={busy} onClick={() => void callbacks.mutate({ kind: "checklist-item.delete", source: "local", checklistItemId: item.id })}>Delete {item.title}</Pressable>}
        </div>
      </li>)}</ul>}
    </article>;
  })}</div>;
}

function TaskEditor({ record, taskListId, busy, onCancel, onSave }: { record: TaskView | null; taskListId: string; busy: boolean; onCancel: () => void; onSave: (request: InformationMutationRequest) => Promise<void> }): JSX.Element {
  const [title, setTitle] = useState(record?.title ?? "");
  const [notes, setNotes] = useState(record?.notes ?? "");
  const [dueDate, setDueDate] = useState(record?.dueDate ?? "");
  const [important, setImportant] = useState(record?.important ?? false);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const request: InformationMutationRequest = record
      ? { kind: "task.update", source: record.source, taskId: record.id, title, notes, dueDate: dueDate || null, important }
      : { kind: "task.create", source: "local", taskListId, title, notes, dueDate: dueDate || null, important };
    void onSave(request);
  };
  return <form className="information-editor" aria-label={record ? `Edit ${record.title}` : "Add local task"} onSubmit={submit}>
    <h2>{record ? "Edit task" : "New local task"}</h2>
    <label>Task title<input aria-label="Task title" required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
    <label>Due date<input aria-label="Task due date" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label>
    <label>Notes<textarea aria-label="Task notes" maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
    <label className="information-check-option"><input type="checkbox" checked={important} onChange={(event) => setImportant(event.target.checked)} /> Important</label>
    <div className="information-editor-actions"><Pressable type="button" disabled={busy} onClick={onCancel}>Cancel</Pressable><Pressable type="submit" disabled={busy || title.trim().length === 0}>{record ? "Save task" : "Add task"}</Pressable></div>
  </form>;
}

function ReminderEditor({ record, busy, onCancel, onSave }: { record: ReminderView | null; busy: boolean; onCancel: () => void; onSave: (request: InformationMutationRequest) => Promise<void> }): JSX.Element {
  const [title, setTitle] = useState(record?.title ?? "");
  const [notes, setNotes] = useState(record?.notes ?? "");
  const initialDueAt = record ? reminderInputValue(record.dueAt) : "";
  const [dueAt, setDueAt] = useState(initialDueAt);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    // A minute-only field cannot reconstruct seconds or identify a DST fold.
    const dueAtIso = record && dueAt === initialDueAt ? record.dueAt : new Date(dueAt).toISOString();
    const request: InformationMutationRequest = record
      ? { kind: "reminder.update", source: "local", reminderId: record.id, title, notes, dueAt: dueAtIso, checklistId: record.checklistId }
      : { kind: "reminder.create", source: "local", title, notes, dueAt: dueAtIso, checklistId: null };
    void onSave(request);
  };
  return <form className="information-editor" aria-label={record ? `Edit ${record.title}` : "Add local reminder"} onSubmit={submit}>
    <h2>{record ? "Edit reminder" : "New local reminder"}</h2>
    <label>Reminder title<input aria-label="Reminder title" required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
    <label>Reminder time<input aria-label="Reminder time" type="datetime-local" required value={dueAt} onChange={(event) => setDueAt(event.target.value)} /></label>
    <label>Notes<textarea aria-label="Reminder notes" maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
    <div className="information-editor-actions"><Pressable type="button" disabled={busy} onClick={onCancel}>Cancel</Pressable><Pressable type="submit" disabled={busy || title.trim().length === 0 || !dueAt}>{record ? "Save reminder" : "Save reminder"}</Pressable></div>
  </form>;
}

function reminderInputValue(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function ListEditor({ record, busy, onCancel, onSave }: { record: ChecklistView | null; busy: boolean; onCancel: () => void; onSave: (request: InformationMutationRequest) => Promise<void> }): JSX.Element {
  const [title, setTitle] = useState(record?.title ?? "");
  const [notes, setNotes] = useState(record?.notes ?? "");
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    void onSave(record
      ? { kind: "checklist.update", source: "local", checklistId: record.id, title, notes }
      : { kind: "checklist.create", source: "local", title, notes });
  };
  return <form className="information-editor" aria-label={record ? `Edit ${record.title}` : "Add local list"} onSubmit={submit}>
    <h2>{record ? "Edit list" : "New local list"}</h2>
    <label>List title<input aria-label="List title" required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
    <label>Notes<textarea aria-label="List notes" maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
    <div className="information-editor-actions"><Pressable type="button" disabled={busy} onClick={onCancel}>Cancel</Pressable><Pressable type="submit" disabled={busy || title.trim().length === 0}>{record ? "Save list" : "Add list"}</Pressable></div>
  </form>;
}

function ChecklistItemEditor({ checklistId, record, busy, onCancel, onSave }: { checklistId: string; record: ChecklistItemView | null; busy: boolean; onCancel: () => void; onSave: (request: InformationMutationRequest) => Promise<void> }): JSX.Element {
  const [title, setTitle] = useState(record?.title ?? "");
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    void onSave(record
      ? { kind: "checklist-item.update", source: "local", checklistItemId: record.id, title }
      : { kind: "checklist-item.create", source: "local", checklistId, title });
  };
  return <form className="information-editor" aria-label={record ? `Edit ${record.title}` : "Add list item"} onSubmit={submit}>
    <h2>{record ? "Edit list item" : "New list item"}</h2>
    <label>Item title<input aria-label="Item title" required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
    <div className="information-editor-actions"><Pressable type="button" disabled={busy} onClick={onCancel}>Cancel</Pressable><Pressable type="submit" disabled={busy || title.trim().length === 0}>{record ? "Save item" : "Add item"}</Pressable></div>
  </form>;
}

function EmptyInformation({ title, detail }: { title: string; detail: string }): JSX.Element {
  return <section className="information-empty"><h2>{title}</h2><p>{detail}</p></section>;
}

function reorderTask(tasks: readonly TaskView[], index: number, delta: -1 | 1, callbacks: TasksRouteCallbacks): void {
  const target = index + delta;
  if (index < 0 || target < 0 || target >= tasks.length) return;
  const taskIds = tasks.map((task) => task.id);
  [taskIds[index], taskIds[target]] = [taskIds[target], taskIds[index]];
  void callbacks.mutate({ kind: "task.reorder-local", source: "local", taskListId: tasks[index].taskListId, taskIds });
}

function reorderChecklistItem(items: readonly ChecklistItemView[], index: number, delta: -1 | 1, checklistId: string, callbacks: TasksRouteCallbacks): void {
  const target = index + delta;
  if (index < 0 || target < 0 || target >= items.length) return;
  const checklistItemIds = items.map((item) => item.id);
  [checklistItemIds[index], checklistItemIds[target]] = [checklistItemIds[target], checklistItemIds[index]];
  void callbacks.mutate({ kind: "checklist-item.reorder", source: "local", checklistId, checklistItemIds });
}

function localTaskListId(snapshot: TasksDetailSnapshot): string {
  return snapshot.taskLists.find((list) => list.source === "local" && list.selected)?.id
    ?? snapshot.taskLists.find((list) => list.source === "local")?.id
    ?? "local-inbox";
}

function modeLabel(mode: TasksRouteMode): string {
  return mode === "tasks" ? "Tasks" : mode === "reminders" ? "Reminders" : "Lists";
}

function creatorLabel(mode: TasksRouteMode): string {
  return mode === "tasks" ? "Add local task" : mode === "reminders" ? "Add local reminder" : "Add local list";
}
