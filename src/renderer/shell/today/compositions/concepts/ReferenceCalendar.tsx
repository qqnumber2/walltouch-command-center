import { useState, type JSX } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { Pressable } from "../../../../shared/interaction/Pressable";
import { eventsForCalendarDate, shiftDateKey, zonedDateKey } from "../../../information/calendarGrid";
import type { TodayCompositionProps } from "../TodayComposition";
import { useConceptRuntime } from "./ConceptRuntimeContext";
import type { PurposeThemeId } from "./PurposeClock";
import "./reference-controls.css";

/** The authored calendar uses real events; a week-day tap stays in the widget. */
export function ReferenceCalendar({ theme, model, interactions }: TodayCompositionProps & { theme: PurposeThemeId }): JSX.Element {
  const { snapshot, now } = useConceptRuntime();
  const zone = snapshot.today.timeZone;
  const today = zonedDateKey(now, zone);
  const [selection, setSelection] = useState<{ anchor: string; date: string } | null>(null);
  const selected = selection?.anchor === today ? selection.date : today;
  const monday = shiftDateKey(today, -(new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7);
  const week = Array.from({ length: 7 }, (_, index) => shiftDateKey(monday, index));
  const eventDate = (event: typeof snapshot.today.calendar[number]): string => event.allDay
    ? event.startAt.slice(0, 10) : zonedDateKey(new Date(event.startAt), zone);
  const dateLabel = (event: typeof snapshot.today.calendar[number]): string => {
    const date = eventDate(event);
    if (eventsForCalendarDate([event], today, zone).length) return "Today";
    if (date === shiftDateKey(today, 1)) return "Tomorrow";
    return new Intl.DateTimeFormat(snapshot.today.locale, { timeZone: "UTC", month: "short", day: "numeric", ...(date.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}) }).format(new Date(`${date}T12:00:00Z`));
  };
  // The Today projection already contains upcoming events. Stillwater must not
  // discard tomorrow and later dates when the last event today has finished.
  const events = (theme === "stillwater" ? snapshot.today.calendar : eventsForCalendarDate(snapshot.today.calendar, selected, zone)).slice()
    .sort((a, b) => eventDate(a).localeCompare(eventDate(b)) || Number(b.allDay) - Number(a.allDay) || Date.parse(a.startAt) - Date.parse(b.startAt));
  const open = (date: string, create = false): void => {
    if (interactions.openCalendar) interactions.openCalendar({ date, ...(create ? { create: true } : {}) });
    else interactions.openRoute("calendar");
  };
  return <section className={`reference-calendar purpose-calendar reference-calendar-${theme}`} data-purpose-widget="calendar" aria-label="Calendar">
    {theme === "playhouse" ? <div className="reference-calendar-week" aria-label="This week">{week.map(date => {
      const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
      return <Pressable key={date} aria-label={`Open calendar for ${date}`} aria-pressed={date === selected} aria-current={date === today ? "date" : undefined} onClick={() => setSelection({ anchor: today, date })}>
        <span><span className="reference-week-day">{weekday}</span> <span className="reference-week-date">{Number(date.slice(-2))}</span></span>
        <i className="reference-week-dot" data-has-events={eventsForCalendarDate(snapshot.today.calendar, date, zone).length > 0} aria-hidden="true" />
      </Pressable>;
    })}</div> : <header className="reference-calendar-heading"><h2>{theme === "stillwater" ? "Coming up" : theme === "voltage" ? "Today" : "Your evening"}</h2>
      {(theme === "voltage" || theme === "stillwater") && <Pressable aria-label="Open Calendar" onClick={() => open(today)}>View all<ChevronRight /></Pressable>}
    </header>}
    <div className="reference-calendar-events">{events.length ? events.map(event => <Pressable className="reference-event" key={event.id} aria-label={`Open calendar item ${event.title}`} onClick={() => interactions.selectCalendarItem(event.id)}>
      <span className="reference-event-time">{event.allDay ? "All day" : new Intl.DateTimeFormat(snapshot.today.locale, { timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(event.startAt))}</span>
      <span className="reference-event-copy">{theme === "stillwater" && <small className="reference-event-date">{dateLabel(event)}</small>}<strong>{event.title}</strong>{event.location && <small>{event.location}</small>}</span>
    </Pressable>) : <Pressable className="reference-calendar-empty" onClick={() => open(selected)}><strong>{model.schedule.state.action ? "Connect your calendar" : "A little room in your day"}</strong><small>{model.schedule.state.action ? "Bring your events into WallTouch" : "Tap to plan something"}</small></Pressable>}</div>
    {theme === "stillwater" && <Pressable className="reference-calendar-plan" onClick={() => open(shiftDateKey(today, 1), true)}><Plus />Plan tomorrow</Pressable>}
    {theme === "playhouse" && <Pressable className="reference-calendar-add purpose-add-event" aria-label={selected === today ? "Add to today" : "Add to selected day"} onClick={() => open(selected, true)}><Plus /><span>{selected === today ? "Add to today" : "Add to day"}</span></Pressable>}
  </section>;
}
