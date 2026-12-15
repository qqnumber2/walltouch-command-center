import { useEffect, useRef, useState, type FormEvent, type JSX } from "react";
import type { ConnectionSnapshot } from "../../../shared/contracts";
import type { CalendarDetailSnapshot, CalendarEventView, InformationMutationRequest } from "../../../shared/information";
import { Pressable } from "../../shared/interaction/Pressable";
import { SegmentedSelection } from "../../shared/interaction/SegmentedSelection";
import { InformationConnectionNotice } from "./InformationConnectionNotice";
import "./information.css";

export type CalendarRouteMode = "month" | "upcoming" | "day" | "past";

export interface CalendarRouteCallbacks {
  readonly setMode: (mode: CalendarRouteMode) => void;
  readonly setMonth?: (month: string) => void;
  readonly mutate: (request: InformationMutationRequest) => Promise<boolean> | boolean;
  readonly setCalendarSelection: (calendarIds: readonly string[]) => Promise<void> | void;
  readonly openInGoogle: () => void;
  readonly openSettings?: () => void;
  readonly retry?: () => void;
  readonly focus?: (eventId: string) => void;
  readonly consumeCreateRequest?: (nonce: number) => void;
}

export interface CalendarRouteProps {
  readonly snapshot: CalendarDetailSnapshot;
  readonly connection: ConnectionSnapshot["calendar"];
  readonly activeMode: CalendarRouteMode;
  readonly month?: string;
  readonly focusedEventId: string | null;
  readonly selectedDate?: string;
  readonly busyOperation: string | null;
  readonly callbacks: CalendarRouteCallbacks;
  readonly loadError?: string | null;
  readonly createRequestNonce?: number;
}

const modes = [
  { value: "month" as const, label: "Month" },
  { value: "upcoming" as const, label: "Upcoming" },
  { value: "day" as const, label: "Today" },
  { value: "past" as const, label: "Past" }
];

export function CalendarRoute({ snapshot, connection, activeMode, month, focusedEventId, selectedDate: selectedDateSeed, busyOperation, callbacks, loadError = null, createRequestNonce }: CalendarRouteProps): JSX.Element {
  const [editor, setEditor] = useState<CalendarEventView | null | undefined>(undefined);
  const [editorRequestNonce, setEditorRequestNonce] = useState<number | undefined>(undefined);
  const [createError, setCreateError] = useState<string | null>(null);
  const consumedCreateRequest = useRef<number | undefined>(undefined);
  const today = localDateKey(new Date());
  const [localMonth, setLocalMonth] = useState(month ?? today.slice(0, 7));
  const visibleMonth = month ?? localMonth;
  const [selection, setSelection] = useState<{ date: string; focusId: string | null } | null>(() => selectedDateSeed ? { date: selectedDateSeed, focusId: focusedEventId } : null);
  const previousSelectedDateSeed = useRef(selectedDateSeed);
  useEffect(() => {
    if (selectedDateSeed && selectedDateSeed !== previousSelectedDateSeed.current) setSelection({ date: selectedDateSeed, focusId: focusedEventId });
    previousSelectedDateSeed.current = selectedDateSeed;
  }, [focusedEventId, selectedDateSeed]);
  const focused = snapshot.events.find(event => event.id === focusedEventId);
  const focusedDate = focused ? focused.allDay ? focused.startAt.slice(0, 10) : localDateKey(new Date(focused.startAt)) : today;
  const selectedDate = selection?.focusId === focusedEventId ? selection.date : focusedDate;
  const setSelectedDate = (date: string): void => setSelection({ date, focusId: focusedEventId });
  const selectedDay = selectedDate.startsWith(visibleMonth) ? selectedDate : `${visibleMonth}-01`;
  const events = activeMode === "month" ? snapshot.events.filter(event => eventOnDate(event, selectedDay)) : snapshot.events;
  const changeMonth = (next: string): void => { setLocalMonth(next); callbacks.setMonth?.(next); setEditor(undefined); };
  const busy = busyOperation !== null;
  const selectedCalendarIds = snapshot.calendars.filter((calendar) => calendar.selected).map((calendar) => calendar.id);
  const googleCalendars = snapshot.calendars.filter((calendar) => calendar.source === "google");
  const writableCalendars = googleCalendars.filter((calendar) => calendar.canWrite === true);
  useEffect(() => {
    if (createRequestNonce === undefined || createRequestNonce === consumedCreateRequest.current || busy) return;
    let current = true;
    queueMicrotask(() => {
      if (!current) return;
      consumedCreateRequest.current = createRequestNonce;
      callbacks.consumeCreateRequest?.(createRequestNonce);
      if (writableCalendars.length === 0) {
        setCreateError("Choose a writable Google calendar in Connections before adding an event.");
        return;
      }
      setCreateError(null);
      if (selectedDateSeed) setSelection({ date: selectedDateSeed, focusId: focusedEventId });
      setEditorRequestNonce(createRequestNonce);
      setEditor(null);
    });
    return () => { current = false; };
  }, [busy, callbacks, createRequestNonce, focusedEventId, selectedDateSeed, writableCalendars.length]);

  return <div className="information-route calendar-route" aria-busy={busy}>
    <header className="information-route-header">
      <div><span className="information-kicker">GOOGLE CALENDAR</span><h1>Calendar</h1></div>
      <p>Review your schedule and make supported changes without leaving WallTouch.</p>
    </header>
    {editor === undefined && <section className="calendar-route-primary-actions" aria-label="Calendar event actions">
      <Pressable className="information-primary-action" disabled={busy || writableCalendars.length === 0} onClick={() => setEditor(null)}>Add event</Pressable>
    </section>}
    <SegmentedSelection value={activeMode} options={modes} onChange={(mode) => { setEditor(undefined); callbacks.setMode(mode); }} label="Calendar view" disabled={busy} />
    <InformationConnectionNotice service="calendar" connection={connection} onOpenSettings={callbacks.openSettings} onRetry={callbacks.retry} />
    {loadError && <p className="information-inline-error" role="alert">{loadError}</p>}
    {snapshot.refreshError && <p className="information-inline-error" role="alert">{snapshot.refreshError}</p>}
    {createError && <p className="information-inline-error" role="alert">{createError}</p>}
    {activeMode === "month" && editor === undefined && <section className="calendar-month" aria-label="Month calendar">
      <div className="calendar-month-navigation">
        <Pressable aria-label="Previous month" disabled={busy} onClick={() => changeMonth(shiftMonth(visibleMonth, -1))}>‹</Pressable>
        <h2>{new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(new Date(`${visibleMonth}-01T12:00:00`))}</h2>
        <Pressable disabled={busy} onClick={() => { setSelectedDate(today); changeMonth(today.slice(0, 7)); }}>Today</Pressable>
        <Pressable aria-label="Next month" disabled={busy} onClick={() => changeMonth(shiftMonth(visibleMonth, 1))}>›</Pressable>
      </div>
      <div className="calendar-month-grid">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(day => <span className="calendar-month-weekday" key={day}>{day}</span>)}
        {monthDays(visibleMonth).map(date => {
          const key = localDateKey(date);
          const dayEvents = snapshot.events.filter(event => eventOnDate(event, key));
          return <Pressable key={key} aria-label={new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(date)} aria-pressed={key === selectedDay} aria-current={key === today ? "date" : undefined} className="calendar-month-day" data-outside={String(!key.startsWith(visibleMonth))} disabled={busy} onClick={() => { setSelectedDate(key); if (!key.startsWith(visibleMonth)) changeMonth(key.slice(0, 7)); }}><strong>{date.getDate()}</strong>{dayEvents.slice(0, 2).map(event => <span className="calendar-month-event-preview" key={event.id}>{event.title}</span>)}{dayEvents.length > 2 && <small>+{dayEvents.length - 2} more</small>}</Pressable>;
        })}
      </div>
      <p className="calendar-month-note">Showing synced events for this month.{snapshot.rangeLimited ? " This is a partial month; Google returned more events than can be displayed." : snapshot.total > snapshot.events.length ? ` Showing ${snapshot.events.length} of ${snapshot.total} events; some dates may be incomplete.` : ""}</p>
    </section>}
    <section className="calendar-route-tools" aria-label="Calendar visibility">
      <strong>Calendars</strong>
      <div className="calendar-selection-list">{snapshot.calendars.map((calendar) => <label key={calendar.id} className="information-check-option">
        <input
          type="checkbox"
          aria-label={calendar.title}
          checked={calendar.selected}
          disabled={busy || calendar.source !== "google"}
          onChange={() => {
            const next = calendar.selected
              ? selectedCalendarIds.filter((id) => id !== calendar.id)
              : [...selectedCalendarIds, calendar.id];
            void callbacks.setCalendarSelection(next);
          }}
        />
        {calendar.title}
      </label>)}</div>
    </section>
    <section className="information-route-content" aria-label={`${modeLabel(activeMode)} calendar events`}>
      {activeMode === "month" && editor === undefined && <h2>{new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date(`${selectedDay}T12:00:00`))}</h2>}
      {editor === undefined && (events.length === 0 ? <EmptyCalendar /> : <div className="information-record-list">{events.map((event) => <article key={event.id} className="information-record calendar-event-record" data-focused={String(event.id === focusedEventId)}>
        <div className="information-record-copy">
          <span className="information-source">{event.calendarLabel} · Google</span>
          <h2>{event.canEdit ? <button className="calendar-event-title" disabled={busy} onClick={() => { callbacks.focus?.(event.id); setEditor(event); }}>{event.title}</button> : event.title}</h2>
          <p>{event.allDay ? "All day" : formatDateTimeRange(event.startAt, event.endAt)}{event.location ? ` · ${event.location}` : ""}</p>
          {event.notes && <small>{event.notes}</small>}
        </div>
        <div className="information-row-actions">
          {event.canEdit && <Pressable disabled={busy} onClick={() => { callbacks.focus?.(event.id); setEditor(event); }}>Edit {event.title}</Pressable>}
          {event.canDelete && <Pressable feedback="failure" disabled={busy} onClick={() => void callbacks.mutate({ kind: "calendar-event.delete", source: "google", eventId: event.id })}>Delete {event.title}</Pressable>}
        </div>
      </article>)}</div>)}
      {editor !== undefined && <CalendarEventEditor key={editor?.id ?? editorRequestNonce ?? "new"} event={editor} selectedDate={activeMode === "month" ? selectedDay : today} calendars={googleCalendars} busy={busy} onCancel={() => setEditor(undefined)} onSave={async (request) => {
        const committed = await callbacks.mutate(request);
        if (committed) setEditor(undefined);
        return committed;
      }} />}
    </section>
    <section className="information-lower-actions" role="region" aria-label="Calendar actions" data-action-placement="lower-half">
      <Pressable disabled={busy} onClick={callbacks.openInGoogle}>Open Google Calendar</Pressable>
    </section>
  </div>;
}

function CalendarEventEditor({ event, selectedDate, calendars, busy, onCancel, onSave }: {
  event: CalendarEventView | null;
  selectedDate: string;
  calendars: CalendarDetailSnapshot["calendars"];
  busy: boolean;
  onCancel: () => void;
  onSave: (request: InformationMutationRequest) => Promise<boolean>;
}): JSX.Element {
  const formRef = useRef<HTMLFormElement>(null);
  const destinationCalendars = calendars.filter((calendar) => calendar.canWrite === true || calendar.id === event?.calendarId);
  const [title, setTitle] = useState(event?.title ?? "");
  const [notes, setNotes] = useState(event?.notes ?? "");
  const [allDay, setAllDay] = useState(event?.allDay ?? false);
  const [startAt, setStartAt] = useState(event ? toInputValue(event.startAt, event.allDay) : `${selectedDate}T09:00`);
  const [endAt, setEndAt] = useState(event ? toInputValue(event.endAt, event.allDay) : `${selectedDate}T10:00`);
  const [location, setLocation] = useState(event?.location ?? "");
  const [calendarId, setCalendarId] = useState(event?.calendarId ?? destinationCalendars.find((calendar) => calendar.selected)?.id ?? destinationCalendars[0]?.id ?? "");
  const [saveError, setSaveError] = useState<string | null>(null);
  useEffect(() => {
    formRef.current?.scrollIntoView?.({ block: "start" });
    formRef.current?.querySelector<HTMLInputElement>('input[aria-label="Event title"]')?.focus();
  }, []);
  const submit = (form: FormEvent): void => {
    form.preventDefault();
    setSaveError(null);
    const validationError = validateEventInput({ title, startAt, endAt, calendarId, allDay });
    if (validationError) {
      setSaveError(validationError);
      return;
    }
    const shared = {
      source: "google" as const,
      title: title.trim(),
      notes,
      startAt: inputToIso(startAt, allDay),
      endAt: inputToIso(endAt, allDay),
      allDay,
      location: location.trim() || null,
      calendarId
    };
    const request: InformationMutationRequest = event
      ? { kind: "calendar-event.update", eventId: event.id, ...shared }
      : { kind: "calendar-event.create", ...shared };
    void onSave(request).catch(() => setSaveError("The event could not be saved. Review it and try again."));
  };
  return <form ref={formRef} className="information-editor calendar-event-editor" aria-label={event ? `Edit ${event.title}` : "Add calendar event"} onSubmit={submit}>
    <h2>{event ? "Edit event" : "New event"}</h2>
    {saveError && <p className="calendar-event-editor-error" role="alert">{saveError}</p>}
    <label>Event title<input aria-label="Event title" required maxLength={160} value={title} onChange={(item) => setTitle(item.target.value)} /></label>
    <label>Start<input aria-label="Start" required type={allDay ? "date" : "datetime-local"} value={startAt} onChange={(item) => setStartAt(item.target.value)} /></label>
    <label>End<input aria-label="End" required type={allDay ? "date" : "datetime-local"} value={endAt} onChange={(item) => setEndAt(item.target.value)} />{allDay && <small>Choose the first day after the event.</small>}</label>
    <label className="information-check-option"><input aria-label="All day" type="checkbox" checked={allDay} onChange={(item) => {
      const nextAllDay = item.target.checked;
      const [nextStartAt, nextEndAt] = changeEventPrecision(startAt, endAt, nextAllDay);
      setStartAt(nextStartAt);
      setEndAt(nextEndAt);
      setAllDay(nextAllDay);
      setSaveError(null);
    }} /> All day</label>
    <label>Location<input aria-label="Location" maxLength={160} value={location} onChange={(item) => setLocation(item.target.value)} /></label>
    <label>Calendar<select aria-label="Calendar" required value={calendarId} disabled={event !== null && !event.canMove} onChange={(item) => setCalendarId(item.target.value)}>{destinationCalendars.map((calendar) => <option key={calendar.id} value={calendar.id}>{calendar.title}</option>)}</select></label>
    <label>Notes<textarea aria-label="Notes" maxLength={2000} value={notes} onChange={(item) => setNotes(item.target.value)} /></label>
    <div className="information-editor-actions"><Pressable type="button" disabled={busy} onClick={onCancel}>Cancel</Pressable><Pressable type="submit" disabled={busy || !title.trim() || !startAt || !endAt || !calendarId}>{event ? "Save event" : "Add event"}</Pressable></div>
  </form>;
}

function validateEventInput(input: { title: string; startAt: string; endAt: string; calendarId: string; allDay: boolean }): string | null {
  if (!input.title.trim()) return "Enter an event title.";
  if (!input.calendarId) return "Choose a calendar.";
  if (!input.startAt || !input.endAt) return "Enter a start and end time.";
  try {
    if (new Date(inputToIso(input.endAt, input.allDay)).getTime() <= new Date(inputToIso(input.startAt, input.allDay)).getTime()) {
      return "End must be after start.";
    }
  } catch {
    return "Enter a valid start and end time.";
  }
  return null;
}

function changeEventPrecision(startAt: string, endAt: string, allDay: boolean): readonly [string, string] {
  if (allDay) {
    const end = endAt.slice(0, 10);
    const exclusiveEnd = end && endAt.slice(11, 16) !== "00:00" ? new Date(`${end}T12:00:00`) : null;
    exclusiveEnd?.setDate(exclusiveEnd.getDate() + 1);
    return [startAt.slice(0, 10), exclusiveEnd ? localDateKey(exclusiveEnd) : end];
  }
  const startDate = startAt.slice(0, 10);
  const endDate = endAt.slice(0, 10);
  const oneDayEvent = startDate.length === 10 && endDate.length === 10 && Date.parse(endDate) - Date.parse(startDate) === 86_400_000;
  return [startDate ? `${startDate}T09:00` : "", endDate ? `${oneDayEvent ? startDate : endDate}T10:00` : ""];
}

function EmptyCalendar(): JSX.Element {
  return <section className="information-empty"><h2>No events in this view</h2><p>Your connected calendar remains available when new events arrive.</p></section>;
}

function modeLabel(mode: CalendarRouteMode): string {
  return mode === "month" ? "Selected day" : mode === "day" ? "Today" : mode === "past" ? "Past" : "Upcoming";
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function shiftMonth(month: string, offset: number): string {
  const date = new Date(`${month}-01T12:00:00`);
  date.setMonth(date.getMonth() + offset);
  return localDateKey(date).slice(0, 7);
}

function monthDays(month: string): Date[] {
  const first = new Date(`${month}-01T12:00:00`);
  first.setDate(first.getDate() - first.getDay());
  return Array.from({ length: 42 }, (_, index) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + index, 12));
}

function eventOnDate(event: CalendarEventView, date: string): boolean {
  const start = event.allDay ? event.startAt.slice(0, 10) : localDateKey(new Date(event.startAt));
  const lastInstant = new Date(Date.parse(event.endAt) - 1);
  const end = event.allDay ? lastInstant.toISOString().slice(0, 10) : localDateKey(lastInstant);
  return start <= date && end >= date;
}

function formatDateTimeRange(startAt: string, endAt: string): string {
  const formatter = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `${formatter.format(new Date(startAt))} – ${new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(endAt))}`;
}

function toInputValue(iso: string, allDay: boolean): string {
  if (allDay) return iso.slice(0, 10);
  const date = new Date(iso);
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function inputToIso(value: string, allDay: boolean): string {
  return allDay ? `${value}T00:00:00.000Z` : new Date(value).toISOString();
}
