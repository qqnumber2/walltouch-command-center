import {
  calendarDetailRequestSchema,
  calendarDetailSnapshotSchema,
  informationTodayProjectionSchema,
  tasksDetailRequestSchema,
  tasksDetailSnapshotSchema,
  type CalendarDetailRequest,
  type CalendarDetailSnapshot,
  type CalendarEventView,
  type ChecklistItemView,
  type ChecklistView,
  type GoogleInformationCache,
  type InformationDocumentV1,
  type InformationSyncState,
  type InformationTodayProjection,
  type LocalInformationState,
  type ReminderView,
  type TaskListView,
  type TasksDetailRequest,
  type TasksDetailSnapshot,
  type TaskView
} from "../shared/information";

const LIVE_WINDOW_MS = 15 * 60 * 1000;
const TODAY_LIMIT = 8;

interface PositionedTask {
  readonly view: TaskView;
  readonly position: number;
}

export function projectInformationToday(
  document: InformationDocumentV1,
  now: Date,
  locale: string,
  timeZone: string
): InformationTodayProjection {
  const selectedCalendarIds = new Set(document.google.calendars
    .filter(({ selected }) => selected)
    .map(({ id }) => id));
  const calendarLabels = new Map(document.google.calendars.map(({ id, title }) => [id, title]));
  const selectedTaskListIds = new Set(document.google.taskLists
    .filter(({ selected }) => selected)
    .map(({ id }) => id));
  const taskListLabels = new Map([
    ...document.local.taskLists.map(({ id, title }) => [id, title] as const),
    ...document.google.taskLists.map(({ id, title }) => [id, title] as const)
  ]);
  const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  const today = dateOnlyInTimeZone(now, timeZone);

  const calendar = document.google.events
    .filter((event) => selectedCalendarIds.has(event.calendarId))
    .filter(({ selfResponseStatus }) => selfResponseStatus !== "declined")
    .filter(({ endAt }) => Date.parse(endAt) >= now.getTime())
    .sort(compareEvents(collator))
    .slice(0, TODAY_LIMIT)
    .map((event) => calendarEventView(
      event,
      calendarLabels.get(event.calendarId) ?? "Calendar",
      googleSyncState(document.google.sync.calendar, now)
    ));

  const tasks = [
    ...document.local.tasks.map((task) => ({
      view: localTaskView(task, taskListLabels.get(task.taskListId) ?? "Tasks"),
      position: task.position
    })),
    ...document.google.tasks
      .filter((task) => selectedTaskListIds.has(task.taskListId))
      .map((task) => ({
        view: googleTaskView(
          task,
          taskListLabels.get(task.taskListId) ?? "Google Tasks",
          googleSyncState(document.google.sync.tasks, now)
        ),
        position: task.position
      }))
  ]
    .filter(({ view }) => !view.completed)
    .sort(compareTasks(today, collator))
    .slice(0, TODAY_LIMIT)
    .map(({ view }) => view);

  const reminders = document.local.reminders
    .filter(({ completed }) => !completed)
    .sort(compareReminders(collator))
    .slice(0, TODAY_LIMIT)
    .map(reminderView);

  return freezeSnapshot(informationTodayProjectionSchema.parse({
    generatedAt: now.toISOString(),
    calendar,
    tasks,
    reminders
  }));
}

export function projectCalendarDetail(
  document: InformationDocumentV1,
  request: CalendarDetailRequest,
  now: Date,
  locale: string,
  timeZone: string
): CalendarDetailSnapshot {
  const parsedRequest = calendarDetailRequestSchema.parse(request);
  const selectedCalendarIds = new Set(document.google.calendars
    .filter(({ selected }) => selected)
    .map(({ id }) => id));
  const calendarLabels = new Map(document.google.calendars.map(({ id, title }) => [id, title]));
  const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  const currentDay = dateOnlyInTimeZone(now, timeZone);
  const filtered = document.google.events
    .filter((event) => selectedCalendarIds.has(event.calendarId))
    .filter((event) => {
      if (parsedRequest.mode === "month") {
        const month = parsedRequest.month ?? currentDay.slice(0, 7);
        const start = event.allDay ? event.startAt.slice(0, 10) : dateOnlyInTimeZone(new Date(event.startAt), timeZone);
        const end = event.allDay ? new Date(Date.parse(event.endAt) - 1).toISOString().slice(0, 10) : dateOnlyInTimeZone(new Date(Date.parse(event.endAt) - 1), timeZone);
        return start.slice(0, 7) <= month && end.slice(0, 7) >= month;
      }
      if (parsedRequest.mode === "upcoming") return Date.parse(event.endAt) >= now.getTime();
      if (parsedRequest.mode === "past") return Date.parse(event.endAt) < now.getTime();
      return dateOnlyInTimeZone(new Date(event.startAt), timeZone) === currentDay;
    })
    .sort(parsedRequest.mode === "past" ? comparePastEvents(collator) : compareEvents(collator));
  const syncState = googleSyncState(document.google.sync.calendar, now);
  const events = filtered
    .slice(parsedRequest.offset, parsedRequest.offset + parsedRequest.limit)
    .map((event) => calendarEventView(event, calendarLabels.get(event.calendarId) ?? "Calendar", syncState));

  return freezeSnapshot(calendarDetailSnapshotSchema.parse({
    generatedAt: now.toISOString(),
    events,
    calendars: document.google.calendars.map(({ id, title, selected, canWrite }) => ({
      id,
      title,
      selected,
      source: "google" as const,
      canWrite: canWrite ?? false
    })),
    total: filtered.length
  }));
}

export function projectTasksDetail(
  document: InformationDocumentV1,
  request: TasksDetailRequest,
  now: Date,
  locale: string,
  timeZone: string
): TasksDetailSnapshot {
  const parsedRequest = tasksDetailRequestSchema.parse(request);
  const taskListLabels = new Map([
    ...document.local.taskLists.map(({ id, title }) => [id, title] as const),
    ...document.google.taskLists.map(({ id, title }) => [id, title] as const)
  ]);
  const selectedTaskListIds = new Set(document.google.taskLists
    .filter(({ selected }) => selected)
    .map(({ id }) => id));
  const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  const today = dateOnlyInTimeZone(now, timeZone);
  const allTasks = [
    ...document.local.tasks.map((task) => ({
      view: localTaskView(task, taskListLabels.get(task.taskListId) ?? "Tasks"),
      position: task.position
    })),
    ...document.google.tasks
      .filter((task) => selectedTaskListIds.has(task.taskListId))
      .map((task) => ({
        view: googleTaskView(
          task,
          taskListLabels.get(task.taskListId) ?? "Google Tasks",
          googleSyncState(document.google.sync.tasks, now)
        ),
        position: task.position
      }))
  ].sort(compareDetailTasks(today, collator)).map(({ view }) => view);
  const allReminders = document.local.reminders
    .slice()
    .sort(compareDetailReminders(collator))
    .map(reminderView);
  const allChecklists = document.local.checklists
    .slice()
    .sort((left, right) => collator.compare(left.title, right.title) || left.id.localeCompare(right.id))
    .map((checklist) => checklistView(checklist, document.local.checklistItems));

  let tasks: TaskView[] = [];
  let reminders: ReminderView[] = [];
  let checklists: ChecklistView[] = [];
  let checklistItems: ChecklistItemView[] = [];
  let total: number;
  if (parsedRequest.mode === "tasks") {
    total = allTasks.length;
    tasks = paginate(allTasks, parsedRequest);
  } else if (parsedRequest.mode === "reminders") {
    total = allReminders.length;
    reminders = paginate(allReminders, parsedRequest);
  } else {
    total = allChecklists.length;
    checklists = paginate(allChecklists, parsedRequest);
    const visibleChecklistIds = new Set(checklists.map(({ id }) => id));
    checklistItems = document.local.checklistItems
      .filter(({ checklistId }) => visibleChecklistIds.has(checklistId))
      .slice()
      .sort(compareChecklistItems(collator))
      .map(checklistItemView);
  }

  const taskLists: TaskListView[] = [
    ...document.local.taskLists.map(({ id, title, selected }) => ({
      id,
      source: "local" as const,
      title,
      selected,
      canEdit: true,
      canDelete: id !== "local-inbox",
      syncState: "local" as const
    })),
    ...document.google.taskLists.map(({ id, title, selected }) => ({
      id,
      source: "google" as const,
      title,
      selected,
      canEdit: false,
      canDelete: false,
      syncState: googleSyncState(document.google.sync.tasks, now)
    }))
  ];

  return freezeSnapshot(tasksDetailSnapshotSchema.parse({
    generatedAt: now.toISOString(),
    tasks,
    reminders,
    taskLists,
    checklists,
    checklistItems,
    total
  }));
}

function localTaskView(task: LocalInformationState["tasks"][number], taskListLabel: string): TaskView {
  return {
    id: task.id,
    source: "local",
    taskListId: task.taskListId,
    taskListLabel,
    title: task.title,
    notes: task.notes,
    dueDate: task.dueDate,
    completed: task.completed,
    important: task.important,
    canEdit: true,
    canDelete: true,
    canReorder: true,
    syncState: "local"
  };
}

function googleTaskView(
  task: GoogleInformationCache["tasks"][number],
  taskListLabel: string,
  syncState: InformationSyncState
): TaskView {
  return {
    id: task.id,
    source: "google",
    taskListId: task.taskListId,
    taskListLabel,
    title: task.title,
    notes: task.notes,
    dueDate: task.dueDate,
    completed: task.completed,
    important: task.important,
    canEdit: true,
    canDelete: true,
    canReorder: false,
    ...(task.indent === undefined ? {} : { indent: task.indent }),
    syncState
  };
}

function calendarEventView(
  event: GoogleInformationCache["events"][number],
  calendarLabel: string,
  syncState: InformationSyncState
): CalendarEventView {
  return {
    id: event.id,
    source: "google",
    calendarId: event.calendarId,
    calendarLabel,
    title: event.title,
    notes: event.notes,
    startAt: event.startAt,
    endAt: event.endAt,
    allDay: event.allDay,
    location: event.location,
    canEdit: event.canEdit,
    canDelete: event.canDelete,
    canMove: event.canMove,
    syncState
  };
}

function reminderView(reminder: LocalInformationState["reminders"][number]): ReminderView {
  return {
    id: reminder.id,
    source: "local",
    title: reminder.title,
    notes: reminder.notes,
    dueAt: reminder.dueAt,
    completed: reminder.completed,
    checklistId: reminder.checklistId,
    canEdit: true,
    canDelete: true,
    syncState: "local"
  };
}

function checklistView(
  checklist: LocalInformationState["checklists"][number],
  items: LocalInformationState["checklistItems"]
): ChecklistView {
  const ownItems = items.filter(({ checklistId }) => checklistId === checklist.id);
  return {
    id: checklist.id,
    source: "local",
    title: checklist.title,
    notes: checklist.notes,
    itemCount: ownItems.length,
    completedItemCount: ownItems.filter(({ completed }) => completed).length,
    canEdit: true,
    canDelete: true,
    syncState: "local"
  };
}

function checklistItemView(item: LocalInformationState["checklistItems"][number]): ChecklistItemView {
  return {
    id: item.id,
    checklistId: item.checklistId,
    title: item.title,
    completed: item.completed,
    canEdit: true,
    canDelete: true,
    canReorder: true
  };
}

function compareEvents(collator: Intl.Collator): (left: GoogleInformationCache["events"][number], right: GoogleInformationCache["events"][number]) => number {
  return (left, right) => Date.parse(left.startAt) - Date.parse(right.startAt)
    || Date.parse(left.endAt) - Date.parse(right.endAt)
    || collator.compare(left.title, right.title)
    || left.id.localeCompare(right.id);
}

function comparePastEvents(collator: Intl.Collator): (left: GoogleInformationCache["events"][number], right: GoogleInformationCache["events"][number]) => number {
  const upcoming = compareEvents(collator);
  return (left, right) => Date.parse(right.startAt) - Date.parse(left.startAt) || upcoming(left, right);
}

function compareTasks(today: string, collator: Intl.Collator): (left: PositionedTask, right: PositionedTask) => number {
  return (left, right) => taskDueBucket(left.view.dueDate, today) - taskDueBucket(right.view.dueDate, today)
    || compareNullableDates(left.view.dueDate, right.view.dueDate)
    || Number(right.view.important) - Number(left.view.important)
    || left.position - right.position
    || collator.compare(left.view.title, right.view.title)
    || left.view.id.localeCompare(right.view.id);
}

function compareDetailTasks(today: string, collator: Intl.Collator): (left: PositionedTask, right: PositionedTask) => number {
  const activeOrder = compareTasks(today, collator);
  return (left, right) => Number(left.view.completed) - Number(right.view.completed) || activeOrder(left, right);
}

function taskDueBucket(dueDate: string | null, today: string): number {
  if (dueDate === null) return 2;
  return dueDate < today ? 0 : 1;
}

function compareNullableDates(left: string | null, right: string | null): number {
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left.localeCompare(right);
}

function compareReminders(collator: Intl.Collator): (left: LocalInformationState["reminders"][number], right: LocalInformationState["reminders"][number]) => number {
  return (left, right) => Date.parse(left.dueAt) - Date.parse(right.dueAt)
    || collator.compare(left.title, right.title)
    || left.id.localeCompare(right.id);
}

function compareDetailReminders(collator: Intl.Collator): (left: LocalInformationState["reminders"][number], right: LocalInformationState["reminders"][number]) => number {
  const activeOrder = compareReminders(collator);
  return (left, right) => Number(left.completed) - Number(right.completed) || activeOrder(left, right);
}

function compareChecklistItems(collator: Intl.Collator): (left: LocalInformationState["checklistItems"][number], right: LocalInformationState["checklistItems"][number]) => number {
  return (left, right) => left.checklistId.localeCompare(right.checklistId)
    || left.position - right.position
    || collator.compare(left.title, right.title)
    || left.id.localeCompare(right.id);
}

function googleSyncState(lastSync: string | null, now: Date): InformationSyncState {
  if (lastSync === null) return "stale";
  const age = now.getTime() - Date.parse(lastSync);
  return age <= LIVE_WINDOW_MS ? "live" : "stale";
}

function dateOnlyInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const values = new Map(parts.map(({ type, value }) => [type, value]));
  return `${values.get("year")}-${values.get("month")}-${values.get("day")}`;
}

function paginate<T>(items: T[], request: Pick<TasksDetailRequest, "offset" | "limit">): T[] {
  return items.slice(request.offset, request.offset + request.limit);
}

function freezeSnapshot<T>(value: T): T {
  return deepFreeze(structuredClone(value));
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
