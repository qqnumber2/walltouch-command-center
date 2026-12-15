import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import { spotifyClientIdSchema } from "../shared/spotify";
import type { SpotifyTokenRecord } from "./spotifyTokenStore";

export const spotifyScopes = Object.freeze([
  "user-read-playback-state",
  "user-read-currently-playing",
  "user-modify-playback-state",
  "playlist-read-private",
  "playlist-read-collaborative",
  "user-read-private"
] as const);

export const spotifyOAuthCallbackPath = "/spotify/callback";
export const spotifyOAuthCallbackTimeoutMs = 120_000;
const spotifyAuthorizationEndpoint = "https://accounts.spotify.com/authorize";
const spotifyTokenEndpoint = "https://accounts.spotify.com/api/token";
const tokenResponseSchema = z.looseObject({
  access_token: z.string().min(1).max(16_384),
  token_type: z.string().min(1).max(40),
  expires_in: z.number().int().positive().max(86_400),
  refresh_token: z.string().min(1).max(16_384).optional(),
  scope: z.string().trim().min(1).max(4_096).optional()
});
const tokenErrorSchema = z.looseObject({ error: z.string().max(128) });

export type SpotifyAuthorizationReason =
  | "cancelled"
  | "timeout"
  | "state-mismatch"
  | "authorization-expired"
  | "scope-required"
  | "provider-unavailable";

export class SpotifyAuthorizationError extends Error {
  constructor(readonly reason: SpotifyAuthorizationReason) {
    super(reason);
    this.name = "SpotifyAuthorizationError";
  }
}

export interface SpotifyOAuthLoopbackSession {
  readonly redirectUri: string;
  readonly callback: Promise<URL>;
  close(): Promise<void>;
}

export interface SpotifyOAuthLoopback {
  bind(options: {
    readonly host: "127.0.0.1";
    readonly port: 0;
    readonly path: typeof spotifyOAuthCallbackPath;
  }): Promise<SpotifyOAuthLoopbackSession>;
}

export interface SpotifyAuthorizationPort {
  connect(clientId: string, signal: AbortSignal): Promise<SpotifyTokenRecord>;
  refresh(clientId: string, token: SpotifyTokenRecord, signal: AbortSignal): Promise<SpotifyTokenRecord>;
}

export interface SpotifyAuthorizationOptions {
  readonly loopback: SpotifyOAuthLoopback;
  readonly request: (input: string | URL, init?: RequestInit) => Promise<Response>;
  readonly openExternal: (url: string) => Promise<void>;
  readonly now?: () => Date;
  readonly setTimer?: (callback: () => void, delayMs: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

/** Main-process-only Spotify Authorization Code + PKCE flow. */
export class SpotifyAuthorization implements SpotifyAuthorizationPort {
  private readonly now: () => Date;
  private readonly setTimer: (callback: () => void, delayMs: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly options: SpotifyAuthorizationOptions) {
    this.now = options.now ?? (() => new Date());
    this.setTimer = options.setTimer ?? ((callback, delayMs) => setTimeout(callback, delayMs));
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as NodeJS.Timeout));
  }

  async connect(rawClientId: string, signal: AbortSignal): Promise<SpotifyTokenRecord> {
    if (signal.aborted) throw new SpotifyAuthorizationError("cancelled");
    const clientId = parseClientId(rawClientId);
    const verifier = base64Url(randomBytes(64));
    const challenge = base64Url(createHash("sha256").update(verifier).digest());
    const expectedState = base64Url(randomBytes(32));
    const session = await this.options.loopback.bind({
      host: "127.0.0.1",
      port: 0,
      path: spotifyOAuthCallbackPath
    });

    try {
      if (signal.aborted) throw new SpotifyAuthorizationError("cancelled");
      const authorizationUrl = new URL(spotifyAuthorizationEndpoint);
      authorizationUrl.searchParams.set("client_id", clientId);
      authorizationUrl.searchParams.set("response_type", "code");
      authorizationUrl.searchParams.set("redirect_uri", session.redirectUri);
      authorizationUrl.searchParams.set("scope", spotifyScopes.join(" "));
      authorizationUrl.searchParams.set("state", expectedState);
      authorizationUrl.searchParams.set("code_challenge_method", "S256");
      authorizationUrl.searchParams.set("code_challenge", challenge);
      const callback = await this.waitForCallback(
        this.options.openExternal(authorizationUrl.toString()).then(() => session.callback),
        signal
      );
      const redirect = new URL(session.redirectUri);
      if (callback.origin !== redirect.origin || callback.pathname !== spotifyOAuthCallbackPath) {
        throw new SpotifyAuthorizationError("provider-unavailable");
      }
      if (callback.searchParams.get("state") !== expectedState) {
        throw new SpotifyAuthorizationError("state-mismatch");
      }
      if (callback.searchParams.has("error")) {
        throw new SpotifyAuthorizationError("authorization-expired");
      }
      const code = callback.searchParams.get("code");
      if (!code) throw new SpotifyAuthorizationError("provider-unavailable");

      const response = await this.options.request(spotifyTokenEndpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: clientId,
          code,
          code_verifier: verifier,
          grant_type: "authorization_code",
          redirect_uri: session.redirectUri
        }).toString(),
        signal
      });
      const token = await parseTokenResponse(response);
      if (!token.refresh_token) throw new SpotifyAuthorizationError("authorization-expired");
      const grantedScopes = parseScopes(token.scope ?? spotifyScopes.join(" "));
      assertRequiredScopes(grantedScopes);
      const authorizedAt = this.now();
      return Object.freeze({
        version: 1,
        accessToken: token.access_token,
        refreshToken: token.refresh_token,
        expiresAt: addMilliseconds(authorizedAt, token.expires_in * 1_000),
        refreshTokenExpiresAt: addSixUtcMonths(authorizedAt),
        grantedScopes,
        authorizedAt: authorizedAt.toISOString()
      });
    } catch (error) {
      throw asAuthorizationError(error, signal);
    } finally {
      await session.close().catch(() => undefined);
    }
  }

  async refresh(
    rawClientId: string,
    token: SpotifyTokenRecord,
    signal: AbortSignal
  ): Promise<SpotifyTokenRecord> {
    if (signal.aborted) throw new SpotifyAuthorizationError("cancelled");
    const clientId = parseClientId(rawClientId);
    if (new Date(token.refreshTokenExpiresAt).getTime() <= this.now().getTime()) {
      throw new SpotifyAuthorizationError("authorization-expired");
    }
    try {
      const response = await this.options.request(spotifyTokenEndpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: clientId,
          grant_type: "refresh_token",
          refresh_token: token.refreshToken
        }).toString(),
        signal
      });
      const refreshed = await parseTokenResponse(response);
      const grantedScopes = refreshed.scope === undefined
        ? [...token.grantedScopes]
        : parseScopes(refreshed.scope);
      assertRequiredScopes(grantedScopes);
      return Object.freeze({
        ...token,
        accessToken: refreshed.access_token,
        refreshToken: refreshed.refresh_token ?? token.refreshToken,
        expiresAt: addMilliseconds(this.now(), refreshed.expires_in * 1_000),
        grantedScopes
      });
    } catch (error) {
      throw asAuthorizationError(error, signal);
    }
  }

  private waitForCallback(callback: Promise<URL>, signal: AbortSignal): Promise<URL> {
    if (signal.aborted) {
      void callback.catch(() => undefined);
      return Promise.reject(new SpotifyAuthorizationError("cancelled"));
    }
    return new Promise<URL>((resolve, reject) => {
      let settled = false;
      const finish = (operation: () => void): void => {
        if (settled) return;
        settled = true;
        this.clearTimer(timer);
        signal.removeEventListener("abort", onAbort);
        operation();
      };
      const onAbort = (): void => finish(() => reject(new SpotifyAuthorizationError("cancelled")));
      const timer = this.setTimer(
        () => finish(() => reject(new SpotifyAuthorizationError("timeout"))),
        spotifyOAuthCallbackTimeoutMs
      );
      signal.addEventListener("abort", onAbort, { once: true });
      void callback.then(
        (url) => finish(() => resolve(url)),
        () => finish(() => reject(new SpotifyAuthorizationError("provider-unavailable")))
      );
    });
  }
}

export function createNodeSpotifyOAuthLoopback(): SpotifyOAuthLoopback {
  return {
    bind: ({ host, port, path }) => new Promise<SpotifyOAuthLoopbackSession>((resolve, reject) => {
      let resolveCallback!: (url: URL) => void;
      const callback = new Promise<URL>((resolveUrl) => {
        resolveCallback = resolveUrl;
      });
      let accepted = false;
      const server = createServer((request, response) => {
        const address = server.address();
        if (!address || typeof address === "string") {
          response.writeHead(503).end("Spotify callback listener is unavailable.");
          return;
        }
        const origin = `http://${host}:${address.port}`;
        let url: URL;
        try {
          url = new URL(request.url ?? "", origin);
        } catch {
          response.writeHead(400).end("Invalid Spotify callback.");
          return;
        }
        if (url.pathname !== path || accepted) {
          response.writeHead(404).end("Not found.");
          return;
        }
        accepted = true;
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end("<!doctype html><title>Return to WallTouch</title><h1>Return to WallTouch</h1><p>WallTouch is verifying Spotify's response. Check the Spotify connection panel in WallTouch for the final result.</p>");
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

async function parseTokenResponse(response: Response): Promise<z.infer<typeof tokenResponseSchema>> {
  if (!response.ok) {
    let providerCode = "";
    try {
      providerCode = tokenErrorSchema.parse(await response.json()).error;
    } catch {
      // Provider bodies are untrusted and never cross this process boundary.
    }
    throw new SpotifyAuthorizationError(
      providerCode === "invalid_grant" ? "authorization-expired" : "provider-unavailable"
    );
  }
  try {
    return tokenResponseSchema.parse(await response.json());
  } catch {
    throw new SpotifyAuthorizationError("provider-unavailable");
  }
}

function parseClientId(value: string): string {
  try {
    return spotifyClientIdSchema.parse(value);
  } catch {
    throw new SpotifyAuthorizationError("provider-unavailable");
  }
}

function parseScopes(value: string): string[] {
  return [...new Set(value.split(/\s+/).map((scope) => scope.trim()).filter(Boolean))];
}

function assertRequiredScopes(grantedScopes: readonly string[]): void {
  const granted = new Set(grantedScopes);
  if (!spotifyScopes.every((scope) => granted.has(scope))) {
    throw new SpotifyAuthorizationError("scope-required");
  }
}

function asAuthorizationError(error: unknown, signal: AbortSignal): SpotifyAuthorizationError {
  if (signal.aborted) return new SpotifyAuthorizationError("cancelled");
  if (error instanceof SpotifyAuthorizationError) return error;
  return new SpotifyAuthorizationError("provider-unavailable");
}

function base64Url(value: Buffer): string {
  return value.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function addMilliseconds(value: Date, milliseconds: number): string {
  return new Date(value.getTime() + milliseconds).toISOString();
}

function addSixUtcMonths(value: Date): string {
  const expiry = new Date(value);
  expiry.setUTCMonth(expiry.getUTCMonth() + 6);
  return expiry.toISOString();
}
