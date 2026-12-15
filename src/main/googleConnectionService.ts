import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import {
  googleAccountSnapshotSchema,
  type GoogleAccountSnapshot,
  type InformationReason
} from "../shared/information";
import type {
  GoogleTokenDocument,
  GoogleTokenStorePort
} from "./googleTokenStore";

export const googleOAuthScopes = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/tasks"
] as const;

export const googleOAuthCallbackPath = "/oauth2/callback";
const googleAuthorizationEndpoint = "https://accounts.google.com/o/oauth2/v2/auth";
const googleTokenEndpoint = "https://oauth2.googleapis.com/token";
const googleUserInfoEndpoint = "https://openidconnect.googleapis.com/v1/userinfo";
const googleRevokeEndpoint = "https://oauth2.googleapis.com/revoke";
const callbackTimeoutMs = 5 * 60 * 1_000;
const accessTokenRefreshSkewMs = 60_000;

const tokenResponseSchema = z.looseObject({
  access_token: z.string().min(1).max(16_384),
  expires_in: z.number().int().positive().max(86_400),
  refresh_token: z.string().min(1).max(16_384).optional(),
  refresh_token_expires_in: z.number().int().positive().max(31_536_000).optional(),
  scope: z.string().trim().min(1).max(4_096).optional(),
  token_type: z.string().trim().min(1).max(40)
});

const userInfoSchema = z.looseObject({
  email: z.string().email().max(160),
  email_verified: z.boolean().optional()
});

export interface GoogleAuthorization {
  readonly accessToken: string;
  readonly expiresAt: string;
  readonly grantedScopes: readonly string[];
}

export interface GoogleOAuthLoopbackSession {
  readonly redirectUri: string;
  readonly callback: Promise<URL>;
  close(): Promise<void>;
}

export interface GoogleOAuthLoopback {
  bind(options: {
    readonly host: "127.0.0.1";
    readonly port: 0;
    readonly path: typeof googleOAuthCallbackPath;
  }): Promise<GoogleOAuthLoopbackSession>;
}

export interface GoogleConnectionServiceOptions {
  readonly tokenStore: GoogleTokenStorePort;
  readonly getClientId: () => string | null;
  readonly getClientSecret: (clientId: string) => Promise<string | null>;
  readonly configureClientId: (clientId: string | null) => Promise<void>;
  readonly loopback: GoogleOAuthLoopback;
  readonly request: (input: string | URL, init?: RequestInit) => Promise<Response>;
  readonly openExternal: (url: string) => Promise<void>;
  readonly now?: () => Date;
  readonly setTimer?: (callback: () => void, delayMs: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

interface ActiveConnect {
  controller: AbortController;
  promise: Promise<GoogleAccountSnapshot>;
  previousState: GoogleAccountSnapshot;
  session: GoogleOAuthLoopbackSession | null;
}

export class GoogleAuthorizationError extends Error {
  constructor(readonly reason: InformationReason) {
    super(publicErrorMessage(reason));
    this.name = "GoogleAuthorizationError";
  }
}

export class GoogleConnectionService {
  private readonly listeners = new Set<(snapshot: GoogleAccountSnapshot) => void>();
  private readonly now: () => Date;
  private readonly setTimer: (callback: () => void, delayMs: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private state: GoogleAccountSnapshot = immutableSnapshot({
    state: "unconfigured",
    accountLabel: null,
    updatedAt: null,
    reason: "oauth-client-required"
  });
  private activeConnect: ActiveConnect | null = null;
  private activeRefresh: Promise<GoogleAuthorization> | null = null;
  private disposed = false;

  constructor(private readonly options: GoogleConnectionServiceOptions) {
    this.now = options.now ?? (() => new Date());
    this.setTimer = options.setTimer ?? ((callback, delayMs) => setTimeout(callback, delayMs));
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as NodeJS.Timeout));
  }

  async initialize(): Promise<GoogleAccountSnapshot> {
    this.assertUsable();
    const storeState = await this.options.tokenStore.initialize();
    const clientId = this.options.getClientId();
    if (!clientId) return this.publish(unconfiguredSnapshot());
    if (storeState.state === "corrupt") return this.publish(needsActionSnapshot(null, null));
    const token = await this.options.tokenStore.read();
    if (!token) return this.publish(disconnectedSnapshot());
    if (isRefreshAuthorizationExpired(token, this.now())) {
      return this.publish(needsActionSnapshot(token.accountLabel, token.authorizedAt));
    }
    return this.publish(connectedSnapshot(token));
  }

  snapshot(): GoogleAccountSnapshot {
    return immutableSnapshot(this.state);
  }

  subscribe(listener: (snapshot: GoogleAccountSnapshot) => void): () => void {
    if (this.disposed) return () => undefined;
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async configureClientId(clientId: string | null): Promise<GoogleAccountSnapshot> {
    this.assertUsable();
    const changed = this.options.getClientId() !== clientId;
    await this.options.configureClientId(clientId);
    if (!changed) return this.snapshot();
    await this.options.tokenStore.delete();
    return this.publish(clientId ? disconnectedSnapshot() : unconfiguredSnapshot());
  }

  connect(): Promise<GoogleAccountSnapshot> {
    this.assertUsable();
    if (this.activeConnect) return this.activeConnect.promise;
    const clientId = this.options.getClientId();
    if (!clientId) return Promise.resolve(this.publish(unconfiguredSnapshot()));

    const controller = new AbortController();
    const active: ActiveConnect = {
      controller,
      previousState: this.snapshot(),
      session: null,
      promise: Promise.resolve(this.snapshot())
    };
    active.promise = this.performConnect(clientId, active).finally(() => {
      if (this.activeConnect === active) this.activeConnect = null;
    });
    this.activeConnect = active;
    return active.promise;
  }

  async cancel(): Promise<GoogleAccountSnapshot> {
    this.assertUsable();
    const active = this.activeConnect;
    if (!active) return this.snapshot();
    active.controller.abort();
    this.publish(active.previousState);
    await this.closeSession(active);
    await active.promise.catch(() => undefined);
    return this.snapshot();
  }

  async authorization(signal?: AbortSignal): Promise<GoogleAuthorization> {
    this.assertUsable();
    if (signal?.aborted) throw new GoogleAuthorizationError("provider-unavailable");
    if (!this.options.getClientId()) {
      this.publish(unconfiguredSnapshot());
      throw new GoogleAuthorizationError("oauth-client-required");
    }
    const token = await this.options.tokenStore.read();
    if (!token || this.options.tokenStore.snapshot().state !== "available") {
      this.publish(needsActionSnapshot(null, null));
      throw new GoogleAuthorizationError("authorization-expired");
    }
    if (isRefreshAuthorizationExpired(token, this.now())) {
      await this.options.tokenStore.delete();
      this.publish(needsActionSnapshot(token.accountLabel, token.authorizedAt));
      throw new GoogleAuthorizationError("authorization-expired");
    }
    if (new Date(token.expiresAt).getTime() > this.now().getTime() + accessTokenRefreshSkewMs) {
      return authorizationFrom(token);
    }
    if (!this.activeRefresh) {
      const operation = this.refreshAuthorization(token, signal).finally(() => {
        if (this.activeRefresh === operation) this.activeRefresh = null;
      });
      this.activeRefresh = operation;
    }
    return this.activeRefresh;
  }

  async disconnect(): Promise<GoogleAccountSnapshot> {
    this.assertUsable();
    if (this.activeConnect) await this.cancel();
    const token = await this.options.tokenStore.read();
    try {
      if (token) {
        const url = new URL(googleRevokeEndpoint);
        url.searchParams.set("token", token.refreshToken || token.accessToken);
        await this.options.request(url, { method: "POST" });
      }
    } catch {
      // Remote revocation is best effort; local authorization is always removed.
    } finally {
      await this.options.tokenStore.delete();
    }
    return this.publish(this.options.getClientId() ? disconnectedSnapshot() : unconfiguredSnapshot());
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    const active = this.activeConnect;
    if (active) {
      active.controller.abort();
      await this.closeSession(active);
      await active.promise.catch(() => undefined);
    }
    this.disposed = true;
    this.listeners.clear();
  }

  private async performConnect(clientId: string, active: ActiveConnect): Promise<GoogleAccountSnapshot> {
    this.publish({ state: "connecting", accountLabel: null, updatedAt: null });
    const verifier = base64Url(randomBytes(64));
    const challenge = base64Url(createHash("sha256").update(verifier).digest());
    const expectedState = base64Url(randomBytes(32));

    try {
      await this.requireClientSecret(clientId);
      const session = await this.options.loopback.bind({
        host: "127.0.0.1",
        port: 0,
        path: googleOAuthCallbackPath
      });
      active.session = session;
      if (active.controller.signal.aborted) return this.snapshot();

      const authorizationUrl = new URL(googleAuthorizationEndpoint);
      authorizationUrl.searchParams.set("client_id", clientId);
      authorizationUrl.searchParams.set("redirect_uri", session.redirectUri);
      authorizationUrl.searchParams.set("response_type", "code");
      authorizationUrl.searchParams.set("scope", googleOAuthScopes.join(" "));
      authorizationUrl.searchParams.set("state", expectedState);
      authorizationUrl.searchParams.set("code_challenge", challenge);
      authorizationUrl.searchParams.set("code_challenge_method", "S256");
      authorizationUrl.searchParams.set("access_type", "offline");
      authorizationUrl.searchParams.set("prompt", "consent");
      authorizationUrl.searchParams.set("include_granted_scopes", "true");
      await this.options.openExternal(authorizationUrl.toString());

      const callback = await this.waitForCallback(session.callback, active.controller.signal);
      if (callback.origin !== new URL(session.redirectUri).origin || callback.pathname !== googleOAuthCallbackPath) {
        throw new GoogleAuthorizationError("provider-unavailable");
      }
      if (callback.searchParams.get("state") !== expectedState) {
        throw new GoogleAuthorizationError("provider-unavailable");
      }
      if (callback.searchParams.has("error")) {
        throw new GoogleAuthorizationError("authorization-expired");
      }
      const code = callback.searchParams.get("code");
      if (!code) throw new GoogleAuthorizationError("provider-unavailable");

      const tokenResponse = await this.exchangeCode({ clientId, code, verifier, redirectUri: session.redirectUri });
      const accessTokenExpiresAt = addMilliseconds(this.now(), tokenResponse.expires_in * 1_000);
      const grantedScopes = parseScopes(tokenResponse.scope);
      const accountLabel = await this.loadAccountLabel(tokenResponse.access_token);
      const authorizedAt = this.now().toISOString();
      const token: GoogleTokenDocument = {
        version: 1,
        accessToken: tokenResponse.access_token,
        refreshToken: tokenResponse.refresh_token ?? "",
        expiresAt: accessTokenExpiresAt,
        refreshTokenExpiresAt: tokenResponse.refresh_token_expires_in === undefined
          ? null
          : addMilliseconds(this.now(), tokenResponse.refresh_token_expires_in * 1_000),
        grantedScopes,
        accountLabel,
        authorizedAt
      };
      if (!token.refreshToken) throw new GoogleAuthorizationError("authorization-expired");
      await this.options.tokenStore.write(token);
      return this.publish(connectedSnapshot(token));
    } catch (error) {
      if (active.controller.signal.aborted) return this.snapshot();
      const authorizationError = asAuthorizationError(error);
      this.publish({
        state: "needs-action",
        accountLabel: null,
        updatedAt: null,
        reason: authorizationError.reason
      });
      throw authorizationError;
    } finally {
      await this.closeSession(active);
    }
  }

  private async refreshAuthorization(token: GoogleTokenDocument, signal?: AbortSignal): Promise<GoogleAuthorization> {
    const clientId = this.options.getClientId();
    if (!clientId) {
      this.publish(unconfiguredSnapshot());
      throw new GoogleAuthorizationError("oauth-client-required");
    }
    try {
      const clientSecret = await this.requireClientSecret(clientId);
      const response = await this.options.request(googleTokenEndpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: "refresh_token",
          refresh_token: token.refreshToken
        }).toString(),
        signal
      });
      if (!response.ok) {
        if (await responseErrorCode(response) === "invalid_grant") {
          await this.options.tokenStore.delete();
          this.publish(needsActionSnapshot(token.accountLabel, token.authorizedAt));
          throw new GoogleAuthorizationError("authorization-expired");
        }
        throw new GoogleAuthorizationError("provider-unavailable");
      }
      const refreshed = tokenResponseSchema.parse(await response.json());
      const next: GoogleTokenDocument = {
        ...token,
        accessToken: refreshed.access_token,
        refreshToken: refreshed.refresh_token ?? token.refreshToken,
        expiresAt: addMilliseconds(this.now(), refreshed.expires_in * 1_000),
        refreshTokenExpiresAt: refreshed.refresh_token_expires_in === undefined
          ? token.refreshTokenExpiresAt
          : addMilliseconds(this.now(), refreshed.refresh_token_expires_in * 1_000),
        grantedScopes: refreshed.scope === undefined ? token.grantedScopes : parseScopes(refreshed.scope)
      };
      await this.options.tokenStore.write(next);
      this.publish(connectedSnapshot(next));
      return authorizationFrom(next);
    } catch (error) {
      if (error instanceof GoogleAuthorizationError) throw error;
      throw new GoogleAuthorizationError("provider-unavailable");
    }
  }

  private async exchangeCode(options: {
    readonly clientId: string;
    readonly code: string;
    readonly verifier: string;
    readonly redirectUri: string;
  }): Promise<z.infer<typeof tokenResponseSchema>> {
    const clientSecret = await this.requireClientSecret(options.clientId);
    let response: Response;
    try {
      response = await this.options.request(googleTokenEndpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: options.clientId,
          client_secret: clientSecret,
          code: options.code,
          code_verifier: options.verifier,
          grant_type: "authorization_code",
          redirect_uri: options.redirectUri
        }).toString()
      });
    } catch {
      throw new GoogleAuthorizationError("provider-unavailable");
    }
    if (!response.ok) {
      const reason = await responseErrorCode(response) === "invalid_grant"
        ? "authorization-expired"
        : "provider-unavailable";
      throw new GoogleAuthorizationError(reason);
    }
    try {
      return tokenResponseSchema.parse(await response.json());
    } catch {
      throw new GoogleAuthorizationError("provider-unavailable");
    }
  }

  private async requireClientSecret(clientId: string): Promise<string> {
    const secret = await this.options.getClientSecret(clientId);
    if (!secret) throw new GoogleAuthorizationError("oauth-client-required");
    return secret;
  }

  private async loadAccountLabel(accessToken: string): Promise<string> {
    try {
      const response = await this.options.request(googleUserInfoEndpoint, {
        headers: { authorization: `Bearer ${accessToken}` }
      });
      if (!response.ok) throw new GoogleAuthorizationError("provider-unavailable");
      const profile = userInfoSchema.parse(await response.json());
      if (profile.email_verified === false) throw new GoogleAuthorizationError("account-not-allowed");
      return profile.email;
    } catch (error) {
      throw error instanceof GoogleAuthorizationError
        ? error
        : new GoogleAuthorizationError("provider-unavailable");
    }
  }

  private waitForCallback(callback: Promise<URL>, signal: AbortSignal): Promise<URL> {
    return new Promise<URL>((resolve, reject) => {
      let settled = false;
      const finish = (operation: () => void): void => {
        if (settled) return;
        settled = true;
        this.clearTimer(timer);
        signal.removeEventListener("abort", onAbort);
        operation();
      };
      const onAbort = (): void => finish(() => reject(new GoogleAuthorizationError("provider-unavailable")));
      const timer = this.setTimer(
        () => finish(() => reject(new GoogleAuthorizationError("provider-unavailable"))),
        callbackTimeoutMs
      );
      signal.addEventListener("abort", onAbort, { once: true });
      void callback.then(
        (url) => finish(() => resolve(url)),
        () => finish(() => reject(new GoogleAuthorizationError("provider-unavailable")))
      );
    });
  }

  private async closeSession(active: ActiveConnect): Promise<void> {
    const session = active.session;
    active.session = null;
    if (session) await session.close().catch(() => undefined);
  }

  private publish(candidate: GoogleAccountSnapshot): GoogleAccountSnapshot {
    this.state = immutableSnapshot(googleAccountSnapshotSchema.parse(candidate));
    const published = this.snapshot();
    for (const listener of [...this.listeners]) {
      try {
        listener(published);
      } catch {
        // Observer failures cannot alter authorization state or block later observers.
      }
    }
    return this.snapshot();
  }

  private assertUsable(): void {
    if (this.disposed) throw new Error("Google connection service is disposed");
  }
}

export function createNodeGoogleOAuthLoopback(): GoogleOAuthLoopback {
  return {
    bind: ({ host, port, path }) => new Promise<GoogleOAuthLoopbackSession>((resolve, reject) => {
      let resolveCallback!: (url: URL) => void;
      const callback = new Promise<URL>((resolveUrl) => {
        resolveCallback = resolveUrl;
      });
      let accepted = false;
      const server = createServer((request, response) => {
        const address = server.address();
        if (!address || typeof address === "string") {
          response.writeHead(503).end("OAuth callback listener is unavailable.");
          return;
        }
        const origin = `http://${host}:${address.port}`;
        let url: URL;
        try {
          url = new URL(request.url ?? "", origin);
        } catch {
          response.writeHead(400).end("Invalid OAuth callback.");
          return;
        }
        if (url.pathname !== path || accepted) {
          response.writeHead(404).end("Not found.");
          return;
        }
        accepted = true;
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end("<!doctype html><title>Return to WallTouch</title><h1>Return to WallTouch</h1><p>WallTouch is verifying Google's response. Check the Google connection panel in WallTouch for the final result.</p>");
        resolveCallback(url);
      });
      const close = (): Promise<void> => new Promise((resolveClose) => {
        if (!server.listening) {
          resolveClose();
          return;
        }
        server.close(() => resolveClose());
      });
      server.once("error", reject);
      server.listen(port, host, () => {
        server.removeListener("error", reject);
        const address = server.address() as AddressInfo;
        resolve({
          redirectUri: `http://${host}:${address.port}${path}`,
          callback,
          close
        });
      });
    })
  };
}

function unconfiguredSnapshot(): GoogleAccountSnapshot {
  return {
    state: "unconfigured",
    accountLabel: null,
    updatedAt: null,
    reason: "oauth-client-required"
  };
}

function disconnectedSnapshot(): GoogleAccountSnapshot {
  return { state: "disconnected", accountLabel: null, updatedAt: null };
}

function needsActionSnapshot(accountLabel: string | null, updatedAt: string | null): GoogleAccountSnapshot {
  return {
    state: "needs-action",
    accountLabel,
    updatedAt,
    reason: "authorization-expired"
  };
}

function connectedSnapshot(token: GoogleTokenDocument): GoogleAccountSnapshot {
  return {
    state: "connected",
    accountLabel: token.accountLabel,
    updatedAt: token.authorizedAt,
    ...(hasEveryRequestedScope(token.grantedScopes) ? {} : { reason: "scope-required" as const })
  };
}

function authorizationFrom(token: GoogleTokenDocument): GoogleAuthorization {
  return Object.freeze({
    accessToken: token.accessToken,
    expiresAt: token.expiresAt,
    grantedScopes: Object.freeze([...token.grantedScopes])
  });
}

function parseScopes(value: string | undefined): string[] {
  if (!value) return [];
  return [...new Set(value.split(/\s+/).map((scope) => scope.trim()).filter(Boolean))];
}

function hasEveryRequestedScope(scopes: readonly string[]): boolean {
  const granted = new Set(scopes);
  return googleOAuthScopes.every((scope) => granted.has(scope));
}

function isRefreshAuthorizationExpired(token: GoogleTokenDocument, now: Date): boolean {
  return token.refreshTokenExpiresAt !== null
    && new Date(token.refreshTokenExpiresAt).getTime() <= now.getTime();
}

function addMilliseconds(start: Date, milliseconds: number): string {
  return new Date(start.getTime() + milliseconds).toISOString();
}

function base64Url(value: Buffer): string {
  return value.toString("base64url");
}

async function responseErrorCode(response: Response): Promise<string | null> {
  try {
    const body = await response.json() as { readonly error?: unknown };
    return typeof body.error === "string" ? body.error : null;
  } catch {
    return null;
  }
}

function asAuthorizationError(error: unknown): GoogleAuthorizationError {
  return error instanceof GoogleAuthorizationError
    ? error
    : new GoogleAuthorizationError("provider-unavailable");
}

function publicErrorMessage(reason: InformationReason): string {
  switch (reason) {
    case "oauth-client-required": return "Google OAuth client configuration is required";
    case "authorization-expired": return "Google authorization has expired";
    case "scope-required": return "Google authorization is missing a required scope";
    case "account-not-allowed": return "The Google account is not allowed";
    default: return "Google authorization is unavailable";
  }
}

function immutableSnapshot(value: GoogleAccountSnapshot): GoogleAccountSnapshot {
  return deepFreeze(structuredClone(value));
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
