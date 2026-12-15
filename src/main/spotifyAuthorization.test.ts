import {
  SpotifyAuthorization,
  createNodeSpotifyOAuthLoopback,
  spotifyOAuthCallbackPath,
  spotifyOAuthCallbackTimeoutMs,
  spotifyScopes,
  type SpotifyOAuthLoopback,
  type SpotifyOAuthLoopbackSession
} from "./spotifyAuthorization";
import type { SpotifyTokenRecord } from "./spotifyTokenStore";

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

interface FakeLoopback extends SpotifyOAuthLoopback {
  readonly callback: Deferred<URL>;
  readonly close: ReturnType<typeof vi.fn<() => Promise<void>>>;
}

function fakeLoopback(order: string[] = []): FakeLoopback {
  const callback = deferred<URL>();
  const close = vi.fn(async () => {
    order.push("close");
  });
  return {
    callback,
    close,
    bind: vi.fn(async (): Promise<SpotifyOAuthLoopbackSession> => {
      order.push("bind");
      return {
        redirectUri: `http://127.0.0.1:49152${spotifyOAuthCallbackPath}`,
        callback: callback.promise,
        close
      };
    })
  };
}

const now = new Date("2026-09-02T12:00:00.000Z");
const clientId = "1234567890abcdef1234567890abcdef";

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" }
  });
}

function createAuthorization(options: {
  loopback?: FakeLoopback;
  request?: (input: string | URL, init?: RequestInit) => Promise<Response>;
  openExternal?: (url: string) => Promise<void>;
} = {}) {
  const loopback = options.loopback ?? fakeLoopback();
  const request = vi.fn(options.request ?? (async () => jsonResponse({
    access_token: "connected-access",
    refresh_token: "connected-refresh",
    expires_in: 3600,
    scope: spotifyScopes.join(" "),
    token_type: "Bearer"
  })));
  const openExternal = vi.fn(options.openExternal ?? (async () => undefined));
  return {
    authorization: new SpotifyAuthorization({
      loopback,
      request,
      openExternal,
      now: () => new Date(now)
    }),
    loopback,
    request,
    openExternal
  };
}

async function resolveSuccessfulCallback(
  loopback: FakeLoopback,
  openExternal: ReturnType<typeof vi.fn>
): Promise<void> {
  await vi.waitFor(() => expect(openExternal).toHaveBeenCalledTimes(1));
  const authorizationUrl = new URL(openExternal.mock.calls[0]![0] as string);
  loopback.callback.resolve(new URL(
    `${authorizationUrl.searchParams.get("redirect_uri")}?code=one-code&state=${authorizationUrl.searchParams.get("state")}`
  ));
}

describe("SpotifyAuthorization", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("binds first, launches only on connect, and exchanges one exact PKCE callback", async () => {
    const order: string[] = [];
    const loopback = fakeLoopback(order);
    const { authorization, openExternal, request } = createAuthorization({
      loopback,
      openExternal: async () => {
        order.push("open");
      }
    });
    expect(openExternal).not.toHaveBeenCalled();

    const connecting = authorization.connect(clientId, new AbortController().signal);
    await resolveSuccessfulCallback(loopback, openExternal);
    const result = await connecting;

    expect(order.slice(0, 2)).toEqual(["bind", "open"]);
    expect(loopback.bind).toHaveBeenCalledWith({ host: "127.0.0.1", port: 0, path: spotifyOAuthCallbackPath });
    const authorizationUrl = new URL(openExternal.mock.calls[0]![0] as string);
    expect(authorizationUrl.origin + authorizationUrl.pathname).toBe("https://accounts.spotify.com/authorize");
    expect(authorizationUrl.searchParams.get("redirect_uri")).toBe(`http://127.0.0.1:49152${spotifyOAuthCallbackPath}`);
    expect(authorizationUrl.searchParams.get("scope")?.split(" ")).toEqual(spotifyScopes);
    expect(authorizationUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authorizationUrl.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(authorizationUrl.searchParams.get("state")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const body = new URLSearchParams(request.mock.calls[0]![1]?.body as string);
    expect(body.get("code_verifier")).toMatch(/^[A-Za-z0-9_-]{86}$/);
    expect(body.get("client_secret")).toBeNull();
    expect(result).toMatchObject({
      accessToken: "connected-access",
      refreshToken: "connected-refresh",
      expiresAt: "2026-09-02T13:00:00.000Z",
      refreshTokenExpiresAt: "2027-03-02T12:00:00.000Z",
      grantedScopes: [...spotifyScopes]
    });
    expect(loopback.close).toHaveBeenCalledTimes(1);
  });

  it("rejects state mismatch and closes without exchanging the code", async () => {
    const { authorization, loopback, openExternal, request } = createAuthorization();
    const connecting = authorization.connect(clientId, new AbortController().signal);
    await vi.waitFor(() => expect(openExternal).toHaveBeenCalledTimes(1));
    loopback.callback.resolve(new URL(`http://127.0.0.1:49152${spotifyOAuthCallbackPath}?code=bad&state=wrong`));

    await expect(connecting).rejects.toMatchObject({ reason: "state-mismatch" });
    expect(request).not.toHaveBeenCalled();
    expect(loopback.close).toHaveBeenCalledTimes(1);
  });

  it("times out at 120 seconds and cancels without another browser launch", async () => {
    vi.useFakeTimers();
    const timedOut = createAuthorization();
    const timeout = timedOut.authorization.connect(clientId, new AbortController().signal);
    const timeoutExpectation = expect(timeout).rejects.toMatchObject({ reason: "timeout" });
    await vi.advanceTimersByTimeAsync(spotifyOAuthCallbackTimeoutMs);
    await timeoutExpectation;
    expect(timedOut.loopback.close).toHaveBeenCalledTimes(1);

    vi.useRealTimers();
    const cancelled = createAuthorization();
    const controller = new AbortController();
    const pending = cancelled.authorization.connect(clientId, controller.signal);
    await vi.waitFor(() => expect(cancelled.openExternal).toHaveBeenCalledTimes(1));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ reason: "cancelled" });
    expect(cancelled.openExternal).toHaveBeenCalledTimes(1);
    expect(cancelled.loopback.close).toHaveBeenCalledTimes(1);
  });

  it.each(["resolve", "reject"] as const)("cancels before the browser opener settles and handles its late %s", async (outcome) => {
    vi.useFakeTimers();
    const opener = deferred<void>();
    const setup = createAuthorization({ openExternal: () => opener.promise });
    const controller = new AbortController();
    const completion = setup.authorization.connect(clientId, controller.signal).then(
      () => "connected", (error: { reason: string }) => error.reason
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.openExternal).toHaveBeenCalledTimes(1);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    try {
      expect(setup.loopback.close).toHaveBeenCalledTimes(1);
      await expect(completion).resolves.toBe("cancelled");
      expect(setup.request).not.toHaveBeenCalled();
    } finally {
      if (outcome === "resolve") opener.resolve(undefined);
      else opener.reject(new Error("late opener failure"));
      await vi.advanceTimersByTimeAsync(spotifyOAuthCallbackTimeoutMs);
      await completion;
    }
    expect(setup.request).not.toHaveBeenCalled();
  });

  it("rotates refresh tokens without extending their fixed six-month expiry", async () => {
    const token: SpotifyTokenRecord = {
      version: 1,
      accessToken: "old-access",
      refreshToken: "old-refresh",
      expiresAt: "2026-09-02T11:00:00.000Z",
      refreshTokenExpiresAt: "2027-03-02T12:00:00.000Z",
      grantedScopes: [...spotifyScopes],
      authorizedAt: "2026-09-02T12:00:00.000Z"
    };
    const { authorization, request, openExternal } = createAuthorization({
      request: async () => jsonResponse({
        access_token: "new-access",
        refresh_token: "new-refresh",
        expires_in: 3600,
        token_type: "Bearer"
      })
    });

    await expect(authorization.refresh(clientId, token, new AbortController().signal)).resolves.toEqual({
      ...token,
      accessToken: "new-access",
      refreshToken: "new-refresh",
      expiresAt: "2026-09-02T13:00:00.000Z"
    });
    const body = new URLSearchParams(request.mock.calls[0]![1]?.body as string);
    expect(body.get("client_secret")).toBeNull();
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("requires reauthorization for invalid_grant, expired refresh, or missing scopes", async () => {
    const token: SpotifyTokenRecord = {
      version: 1,
      accessToken: "old-access",
      refreshToken: "old-refresh",
      expiresAt: "2026-09-02T11:00:00.000Z",
      refreshTokenExpiresAt: "2027-03-02T12:00:00.000Z",
      grantedScopes: [...spotifyScopes],
      authorizedAt: "2026-09-02T12:00:00.000Z"
    };
    const revoked = createAuthorization({ request: async () => jsonResponse({ error: "invalid_grant" }, 400) });
    await expect(revoked.authorization.refresh(clientId, token, new AbortController().signal))
      .rejects.toMatchObject({ reason: "authorization-expired" });
    expect(revoked.openExternal).not.toHaveBeenCalled();

    const expired = createAuthorization();
    await expect(expired.authorization.refresh(clientId, {
      ...token,
      refreshTokenExpiresAt: "2026-09-02T12:00:00.000Z"
    }, new AbortController().signal)).rejects.toMatchObject({ reason: "authorization-expired" });
    expect(expired.request).not.toHaveBeenCalled();

    const partial = createAuthorization({
      request: async () => jsonResponse({
        access_token: "partial-access",
        refresh_token: "partial-refresh",
        expires_in: 3600,
        scope: "user-read-playback-state",
        token_type: "Bearer"
      })
    });
    const connecting = partial.authorization.connect(clientId, new AbortController().signal);
    await resolveSuccessfulCallback(partial.loopback, partial.openExternal);
    await expect(connecting).rejects.toMatchObject({ reason: "scope-required" });
  });
});

describe("Node Spotify OAuth loopback", () => {
  it("does not claim a connection before an error callback has been verified", async () => {
    const session = await createNodeSpotifyOAuthLoopback().bind({ host: "127.0.0.1", port: 0, path: spotifyOAuthCallbackPath });
    try {
      const callback = new URL(`${session.redirectUri}?error=access_denied&state=denied-state`);
      const response = await fetch(callback);
      const page = await response.text();
      expect(page).not.toContain("Spotify connected");
      expect(page).toContain("Check the Spotify connection panel");
      await expect(session.callback).resolves.toEqual(callback);
    } finally {
      await session.close();
    }
  });

  it("binds an ephemeral 127.0.0.1 port and accepts only the exact path", async () => {
    const loopback = createNodeSpotifyOAuthLoopback();
    const session = await loopback.bind({ host: "127.0.0.1", port: 0, path: spotifyOAuthCallbackPath });
    const redirect = new URL(session.redirectUri);
    expect(redirect.hostname).toBe("127.0.0.1");
    expect(Number(redirect.port)).toBeGreaterThan(0);
    expect(redirect.pathname).toBe(spotifyOAuthCallbackPath);

    const wrong = await fetch(new URL("/wrong?code=ignored", redirect));
    expect(wrong.status).toBe(404);
    const expected = new URL(`${session.redirectUri}?code=accepted&state=state-value`);
    const accepted = await fetch(expected);
    expect(accepted.status).toBe(200);
    await expect(session.callback).resolves.toEqual(expected);
    await session.close();
  });
});
