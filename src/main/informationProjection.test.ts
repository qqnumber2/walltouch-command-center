import {
  defaultLocalInformationState,
  emptyGoogleInformationCache,
  informationDocumentV1Schema,
  type GoogleInformationCache,
  type InformationDocumentV1,
  type LocalInformationState
} from "../shared/information";
import {
  projectCalendarDetail,
  projectInformationToday,
  projectTasksDetail
} from "./informationProjection";

const NOW = new Date("2026-09-02T16:00:00.000Z");
const NOW_ISO = NOW.toISOString();

it("projects the selected calendar month including overlapping all-day events", () => {
  const spanning = { ...event("spanning", 10), startAt: "2026-08-31T00:00:00.000Z", endAt: "2026-09-03T00:00:00.000Z", allDay: true };
  const outside = { ...event("outside", 10), startAt: "2026-10-01T00:00:00.000Z", endAt: "2026-10-02T00:00:00.000Z", allDay: true };
  const result = projectCalendarDetail(document({ events: [spanning, outside] }), { mode: "month", month: "2026-09", offset: 0, limit: 100 }, NOW, "en-US", "America/Los_Angeles");
  expect(result.events.map(item => item.id)).toEqual(["spanning"]);
});

type LocalTask = LocalInformationState["tasks"][number];
type LocalReminder = LocalInformationState["reminders"][number];
type GoogleEvent = GoogleInformationCache["events"][number];

function localTask(
  id: string,
  dueDate: string | null,
  options: Partial<LocalTask> = {}
): LocalTask {
  return {
    id,
    source: "local",
    taskListId: "local-inbox",
    title: `Task ${id}`,
    notes: "",
    dueDate,
    completed: false,
    important: false,
    position: 0,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...options
  };
}

function reminder(id: string, dueAt: string, completed = false): LocalReminder {
  return {
    id,
    source: "local",
    title: `Reminder ${id}`,
    notes: "",
    dueAt,
    completed,
    checklistId: null,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO
  };
}

function event(id: string, hour: number, selfResponseStatus: GoogleEvent["selfResponseStatus"] = "accepted"): GoogleEvent {
  const startAt = new Date(Date.UTC(2026, 8, 2, hour));
  return {
    id,
    calendarId: "google-calendar",
    providerResourceId: `provider-${id}`,
    providerRevision: `revision-${id}`,
    providerUrl: `https://calendar.google.com/calendar/event?eid=${id}`,
    title: `Event ${id}`,
    notes: "",
    startAt: startAt.toISOString(),
    endAt: new Date(startAt.getTime() + 30 * 60 * 1000).toISOString(),
    allDay: false,
    location: null,
    selfResponseStatus,
    canEdit: true,
    canDelete: true,
    canMove: true,
    updatedAt: NOW_ISO
  };
}

function document(options: {
  tasks?: LocalTask[];
  reminders?: LocalReminder[];
  events?: GoogleEvent[];
} = {}): InformationDocumentV1 {
  return informationDocumentV1Schema.parse({
    version: 1,
    local: {
      ...defaultLocalInformationState,
      tasks: options.tasks ?? [],
      reminders: options.reminders ?? []
    },
    google: {
      ...emptyGoogleInformationCache,
      calendars: [{
        id: "google-calendar",
        providerResourceId: "provider-calendar",
        providerRevision: "calendar-revision",
        title: "Family",
        selected: true,
        color: "blue",
        updatedAt: NOW_ISO
      }],
      events: options.events ?? [],
      sync: { calendar: NOW_ISO, tasks: NOW_ISO }
    }
  });
}

describe("information Today projection", () => {
  it("orders incomplete tasks by overdue/due date, importance, and position, then keeps eight", () => {
    const tasks = [
      localTask("completed", "2026-08-01", { completed: true }),
      localTask("overdue-old", "2026-08-30", { position: 5 }),
      localTask("overdue-new", "2026-09-01", { position: 1 }),
      localTask("due-important", "2026-09-02", { important: true, position: 4 }),
      localTask("due-plain", "2026-09-02", { position: 0 }),
      localTask("future", "2026-09-03", { position: 2 }),
      localTask("undated-important", null, { important: true, position: 3 }),
      localTask("undated-first", null, { position: 0 }),
      localTask("undated-last", null, { position: 8 }),
      localTask("outside-eight", null, { position: 9 })
    ];

    const projection = projectInformationToday(document({ tasks }), NOW, "en-US", "America/Los_Angeles");

    expect(projection.tasks.map(({ id }) => id)).toEqual([
      "overdue-old",
      "overdue-new",
      "due-important",
      "due-plain",
      "future",
      "undated-important",
      "undated-first",
      "undated-last"
    ]);
    expect(projection.tasks).toHaveLength(8);
    expect(projection.tasks[0]).toMatchObject({ source: "local", dueDate: "2026-08-30", syncState: "local" });
  });

  it("excludes declined events before reserving the next eight and bounds reminders independently", () => {
    const events = [event("declined", 17, "declined")];
    for (let hour = 18; hour <= 27; hour += 1) events.push(event(`accepted-${hour}`, hour));
    const reminders = Array.from({ length: 10 }, (_, index) =>
      reminder(`reminder-${index}`, new Date(NOW.getTime() + index * 60_000).toISOString())
    );
    reminders.unshift(reminder("completed", "2026-09-02T15:00:00.000Z", true));

    const projection = projectInformationToday(document({ events, reminders }), NOW, "en-US", "UTC");

    expect(projection.calendar.map(({ id }) => id)).toEqual([
      "accepted-18", "accepted-19", "accepted-20", "accepted-21",
      "accepted-22", "accepted-23", "accepted-24", "accepted-25"
    ]);
    expect(projection.reminders.map(({ id }) => id)).toEqual(
      Array.from({ length: 8 }, (_, index) => `reminder-${index}`)
    );
    expect(projectCalendarDetail(document({ events }), { mode: "upcoming", offset: 0, limit: 100 }, NOW, "en-US", "UTC").events
      .some(({ id }) => id === "declined")).toBe(true);
  });
});

describe("information detail projection", () => {
  it("paginates task detail records at the validated 100-record boundary and returns immutable snapshots", () => {
    const tasks = Array.from({ length: 105 }, (_, index) =>
      localTask(`task-${String(index).padStart(3, "0")}`, "2026-09-03", { position: index })
    );

    const first = projectTasksDetail(
      document({ tasks }),
      { mode: "tasks", offset: 0, limit: 100 },
      NOW,
      "en-US",
      "UTC"
    );
    const second = projectTasksDetail(
      document({ tasks }),
      { mode: "tasks", offset: 100, limit: 100 },
      NOW,
      "en-US",
      "UTC"
    );

    expect(first).toMatchObject({ generatedAt: NOW_ISO, total: 105 });
    expect(first.tasks).toHaveLength(100);
    expect(second.tasks.map(({ id }) => id)).toEqual([
      "task-100", "task-101", "task-102", "task-103", "task-104"
    ]);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.tasks)).toBe(true);
    expect(() => first.tasks.push(first.tasks[0]!)).toThrow();
  });

  it("filters selected calendars and paginates upcoming events without exposing provider metadata", () => {
    const events = Array.from({ length: 102 }, (_, index) =>
      event(`event-${String(index).padStart(3, "0")}`, 17 + index)
    );

    const snapshot = projectCalendarDetail(
      document({ events }),
      { mode: "upcoming", offset: 100, limit: 100 },
      NOW,
      "en-US",
      "UTC"
    );

    expect(snapshot.total).toBe(102);
    expect(snapshot.events.map(({ id }) => id)).toEqual(["event-100", "event-101"]);
    expect(snapshot.events[0]).not.toHaveProperty("providerResourceId");
    expect(snapshot.events[0]).not.toHaveProperty("providerUrl");
    expect(snapshot.events[0]).not.toHaveProperty("selfResponseStatus");
    expect(snapshot.calendars).toEqual([expect.objectContaining({ id: "google-calendar", canWrite: false })]);
  });
});
