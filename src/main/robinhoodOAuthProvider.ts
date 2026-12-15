import { randomBytes } from "node:crypto";
import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { robinhoodMcpEndpoint } from "../shared/robinhood";
import type { RobinhoodCredentialDocument, RobinhoodTokenStorePort } from "./robinhoodTokenStore";

const fallbackRedirectUri = "http://127.0.0.1/robinhood/callback";

export class RobinhoodAuthorizationRequiredError extends Error {
  constructor() {
    super("authorization-required");
    this.name = "RobinhoodAuthorizationRequiredError";
  }
}

export interface RobinhoodOAuthProviderOptions {
  readonly store: RobinhoodTokenStorePort;
  readonly redirectUri: string | null;
  readonly interactive: boolean;
  readonly openExternal: (url: string) => Promise<void>;
  readonly now?: () => Date;
}

/** Main-process-only OAuth state used by the official MCP SDK. */
export class RobinhoodOAuthProvider implements OAuthClientProvider {
  private verifier: string | null = null;
  private readonly expectedState = base64Url(randomBytes(32));
  private readonly now: () => Date;

  constructor(private readonly options: RobinhoodOAuthProviderOptions) {
    this.now = options.now ?? (() => new Date());
  }

  get redirectUrl(): URL {
    // This remains a user authorization grant when no callback listener is open.
    // The SDK treats an absent redirect URL as machine authorization and skips
    // the saved refresh token. Background browser access is blocked separately
    // by redirectToAuthorization, including after a genuinely revoked grant.
    return new URL(this.options.redirectUri ?? fallbackRedirectUri);
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      redirect_uris: [this.options.redirectUri ?? fallbackRedirectUri],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      client_name: "WallTouch"
    };
  }

  state(): string {
    return this.expectedState;
  }

  async clientInformation(): Promise<OAuthClientInformationMixed | undefined> {
    return (await this.options.store.read())?.clientInformation as OAuthClientInformationMixed | undefined;
  }

  async saveClientInformation(clientInformation: OAuthClientInformationMixed): Promise<void> {
    const existing = await this.options.store.read();
    await this.options.store.write({
      version: 1,
      issuer: existing?.issuer ?? new URL(robinhoodMcpEndpoint).origin,
      clientInformation: structuredClone(clientInformation) as RobinhoodCredentialDocument["clientInformation"],
      tokens: existing?.tokens ?? null,
      authorizedAt: existing?.authorizedAt ?? null
    });
  }

  async tokens(): Promise<OAuthTokens | undefined> {
    return (await this.options.store.read())?.tokens ?? undefined;
  }

  async saveTokens(tokens: OAuthTokens): Promise<void> {
    const existing = await this.options.store.read();
    if (!existing) throw new RobinhoodAuthorizationRequiredError();
    await this.options.store.write({
      ...existing,
      tokens: structuredClone(tokens),
      authorizedAt: this.now().toISOString()
    });
  }

  async redirectToAuthorization(authorizationUrl: URL): Promise<void> {
    if (!this.options.interactive) throw new RobinhoodAuthorizationRequiredError();
    if (authorizationUrl.protocol !== "https:" || authorizationUrl.username || authorizationUrl.password) {
      throw new RobinhoodAuthorizationRequiredError();
    }
    await this.options.openExternal(authorizationUrl.toString());
  }

  saveCodeVerifier(codeVerifier: string): void {
    if (!codeVerifier || codeVerifier.length > 256) throw new RobinhoodAuthorizationRequiredError();
    this.verifier = codeVerifier;
  }

  codeVerifier(): string {
    if (!this.verifier) throw new RobinhoodAuthorizationRequiredError();
    return this.verifier;
  }

  async invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery"): Promise<void> {
    if (scope === "verifier" || scope === "discovery") {
      this.verifier = null;
      return;
    }
    const existing = await this.options.store.read();
    if (!existing || scope === "all" || scope === "client") {
      await this.options.store.delete();
      return;
    }
    await this.options.store.write({ ...existing, tokens: null, authorizedAt: null });
  }

  callbackIsValid(callback: URL): boolean {
    if (!this.options.redirectUri) return false;
    const redirect = new URL(this.options.redirectUri);
    return callback.origin === redirect.origin
      && callback.pathname === redirect.pathname
      && callback.searchParams.get("state") === this.expectedState;
  }
}

function base64Url(value: Buffer): string {
  return value.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
