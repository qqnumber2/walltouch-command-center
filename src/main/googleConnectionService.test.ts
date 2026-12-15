import type { GoogleAccountSnapshot } from "../shared/information";
import {
  GoogleConnectionService,
  GoogleAuthorizationError,
  createNodeGoogleOAuthLoopback,
  googleOAuthCallbackPath,
  googleOAuthScopes,
  type GoogleOAuthLoopback,
  type GoogleOAuthLoopbackSession
} from "./googleConnectionService";
import type {
  GoogleTokenDocument,
  GoogleTokenStorePort,
  GoogleTokenStoreSnapshot
} from "./googleTokenStore";

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

class MemoryTokenStore implements GoogleTokenStorePort {
  private value: GoogleTokenDocument | null;
  private state: GoogleTokenStoreSnapshot;

  constructor(value: GoogleTokenDocument | null = null, state?: GoogleTokenStoreSnapshot) {
    this.value = value;
    this.state = state ?? { state: value ? "available" : "empty" };
  }

  async initialize(): Promise<GoogleTokenStoreSnapshot> {
    return this.snapshot();
  }

  snapshot(): GoogleTokenStoreSnapshot {
    return structuredClone(this.state);
  }

  async read(): Promise<GoogleTokenDocument | null> {
    return this.value ? structuredClone(this.value) : null;
  }

  async write(value: GoogleTokenDocument): Promise<void> {
    this.value = structuredClone(value);
    this.state = { state: "available" };
  }

  async delete(): Promise<void> {
    this.value = null;
    this.state = { state: "empty" };
  }
}

interface FakeLoopback extends GoogleOAuthLoopback {
  readonly callback: Deferred<URL>;
  readonly bind: GoogleOAuthLoopback["bind"];
  readonly close: GoogleOAuthLoopbackSession["close"];
}

function fakeLoopback(order: string[] = []): FakeLoopback {
  const callback = deferred<URL>();
  const close = vi.fn(async () => {
    order.push("close");
  });
  const bind = vi.fn(async (): Promise<GoogleOAuthLoopbackSession> => {
    order.push("bind");
    return {
      redirectUri: `http://127.0.0.1:49152${googleOAuthCallbackPath}`,
      callback: callback.promise,
      close
    };
  });
  return { bind, callback, close };
}

const now = new Date("2026-09-02T12:00:00.000Z");
const allScopes = [...googleOAuthScopes];
const validToken: GoogleTokenDocument = {
  version: 1,
  accessToken: "cached-access",
  refreshToken: "cached-refresh",
  expiresAt: "2026-09-02T13:00:00.000Z",
  refreshTokenExpiresAt: "2026-09-09T12:00:00.000Z",
  grantedScopes: allScopes,
  accountLabel: "owner@example.com",
  authorizedAt: "2026-09-02T12:00:00.000Z"
};

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" }
  });
}

function createService(options: {
  tokenStore?: GoogleTokenStorePort;
  loopback?: FakeLoopback;
  request?: (input: string | URL, init?: RequestInit) => Promise<Response>;
  openExternal?: (url: string) => Promise<void>;
  initialClientId?: string | null;
  clientSecret?: string | null;
} = {}) {
  let clientId = options.initialClientId === undefined
    ? "123-desktop.apps.googleusercontent.com"
    : options.initialClientId;
  const configureClientId = vi.fn(async (next: string | null) => {
    clientId = next;
  });
  const loopback = options.loopback ?? fakeLoopback();
  const openExternal = vi.fn(options.openExternal ?? (async () => undefined));
  const request = vi.fn(options.request ?? (async (input) => {
    if (String(input).includes("/token")) {
      return jsonResponse({
        access_token: "connected-access",
        refresh_token: "connected-refresh",
        expires_in: 3600,
        refresh_token_expires_in: 604800,
        scope: allScopes.join(" "),
        token_type: "Bearer"
      });
    }
    return jsonResponse({ email: "owner@example.com", email_verified: true });
  }));
  const tokenStore = options.tokenStore ?? new MemoryTokenStore();
  const service = new GoogleConnectionService({
    tokenStore,
    getClientId: () => clientId,
    getClientSecret: async () => options.clientSecret === undefined ? "desktop-test-secret" : options.clientSecret,
    configureClientId,
    loopback,
    request,
    openExternal,
    now: () => new Date(now)
  });
  return { service, tokenStore, loopback, request, openExternal, configureClientId };
}

async function resolveSuccessfulCallback(loopback: FakeLoopback, openExternal: ReturnType<typeof vi.fn>): Promise<void> {
  await vi.waitFor(() => expect(openExternal).toHaveBeenCalledTimes(1));
  const authorizationUrl = new URL(openExternal.mock.calls[0]![0] as string);
  loopback.callback.resolve(new URL(`${authorizationUrl.searchParams.get("redirect_uri")}?code=one-code&state=${authorizationUrl.searchParams.get("state")}`));
}

describe("GoogleConnectionService", () => {
  it("requires complete desktop credentials before opening the browser", async () => {
    const { service, openExternal, request } = createService({ clientSecret: null });
    await service.initialize();
    await expect(service.connect()).rejects.toMatchObject({ reason: "oauth-client-required" });
    expect(service.snapshot()).toMatchObject({ state: "needs-action", reason: "oauth-client-required" });
    expect(openExternal).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps an account without a client ID unconfigured when background authorization runs", async () => {
    const { service, openExternal, request } = createService({ initialClientId: null });

    await expect(service.initialize()).resolves.toEqual({
      state: "unconfigured",
      accountLabel: null,
      updatedAt: null,
      reason: "oauth-client-required"
    });
    await expect(service.authorization()).rejects.toMatchObject({ reason: "oauth-client-required" });

    expect(service.snapshot()).toEqual({
      state: "unconfigured",
      accountLabel: null,
      updatedAt: null,
      reason: "oauth-client-required"
    });
    expect(openExternal).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("binds loopback before explicit browser launch and exchanges one PKCE code with the exact scopes", async () => {
    const order: string[] = [];
    const loopback = fakeLoopback(order);
    const { service, openExternal, request, tokenStore } = createService({
      loopback,
      openExternal: async () => {
        order.push("open");
      }
    });
    await service.initialize();

    const connecting = service.connect();
    await resolveSuccessfulCallback(loopback, openExternal);
    await expect(connecting).resolves.toMatchObject({ state: "connected", accountLabel: "owner@example.com" });

    expect(order.slice(0, 2)).toEqual(["bind", "open"]);
    expect(loopback.bind).toHaveBeenCalledWith({ host: "127.0.0.1", port: 0, path: googleOAuthCallbackPath });
    const authorizationUrl = new URL(openExternal.mock.calls[0]![0] as string);
    expect(authorizationUrl.origin + authorizationUrl.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(authorizationUrl.searchParams.get("scope")?.split(" ")).toEqual(allScopes);
    expect(authorizationUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authorizationUrl.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(authorizationUrl.searchParams.get("state")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(authorizationUrl.searchParams.get("redirect_uri")).toBe(`http://127.0.0.1:49152${googleOAuthCallbackPath}`);

    const tokenRequests = request.mock.calls.filter(([input]) => String(input).includes("/token"));
    expect(tokenRequests).toHaveLength(1);
    const body = new URLSearchParams(tokenRequests[0]![1]?.body as string);
    expect(body.get("code")).toBe("one-code");
    expect(body.get("client_secret")).toBe("desktop-test-secret");
    expect(authorizationUrl.searchParams.has("client_secret")).toBe(false);
    expect(JSON.stringify(service.snapshot())).not.toContain("desktop-test-secret");
    expect(body.get("code_verifier")).toMatch(/^[A-Za-z0-9_-]{86}$/);
    expect(loopback.close).toHaveBeenCalledTimes(1);
    expect(tokenStore.snapshot()).toEqual({ state: "available" });
    expect(service.snapshot()).not.toHaveProperty("accessToken");
    expect(service.snapshot()).not.toHaveProperty("refreshToken");
  });

  it("rejects a mismatched state without exchanging a code", async () => {
    const loopback = fakeLoopback();
    const { service, openExternal, request } = createService({ loopback });
    await service.initialize();

    const connecting = service.connect();
    await vi.waitFor(() => expect(openExternal).toHaveBeenCalledTimes(1));
    loopback.callback.resolve(new URL(`http://127.0.0.1:49152${googleOAuthCallbackPath}?code=bad&state=wrong`));

    await expect(connecting).rejects.toMatchObject({ reason: "provider-unavailable" });
    expect(request).not.toHaveBeenCalled();
    expect(loopback.close).toHaveBeenCalledTimes(1);
  });

  it("tears down the listener after five minutes and supports explicit cancellation", async () => {
    vi.useFakeTimers();
    const timedOutLoopback = fakeLoopback();
    const timedOut = createService({ loopback: timedOutLoopback });
    await timedOut.service.initialize();
    const pendingTimeout = timedOut.service.connect();
    const timeoutExpectation = expect(pendingTimeout).rejects.toMatchObject({ reason: "provider-unavailable" });
    await vi.advanceTimersByTimeAsync(300_000);

    await timeoutExpectation;
    expect(timedOutLoopback.close).toHaveBeenCalledTimes(1);
    expect(timedOut.service.snapshot()).toMatchObject({ state: "needs-action", reason: "provider-unavailable" });

    const cancelledLoopback = fakeLoopback();
    const cancelled = createService({ loopback: cancelledLoopback });
    await cancelled.service.initialize();
    const pendingCancel = cancelled.service.connect();
    await vi.waitFor(() => expect(cancelled.openExternal).toHaveBeenCalledTimes(1));
    await expect(cancelled.service.cancel()).resolves.toMatchObject({ state: "disconnected" });
    await expect(pendingCancel).resolves.toMatchObject({ state: "disconnected" });
    expect(cancelledLoopback.close).toHaveBeenCalledTimes(1);
  });

  it("keeps identity connected when Google grants only part of the requested provider scopes", async () => {
    const partialScopes = allScopes.filter((scope) => !scope.endsWith("/tasks"));
    const loopback = fakeLoopback();
    const { service, openExternal } = createService({
      loopback,
      request: async (input) => String(input).includes("/token")
        ? jsonResponse({
          access_token: "partial-access",
          refresh_token: "partial-refresh",
          expires_in: 3600,
          scope: partialScopes.join(" "),
          token_type: "Bearer"
        })
        : jsonResponse({ email: "owner@example.com", email_verified: true })
    });
    await service.initialize();

    const connecting = service.connect();
    await resolveSuccessfulCallback(loopback, openExternal);
    await expect(connecting).resolves.toMatchObject({ state: "connected", reason: "scope-required" });
    await expect(service.authorization()).resolves.toMatchObject({ grantedScopes: partialScopes });
  });

  it("refreshes expired access tokens without opening a browser and preserves the refresh token", async () => {
    const expired = { ...validToken, expiresAt: "2026-09-02T11:59:00.000Z" };
    const tokenStore = new MemoryTokenStore(expired);
    const { service, request, openExternal } = createService({
      tokenStore,
      request: async () => jsonResponse({
        access_token: "fresh-access",
        expires_in: 3600,
        scope: allScopes.join(" "),
        token_type: "Bearer"
      })
    });
    await service.initialize();

    await expect(service.authorization()).resolves.toEqual({
      accessToken: "fresh-access",
      expiresAt: "2026-09-02T13:00:00.000Z",
      grantedScopes: allScopes
    });
    expect(openExternal).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(tokenStore.read()).resolves.toMatchObject({ refreshToken: "cached-refresh", accessToken: "fresh-access" });
    expect(new URLSearchParams(request.mock.calls[0]![1]?.body as string).get("client_secret")).toBe("desktop-test-secret");
  });

  it("maps revoked refresh tokens and elapsed seven-day Testing tokens to needs-action", async () => {
    const revokedStore = new MemoryTokenStore({ ...validToken, expiresAt: "2026-09-02T11:59:00.000Z" });
    const revoked = createService({
      tokenStore: revokedStore,
      request: async () => jsonResponse({ error: "invalid_grant" }, 400)
    });
    await revoked.service.initialize();

    await expect(revoked.service.authorization()).rejects.toEqual(expect.objectContaining<Partial<GoogleAuthorizationError>>({
      reason: "authorization-expired"
    }));
    expect(revoked.service.snapshot()).toMatchObject({ state: "needs-action", reason: "authorization-expired" });
    expect(revokedStore.snapshot()).toEqual({ state: "empty" });
    expect(revoked.openExternal).not.toHaveBeenCalled();

    const testingStore = new MemoryTokenStore({
      ...validToken,
      expiresAt: "2026-09-02T11:59:00.000Z",
      refreshTokenExpiresAt: "2026-09-02T12:00:00.000Z"
    });
    const testing = createService({ tokenStore: testingStore });
    await expect(testing.service.initialize()).resolves.toMatchObject({ state: "needs-action", reason: "authorization-expired" });
    await expect(testing.service.authorization()).rejects.toMatchObject({ reason: "authorization-expired" });
    expect(testing.request).not.toHaveBeenCalled();
    expect(testing.openExternal).not.toHaveBeenCalled();
  });

  it.each(["network", "rate-limit", "provider-error", "malformed"])("keeps Google authorization after a transient %s refresh failure", async (failure) => {
    const expired = { ...validToken, expiresAt: "2026-09-02T11:59:00.000Z" };
    const tokenStore = new MemoryTokenStore(expired);
    let failing = true;
    const { service, openExternal } = createService({ tokenStore, request: async () => {
      if (failing) {
        if (failure === "network") throw new Error("offline");
        if (failure === "malformed") return jsonResponse({ unexpected: true });
        return jsonResponse({ error: "temporarily_unavailable" }, failure === "rate-limit" ? 429 : 503);
      }
      return jsonResponse({ access_token: "recovered-access", expires_in: 3600, token_type: "Bearer" });
    } });
    await service.initialize();
    await expect(service.authorization()).rejects.toMatchObject({ reason: "provider-unavailable" });
    await expect(tokenStore.read()).resolves.toEqual(expired);
    expect(service.snapshot().state).toBe("connected");
    failing = false;
    await expect(service.authorization()).resolves.toMatchObject({ accessToken: "recovered-access" });
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("coalesces concurrent Calendar and Tasks renewals and saves the rotated grant", async () => {
    const response = deferred<Response>();
    const tokenStore = new MemoryTokenStore({ ...validToken, expiresAt: "2026-09-02T11:59:00.000Z" });
    const { service, request, openExternal } = createService({ tokenStore, request: () => response.promise });
    await service.initialize();
    const calendar = service.authorization();
    const tasks = service.authorization();
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    response.resolve(jsonResponse({ access_token: "fresh-access", refresh_token: "rotated-refresh", expires_in: 3600, token_type: "Bearer" }));
    await expect(Promise.all([calendar, tasks])).resolves.toEqual([
      expect.objectContaining({ accessToken: "fresh-access" }), expect.objectContaining({ accessToken: "fresh-access" })
    ]);
    await expect(tokenStore.read()).resolves.toMatchObject({ refreshToken: "rotated-refresh" });
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("maps corrupt encrypted state to needs-action and keeps every non-connect path browser-free", async () => {
    const corruptStore = new MemoryTokenStore(null, { state: "corrupt" });
    const { service, openExternal } = createService({ tokenStore: corruptStore });

    await expect(service.initialize()).resolves.toEqual({
      state: "needs-action",
      accountLabel: null,
      updatedAt: null,
      reason: "authorization-expired"
    });
    await expect(service.authorization()).rejects.toMatchObject({ reason: "authorization-expired" });
    await service.configureClientId("456-desktop.apps.googleusercontent.com");
    await service.disconnect();
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("preserves valid authorization when the configured client ID is saved unchanged", async () => {
    const tokenStore = new MemoryTokenStore(validToken);
    const { service, openExternal } = createService({ tokenStore });
    await service.initialize();

    await expect(service.configureClientId("123-desktop.apps.googleusercontent.com")).resolves.toMatchObject({
      state: "connected",
      accountLabel: "owner@example.com"
    });
    expect(tokenStore.snapshot()).toEqual({ state: "available" });
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("always deletes local tokens when remote revocation fails", async () => {
    const tokenStore = new MemoryTokenStore(validToken);
    const { service, request, openExternal } = createService({
      tokenStore,
      request: async () => {
        throw new Error("network response body containing a secret");
      }
    });
    await service.initialize();

    await expect(service.disconnect()).resolves.toMatchObject({ state: "disconnected", accountLabel: null });
    expect(request).toHaveBeenCalledTimes(1);
    expect(tokenStore.snapshot()).toEqual({ state: "empty" });
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("publishes immutable renderer-safe snapshots and isolates observer failures", async () => {
    const { service } = createService({ tokenStore: new MemoryTokenStore(validToken) });
    const states: GoogleAccountSnapshot[] = [];
    service.subscribe(() => {
      throw new Error("listener failed");
    });
    service.subscribe((snapshot) => states.push(snapshot));

    await service.initialize();
    const snapshot = service.snapshot();
    expect(() => {
      (snapshot as { state: string }).state = "unconfigured";
    }).toThrow();
    expect(states.at(-1)).toMatchObject({ state: "connected", accountLabel: "owner@example.com" });
  });
});

describe("Node Google OAuth loopback", () => {
  it("binds a random 127.0.0.1 port and accepts only the exact callback path", async () => {
    const loopback = createNodeGoogleOAuthLoopback();
    const session = await loopback.bind({ host: "127.0.0.1", port: 0, path: googleOAuthCallbackPath });
    const redirect = new URL(session.redirectUri);
    expect(redirect.hostname).toBe("127.0.0.1");
    expect(Number((redirect as unknown as { port: string }).port)).toBeGreaterThan(0);
    expect(redirect.pathname).toBe(googleOAuthCallbackPath);

    const wrong = await fetch(new URL("/wrong?code=ignored", redirect));
    expect(wrong.status).toBe(404);
    const expected = new URL(`${session.redirectUri}?code=accepted&state=state-value`);
    const accepted = await fetch(expected);
    expect(accepted.status).toBe(200);
    const page = await accepted.text();
    expect(page).toContain("Check the Google connection panel");
    expect(page).not.toContain("WallTouch connected");
    await expect(session.callback).resolves.toEqual(expected);
    await session.close();
  });
});
