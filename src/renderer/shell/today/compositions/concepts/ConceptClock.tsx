import type { JSX } from "react";
import type { TodayViewModel } from "../../TodayViewModel";
import "./concept-clock.css";

export interface ConceptClockProps {
  readonly hero: TodayViewModel["hero"];
  readonly theme: "solstice" | "orbital" | "studio";
  readonly now?: Date;
  readonly timeZone?: string;
}

function compactOrbitalDate(date: string): string {
  // Abbreviate the already-localized date, never reparse it in the machine's
  // timezone. Other locale formats stay intact instead of guessing their order.
  const match = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (\d{4})$/.exec(date);
  return match ? `${match[1].slice(0, 3)} ${match[3].padStart(2, "0")} ${match[2].slice(0, 3)} ${match[4]}`.toUpperCase() : date;
}

export function ConceptClock({ hero, theme, now, timeZone }: ConceptClockProps): JSX.Element {
  // The shell owns the ticking instant. Model-only consumers (custom Home)
  // retain its timezone by converting its already-localized clock parts.
  const parts = now
    ? new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hourCycle: "h23", timeZone }).formatToParts(now)
    : hero.timeParts;
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === type)?.value;
  const sourceHour = Number(part("hour"));
  const sourcePeriod = part("dayPeriod")?.toUpperCase();
  const hour24 = sourcePeriod === "PM" ? sourceHour % 12 + 12 : sourcePeriod === "AM" ? sourceHour % 12 : sourceHour % 24;
  const hour = theme === "orbital" ? String(hour24).padStart(2, "0") : String(hour24 % 12 || 12);
  const minute = (part("minute") ?? "00").padStart(2, "0");
  const period = theme === "orbital" ? "" : hour24 >= 12 ? "PM" : "AM";
  const clock = `${hour}:${minute}${period ? ` ${period}` : ""}`;
  const date = now
    ? new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone }).format(now)
    : hero.date;

  return <section className="concept-clock today-hero-clock" data-concept-clock={theme} role="group" aria-label="Current date and time">
    <time className={`concept-clock-time${theme === "studio" ? " concept-clock-flaps" : ""}`} role="timer" aria-label={`Current time, ${clock}`} dateTime={now?.toISOString() ?? `${String(hour24).padStart(2, "0")}:${minute}`}>
      {theme === "studio" ? <>
        <span className="concept-clock-hour" data-double-digit={hour.length > 1}>{hour}</span>
        <span className="concept-clock-colon">:</span>
        <span className="concept-clock-minute-tens">{minute[0]}</span>
        <span className="concept-clock-minute-ones">{minute[1]}</span>
        <span className="concept-clock-day-period">{period}</span>
      </> : <>
        <span className="concept-clock-digits">{hour}:{minute}</span>
        {period && <span className="concept-clock-day-period">{period}</span>}
      </>}
    </time>
    <p className="concept-clock-date today-hero-date">{theme === "orbital" ? <abbr title={date}>{compactOrbitalDate(date)}</abbr> : date}</p>
  </section>;
}
