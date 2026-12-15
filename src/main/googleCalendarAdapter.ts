import { createHash } from "node:crypto";
import { z } from "zod";
import { googleApiErrorReason, type GoogleApiErrorReason } from "./googleApiErrorReason";
import type {
  CalendarEventView,
  GoogleInformationCache
} from "../shared/information";
import { GoogleAuthorizationError, type GoogleAuthorization } from "./googleConnectionService";
import type { ProviderAdapter, ProviderRefreshResult } from "./providerCoordinator";

const CALENDAR_API = "https://www.googleapis.com/calendar/v3";
const EVENT_PAGE_SIZE = 250;
const HISTORY_DAYS = 30;
const FUTURE_DAYS = 365;
const UPCOMING_RESERVATION = 1_800;
const HISTORY_RESERVATION = 200;
const GLOBAL_EVENT_LIMIT = 12_000;

const calendarListResponseSchema = z.object({
  items: z.array(z.object({
    id: z.string().min(1),
    summary: z.string().min(1).optional(),
    summaryOverride: z.string().min(1).optional(),
    etag: z.string().optional(),
    backgroundColor: z.string().optional(),
    primary: z.boolean().optional(),
    accessRole: z.string().optional()
  }).passthrough()).default([]),
  nextPageToken: z.string().min(1).optional()
}).passthrough();

const eventDateSchema = z.object({
  dateTime: z.string().datetime({ offset: true }).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
}).passthrough().refine((value) => value.dateTime !== undefined || value.date !== undefined);

const eventResponseSchema = z.object({
  id: z.string().min(1),
  status: z.string().optional(),
  etag: z.string().optional(),
  htmlLink: z.string().url().optional(),
  summary: z.string().optional(),
  description: z.string().optional(),
  location: z.string().optional(),
  start: eventDateSchema,
  end: eventDateSchema,
  attendees: z.array(z.object({ self: z.boolean().optional(), responseStatus: z.string().optional() }).passthrough()).optional(),
  updated: z.string().datetime({ offset: true }).optional(),
  locked: z.boolean().optional(),
  eventType: z.string().optional()
}).passthrough();

const eventsResponseSchema = z.object({
  items: z.array(eventResponseSchema).default([]),
  nextPageToken: z.string().min(1).optional(),
  nextSyncToken: z.string().min(1).optional()
}).passthrough();

export interface GoogleCalendarRecord {
  readonly wallTouchId: string;
  readonly providerResourceId: string;
  readonly providerRevision: string | null;
  readonly title: string;
  readonly selected: boolean;
  readonly color: string | null;
  readonly canWrite: boolean;
  readonly updatedAt: string;
}

export interface GoogleCalendarEventRecord {
  readonly wallTouchId: string;
  readonly calendarWallTouchId: string;
  readonly providerResourceId: string;
  readonly providerRevision: string | null;
  readonly providerUrl: string | null;
  readonly title: string;
  readonly notes: string;
  readonly startAt: string;
  readonly endAt: string;
  readonly allDay: boolean;
  readonly location: string | null;
  readonly selfResponseStatus: "none" | "needs-action" | "declined" | "tentative" | "accepted";
  readonly canEdit: boolean;
  readonly canDelete: boolean;
  readonly canMove: boolean;
  readonly updatedAt: string;
}

export interface GoogleCalendarReplacement {
  readonly calendars: readonly GoogleCalendarRecord[];
  readonly events: readonly GoogleCalendarEventRecord[];
  readonly nextSyncToken: string | null;
  readonly syncedAt: string;
  readonly range?: { readonly startAt: string; readonly endAt: string };
}

export interface GoogleCalendarDelta {
  readonly upserts: readonly GoogleCalendarEventRecord[];
  readonly deletedProviderResourceIds: readonly string[];
  readonly nextSyncToken: string | null;
  readonly syncedAt: string;
}

export interface GoogleCalendarRangeReplacement {
  readonly calendarIds: readonly string[];
  readonly startAt: string;
  readonly endAt: string;
  readonly events: readonly GoogleCalendarEventRecord[];
  readonly complete: boolean;
}

export interface GoogleCalendarRepository {
  snapshot(): InformationDocumentGoogle;
  replaceCalendar(input: GoogleCalendarReplacement): Promise<void>;
  replaceCalendarRange(input: GoogleCalendarRangeReplacement): Promise<void>;
  applyCalendarDelta(input: GoogleCalendarDelta): Promise<void>;
  setCalendarSelection(calendarIds: readonly string[]): Promise<void>;
}

type InformationDocumentGoogle = GoogleInformationCache;

export interface GoogleCalendarEventInput {
  readonly calendarId: string;
  readonly title: string;
  readonly notes: string;
  readonly startAt: string;
  readonly endAt: string;
  readonly allDay: boolean;
  readonly location: string | null;
}

export interface GoogleCalendarEventPatch {
  readonly calendarId?: string;
  readonly title?: string;
  readonly notes?: string;
  readonly startAt?: string;
  readonly endAt?: string;
  readonly allDay?: boolean;
  readonly location?: string | null;
}

export interface GoogleCalendarAdapterOptions {
  readonly repository: GoogleCalendarRepository;
  readonly authorization: (signal?: AbortSignal) => Promise<GoogleAuthorization>;
  readonly request: (input: string | URL, init?: RequestInit) => Promise<Response>;
  readonly now?: () => Date;
  readonly onStatus?: (status: ProviderRefreshResult) => void;
}

/** A main-process-only Google Calendar adapter. All network and authorization I/O is injected. */
export class GoogleCalendarAdapter implements ProviderAdapter {
  readonly id = "calendar" as const;
  private readonly now: () => Date;

  constructor(private readonly options: GoogleCalendarAdapterOptions) {
    this.now = options.now ?? (() => new Date());
  }

  async refreshMonth(month: string, signal: AbortSignal): Promise<{ limited: boolean }> {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Invalid calendar month");
    const cache = this.options.repository.snapshot();
    const calendars = cache.calendars.filter(calendar => calendar.selected).map(toAdapterCalendar);
    if (calendars.length === 0) return { limited: false };
    const authorization = await this.options.authorization(signal);
    // One padding day covers every timezone; the projection applies the exact local month.
    const first = new Date(`${month}-01T00:00:00.000Z`);
    const next = new Date(first); next.setUTCMonth(next.getUTCMonth() + 1);
    const startAt = new Date(first.getTime() - 86_400_000).toISOString();
    const endAt = new Date(next.getTime() + 86_400_000).toISOString();
    const events: GoogleCalendarEventRecord[] = [];
    let limited = false;
    for (const calendar of calendars) {
      if (events.length >= 1000) { limited = true; break; }
      let pageToken: string | undefined;
      const seenTokens = new Set<string>();
      do {
        const url = this.eventsUrl(calendar.providerResourceId);
        url.searchParams.set("timeMin", startAt); url.searchParams.set("timeMax", endAt);
        url.searchParams.set("singleEvents", "true"); url.searchParams.set("orderBy", "startTime");
        url.searchParams.set("maxResults", String(Math.min(EVENT_PAGE_SIZE, 1000 - events.length)));
        if (pageToken) url.searchParams.set("pageToken", pageToken);
        const response = await this.call(url, authorization, { signal });
        const page = eventsResponseSchema.parse(await response.json());
        const remaining = 1000 - events.length;
        events.push(...page.items.filter(event => event.status !== "cancelled").slice(0, remaining).map(event => normalizeEvent(event, [calendar], this.now().toISOString())));
        pageToken = page.nextPageToken;
        if (pageToken && seenTokens.has(pageToken)) throw new Error("Calendar pagination did not advance");
        if (pageToken) seenTokens.add(pageToken);
        if (page.items.length > remaining || (events.length >= 1000 && pageToken)) { limited = true; break; }
      } while (pageToken);
    }
    await this.options.repository.replaceCalendarRange({ calendarIds: calendars.map(calendar => calendar.wallTouchId), startAt, endAt, events, complete: !limited });
    return { limited };
  }

  async refresh(signal: AbortSignal): Promise<ProviderRefreshResult> {
    const cache = this.options.repository.snapshot();
    try {
      const authorization = await this.options.authorization(signal);
      const calendars = await this.loadCalendars(authorization, signal);
      const selected = selectedCalendars(calendars, cache);
      const token = selected.length === 1 ? cache.sync.calendarSyncToken ?? null : null;
      try {
        const events = await this.loadEvents(selected, authorization, signal, token);
        const syncedAt = this.now().toISOString();
        if (token) {
          await this.options.repository.applyCalendarDelta({
            upserts: events.events.filter((event) => event.status !== "cancelled").map((event) => normalizeEvent(event, selected, syncedAt)),
            deletedProviderResourceIds: events.events.filter((event) => event.status === "cancelled").map(({ id }) => id),
            nextSyncToken: events.nextSyncToken,
            syncedAt
          });
        } else {
          const candidate = retainWithinLimits(events.events.filter((event) => event.status !== "cancelled").map((event) => normalizeEvent(event, selected, syncedAt)), syncedAt);
          await this.options.repository.replaceCalendar({
            calendars,
            events: candidate.events,
            nextSyncToken: events.nextSyncToken,
            syncedAt,
            range: this.backgroundRange()
          });
          return { state: "live", updatedAt: syncedAt, ...(candidate.limited ? { reason: "result-limited" as const } : {}) };
        }
        return { state: "live", updatedAt: syncedAt };
      } catch (error) {
        if (!(error instanceof CalendarHttpError) || error.status !== 410 || !token) throw error;
        const resync: ProviderRefreshResult = { state: "stale", updatedAt: cache.sync.calendar, reason: "calendar-resync-required" };
        this.options.onStatus?.(resync);
        const full = await this.loadEvents(selected, authorization, signal, null);
        const syncedAt = this.now().toISOString();
        const candidate = retainWithinLimits(full.events.filter((event) => event.status !== "cancelled").map((event) => normalizeEvent(event, selected, syncedAt)), syncedAt);
        await this.options.repository.replaceCalendar({ calendars, events: candidate.events, nextSyncToken: full.nextSyncToken, syncedAt, range: this.backgroundRange() });
        return { state: "live", updatedAt: syncedAt, ...(candidate.limited ? { reason: "result-limited" as const } : {}) };
      }
    } catch (error) {
      return refreshFailure(error, cache.sync.calendar, this.now);
    }
  }

  async create(input: GoogleCalendarEventInput): Promise<CalendarEventView> {
    const cache = this.options.repository.snapshot();
    const calendar = requireCalendar(cache, input.calendarId);
    const response = await this.call(this.eventsUrl(calendar.providerResourceId), await this.options.authorization(), {
      method: "POST", body: JSON.stringify(eventPayload(input)), headers: { "content-type": "application/json" }
    });
    const normalized = normalizeEvent(eventResponseSchema.parse(await response.json()), [toAdapterCalendar(calendar)], this.now().toISOString());
    await this.options.repository.applyCalendarDelta({ upserts: [normalized], deletedProviderResourceIds: [], nextSyncToken: cache.sync.calendarSyncToken ?? null, syncedAt: this.now().toISOString() });
    return viewFor(normalized, cache, calendar.title);
  }

  async update(itemId: string, patch: GoogleCalendarEventPatch): Promise<CalendarEventView> {
    const cache = this.options.repository.snapshot();
    const existing = requireEvent(cache, itemId);
    let moved: CalendarEventView | null = null;
    if (patch.calendarId !== undefined && patch.calendarId !== existing.calendarId) {
      moved = await this.move(itemId, patch.calendarId);
    }
    const remainder = { ...patch };
    delete (remainder as { calendarId?: string }).calendarId;
    if (Object.keys(remainder).length === 0) return moved ?? viewFor(toAdapterEvent(existing), cache);
    const refreshed = this.options.repository.snapshot();
    const source = requireEvent(refreshed, moved?.id ?? itemId);
    const sourceCalendar = requireCalendar(refreshed, source.calendarId);
    const response = await this.call(this.eventUrl(sourceCalendar.providerResourceId, source.providerResourceId), await this.options.authorization(), {
      method: "PATCH", body: JSON.stringify(patchPayload(remainder, source)), headers: { "content-type": "application/json" }
    });
    const normalized = normalizeEvent(eventResponseSchema.parse(await response.json()), [toAdapterCalendar(sourceCalendar)], this.now().toISOString());
    await this.options.repository.applyCalendarDelta({ upserts: [normalized], deletedProviderResourceIds: [], nextSyncToken: refreshed.sync.calendarSyncToken ?? null, syncedAt: this.now().toISOString() });
    return viewFor(normalized, refreshed);
  }

  async move(itemId: string, destinationCalendarId: string): Promise<CalendarEventView> {
    const cache = this.options.repository.snapshot();
    const event = requireEvent(cache, itemId);
    const source = requireCalendar(cache, event.calendarId);
    const destination = requireCalendar(cache, destinationCalendarId);
    if (!event.canMove || source.id === destination.id) return viewFor(toAdapterEvent(event), cache);
    const url = new URL(`${this.eventsUrl(source.providerResourceId)}/${encodeURIComponent(event.providerResourceId)}/move`);
    url.searchParams.set("destination", destination.providerResourceId);
    const response = await this.call(url, await this.options.authorization(), { method: "POST" });
    const normalized = normalizeEvent(eventResponseSchema.parse(await response.json()), [toAdapterCalendar(destination)], this.now().toISOString());
    await this.options.repository.applyCalendarDelta({
      upserts: [normalized], deletedProviderResourceIds: [event.providerResourceId], nextSyncToken: cache.sync.calendarSyncToken ?? null, syncedAt: this.now().toISOString()
    });
    return viewFor(normalized, cache, destination.title);
  }

  async delete(itemId: string): Promise<void> {
    const cache = this.options.repository.snapshot();
    const event = requireEvent(cache, itemId);
    const calendar = requireCalendar(cache, event.calendarId);
    await this.call(this.eventUrl(calendar.providerResourceId, event.providerResourceId), await this.options.authorization(), { method: "DELETE" });
    await this.options.repository.applyCalendarDelta({
      upserts: [], deletedProviderResourceIds: [event.providerResourceId], nextSyncToken: cache.sync.calendarSyncToken ?? null, syncedAt: this.now().toISOString()
    });
  }

  private async loadCalendars(authorization: GoogleAuthorization, signal: AbortSignal): Promise<GoogleCalendarRecord[]> {
    const collected: GoogleCalendarRecord[] = [];
    let pageToken: string | undefined;
    do {
      const url = new URL(`${CALENDAR_API}/users/me/calendarList`);
      url.searchParams.set("maxResults", "250");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const response = await this.call(url, authorization, { signal });
      const page = calendarListResponseSchema.parse(await response.json());
      collected.push(...page.items.map((calendar) => ({
        wallTouchId: wallTouchId("calendar", calendar.id), providerResourceId: calendar.id,
        providerRevision: calendar.etag ?? null, title: boundedLabel(calendar.summaryOverride ?? calendar.summary ?? "Calendar"),
        selected: calendar.primary === true, color: calendar.backgroundColor ?? null,
        canWrite: calendar.accessRole === "owner" || calendar.accessRole === "writer", updatedAt: this.now().toISOString()
      })));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return collected;
  }

  private async loadEvents(
    calendars: readonly GoogleCalendarRecord[], authorization: GoogleAuthorization, signal: AbortSignal, syncToken: string | null
  ): Promise<{ events: z.infer<typeof eventResponseSchema>[]; nextSyncToken: string | null }> {
    const all: z.infer<typeof eventResponseSchema>[] = [];
    let nextSyncToken: string | null = null;
    for (const calendar of calendars) {
      let pageToken: string | undefined;
      do {
        const url = this.eventsUrl(calendar.providerResourceId);
        url.searchParams.set("maxResults", String(EVENT_PAGE_SIZE));
        if (syncToken) {
          url.searchParams.set("syncToken", syncToken);
          url.searchParams.set("showDeleted", "true");
        } else {
          url.searchParams.set("singleEvents", "true");
          url.searchParams.set("orderBy", "startTime");
          url.searchParams.set("timeMin", new Date(this.now().getTime() - HISTORY_DAYS * 86_400_000).toISOString());
          url.searchParams.set("timeMax", new Date(this.now().getTime() + FUTURE_DAYS * 86_400_000).toISOString());
        }
        if (pageToken) url.searchParams.set("pageToken", pageToken);
        const response = await this.call(url, authorization, { signal });
        const page = eventsResponseSchema.parse(await response.json());
        all.push(...page.items.map((event) => ({ ...event, __calendar: calendar } as typeof event & { __calendar: GoogleCalendarRecord })));
        pageToken = page.nextPageToken;
        if (!pageToken && page.nextSyncToken) nextSyncToken = page.nextSyncToken;
      } while (pageToken);
    }
    return { events: all, nextSyncToken };
  }

  private eventsUrl(calendarId: string): URL {
    return new URL(`${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events`);
  }

  private backgroundRange(): { startAt: string; endAt: string } {
    return { startAt: new Date(this.now().getTime() - HISTORY_DAYS * 86_400_000).toISOString(), endAt: new Date(this.now().getTime() + FUTURE_DAYS * 86_400_000).toISOString() };
  }

  private eventUrl(calendarId: string, eventId: string): URL {
    return new URL(`${this.eventsUrl(calendarId).toString()}/${encodeURIComponent(eventId)}`);
  }

  private async call(input: URL, authorization: GoogleAuthorization, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${authorization.accessToken}`);
    const response = await this.options.request(input, { ...init, headers });
    if (!response.ok) throw new CalendarHttpError(response.status, retryAfterMs(response.headers.get("retry-after"), this.now), await googleApiErrorReason(response));
    return response;
  }
}

function selectedCalendars(discovered: readonly GoogleCalendarRecord[], cache: InformationDocumentGoogle): GoogleCalendarRecord[] {
  const existingSelected = new Set(cache.calendars.filter(({ selected }) => selected).map(({ providerResourceId }) => providerResourceId));
  return discovered.map((calendar) => ({ ...calendar, selected: existingSelected.size === 0 ? calendar.selected : existingSelected.has(calendar.providerResourceId) }))
    .filter(({ selected }) => selected);
}

function normalizeEvent(raw: z.infer<typeof eventResponseSchema>, calendars: readonly GoogleCalendarRecord[], fallbackUpdatedAt: string): GoogleCalendarEventRecord {
  const rawCalendar = (raw as typeof raw & { __calendar?: GoogleCalendarRecord }).__calendar;
  const calendar = rawCalendar ?? calendars[0];
  if (!calendar) throw new Error("Google Calendar event has no selected calendar");
  const start = normalizeDate(raw.start);
  const end = normalizeDate(raw.end);
  const self = raw.attendees?.find(({ self }) => self)?.responseStatus;
  return {
    wallTouchId: wallTouchId("event", `${calendar.providerResourceId}:${raw.id}`), calendarWallTouchId: calendar.wallTouchId,
    providerResourceId: raw.id, providerRevision: raw.etag ?? null, providerUrl: raw.htmlLink ?? null,
    title: boundedLabel(raw.summary ?? "Untitled event"), notes: boundedNotes(raw.description ?? ""), startAt: start.value, endAt: end.value,
    allDay: start.allDay && end.allDay, location: raw.location ? boundedLabel(raw.location) : null,
    selfResponseStatus: selfStatus(self), canEdit: calendar.canWrite && raw.locked !== true, canDelete: calendar.canWrite && raw.locked !== true,
    canMove: calendar.canWrite && raw.locked !== true && (raw.eventType === undefined || raw.eventType === "default"), updatedAt: raw.updated ?? fallbackUpdatedAt
  };
}

function retainWithinLimits(events: readonly GoogleCalendarEventRecord[], now: string): { events: GoogleCalendarEventRecord[]; limited: boolean } {
  const current = Date.parse(now);
  const byCalendar = new Map<string, GoogleCalendarEventRecord[]>();
  for (const event of events) byCalendar.set(event.calendarWallTouchId, [...(byCalendar.get(event.calendarWallTouchId) ?? []), event]);
  const reserved: GoogleCalendarEventRecord[] = [];
  const remaining: GoogleCalendarEventRecord[] = [];
  for (const records of byCalendar.values()) {
    const upcoming = records.filter((event) => Date.parse(event.endAt) >= current).sort(compareEvent);
    const history = records.filter((event) => Date.parse(event.endAt) < current).sort(compareEvent);
    reserved.push(...upcoming.slice(0, UPCOMING_RESERVATION), ...history.slice(-HISTORY_RESERVATION));
    remaining.push(...upcoming.slice(UPCOMING_RESERVATION), ...history.slice(0, -HISTORY_RESERVATION));
  }
  const upcomingFirst = (left: GoogleCalendarEventRecord, right: GoogleCalendarEventRecord) => compareUpcomingFirst(left, right, current);
  const selected = [...reserved.sort(upcomingFirst), ...remaining.sort(upcomingFirst)].slice(0, GLOBAL_EVENT_LIMIT);
  return { events: selected, limited: selected.length < events.length };
}

function refreshFailure(error: unknown, updatedAt: string | null, now: () => Date): ProviderRefreshResult {
  if (error instanceof GoogleAuthorizationError) return { state: "needs-action", updatedAt, reason: error.reason };
  if (error instanceof CalendarHttpError) {
    if (error.status === 401) return { state: "needs-action", updatedAt, reason: "authorization-expired" };
    if (error.status === 403 && (error.reason === "api-not-enabled" || error.reason === "scope-required")) return { state: "needs-action", updatedAt, reason: error.reason };
    if (error.status === 429 || error.status === 503 || error.reason === "rate-limited") return { state: "stale", updatedAt, reason: "rate-limited", retryAfterMs: error.retryAfterMs };
    return { state: "stale", updatedAt, reason: "provider-unavailable" };
  }
  if (error instanceof DOMException && error.name === "AbortError") return { state: "stale", updatedAt, reason: "provider-unavailable" };
  void now;
  return { state: "offline", updatedAt, reason: "offline" };
}

function retryAfterMs(value: string | null, now: () => Date): number | null {
  if (!value) return null;
  if (/^\d+$/.test(value.trim())) return Math.min(Number(value.trim()) * 1_000, 15 * 60 * 1_000);
  const date = Date.parse(value);
  if (!Number.isFinite(date)) return null;
  return Math.max(0, Math.min(date - now().getTime(), 15 * 60 * 1_000));
}

class CalendarHttpError extends Error {
  constructor(readonly status: number, readonly retryAfterMs: number | null, readonly reason: GoogleApiErrorReason) { super(`Google Calendar HTTP ${status}`); }
}

function normalizeDate(value: z.infer<typeof eventDateSchema>): { value: string; allDay: boolean } {
  if (value.dateTime) return { value: new Date(value.dateTime).toISOString(), allDay: false };
  return { value: `${value.date!}T00:00:00.000Z`, allDay: true };
}

function eventPayload(input: GoogleCalendarEventInput): Record<string, unknown> {
  return {
    summary: input.title, description: input.notes, location: input.location,
    start: input.allDay ? { date: input.startAt.slice(0, 10) } : { dateTime: input.startAt },
    end: input.allDay ? { date: input.endAt.slice(0, 10) } : { dateTime: input.endAt }
  };
}

function patchPayload(patch: GoogleCalendarEventPatch, prior: InformationDocumentGoogle["events"][number]): Record<string, unknown> {
  const allDay = patch.allDay ?? prior.allDay;
  const payload: Record<string, unknown> = {};
  if (patch.title !== undefined) payload.summary = patch.title;
  if (patch.notes !== undefined) payload.description = patch.notes;
  if (patch.location !== undefined) payload.location = patch.location;
  if (patch.startAt !== undefined || patch.allDay !== undefined) payload.start = allDay ? { date: (patch.startAt ?? prior.startAt).slice(0, 10) } : { dateTime: patch.startAt ?? prior.startAt };
  if (patch.endAt !== undefined || patch.allDay !== undefined) payload.end = allDay ? { date: (patch.endAt ?? prior.endAt).slice(0, 10) } : { dateTime: patch.endAt ?? prior.endAt };
  return payload;
}

function requireCalendar(cache: InformationDocumentGoogle, id: string): InformationDocumentGoogle["calendars"][number] {
  const calendar = cache.calendars.find((candidate) => candidate.id === id);
  if (!calendar) throw new Error("Calendar not found");
  return calendar;
}

function requireEvent(cache: InformationDocumentGoogle, id: string): InformationDocumentGoogle["events"][number] {
  const event = cache.events.find((candidate) => candidate.id === id);
  if (!event) throw new Error("Calendar event not found");
  return event;
}

function toAdapterCalendar(calendar: InformationDocumentGoogle["calendars"][number]): GoogleCalendarRecord {
  return { wallTouchId: calendar.id, providerResourceId: calendar.providerResourceId, providerRevision: calendar.providerRevision, title: calendar.title, selected: calendar.selected, color: calendar.color, canWrite: calendar.canWrite ?? false, updatedAt: calendar.updatedAt };
}

function toAdapterEvent(event: InformationDocumentGoogle["events"][number]): GoogleCalendarEventRecord {
  return { wallTouchId: event.id, calendarWallTouchId: event.calendarId, providerResourceId: event.providerResourceId, providerRevision: event.providerRevision, providerUrl: event.providerUrl, title: event.title, notes: event.notes, startAt: event.startAt, endAt: event.endAt, allDay: event.allDay, location: event.location, selfResponseStatus: event.selfResponseStatus, canEdit: event.canEdit, canDelete: event.canDelete, canMove: event.canMove, updatedAt: event.updatedAt };
}

function viewFor(event: GoogleCalendarEventRecord, cache: InformationDocumentGoogle, knownLabel?: string): CalendarEventView {
  return { id: event.wallTouchId, source: "google", calendarId: event.calendarWallTouchId, calendarLabel: knownLabel ?? cache.calendars.find(({ id }) => id === event.calendarWallTouchId)?.title ?? "Calendar", title: event.title, notes: event.notes, startAt: event.startAt, endAt: event.endAt, allDay: event.allDay, location: event.location, canEdit: event.canEdit, canDelete: event.canDelete, canMove: event.canMove, syncState: cache.sync.calendar === null ? "stale" : "live" };
}


function wallTouchId(prefix: string, providerId: string): string {
  return `${prefix}_${createHash("sha256").update(providerId).digest("hex").slice(0, 32)}`;
}

function selfStatus(value: string | undefined): GoogleCalendarEventRecord["selfResponseStatus"] {
  return value === "needsAction" ? "needs-action" : value === "declined" || value === "tentative" || value === "accepted" ? value : "none";
}

function boundedLabel(value: string): string { return value.trim().slice(0, 160).trim() || "Untitled event"; }
function boundedNotes(value: string): string { return value.trim().slice(0, 2_000).trim(); }
function compareEvent(left: GoogleCalendarEventRecord, right: GoogleCalendarEventRecord): number { return Date.parse(left.startAt) - Date.parse(right.startAt) || left.wallTouchId.localeCompare(right.wallTouchId); }
function compareUpcomingFirst(left: GoogleCalendarEventRecord, right: GoogleCalendarEventRecord, now: number): number { return Number(Date.parse(right.endAt) < now) - Number(Date.parse(left.endAt) < now) || compareEvent(left, right); }
