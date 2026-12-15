import type { ConnectionSnapshot } from "../../../shared/contracts";
import type { InformationReason } from "../../../shared/information";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export interface InformationConnectionPresentation {
  readonly label: string | null;
  readonly aged: boolean;
}

export function formatDateOnly(value: string | null, locale = "en-US"): string {
  if (!value) return "No due date";
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(date);
}

export function formatReminderTime(value: string, locale = "en-US"): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date(value));
}

export function informationConnectionPresentation(
  connection: ConnectionSnapshot["tasks"],
  now = new Date()
): InformationConnectionPresentation {
  if (!connection.updatedAt) return { label: null, aged: false };
  const ageMs = Math.max(0, now.getTime() - new Date(connection.updatedAt).getTime());
  if (ageMs > DAY_MS) return { label: "Cached data is over a day old", aged: true };
  if (connection.state === "live" && ageMs <= 15 * MINUTE_MS) return { label: null, aged: false };
  return { label: `Last synced ${formatAge(ageMs)} ago`, aged: false };
}

export function informationReasonText(reason: InformationReason | undefined, service: "calendar" | "tasks" = "tasks"): string | null {
  if (!reason) return null;
  const label = service === "calendar" ? "Google Calendar" : "Google Tasks";
  const copy: Record<InformationReason, string> = {
    "oauth-client-required": "Google setup is required before connecting. Open Settings to continue.",
    "authorization-expired": "Google authorization expired. Reconnect in Settings.",
    "scope-required": `${label} permission is required. Reconnect in Settings.`,
    "api-not-enabled": `${label} is not enabled for this connection. Check Settings.`,
    "account-not-allowed": "This Google account is not allowed for the configured connection.",
    "rate-limited": "Google is temporarily limiting refreshes. Local items remain available.",
    offline: "WallTouch is offline. Cached Google items and local items remain available.",
    "calendar-resync-required": "Google Calendar needs a full refresh.",
    "provider-unavailable": `${label} is temporarily unavailable. Local items remain available.`,
    "result-limited": "Some Google items are outside the local cache limit."
  };
  return copy[reason];
}

function formatAge(ageMs: number): string {
  if (ageMs < HOUR_MS) {
    const minutes = Math.max(1, Math.floor(ageMs / MINUTE_MS));
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }
  const hours = Math.floor(ageMs / HOUR_MS);
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}
