import type { RobinhoodCredentialDocument, RobinhoodTokenStorePort } from "./robinhoodTokenStore";
import { RobinhoodService, type RobinhoodSession, type RobinhoodSessionFactory } from "./robinhoodService";
import { RobinhoodAuthorizationRequiredError } from "./robinhoodOAuthProvider";

function store(document: RobinhoodCredentialDocument | null): RobinhoodTokenStorePort {
  return {
    initialize: vi.fn(async () => ({ state: document ? "available" as const : "empty" as const })),
    snapshot: vi.fn(() => ({ state: document ? "available" as const : "empty" as const })),
    read: vi.fn(async () => document),
    write: vi.fn(async () => undefined),
    delete: vi.fn(async () => undefined)
  };
}

function sessions(session: RobinhoodSession): RobinhoodSessionFactory {
  return { create: vi.fn(() => session) };
}

const portfolio = {
  totalValue: 12_500,
  buyingPower: 1_250,
  assetClassValues: [{ assetClass: "stocks", value: 12_500 }],
  change: null,
  changePercent: null,
  currency: "USD",
  asOf: "2026-09-03T16:00:00.000Z"
};

describe("RobinhoodService", () => {
  it("finishes an earlier background read before starting interactive authorization", async () => {
    let finishRead!: (document: RobinhoodCredentialDocument | null) => void;
    const tokenStore = store(null);
    const pendingRead = new Promise<RobinhoodCredentialDocument | null>((resolve) => { finishRead = resolve; });
    tokenStore.read = vi.fn(() => pendingRead);
    const session: RobinhoodSession = { connect: vi.fn(async () => undefined), finishAuthorization: vi.fn(),
      loadPortfolio: vi.fn(async () => ({ accountLabel: "•••• 5678", portfolio })), close: vi.fn(async () => undefined) };
    const service = new RobinhoodService({ tokenStore, sessions: sessions(session),
      loopback: { bind: vi.fn(async () => ({ redirectUri: "http://127.0.0.1:49152/robinhood/callback", callback: new Promise<URL>(() => undefined), close: vi.fn(async () => undefined) })) },
      openExternal: vi.fn() });
    await service.initialize();
    const transitions: string[] = [];
    service.subscribe(snapshot => transitions.push(snapshot.state));
    const refreshing = service.providerAdapter.refresh(new AbortController().signal);
    const connecting = service.connect();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    finishRead(null);
    await Promise.all([refreshing, connecting]);
    const authorizing = transitions.indexOf("authorizing");
    expect(authorizing).toBeGreaterThanOrEqual(0);
    expect(transitions.slice(authorizing)).toEqual(["authorizing", "connected"]);
    expect(service.snapshot().state).toBe("connected");
  });

  it("keeps browser authorization active when a scheduled refresh arrives", async () => {
    let resolveCallback!: (url: URL) => void;
    const callback = new Promise<URL>((resolve) => { resolveCallback = resolve; });
    const session: RobinhoodSession = {
      connect: vi.fn().mockRejectedValueOnce(new RobinhoodAuthorizationRequiredError()).mockResolvedValue(undefined),
      finishAuthorization: vi.fn(async () => undefined),
      loadPortfolio: vi.fn(async () => ({ accountLabel: "•••• 5678", portfolio })),
      close: vi.fn(async () => undefined)
    };
    const factory = sessions(session);
    const service = new RobinhoodService({ tokenStore: store(null), sessions: factory,
      loopback: { bind: vi.fn(async () => ({ redirectUri: "http://127.0.0.1:49152/robinhood/callback", callback, close: vi.fn(async () => undefined) })) },
      openExternal: vi.fn() });
    await service.initialize();
    const connecting = service.connect();
    expect(service.connect()).toBe(connecting);
    await vi.waitFor(() => expect(service.snapshot().state).toBe("authorizing"));
    const refreshing = service.providerAdapter.refresh(new AbortController().signal);
    // Let an uncoordinated token-store read complete before inspecting status.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    try {
      expect(service.snapshot().state).toBe("authorizing");
    } finally {
      resolveCallback(new URL("http://127.0.0.1:49152/robinhood/callback?code=approved"));
      await connecting;
    }
    await expect(refreshing).resolves.toMatchObject({ state: "live", updatedAt: portfolio.asOf });
    expect(factory.create).toHaveBeenCalledTimes(1);
    expect(service.portfolioSnapshot()).toEqual(portfolio);
  });

  it.each([false, true])("does not cancel sign-in when a joining refresh is aborted (already aborted: %s)", async (alreadyAborted) => {
    let resolveCallback!: (url: URL) => void;
    const callback = new Promise<URL>((resolve) => { resolveCallback = resolve; });
    const session: RobinhoodSession = {
      connect: vi.fn().mockRejectedValueOnce(new RobinhoodAuthorizationRequiredError()).mockResolvedValue(undefined),
      finishAuthorization: vi.fn(async () => undefined),
      loadPortfolio: vi.fn(async () => ({ accountLabel: "•••• 5678", portfolio })),
      close: vi.fn(async () => undefined)
    };
    const service = new RobinhoodService({ tokenStore: store(null), sessions: sessions(session),
      loopback: { bind: vi.fn(async () => ({ redirectUri: "http://127.0.0.1:49152/robinhood/callback", callback, close: vi.fn(async () => undefined) })) },
      openExternal: vi.fn() });
    await service.initialize();
    const connecting = service.connect();
    await vi.waitFor(() => expect(service.snapshot().state).toBe("authorizing"));
    const controller = new AbortController();
    if (alreadyAborted) controller.abort();
    const refreshing = service.providerAdapter.refresh(controller.signal);
    controller.abort();
    try {
      await expect(refreshing).resolves.toMatchObject({ state: "needs-action" });
      expect(service.snapshot().state).toBe("authorizing");
    } finally {
      resolveCallback(new URL("http://127.0.0.1:49152/robinhood/callback?code=approved"));
      await connecting;
    }
    expect(service.snapshot().state).toBe("connected");
    expect(service.portfolioSnapshot()).toEqual(portfolio);
  });

  it("allows a fresh connect attempt after a shared authorization attempt fails", async () => {
    const session: RobinhoodSession = { connect: vi.fn(async () => undefined), finishAuthorization: vi.fn(),
      loadPortfolio: vi.fn(async () => ({ accountLabel: "•••• 5678", portfolio })), close: vi.fn(async () => undefined) };
    const bind = vi.fn().mockRejectedValueOnce(new Error("port unavailable"))
      .mockResolvedValue({ redirectUri: "http://127.0.0.1:49152/robinhood/callback", callback: new Promise<URL>(() => undefined), close: vi.fn(async () => undefined) });
    const service = new RobinhoodService({ tokenStore: store(null), sessions: sessions(session), loopback: { bind }, openExternal: vi.fn() });
    await expect(service.connect()).rejects.toThrow("port unavailable");
    await expect(service.connect()).resolves.toMatchObject({ state: "connected" });
    expect(bind).toHaveBeenCalledTimes(2);
  });

  it("returns typed needs-action on background refresh without starting OAuth or MCP", async () => {
    const tokenStore = store(null);
    const factory = sessions({ connect: vi.fn(), finishAuthorization: vi.fn(), loadPortfolio: vi.fn(), close: vi.fn() });
    const service = new RobinhoodService({ tokenStore, sessions: factory, loopback: { bind: vi.fn() }, openExternal: vi.fn(), now: () => new Date("2026-09-03T16:00:00.000Z") });
    await service.initialize();

    await expect(service.providerAdapter.refresh(new AbortController().signal)).resolves.toEqual({
      state: "needs-action",
      updatedAt: null,
      message: "Connect Robinhood in Settings"
    });
    expect(factory.create).not.toHaveBeenCalled();
    expect(service.snapshot()).toMatchObject({ state: "needs-action", reason: "authorization-required" });
  });

  it("starts authorization only from explicit connect and completes the loopback callback", async () => {
    let resolveCallback!: (url: URL) => void;
    const callback = new Promise<URL>((resolve) => { resolveCallback = resolve; });
    const loopbackSession = {
      redirectUri: "http://127.0.0.1:49152/robinhood/callback",
      callback,
      close: vi.fn(async () => undefined)
    };
    const loopback = { bind: vi.fn(async () => loopbackSession) };
    const session: RobinhoodSession = {
      connect: vi.fn()
        .mockRejectedValueOnce(new RobinhoodAuthorizationRequiredError())
        .mockResolvedValueOnce(undefined),
      finishAuthorization: vi.fn(async () => undefined),
      loadPortfolio: vi.fn(async () => ({ accountLabel: "•••• 5678", portfolio })),
      close: vi.fn(async () => undefined)
    };
    const factory = sessions(session);
    const service = new RobinhoodService({ tokenStore: store(null), sessions: factory, loopback, openExternal: vi.fn() });
    await service.initialize();

    const connecting = service.connect();
    await vi.waitFor(() => expect(session.connect).toHaveBeenCalledTimes(1));
    expect(factory.create).toHaveBeenCalledWith(expect.objectContaining({
      interactive: true,
      redirectUri: loopbackSession.redirectUri
    }));
    resolveCallback(new URL(`${loopbackSession.redirectUri}?code=approved&state=expected`));

    await expect(connecting).resolves.toMatchObject({ state: "connected", accountLabel: "•••• 5678" });
    expect(session.finishAuthorization).toHaveBeenCalledTimes(1);
    expect(session.connect).toHaveBeenCalledTimes(2);
    expect(loopbackSession.close).toHaveBeenCalledTimes(1);
  });

  it("refreshes a previously authorized session and keeps cached data stale on provider failure", async () => {
    const tokenStore = store({
      version: 1,
      issuer: "https://agent.robinhood.com",
      clientInformation: { client_id: "dynamic-client", redirect_uris: ["http://127.0.0.1:49152/robinhood/callback"] },
      tokens: { access_token: "secret", token_type: "Bearer", refresh_token: "refresh" },
      authorizedAt: "2026-09-03T15:00:00.000Z"
    });
    const session: RobinhoodSession = {
      connect: vi.fn(async () => undefined),
      finishAuthorization: vi.fn(async () => undefined),
      loadPortfolio: vi.fn()
        .mockResolvedValueOnce({ accountLabel: "•••• 5678", portfolio })
        .mockRejectedValueOnce(new Error("provider failed with access_token=secret")),
      close: vi.fn(async () => undefined)
    };
    const service = new RobinhoodService({ tokenStore, sessions: sessions(session), loopback: { bind: vi.fn() }, openExternal: vi.fn(), now: () => new Date("2026-09-03T16:00:00.000Z") });
    await service.initialize();

    await expect(service.refresh()).resolves.toEqual(portfolio);
    await expect(service.providerAdapter.refresh(new AbortController().signal)).resolves.toEqual({
      state: "stale",
      updatedAt: portfolio.asOf,
      message: "Robinhood is temporarily unavailable"
    });
    expect(service.snapshot()).not.toHaveProperty("accessToken");
    expect(service.snapshot()).not.toHaveProperty("message", expect.stringContaining("secret"));
  });

  it("maps expired background authorization to needs-action without opening a browser", async () => {
    const tokenStore = store({
      version: 1,
      issuer: "https://agent.robinhood.com",
      clientInformation: { client_id: "dynamic-client" },
      tokens: { access_token: "expired", token_type: "Bearer", refresh_token: "expired-refresh" },
      authorizedAt: "2026-09-03T15:00:00.000Z"
    });
    const session: RobinhoodSession = {
      connect: vi.fn(async () => { throw new RobinhoodAuthorizationRequiredError(); }),
      finishAuthorization: vi.fn(),
      loadPortfolio: vi.fn(),
      close: vi.fn(async () => undefined)
    };
    const openExternal = vi.fn();
    const service = new RobinhoodService({ tokenStore, sessions: sessions(session), loopback: { bind: vi.fn() }, openExternal });
    await service.initialize();

    await expect(service.providerAdapter.refresh(new AbortController().signal)).resolves.toEqual({
      state: "needs-action",
      updatedAt: null,
      message: "Reconnect Robinhood in Settings"
    });
    expect(service.snapshot()).toMatchObject({ state: "needs-action", reason: "authorization-expired" });
    expect(openExternal).not.toHaveBeenCalled();
  });
});
