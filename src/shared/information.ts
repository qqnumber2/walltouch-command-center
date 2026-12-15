import { z } from "zod";

const informationLabelSchema = z.string().trim().min(1).max(160);
const informationNotesSchema = z.string().trim().max(2_000);
const informationTimestampSchema = z.string().max(35).datetime({ offset: true });
const paginationOffsetSchema = z.number().int().min(0).max(10_000);
const paginationLimitSchema = z.number().int().min(1).max(100);

export const informationSourceSchema = z.enum(["local", "google"]);
export type InformationSource = z.infer<typeof informationSourceSchema>;

export const informationReasonSchema = z.enum([
  "oauth-client-required", "authorization-expired", "scope-required",
  "api-not-enabled", "account-not-allowed", "rate-limited", "offline",
  "calendar-resync-required", "provider-unavailable", "result-limited"
]);
export type InformationReason = z.infer<typeof informationReasonSchema>;

export function isRealCalendarDate(value: string): boolean {
  const [year, month, day] = value.split("-").map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export const dateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealCalendarDate);
export const informationIdSchema = z.string().min(1).max(120).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
export type InformationId = z.infer<typeof informationIdSchema>;

export const informationSyncStateSchema = z.enum(["local", "live", "stale", "needs-action", "error"]);
export type InformationSyncState = z.infer<typeof informationSyncStateSchema>;

export const googleProviderHealthStateSchema = z.enum([
  "disconnected",
  "connecting",
  "live",
  "stale",
  "offline",
  "needs-action",
  "error"
]);
export type GoogleProviderHealthState = z.infer<typeof googleProviderHealthStateSchema>;

const localTaskListSchema = z.strictObject({
  id: informationIdSchema,
  source: z.literal("local"),
  title: informationLabelSchema,
  selected: z.boolean(),
  createdAt: informationTimestampSchema,
  updatedAt: informationTimestampSchema
});

const localTaskSchema = z.strictObject({
  id: informationIdSchema,
  source: z.literal("local"),
  taskListId: informationIdSchema,
  title: informationLabelSchema,
  notes: informationNotesSchema,
  dueDate: dateOnlySchema.nullable(),
  completed: z.boolean(),
  important: z.boolean(),
  position: z.number().int().min(0).max(100_000),
  createdAt: informationTimestampSchema,
  updatedAt: informationTimestampSchema
});

const localReminderSchema = z.strictObject({
  id: informationIdSchema,
  source: z.literal("local"),
  title: informationLabelSchema,
  notes: informationNotesSchema,
  dueAt: informationTimestampSchema,
  completed: z.boolean(),
  checklistId: informationIdSchema.nullable(),
  createdAt: informationTimestampSchema,
  updatedAt: informationTimestampSchema
});

const localChecklistSchema = z.strictObject({
  id: informationIdSchema,
  source: z.literal("local"),
  title: informationLabelSchema,
  notes: informationNotesSchema,
  createdAt: informationTimestampSchema,
  updatedAt: informationTimestampSchema
});

const localChecklistItemSchema = z.strictObject({
  id: informationIdSchema,
  source: z.literal("local"),
  checklistId: informationIdSchema,
  title: informationLabelSchema,
  completed: z.boolean(),
  position: z.number().int().min(0).max(100_000),
  createdAt: informationTimestampSchema,
  updatedAt: informationTimestampSchema
});

export const localInformationStateSchema = z.strictObject({
  taskLists: z.array(localTaskListSchema).min(1).max(64),
  tasks: z.array(localTaskSchema).max(2_000),
  reminders: z.array(localReminderSchema).max(2_000),
  checklists: z.array(localChecklistSchema).max(512),
  checklistItems: z.array(localChecklistItemSchema).max(8_000)
});
export type LocalInformationState = z.infer<typeof localInformationStateSchema>;

export const defaultLocalInformationState: LocalInformationState = {
  taskLists: [{
    id: "local-inbox",
    source: "local",
    title: "Inbox",
    selected: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z"
  }],
  tasks: [],
  reminders: [],
  checklists: [],
  checklistItems: []
};

export const googleCalendarRecordSchema = z.strictObject({
  id: informationIdSchema,
  providerResourceId: z.string().trim().min(1).max(512),
  providerRevision: z.string().trim().max(512).nullable(),
  title: informationLabelSchema,
  selected: z.boolean(),
  // Older caches predate Calendar write-capability discovery and remain read-only until refresh.
  canWrite: z.boolean().optional(),
  color: z.string().trim().max(64).nullable(),
  updatedAt: informationTimestampSchema
});

const googleTaskListRecordSchema = z.strictObject({
  id: informationIdSchema,
  providerResourceId: z.string().trim().min(1).max(512),
  providerRevision: z.string().trim().max(512).nullable(),
  title: informationLabelSchema,
  selected: z.boolean(),
  updatedAt: informationTimestampSchema
});

export const googleSelfResponseStatusSchema = z.enum(["none", "needs-action", "declined", "tentative", "accepted"]);

export const googleCalendarEventRecordSchema = z.strictObject({
  id: informationIdSchema,
  calendarId: informationIdSchema,
  providerResourceId: z.string().trim().min(1).max(512),
  providerRevision: z.string().trim().max(512).nullable(),
  providerUrl: z.string().url().max(2_048).nullable(),
  title: informationLabelSchema,
  notes: informationNotesSchema,
  startAt: informationTimestampSchema,
  endAt: informationTimestampSchema,
  allDay: z.boolean(),
  location: informationLabelSchema.nullable(),
  selfResponseStatus: googleSelfResponseStatusSchema,
  canEdit: z.boolean(),
  canDelete: z.boolean(),
  canMove: z.boolean(),
  updatedAt: informationTimestampSchema
});

const googleTaskRecordSchema = z.strictObject({
  id: informationIdSchema,
  taskListId: informationIdSchema,
  providerResourceId: z.string().trim().min(1).max(512),
  providerRevision: z.string().trim().max(512).nullable(),
  providerUrl: z.string().url().max(2_048).nullable(),
  title: informationLabelSchema,
  notes: informationNotesSchema,
  dueDate: dateOnlySchema.nullable(),
  completed: z.boolean(),
  important: z.boolean(),
  position: z.number().int().min(0).max(100_000),
  // Google Tasks hierarchy is presentation metadata; older provider caches omit it.
  indent: z.number().int().min(0).max(10).optional(),
  updatedAt: informationTimestampSchema
});

const googleSyncStateSchema = z.strictObject({
  calendar: informationTimestampSchema.nullable(),
  tasks: informationTimestampSchema.nullable(),
  // A Google Calendar sync token is main-process cache metadata. It is never
  // projected to renderer snapshots.
  calendarSyncToken: z.string().trim().min(1).max(2_048).nullable().optional()
});

export const googleInformationCacheSchema = z.strictObject({
  calendars: z.array(googleCalendarRecordSchema).max(128),
  taskLists: z.array(googleTaskListRecordSchema).max(128),
  events: z.array(googleCalendarEventRecordSchema).max(12_000),
  tasks: z.array(googleTaskRecordSchema).max(4_000),
  sync: googleSyncStateSchema
});
export type GoogleInformationCache = z.infer<typeof googleInformationCacheSchema>;

export const emptyGoogleInformationCache: GoogleInformationCache = {
  calendars: [], taskLists: [], events: [], tasks: [], sync: { calendar: null, tasks: null, calendarSyncToken: null }
};

export const informationDocumentV1Schema = z.strictObject({
  version: z.literal(1),
  local: localInformationStateSchema,
  google: googleInformationCacheSchema
});
export type InformationDocumentV1 = z.infer<typeof informationDocumentV1Schema>;

export const storedInformationEnvelopeV1Schema = z.strictObject({
  version: z.literal(1),
  local: localInformationStateSchema,
  google: z.unknown()
});
export type StoredInformationEnvelopeV1 = z.infer<typeof storedInformationEnvelopeV1Schema>;

export const calendarEventViewSchema = z.strictObject({
  id: informationIdSchema,
  source: informationSourceSchema,
  calendarId: informationIdSchema,
  calendarLabel: informationLabelSchema,
  title: informationLabelSchema,
  notes: informationNotesSchema,
  startAt: informationTimestampSchema,
  endAt: informationTimestampSchema,
  allDay: z.boolean(),
  location: informationLabelSchema.nullable(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
  canMove: z.boolean(),
  syncState: informationSyncStateSchema
});
export type CalendarEventView = z.infer<typeof calendarEventViewSchema>;

export const taskViewSchema = z.strictObject({
  id: informationIdSchema,
  source: informationSourceSchema,
  taskListId: informationIdSchema,
  taskListLabel: informationLabelSchema,
  title: informationLabelSchema,
  notes: informationNotesSchema,
  dueDate: dateOnlySchema.nullable(),
  completed: z.boolean(),
  important: z.boolean(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
  canReorder: z.boolean(),
  indent: z.number().int().min(0).max(10).optional(),
  syncState: informationSyncStateSchema
});
export type TaskView = z.infer<typeof taskViewSchema>;

export const taskListViewSchema = z.strictObject({
  id: informationIdSchema,
  source: informationSourceSchema,
  title: informationLabelSchema,
  selected: z.boolean(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
  syncState: informationSyncStateSchema
});
export type TaskListView = z.infer<typeof taskListViewSchema>;

export const reminderViewSchema = z.strictObject({
  id: informationIdSchema,
  source: z.literal("local"),
  title: informationLabelSchema,
  notes: informationNotesSchema,
  dueAt: informationTimestampSchema,
  completed: z.boolean(),
  checklistId: informationIdSchema.nullable(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
  syncState: z.literal("local")
});
export type ReminderView = z.infer<typeof reminderViewSchema>;

export const checklistViewSchema = z.strictObject({
  id: informationIdSchema,
  source: z.literal("local"),
  title: informationLabelSchema,
  notes: informationNotesSchema,
  itemCount: z.number().int().min(0).max(8_000),
  completedItemCount: z.number().int().min(0).max(8_000),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
  syncState: z.literal("local")
});
export type ChecklistView = z.infer<typeof checklistViewSchema>;

export const checklistItemViewSchema = z.strictObject({
  id: informationIdSchema,
  checklistId: informationIdSchema,
  title: informationLabelSchema,
  completed: z.boolean(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
  canReorder: z.boolean()
});
export type ChecklistItemView = z.infer<typeof checklistItemViewSchema>;

export const calendarDetailRequestSchema = z.strictObject({
  mode: z.enum(["month", "upcoming", "past", "day"]),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  refresh: z.boolean().optional(),
  offset: paginationOffsetSchema,
  limit: paginationLimitSchema
});
export type CalendarDetailRequest = z.infer<typeof calendarDetailRequestSchema>;

export const tasksDetailRequestSchema = z.strictObject({
  mode: z.enum(["tasks", "reminders", "lists"]),
  offset: paginationOffsetSchema,
  limit: paginationLimitSchema
});
export type TasksDetailRequest = z.infer<typeof tasksDetailRequestSchema>;

export const calendarDetailSnapshotSchema = z.strictObject({
  generatedAt: informationTimestampSchema,
  events: z.array(calendarEventViewSchema).max(1000),
  rangeLimited: z.boolean().optional(),
  refreshError: z.string().max(300).optional(),
  calendars: z.array(z.strictObject({ id: informationIdSchema, title: informationLabelSchema, selected: z.boolean(), source: informationSourceSchema, canWrite: z.boolean().optional() })).max(128),
  total: z.number().int().min(0).max(100_000)
});
export type CalendarDetailSnapshot = z.infer<typeof calendarDetailSnapshotSchema>;

export const tasksDetailSnapshotSchema = z.strictObject({
  generatedAt: informationTimestampSchema,
  tasks: z.array(taskViewSchema).max(100),
  reminders: z.array(reminderViewSchema).max(100),
  taskLists: z.array(taskListViewSchema).max(128),
  checklists: z.array(checklistViewSchema).max(512),
  checklistItems: z.array(checklistItemViewSchema).max(8_000),
  total: z.number().int().min(0).max(100_000)
});
export type TasksDetailSnapshot = z.infer<typeof tasksDetailSnapshotSchema>;

export const informationTodayProjectionSchema = z.strictObject({
  generatedAt: informationTimestampSchema,
  calendar: z.array(calendarEventViewSchema).max(8),
  tasks: z.array(taskViewSchema).max(8),
  reminders: z.array(reminderViewSchema).max(8)
});
export type InformationTodayProjection = z.infer<typeof informationTodayProjectionSchema>;

const taskCreateRequestSchema = z.strictObject({
  kind: z.literal("task.create"), source: informationSourceSchema, taskListId: informationIdSchema,
  title: informationLabelSchema, notes: informationNotesSchema, dueDate: dateOnlySchema.nullable(), important: z.boolean()
});
const taskUpdateRequestSchema = z.strictObject({
  kind: z.literal("task.update"), source: informationSourceSchema, taskId: informationIdSchema,
  title: informationLabelSchema, notes: informationNotesSchema, dueDate: dateOnlySchema.nullable(), important: z.boolean()
});
const taskCompleteRequestSchema = z.strictObject({ kind: z.literal("task.complete"), source: informationSourceSchema, taskId: informationIdSchema, completed: z.boolean() });
const taskReorderLocalRequestSchema = z.strictObject({ kind: z.literal("task.reorder-local"), source: z.literal("local"), taskListId: informationIdSchema, taskIds: z.array(informationIdSchema).min(1).max(2_000) });
const taskDeleteRequestSchema = z.strictObject({ kind: z.literal("task.delete"), source: informationSourceSchema, taskId: informationIdSchema });
const reminderCreateRequestSchema = z.strictObject({ kind: z.literal("reminder.create"), source: z.literal("local"), title: informationLabelSchema, notes: informationNotesSchema, dueAt: informationTimestampSchema, checklistId: informationIdSchema.nullable() });
const reminderUpdateRequestSchema = z.strictObject({ kind: z.literal("reminder.update"), source: z.literal("local"), reminderId: informationIdSchema, title: informationLabelSchema, notes: informationNotesSchema, dueAt: informationTimestampSchema, checklistId: informationIdSchema.nullable() });
const reminderCompleteRequestSchema = z.strictObject({ kind: z.literal("reminder.complete"), source: z.literal("local"), reminderId: informationIdSchema });
const reminderDeleteRequestSchema = z.strictObject({ kind: z.literal("reminder.delete"), source: z.literal("local"), reminderId: informationIdSchema });
const checklistCreateRequestSchema = z.strictObject({ kind: z.literal("checklist.create"), source: z.literal("local"), title: informationLabelSchema, notes: informationNotesSchema });
const checklistUpdateRequestSchema = z.strictObject({ kind: z.literal("checklist.update"), source: z.literal("local"), checklistId: informationIdSchema, title: informationLabelSchema, notes: informationNotesSchema });
const checklistDeleteRequestSchema = z.strictObject({ kind: z.literal("checklist.delete"), source: z.literal("local"), checklistId: informationIdSchema });
const checklistItemCreateRequestSchema = z.strictObject({ kind: z.literal("checklist-item.create"), source: z.literal("local"), checklistId: informationIdSchema, title: informationLabelSchema });
const checklistItemUpdateRequestSchema = z.strictObject({ kind: z.literal("checklist-item.update"), source: z.literal("local"), checklistItemId: informationIdSchema, title: informationLabelSchema });
const checklistItemCompleteRequestSchema = z.strictObject({ kind: z.literal("checklist-item.complete"), source: z.literal("local"), checklistItemId: informationIdSchema, completed: z.boolean() });
const checklistItemReorderRequestSchema = z.strictObject({ kind: z.literal("checklist-item.reorder"), source: z.literal("local"), checklistId: informationIdSchema, checklistItemIds: z.array(informationIdSchema).min(1).max(8_000) });
const checklistItemDeleteRequestSchema = z.strictObject({ kind: z.literal("checklist-item.delete"), source: z.literal("local"), checklistItemId: informationIdSchema });
const calendarEventCreateRequestSchema = z.strictObject({ kind: z.literal("calendar-event.create"), source: z.literal("google"), calendarId: informationIdSchema, title: informationLabelSchema, notes: informationNotesSchema, startAt: informationTimestampSchema, endAt: informationTimestampSchema, allDay: z.boolean(), location: informationLabelSchema.nullable() });
const calendarEventUpdateRequestSchema = z.strictObject({ kind: z.literal("calendar-event.update"), source: z.literal("google"), eventId: informationIdSchema, title: informationLabelSchema, notes: informationNotesSchema, startAt: informationTimestampSchema, endAt: informationTimestampSchema, allDay: z.boolean(), location: informationLabelSchema.nullable(), calendarId: informationIdSchema });
const calendarEventDeleteRequestSchema = z.strictObject({ kind: z.literal("calendar-event.delete"), source: z.literal("google"), eventId: informationIdSchema });

export const informationMutationRequestSchema = z.discriminatedUnion("kind", [
  taskCreateRequestSchema, taskUpdateRequestSchema, taskCompleteRequestSchema, taskReorderLocalRequestSchema, taskDeleteRequestSchema,
  reminderCreateRequestSchema, reminderUpdateRequestSchema, reminderCompleteRequestSchema, reminderDeleteRequestSchema,
  checklistCreateRequestSchema, checklistUpdateRequestSchema, checklistDeleteRequestSchema,
  checklistItemCreateRequestSchema, checklistItemUpdateRequestSchema, checklistItemCompleteRequestSchema, checklistItemReorderRequestSchema, checklistItemDeleteRequestSchema,
  calendarEventCreateRequestSchema, calendarEventUpdateRequestSchema, calendarEventDeleteRequestSchema
]);
export type InformationMutationRequest = z.infer<typeof informationMutationRequestSchema>;

export const informationMutationResultSchema = z.union([
  z.strictObject({ status: z.literal("committed") }),
  z.strictObject({ status: z.literal("rejected"), reason: z.enum(["not-found", "read-only", "source-mismatch", "invalid-request", "provider-unavailable", "conflict"]) })
]);
export type InformationMutationResult = z.infer<typeof informationMutationResultSchema>;

export const googleAccountSnapshotSchema = z.strictObject({
  state: z.enum(["unconfigured", "disconnected", "connecting", "connected", "needs-action"]),
  accountLabel: informationLabelSchema.nullable(),
  updatedAt: informationTimestampSchema.nullable(),
  reason: informationReasonSchema.optional()
});
export type GoogleAccountSnapshot = z.infer<typeof googleAccountSnapshotSchema>;

export const googleConnectionSnapshotSchema = z.strictObject({
  account: googleAccountSnapshotSchema,
  calendar: z.strictObject({ state: googleProviderHealthStateSchema, updatedAt: informationTimestampSchema.nullable(), reason: informationReasonSchema.optional() }),
  tasks: z.strictObject({ state: googleProviderHealthStateSchema, updatedAt: informationTimestampSchema.nullable(), reason: informationReasonSchema.optional() }),
  selectedCalendarIds: z.array(informationIdSchema).max(12),
  selectedTaskListIds: z.array(informationIdSchema).max(20)
});
export type GoogleConnectionSnapshot = z.infer<typeof googleConnectionSnapshotSchema>;

export const googleCalendarSelectionRequestSchema = z.strictObject({ calendarIds: z.array(informationIdSchema).max(12) });
export type GoogleCalendarSelectionRequest = z.infer<typeof googleCalendarSelectionRequestSchema>;
export const googleTaskListSelectionRequestSchema = z.strictObject({ taskListIds: z.array(informationIdSchema).max(20) });
export type GoogleTaskListSelectionRequest = z.infer<typeof googleTaskListSelectionRequestSchema>;
export const informationProviderItemOpenRequestSchema = z.strictObject({ itemId: informationIdSchema });
export type InformationProviderItemOpenRequest = z.infer<typeof informationProviderItemOpenRequestSchema>;
