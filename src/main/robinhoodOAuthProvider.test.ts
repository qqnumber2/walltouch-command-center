import { RobinhoodAuthorizationRequiredError, RobinhoodOAuthProvider } from "./robinhoodOAuthProvider";
import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import { robinhoodMcpEndpoint } from "../shared/robinhood";
import type { RobinhoodCredentialDocument, RobinhoodTokenStorePort } from "./robinhoodTokenStore";

function memoryStore(): RobinhoodTokenStorePort & { current: RobinhoodCredentialDocument | null } {
  return {
    current: null,
    initialize: vi.fn(async () => ({ state: "empty" as const })),
    snapshot: vi.fn(() => ({ state: "empty" as const })),
    read: vi.fn(async function (this: { current: RobinhoodCredentialDocument | null }) { return this.current; }),
    write: vi.fn(async function (this: { current: RobinhoodCredentialDocument | null }, value: RobinhoodCredentialDocument) { this.current = value; }),
    delete: vi.fn(async function (this: { current: RobinhoodCredentialDocument | null }) { this.current = null; })
  };
}

describe("RobinhoodOAuthProvider", () => {
  it("lets the real SDK renew a saved user grant during a background session", async () => {
    const store = memoryStore();
    const openExternal = vi.fn();
    const provider = Object.assign(new RobinhoodOAuthProvider({
      store, redirectUri: null, interactive: false, openExternal
    }), {
      discoveryState: async () => ({
        authorizationServerUrl: "https://agent.robinhood.com",
        resourceMetadata: { resource: robinhoodMcpEndpoint },
        authorizationServerMetadata: {
          issuer: "https://agent.robinhood.com",
          authorization_endpoint: "https://agent.robinhood.com/authorize",
          token_endpoint: "https://agent.robinhood.com/token",
          response_types_supported: ["code"],
          code_challenge_methods_supported: ["S256"]
        }
      })
    });
    await provider.saveClientInformation({ client_id: "dynamic-client" });
    await provider.saveTokens({ access_token: "expired-access", refresh_token: "saved-refresh", token_type: "Bearer" });
    const request = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      expect(new URLSearchParams(init?.body as string).get("grant_type")).toBe("refresh_token");
      expect(new URLSearchParams(init?.body as string).get("refresh_token")).toBe("saved-refresh");
      return new Response(JSON.stringify({ access_token: "fresh-access", token_type: "Bearer", expires_in: 3600 }), {
        headers: { "content-type": "application/json" }
      });
    });

    await expect(auth(provider, { serverUrl: robinhoodMcpEndpoint, fetchFn: request })).resolves.toBe("AUTHORIZED");
    expect(request).toHaveBeenCalledTimes(1);
    expect(store.current?.tokens).toMatchObject({ access_token: "fresh-access", refresh_token: "saved-refresh" });
    expect(openExternal).not.toHaveBeenCalled();

    request.mockImplementation(async () => new Response(JSON.stringify({ error: "invalid_grant" }), {
      status: 400, headers: { "content-type": "application/json" }
    }));
    await expect(auth(provider, { serverUrl: robinhoodMcpEndpoint, fetchFn: request }))
      .rejects.toBeInstanceOf(RobinhoodAuthorizationRequiredError);
    expect(store.current?.tokens).toBeNull();
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("uses loopback PKCE metadata and persists dynamic registration before tokens", async () => {
    const store = memoryStore();
    const provider = new RobinhoodOAuthProvider({
      store,
      redirectUri: "http://127.0.0.1:49152/robinhood/callback",
      interactive: true,
      openExternal: vi.fn(),
      now: () => new Date("2026-09-03T16:00:00.000Z")
    });

    expect(provider.clientMetadata).toMatchObject({
      redirect_uris: ["http://127.0.0.1:49152/robinhood/callback"],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"]
    });
    expect(provider.clientMetadata).not.toHaveProperty("client_id");
    expect(provider.clientMetadata).not.toHaveProperty("client_secret");

    await provider.saveClientInformation({ client_id: "dynamic-client" });
    expect(store.current).toMatchObject({ clientInformation: { client_id: "dynamic-client" }, tokens: null });
    await provider.saveTokens({ access_token: "access", refresh_token: "refresh", token_type: "Bearer" });
    expect(store.current).toMatchObject({
      clientInformation: { client_id: "dynamic-client" },
      tokens: { access_token: "access", refresh_token: "refresh" },
      authorizedAt: "2026-09-03T16:00:00.000Z"
    });
  });

  it("never opens a browser from a non-interactive provider", async () => {
    const openExternal = vi.fn();
    const provider = new RobinhoodOAuthProvider({
      store: memoryStore(),
      redirectUri: null,
      interactive: false,
      openExternal
    });

    await expect(provider.redirectToAuthorization(new URL("https://agent.robinhood.com/authorize")))
      .rejects.toBeInstanceOf(RobinhoodAuthorizationRequiredError);
    expect(openExternal).not.toHaveBeenCalled();
  });
});
