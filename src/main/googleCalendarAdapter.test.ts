import { describe, expect, it, vi } from "vitest";
import {
  GoogleCalendarAdapter,
  type GoogleCalendarRepository
} from "./googleCalendarAdapter";

const NOW = new Date("2026-09-02T16:00:00.000Z");

describe("GoogleCalendarAdapter refresh", () => {
  it("fetches every selected-month page outside the background window and commits only that range", async () => {
    const repository = repositoryFor({ calendars: [{ id: "calendar-home", providerResourceId: "primary", providerRevision: null, title: "Home", selected: true, color: null, canWrite: true, updatedAt: NOW.toISOString() }] });
    const request = vi.fn().mockResolvedValueOnce(jsonResponse({ items: Array.from({ length: 100 }, (_, index) => ({ id: `old-${index}`, start: { date: "2024-01-12" }, end: { date: "2024-01-13" } })), nextPageToken: "more" })).mockResolvedValueOnce(jsonResponse({ items: [{ id: "last", start: { date: "2024-01-14" }, end: { date: "2024-01-15" } }] }));
    const adapter = new GoogleCalendarAdapter({ repository, authorization, request, now: () => NOW });
    await expect(adapter.refreshMonth("2024-01", new AbortController().signal)).resolves.toEqual({ limited: false });
    const first = new URL(request.mock.calls[0]![0]);
    expect(first.searchParams.get("timeMin")).toBe("2023-12-31T00:00:00.000Z");
    expect(first.searchParams.get("timeMax")).toBe("2024-02-02T00:00:00.000Z");
    expect(new URL(request.mock.calls[1]![0]).searchParams.get("pageToken")).toBe("more");
    expect(repository.replaceCalendarRange).toHaveBeenCalledWith(expect.objectContaining({ complete: true, calendarIds: ["calendar-home"], events: expect.arrayContaining([expect.objectContaining({ providerResourceId: "last" })]) }));
    expect(repository.replaceCalendar).not.toHaveBeenCalled();
  });

  it("does not modify cached events when a later month page fails", async () => {
    const repository = repositoryFor({ calendars: [{ id: "calendar-home", providerResourceId: "primary", providerRevision: null, title: "Home", selected: true, color: null, updatedAt: NOW.toISOString() }] });
    const request = vi.fn().mockResolvedValueOnce(jsonResponse({ items: [], nextPageToken: "more" })).mockResolvedValueOnce(jsonResponse({}, 503));
    const adapter = new GoogleCalendarAdapter({ repository, authorization, request });
    await expect(adapter.refreshMonth("2024-01", new AbortController().signal)).rejects.toThrow();
    expect(repository.replaceCalendarRange).not.toHaveBeenCalled();
  });
  it("marks events from a read-only calendar as non-editable", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "shared", summary: "Shared", primary: true, accessRole: "reader" }] }))
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "event-1", summary: "Read only", start: { dateTime: "2026-09-03T17:00:00.000Z" }, end: { dateTime: "2026-09-03T18:00:00.000Z" } }] }));
    const repository = repositoryFor();
    const adapter = new GoogleCalendarAdapter({ repository, authorization, request, now: () => new Date(NOW) });

    await adapter.refresh(new AbortController().signal);

    expect(repository.replaceCalendar).toHaveBeenCalledWith(expect.objectContaining({
      events: [expect.objectContaining({ canEdit: false, canDelete: false, canMove: false })]
    }));
  });
  it.each([
    ["disabled API", { errors: [{ reason: "accessNotConfigured" }] }, "needs-action", "api-not-enabled"],
    ["disabled service", { details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", domain: "googleapis.com", reason: "SERVICE_DISABLED" }] }, "needs-action", "api-not-enabled"],
    ["missing scope", { errors: [{ reason: "insufficientPermissions" }] }, "needs-action", "scope-required"],
    ["ErrorInfo missing scope", { details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", domain: "googleapis.com", reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }] }, "needs-action", "scope-required"],
    ["rate limit", { errors: [{ reason: "rateLimitExceeded" }] }, "stale", "rate-limited"],
    ["user rate limit", { errors: [{ reason: "userRateLimitExceeded" }] }, "stale", "rate-limited"],
    ["ErrorInfo rate limit", { details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", domain: "googleapis.com", reason: "RATE_LIMIT_EXCEEDED" }] }, "stale", "rate-limited"],
    ["unrelated forbidden", { errors: [{ reason: "forbidden" }] }, "stale", "provider-unavailable"],
    ["unrelated ErrorInfo domain", { details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", domain: "other.example", reason: "SERVICE_DISABLED" }] }, "stale", "provider-unavailable"],
    ["unstructured message", { message: "SERVICE_DISABLED accessNotConfigured insufficientPermissions" }, "stale", "provider-unavailable"],
    ["malformed error shape", { errors: [null, "accessNotConfigured"], details: {} }, "stale", "provider-unavailable"]
  ])("classifies 403 %s without exposing provider text or replacing cached data", async (_label, details, state, reason) => {
    const repository = repositoryFor({ sync: { calendar: NOW.toISOString(), tasks: NOW.toISOString(), calendarSyncToken: "retained" } });
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { code: 403, message: "private-provider-message test-token", ...details, metadata: { consumer: "private-project" } }
    }), { status: 403, headers: { "content-type": "application/json", "retry-after": "42" } }));
    const adapter = new GoogleCalendarAdapter({ repository, authorization, request, now: () => new Date(NOW) });
    const status = await adapter.refresh(new AbortController().signal);
    expect(status).toEqual({ state, reason, updatedAt: NOW.toISOString(), ...(reason === "rate-limited" ? { retryAfterMs: 42_000 } : {}) });
    expect(repository.replaceCalendar).not.toHaveBeenCalled();
    expect(repository.applyCalendarDelta).not.toHaveBeenCalled();
  });

  it("keeps malformed 403 responses as provider failures rather than offline or missing scopes", async () => {
    const repository = repositoryFor();
    const adapter = new GoogleCalendarAdapter({ repository, authorization, request: async () => new Response("{broken", { status: 403 }), now: () => new Date(NOW) });
    await expect(adapter.refresh(new AbortController().signal)).resolves.toEqual({ state: "stale", reason: "provider-unavailable", updatedAt: null });
  });

  it.each([429, 503])("preserves retry timing for HTTP %s even with an unreadable body", async (status) => {
    const repository = repositoryFor();
    const adapter = new GoogleCalendarAdapter({
      repository, authorization, now: () => new Date(NOW),
      request: async () => new Response("{broken", { status, headers: { "retry-after": "Wed, 02 Sep 2026 16:00:30 GMT" } })
    });
    await expect(adapter.refresh(new AbortController().signal)).resolves.toEqual({ state: "stale", reason: "rate-limited", updatedAt: null, retryAfterMs: 30_000 });
  });
  it("discovers pages then stages the selected calendar's expanded events into one replacement", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        items: [{ id: "primary", summary: "Home", primary: true, etag: "calendar-1", backgroundColor: "#123456", accessRole: "owner" }],
        nextPageToken: "page-2"
      }))
      .mockResolvedValueOnce(jsonResponse({
        items: [{ id: "shared@example.test", summary: "Shared", etag: "calendar-2", accessRole: "reader" }]
      }))
      .mockResolvedValueOnce(jsonResponse({
        items: [{
          id: "provider-event-1",
          etag: "event-1",
          summary: "Planning",
          description: "Bring notes",
          start: { dateTime: "2026-09-03T17:00:00.000Z" },
          end: { dateTime: "2026-09-03T18:00:00.000Z" },
          attendees: [{ self: true, responseStatus: "accepted" }],
          htmlLink: "https://calendar.google.com/calendar/event?eid=1",
          guestsCanModify: true,
          guestsCanInviteOthers: true,
          updated: "2026-09-02T15:00:00.000Z"
        }],
        nextSyncToken: "sync-2"
      }));
    const repository = repositoryFor();
    const adapter = new GoogleCalendarAdapter({
      repository,
      authorization: async () => ({ accessToken: "test-token", expiresAt: "2026-09-02T17:00:00.000Z", grantedScopes: [] }),
      request,
      now: () => new Date(NOW)
    });

    await expect(adapter.refresh(new AbortController().signal)).resolves.toMatchObject({ state: "live", updatedAt: NOW.toISOString() });

    const eventRequest = new URL(request.mock.calls[2]![0] as string | URL);
    expect(Object.fromEntries(eventRequest.searchParams)).toMatchObject({
      singleEvents: "true", orderBy: "startTime", maxResults: "250",
      timeMin: "2026-08-03T16:00:00.000Z", timeMax: "2027-09-02T16:00:00.000Z"
    });
    expect(repository.replaceCalendar).toHaveBeenCalledTimes(1);
    expect(repository.replaceCalendar).toHaveBeenCalledWith(expect.objectContaining({
      calendars: expect.arrayContaining([
        expect.objectContaining({ providerResourceId: "primary", canWrite: true }),
        expect.objectContaining({ providerResourceId: "shared@example.test", canWrite: false })
      ]),
      events: expect.arrayContaining([expect.objectContaining({ wallTouchId: expect.any(String), selfResponseStatus: "accepted" })]),
      nextSyncToken: "sync-2"
    }));
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("uses a compatible delta request and commits deleted events only after every page succeeds", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "primary", summary: "Home", primary: true }] }))
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "provider-old", status: "cancelled", start: { dateTime: "2026-09-03T17:00:00.000Z" }, end: { dateTime: "2026-09-03T18:00:00.000Z" } }], nextSyncToken: "sync-2" }));
    const repository = repositoryFor({
      calendars: [{ id: "calendar-home", providerResourceId: "primary", providerRevision: null, title: "Home", selected: true, color: null, updatedAt: NOW.toISOString() }],
      sync: { calendar: NOW.toISOString(), tasks: null, calendarSyncToken: "sync-1" }
    });
    const adapter = new GoogleCalendarAdapter({ repository, authorization: authorization, request, now: () => new Date(NOW) });

    await expect(adapter.refresh(new AbortController().signal)).resolves.toMatchObject({ state: "live" });

    const delta = new URL(request.mock.calls[1]![0] as string | URL);
    expect(Object.fromEntries(delta.searchParams)).toMatchObject({ maxResults: "250", syncToken: "sync-1", showDeleted: "true" });
    expect(delta.searchParams.has("orderBy")).toBe(false);
    expect(delta.searchParams.has("timeMin")).toBe(false);
    expect(repository.applyCalendarDelta).toHaveBeenCalledWith(expect.objectContaining({ deletedProviderResourceIds: ["provider-old"], nextSyncToken: "sync-2" }));
    expect(repository.replaceCalendar).not.toHaveBeenCalled();
  });

  it("retains last-good data through a stale token response and atomically replaces only the completed resync", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "primary", summary: "Home", primary: true }] }))
      .mockResolvedValueOnce(jsonResponse({}, 410))
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "provider-new", summary: "Resynced", start: { dateTime: "2026-09-03T17:00:00.000Z" }, end: { dateTime: "2026-09-03T18:00:00.000Z" } }], nextSyncToken: "sync-3" }));
    const repository = repositoryFor({
      calendars: [{ id: "calendar-home", providerResourceId: "primary", providerRevision: null, title: "Home", selected: true, color: null, updatedAt: NOW.toISOString() }],
      sync: { calendar: NOW.toISOString(), tasks: null, calendarSyncToken: "sync-1" }
    });
    const statuses: unknown[] = [];
    const adapter = new GoogleCalendarAdapter({ repository, authorization: authorization, request, now: () => new Date(NOW), onStatus: (status) => statuses.push(status) });

    await expect(adapter.refresh(new AbortController().signal)).resolves.toMatchObject({ state: "live", updatedAt: NOW.toISOString() });

    expect(statuses).toEqual([expect.objectContaining({ state: "stale", reason: "calendar-resync-required" })]);
    expect(repository.applyCalendarDelta).not.toHaveBeenCalled();
    expect(repository.replaceCalendar).toHaveBeenCalledTimes(1);
    expect(repository.replaceCalendar).toHaveBeenCalledWith(expect.objectContaining({ nextSyncToken: "sync-3" }));
  });

  it("maps numeric Retry-After without discarding the cache when Calendar throttles", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "primary", summary: "Home", primary: true }] }))
      .mockResolvedValueOnce(jsonResponse({}, 429, { "retry-after": "42" }));
    const repository = repositoryFor();
    const adapter = new GoogleCalendarAdapter({ repository, authorization: authorization, request, now: () => new Date(NOW) });

    await expect(adapter.refresh(new AbortController().signal)).resolves.toMatchObject({ state: "stale", reason: "rate-limited", retryAfterMs: 42_000 });
    expect(repository.replaceCalendar).not.toHaveBeenCalled();
    expect(repository.applyCalendarDelta).not.toHaveBeenCalled();
  });
});

describe("GoogleCalendarAdapter mutations", () => {
  it("patches a moved event using its destination-derived WallTouch id", async () => {
    let state = repositoryFor({
      calendars: [
        { id: "calendar-source", providerResourceId: "source", providerRevision: null, title: "Source", selected: true, color: null, canWrite: true, updatedAt: NOW.toISOString() },
        { id: "calendar-destination", providerResourceId: "destination", providerRevision: null, title: "Destination", selected: true, color: null, canWrite: true, updatedAt: NOW.toISOString() }
      ],
      events: [{ id: "event-old", calendarId: "calendar-source", providerResourceId: "provider-event", providerRevision: null, providerUrl: null, title: "Old", notes: "", startAt: "2026-09-03T17:00:00.000Z", endAt: "2026-09-03T18:00:00.000Z", allDay: false, location: null, selfResponseStatus: "none", canEdit: true, canDelete: true, canMove: true, updatedAt: NOW.toISOString() }]
    }).snapshot();
    const applyCalendarDelta = vi.fn(async (delta: Parameters<GoogleCalendarRepository["applyCalendarDelta"]>[0]) => {
      const deleted = new Set(delta.deletedProviderResourceIds);
      const upserts = delta.upserts.map((event) => ({ id: event.wallTouchId, calendarId: event.calendarWallTouchId, providerResourceId: event.providerResourceId, providerRevision: event.providerRevision, providerUrl: event.providerUrl, title: event.title, notes: event.notes, startAt: event.startAt, endAt: event.endAt, allDay: event.allDay, location: event.location, selfResponseStatus: event.selfResponseStatus, canEdit: event.canEdit, canDelete: event.canDelete, canMove: event.canMove, updatedAt: event.updatedAt }));
      state = { ...state, events: [...state.events.filter((event) => !deleted.has(event.providerResourceId)), ...upserts] };
    });
    const repository: GoogleCalendarRepository = { snapshot: () => state, replaceCalendar: vi.fn(), replaceCalendarRange: vi.fn(), applyCalendarDelta, setCalendarSelection: vi.fn() };
    const request = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ id: "provider-event", summary: "Old", start: { dateTime: "2026-09-03T17:00:00.000Z" }, end: { dateTime: "2026-09-03T18:00:00.000Z" } }))
      .mockResolvedValueOnce(jsonResponse({ id: "provider-event", summary: "Updated", start: { dateTime: "2026-09-03T17:00:00.000Z" }, end: { dateTime: "2026-09-03T18:00:00.000Z" } }));
    const adapter = new GoogleCalendarAdapter({ repository, authorization, request, now: () => new Date(NOW) });

    await expect(adapter.update("event-old", { calendarId: "calendar-destination", title: "Updated" })).resolves.toMatchObject({ title: "Updated", calendarId: "calendar-destination" });
    expect(request).toHaveBeenCalledTimes(2);
  });
});

const authorization = async () => ({ accessToken: "test-token", expiresAt: "2026-09-02T17:00:00.000Z", grantedScopes: [] });

function repositoryFor(overrides: Partial<ReturnType<GoogleCalendarRepository["snapshot"]>> = {}): GoogleCalendarRepository {
  return {
    snapshot: () => ({
      calendars: [],
      taskLists: [],
      events: [],
      tasks: [],
      sync: { calendar: null, tasks: null, calendarSyncToken: null },
      ...overrides
    }),
    replaceCalendar: vi.fn(async () => undefined),
    replaceCalendarRange: vi.fn(async () => undefined),
    applyCalendarDelta: vi.fn(async () => undefined),
    setCalendarSelection: vi.fn(async () => undefined)
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}
