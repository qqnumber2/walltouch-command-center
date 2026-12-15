import { useContext, useId, useState, type JSX } from "react";
import type { CalendarEventView } from "../../../shared/information";
import { Pressable } from "../../shared/interaction/Pressable";
import type { TodayInteractions } from "../today/TodayInteractions";
import { eventsForCalendarDate, zonedDateKey } from "../information/calendarGrid";
import { HomeCalendarWidgetContext } from "./HomeCalendarWidgetContext";
import "./home-calendar.css";

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dateAtNoon(dateKey: string): Date {
  return new Date(`${dateKey}T12:00:00.000Z`);
}

function monthTitle(dateKey: string): string {
  return new Intl.DateTimeFormat(undefined, { timeZone: "UTC", month: "long", year: "numeric" }).format(dateAtNoon(dateKey));
}

function weekTitle(dates: readonly string[]): string {
  const first = dateAtNoon(dates[0]!);
  const last = dateAtNoon(dates[dates.length - 1]!);
  const start = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", month: "short", day: "numeric" }).format(first);
  if (first.getUTCMonth() === last.getUTCMonth() && first.getUTCFullYear() === last.getUTCFullYear()) return `${start} – ${last.getUTCDate()}, ${last.getUTCFullYear()}`;
  const end = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(last);
  return `${start} – ${end}`;
}

function eventTimeLabel(event: CalendarEventView, timeZone: string, includeEnd = false): string {
  if (event.allDay) return "All day";
  const format = new Intl.DateTimeFormat(undefined, { timeZone, hour: "numeric", minute: "2-digit", hour12: true });
  const startAt = new Date(event.startAt);
  const endAt = new Date(event.endAt);
  const start = format.format(startAt);
  if (!includeEnd) return start;
  const end = format.format(endAt);
  if (zonedDateKey(startAt, timeZone) === zonedDateKey(endAt, timeZone)) return `${start} – ${end}`;
  const date = new Intl.DateTimeFormat(undefined, { timeZone, month: "short", day: "numeric" });
  return `${date.format(startAt)}, ${start} – ${date.format(endAt)}, ${end}`;
}

export function HomeCalendarGrid({ interactions }: { readonly interactions: TodayInteractions }): JSX.Element | null {
  const calendar = useContext(HomeCalendarWidgetContext);
  const id = useId();
  const [selection, setSelection] = useState<{ anchor: string; date: string } | null>(null);
  if (!calendar || calendar.mode === "agenda") return null;
  const isWeek = calendar.mode === "week";
  const selectedDate = selection?.anchor === calendar.anchorDate && calendar.dates.includes(selection.date) ? selection.date : calendar.anchorDate;
  const selectedEvents = isWeek ? eventsForCalendarDate(calendar.events, selectedDate, calendar.timeZone) : [];
  const title = calendar.mode === "month" ? monthTitle(calendar.anchorDate) : weekTitle(calendar.dates);
  const open = (target: { date: string; eventId?: string }): void => {
    if (interactions.openCalendar) interactions.openCalendar(target);
    else interactions.openRoute("calendar");
  };
  return <div className="home-calendar-grid-view" data-calendar-mode={calendar.mode}>
    <div className="home-calendar-navigation">
      <Pressable aria-label={calendar.mode === "month" ? "Previous month" : "Previous week"} disabled={calendar.disabled} onClick={() => { setSelection(null); calendar.browse(-1); }}>‹</Pressable>
      <h3>{title}</h3>
      <Pressable disabled={calendar.disabled} onClick={() => { setSelection(null); calendar.goToday(); }}>Today</Pressable>
      <Pressable aria-label={calendar.mode === "month" ? "Next month" : "Next week"} disabled={calendar.disabled} onClick={() => { setSelection(null); calendar.browse(1); }}>›</Pressable>
    </div>
    {!isWeek && <div className="home-calendar-weekdays" aria-hidden="true">{weekdays.map(day => <span key={day}>{day}</span>)}</div>}
    <div className="home-calendar-days" role="grid" aria-label={calendar.mode === "month" ? "Month calendar" : "7 day calendar"} aria-busy={calendar.loading}>
      {calendar.dates.map(date => {
        const dayEvents = eventsForCalendarDate(calendar.events, date, calendar.timeZone);
        const eventLimit = 2;
        return <article className="home-calendar-day" role="gridcell" key={date} data-outside={calendar.mode === "month" && !date.startsWith(calendar.anchorDate.slice(0, 7)) || undefined} data-today={date === calendar.nowDate || undefined}>
          <Pressable className="home-calendar-date" aria-label={`${isWeek ? "Show" : "Open"} calendar day ${date}`} aria-describedby={dayEvents.length || isWeek ? `${id}-count-${date}` : undefined} aria-current={date === calendar.nowDate ? "date" : undefined} aria-pressed={isWeek ? date === selectedDate : undefined} disabled={calendar.disabled} onClick={() => isWeek ? setSelection({ anchor: calendar.anchorDate, date }) : open({ date })}>
            {isWeek && <span className="home-calendar-date-weekday">{weekdays[dateAtNoon(date).getUTCDay()]}</span>}
            <span>{dateAtNoon(date).getUTCDate()}</span>
            {(dayEvents.length > 0 || isWeek) && <small className="home-calendar-count" id={`${id}-count-${date}`} aria-label={`${dayEvents.length} ${dayEvents.length === 1 ? "event" : "events"}`}>{dayEvents.length}</small>}
          </Pressable>
          {!isWeek && <div className="home-calendar-events">
            {dayEvents.slice(0, eventLimit).map(event => <Pressable className="home-calendar-event" key={event.id} aria-label={`Open calendar item ${event.title}`} disabled={calendar.disabled} onClick={() => open({ date, eventId: event.id })}>
              <span className="home-calendar-event-marker" aria-hidden="true" />
              <span className="home-calendar-event-copy"><small>{eventTimeLabel(event, calendar.timeZone)}</small><strong>{event.title}</strong></span>
            </Pressable>)}
            {dayEvents.length > eventLimit && <small className="home-calendar-more">+{dayEvents.length - eventLimit} more</small>}
          </div>}
        </article>;
      })}
    </div>
    {isWeek && <section className="home-calendar-day-details" aria-labelledby={`${id}-selected-day`}>
      <div className="home-calendar-day-heading">
        <h4 id={`${id}-selected-day`}>{new Intl.DateTimeFormat(undefined, { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(dateAtNoon(selectedDate))}</h4>
        <Pressable disabled={calendar.disabled} onClick={() => open({ date: selectedDate })}>Open calendar</Pressable>
      </div>
      <div className="home-calendar-day-events" aria-busy={calendar.loading}>
        {selectedEvents.map(event => <Pressable className="home-calendar-event" key={event.id} aria-label={`Open calendar item ${event.title}`} aria-describedby={`${id}-time-${event.id}`} disabled={calendar.disabled} onClick={() => open({ date: selectedDate, eventId: event.id })}>
          <span className="home-calendar-event-marker" aria-hidden="true" />
          <span className="home-calendar-event-copy"><small id={`${id}-time-${event.id}`}>{eventTimeLabel(event, calendar.timeZone, true)}</small><strong>{event.title}</strong></span>
        </Pressable>)}
        {!calendar.loading && !calendar.error && selectedEvents.length === 0 && <p className="home-calendar-empty">No events scheduled.</p>}
      </div>
    </section>}
    {calendar.loading && <p className="home-calendar-notice" role="status">Loading calendar…</p>}
    {!calendar.loading && calendar.error && <p className="home-calendar-notice" role={calendar.error.startsWith("Calendar details are unavailable") ? "status" : "alert"}>{calendar.error} {calendar.error.startsWith("Could not") && <Pressable onClick={calendar.retry}>Retry calendar</Pressable>}</p>}
    {!calendar.loading && !calendar.error && calendar.limited && <p className="home-calendar-notice" role="status">Some events could not be shown because this range is limited.</p>}
  </div>;
}
