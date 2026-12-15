import { describe, expect, it, vi } from "vitest";
import { GoogleTasksAdapter, type GoogleTasksRepository } from "./googleTasksAdapter";

const NOW = new Date("2026-09-02T16:00:00.000Z");
const authorization = async () => ({ accessToken: "test-token", expiresAt: "2026-09-02T17:00:00.000Z", grantedScopes: [] });

describe("GoogleTasksAdapter", () => {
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
    const adapter = new GoogleTasksAdapter({ repository, authorization, request, now: () => new Date(NOW) });
    const status = await adapter.refresh(new AbortController().signal);
    expect(status).toEqual({ state, reason, updatedAt: NOW.toISOString(), ...(reason === "rate-limited" ? { retryAfterMs: 42_000 } : {}) });
    expect(repository.replaceTaskList).not.toHaveBeenCalled();
  });

  it("keeps malformed 403 responses as provider failures rather than offline or missing scopes", async () => {
    const repository = repositoryFor();
    const adapter = new GoogleTasksAdapter({ repository, authorization, request: async () => new Response("{broken", { status: 403 }), now: () => new Date(NOW) });
    await expect(adapter.refresh(new AbortController().signal)).resolves.toEqual({ state: "stale", reason: "provider-unavailable", updatedAt: null });
  });

  it.each([429, 503])("preserves retry timing for HTTP %s even with an unreadable body", async (status) => {
    const repository = repositoryFor();
    const adapter = new GoogleTasksAdapter({
      repository, authorization, now: () => new Date(NOW),
      request: async () => new Response("{broken", { status, headers: { "retry-after": "Wed, 02 Sep 2026 16:00:30 GMT" } })
    });
    await expect(adapter.refresh(new AbortController().signal)).resolves.toEqual({ state: "stale", reason: "rate-limited", updatedAt: null, retryAfterMs: 30_000 });
  });
  it("pages task lists and selected tasks before atomically replacing each completed list", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "inbox", title: "Inbox" }], nextPageToken: "list-page-2" }))
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "work", title: "Work" }] }))
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "task-1", title: "Send agenda", due: "2026-09-03T19:45:00.000Z", position: "0001" }], nextPageToken: "task-page-2" }))
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "task-2", title: "Done", status: "completed", completed: "2026-09-01T01:00:00.000Z", position: "0002" }] }));
    const repository = repositoryFor();
    const adapter = new GoogleTasksAdapter({ repository, authorization, request, now: () => new Date(NOW) });

    await expect(adapter.refresh(new AbortController().signal)).resolves.toMatchObject({ state: "live", updatedAt: NOW.toISOString() });

    const listRequest = new URL(request.mock.calls[0]![0] as string | URL);
    expect(Object.fromEntries(listRequest.searchParams)).toEqual({ maxResults: "100" });
    const taskRequest = new URL(request.mock.calls[2]![0] as string | URL);
    expect(Object.fromEntries(taskRequest.searchParams)).toMatchObject({ maxResults: "100", showAssigned: "false", showCompleted: "true", showHidden: "false" });
    expect(repository.replaceTaskList).toHaveBeenCalledTimes(1);
    expect(repository.replaceTaskList).toHaveBeenCalledWith(expect.objectContaining({
      taskList: expect.objectContaining({ providerResourceId: "inbox", selected: true }),
      tasks: expect.arrayContaining([expect.objectContaining({ dueDate: "2026-09-03" })])
    }));
  });

  it("serializes a date-only update at UTC midnight and retains the local cache when Google rejects it", async () => {
    const request = vi.fn().mockResolvedValueOnce(jsonResponse({ id: "task-1", title: "Renamed", due: "2026-09-04T00:00:00.000Z", position: "0001" }));
    const repository = repositoryFor({
      taskLists: [{ id: "list-inbox", providerResourceId: "inbox", providerRevision: null, title: "Inbox", selected: true, updatedAt: NOW.toISOString() }],
      tasks: [{ id: "task-walltouch", taskListId: "list-inbox", providerResourceId: "task-1", providerRevision: null, providerUrl: null, title: "Before", notes: "", dueDate: null, completed: false, important: false, position: 0, updatedAt: NOW.toISOString() }]
    });
    const adapter = new GoogleTasksAdapter({ repository, authorization, request, now: () => new Date(NOW) });

    await expect(adapter.update("task-walltouch", { title: "Renamed", dueDate: "2026-09-04" })).resolves.toMatchObject({ title: "Renamed", dueDate: "2026-09-04" });

    expect(JSON.parse(request.mock.calls[0]![1]!.body as string)).toMatchObject({ title: "Renamed", due: "2026-09-04T00:00:00.000Z" });
    expect(repository.applyTaskDelta).toHaveBeenCalledWith(expect.objectContaining({ upserts: [expect.objectContaining({ title: "Renamed" })] }));
  });

  it("does not commit a partially loaded selected list when a later page fails", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "inbox", title: "Inbox" }] }))
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "task-1", title: "Staged", position: "0001" }], nextPageToken: "later" }))
      .mockResolvedValueOnce(jsonResponse({}, 503));
    const repository = repositoryFor();
    const adapter = new GoogleTasksAdapter({ repository, authorization, request, now: () => new Date(NOW) });

    await expect(adapter.refresh(new AbortController().signal)).resolves.toMatchObject({ state: "stale", reason: "rate-limited" });
    expect(repository.replaceTaskList).not.toHaveBeenCalled();
  });
});

function repositoryFor(overrides: Partial<ReturnType<GoogleTasksRepository["snapshot"]>> = {}): GoogleTasksRepository {
  return {
    snapshot: () => ({ calendars: [], taskLists: [], events: [], tasks: [], sync: { calendar: null, tasks: null, calendarSyncToken: null }, ...overrides }),
    replaceTaskLists: vi.fn(async () => undefined),
    replaceTaskList: vi.fn(async () => undefined),
    applyTaskDelta: vi.fn(async () => undefined),
    setTaskListSelection: vi.fn(async () => undefined)
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
