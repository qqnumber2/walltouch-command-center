import {
  calendarDetailRequestSchema,
  calendarEventViewSchema,
  dateOnlySchema,
  defaultLocalInformationState,
  googleCalendarSelectionRequestSchema,
  googleConnectionSnapshotSchema,
  googleTaskListSelectionRequestSchema,
  informationDocumentV1Schema,
  informationMutationRequestSchema,
  taskListViewSchema
} from "./information";

const calendarEventView = {
  id: "event-1",
  source: "google",
  calendarId: "calendar-1",
  calendarLabel: "Family",
  title: "Design review",
  notes: "Bring the prototype.",
  startAt: "2026-09-02T17:00:00.000Z",
  endAt: "2026-09-02T18:00:00.000Z",
  allDay: false,
  location: "Studio",
  canEdit: true,
  canDelete: true,
  canMove: true,
  syncState: "live"
} as const;

describe("information contracts", () => {
  it("accepts real calendar dates but rejects timestamps and impossible dates", () => {
    expect(dateOnlySchema.safeParse("2026-09-02").success).toBe(true);
    expect(dateOnlySchema.safeParse("2026-09-02T12:00:00.000Z").success).toBe(false);
    expect(dateOnlySchema.safeParse("2026-02-29").success).toBe(false);
  });

  it("redacts provider identifiers and URLs from renderer calendar views", () => {
    expect(calendarEventViewSchema.safeParse(calendarEventView).success).toBe(true);
    expect(calendarEventViewSchema.safeParse({ ...calendarEventView, providerResourceId: "google-1" }).success).toBe(false);
    expect(calendarEventViewSchema.safeParse({ ...calendarEventView, providerUrl: "https://calendar.google.com/event" }).success).toBe(false);
    expect(calendarEventViewSchema.safeParse({ ...calendarEventView, selfResponseStatus: "accepted" }).success).toBe(false);
  });

  it("provides a valid selected local inbox by default", () => {
    const document = informationDocumentV1Schema.parse({
      version: 1,
      local: defaultLocalInformationState,
      google: { calendars: [], taskLists: [], events: [], tasks: [], sync: { calendar: null, tasks: null } }
    });

    expect(document.local.taskLists).toEqual([expect.objectContaining({ source: "local", selected: true })]);
    expect(taskListViewSchema.safeParse({
      id: "local-inbox", source: "local", title: "Inbox", selected: true, canEdit: true, canDelete: false, syncState: "local"
    }).success).toBe(true);
  });

  it("bounds collection selection and page requests", () => {
    expect(calendarDetailRequestSchema.safeParse({ mode: "upcoming", offset: 0, limit: 101 }).success).toBe(false);
    expect(calendarDetailRequestSchema.safeParse({ mode: "upcoming", offset: -1, limit: 25 }).success).toBe(false);
    expect(googleCalendarSelectionRequestSchema.safeParse({ calendarIds: Array.from({ length: 13 }, (_, index) => `cal-${index}`) }).success).toBe(false);
    expect(googleTaskListSelectionRequestSchema.safeParse({ taskListIds: Array.from({ length: 20 }, (_, index) => `list-${index}`) }).success).toBe(true);
    expect(googleTaskListSelectionRequestSchema.safeParse({ taskListIds: Array.from({ length: 21 }, (_, index) => `list-${index}`) }).success).toBe(false);
  });

  it("accepts provider lifecycle health without accepting the local sync state", () => {
    const connection = {
      account: {
        state: "disconnected",
        accountLabel: null,
        updatedAt: null
      },
      calendar: {
        state: "disconnected",
        updatedAt: null
      },
      tasks: {
        state: "offline",
        updatedAt: "2026-09-02T17:00:00.000Z",
        reason: "offline"
      },
      selectedCalendarIds: [],
      selectedTaskListIds: Array.from({ length: 20 }, (_, index) => `list-${index}`)
    } as const;

    expect(googleConnectionSnapshotSchema.safeParse(connection).success).toBe(true);
    expect(googleConnectionSnapshotSchema.safeParse({
      ...connection,
      calendar: { state: "local", updatedAt: null }
    }).success).toBe(false);
  });

  it("accepts only closed semantic mutation kinds and opaque WallTouch identifiers", () => {
    expect(informationMutationRequestSchema.safeParse({
      kind: "task.create", source: "local", taskListId: "local-inbox", title: "Replace filter", notes: "", dueDate: "2026-09-03", important: false
    }).success).toBe(true);
    expect(informationMutationRequestSchema.safeParse({
      kind: "task.create", source: "google", taskListId: "https://tasks.google.com/list/1", title: "Replace filter", notes: "", dueDate: "2026-09-03", important: false
    }).success).toBe(false);
    expect(informationMutationRequestSchema.safeParse({ kind: "task.share", taskId: "task-1" }).success).toBe(false);
  });
});
