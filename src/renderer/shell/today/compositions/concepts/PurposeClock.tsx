import type { CSSProperties, JSX } from "react";
import type { TodayViewModel } from "../../TodayViewModel";
import "./purpose-themes.css";

export type PurposeThemeId = "voltage" | "stillwater" | "playhouse";
export function PurposeClock({ hero, theme, now, timeZone }: {
  hero: TodayViewModel["hero"]; theme: PurposeThemeId; now: Date; timeZone: string;
}): JSX.Element {
  const parts = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hourCycle: "h23", timeZone }).formatToParts(now);
  const part = (name: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === name)?.value;
  const hour24 = Number(part("hour"));
  const hour = hour24 % 12 || 12, minute = Number(part("minute") ?? 0);
  const period = hour24 >= 12 ? "PM" : "AM";
  const clock = `${hour}:${String(minute).padStart(2, "0")} ${period}`;
  const date = hero.date;
  return <section className={`purpose-clock today-hero-clock purpose-clock-${theme}`} data-purpose-clock={theme} data-concept-clock={theme} role="group" aria-label="Current date and time">
    {theme === "playhouse" && <div className="purpose-analog" aria-hidden="true" style={{ "--hour-angle": `${(hour % 12) * 30 + minute / 2}deg`, "--minute-angle": `${minute * 6}deg` } as CSSProperties}>
      <img className="purpose-clock-face" src={new URL("../../../../assets/themes/playhouse/clock-face.png", import.meta.url).href} alt="" draggable={false} />
      <img className="purpose-hour-hand" src={new URL("../../../../assets/themes/playhouse/clock-hand.png", import.meta.url).href} alt="" draggable={false} />
      <img className="purpose-minute-hand" src={new URL("../../../../assets/themes/playhouse/clock-hand.png", import.meta.url).href} alt="" draggable={false} />
      <span className="purpose-clock-spindle" />
    </div>}
    {theme === "stillwater" && <img className="purpose-clock-enso" src={new URL("../../../../assets/themes/stillwater/clock-enso.png", import.meta.url).href} alt="" draggable={false} />}
    <time className="purpose-clock-time" role="timer" aria-label={`Current time, ${clock}`} dateTime={now.toISOString()}>
      <span className="purpose-hour">{hour}</span><span className="purpose-colon">:</span><span className="purpose-minute">{String(minute).padStart(2, "0")}</span><small>{period}</small>
    </time>
    <p className="purpose-clock-date today-hero-date">{theme === "stillwater" ? <><span>{new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone }).format(now)}</span><span>{new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone }).format(now)}</span></> : date}</p>
  </section>;
}
