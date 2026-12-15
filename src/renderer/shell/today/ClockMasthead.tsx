import type { JSX } from "react";

export interface ClockMastheadProps {
  readonly now: Date;
  readonly locale: string;
  readonly timeZone: string;
}

export function ClockMasthead({ now, locale, timeZone }: ClockMastheadProps): JSX.Element {
  const clock = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone
  }).format(now);
  const date = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone
  }).format(now);

  return <section className="today-clock-masthead" role="group" aria-label="Current date and time">
    <time role="timer" aria-label={`Current time, ${clock}`} data-testid="today-clock" dateTime={now.toISOString()}>{clock}</time>
    <h1>{date}</h1>
  </section>;
}
