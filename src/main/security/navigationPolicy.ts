import type { Session, WebContents } from "electron";

export const isolatedAdapterIds = [
  "outlook-calendar",
  "microsoft-todo",
  "todoist",
  "chatgpt",
  "pokemon"
] as const;

export type IsolatedAdapterId = (typeof isolatedAdapterIds)[number];
type FixedOriginAdapterId = Exclude<IsolatedAdapterId, "pokemon">;

type RemoteNavigationPolicy = {
  kind: "isolated-remote";
  requestExternalEdgeFallback(adapterId: IsolatedAdapterId): void;
} & (
  | { adapterId: FixedOriginAdapterId; pokemonOrigin?: never }
  | { adapterId: "pokemon"; pokemonOrigin: string }
);

export type NavigationPolicy = { kind: "trusted-local" } | RemoteNavigationPolicy;

const fixedOrigins: Record<FixedOriginAdapterId, readonly string[]> = {
  "outlook-calendar": [
    "https://outlook.live.com",
    "https://outlook.office.com",
    "https://login.live.com",
    "https://login.microsoftonline.com"
  ],
  "microsoft-todo": ["https://to-do.office.com", "https://login.live.com", "https://login.microsoftonline.com"],
  todoist: ["https://app.todoist.com", "https://todoist.com"],
  chatgpt: ["https://chatgpt.com", "https://auth.openai.com"]
};

const hardenedSessions = new WeakSet<Session>();
const hardenedContents = new WeakSet<WebContents>();
const certificateBypassTokens = [
  ["setCertificate", "VerifyProc"].join(""),
  ["certificate", "-error"].join(""),
  ["ignore-certificate", "-errors"].join("")
] as const;

export function assertNoCertificateBypassSource(source: string): void {
  if (certificateBypassTokens.some((token) => source.includes(token))) {
    throw new Error("Certificate verification bypass is forbidden");
  }
}

export function isAllowedNavigationUrl(adapterId: IsolatedAdapterId, candidate: string, pokemonOrigin?: string): boolean {
  const allowedOrigins = resolveAllowedOrigins(adapterId, pokemonOrigin);
  const url = parseUrl(candidate);
  if (!url || url.username || url.password) return false;
  if (url.protocol !== "https:" && !isExplicitPokemonLoopback(adapterId, url)) return false;
  return allowedOrigins.has(url.origin);
}

export function installNavigationPolicy(contents: WebContents, policy: NavigationPolicy): void {
  if (policy.kind === "isolated-remote") resolveAllowedOrigins(policy.adapterId, policy.pokemonOrigin);
  if (hardenedContents.has(contents)) throw new Error("Navigation policy already installed");
  hardenedContents.add(contents);
  installSessionPolicy(contents.session);

  contents.setWindowOpenHandler((details) => {
    if (policy.kind === "isolated-remote" && canOfferExternalFallback(details.url)) {
      policy.requestExternalEdgeFallback(policy.adapterId);
    }
    return { action: "deny" };
  });

  contents.on("will-navigate", (details) => applyNavigationDecision(details, policy));
  contents.on("will-redirect", (details) => applyNavigationDecision(details, policy));
  contents.on("will-frame-navigate", (details) => {
    if (!details.isMainFrame) applyNavigationDecision(details, policy);
  });
  contents.on("context-menu", (event) => event.preventDefault());
}

function applyNavigationDecision(details: { url: string; isMainFrame: boolean; preventDefault(): void }, policy: NavigationPolicy): void {
  if (policy.kind === "isolated-remote" && isAllowedNavigationUrl(policy.adapterId, details.url, policy.pokemonOrigin)) return;

  details.preventDefault();
  if (policy.kind === "isolated-remote" && details.isMainFrame && canOfferExternalFallback(details.url)) {
    policy.requestExternalEdgeFallback(policy.adapterId);
  }
}

function installSessionPolicy(remoteSession: Session): void {
  if (hardenedSessions.has(remoteSession)) return;
  hardenedSessions.add(remoteSession);

  remoteSession.setPermissionCheckHandler(() => false);
  remoteSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  remoteSession.setDevicePermissionHandler(() => false);
  remoteSession.on("will-download", (event) => event.preventDefault());
}

function resolveAllowedOrigins(adapterId: IsolatedAdapterId, pokemonOrigin?: string): ReadonlySet<string> {
  if (adapterId === "pokemon") return new Set([normalizePokemonOrigin(pokemonOrigin)]);
  const origins = fixedOrigins[adapterId];
  if (!origins) throw new Error("Unknown navigation adapter");
  return new Set(origins);
}

function normalizePokemonOrigin(candidate: string | undefined): string {
  const url = candidate ? parseUrl(candidate) : null;
  if (!url || url.username || url.password) throw new Error("Invalid Pokemon navigation origin");
  const validHttps = url.protocol === "https:";
  const validLoopback = url.protocol === "http:" && isLoopback(url.hostname) && hasExplicitPort(url);
  if (!validHttps && !validLoopback) throw new Error("Invalid Pokemon navigation origin");
  return url.origin;
}

function isExplicitPokemonLoopback(adapterId: IsolatedAdapterId, url: URL): boolean {
  return adapterId === "pokemon" && url.protocol === "http:" && isLoopback(url.hostname) && hasExplicitPort(url);
}

function canOfferExternalFallback(candidate: string): boolean {
  const url = parseUrl(candidate);
  return Boolean(url && url.protocol === "https:" && !url.username && !url.password);
}

function hasExplicitPort(url: URL): boolean {
  return /^\d{2,5}$/.test(url.port);
}

function isLoopback(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

function parseUrl(candidate: string): URL | null {
  try {
    return new URL(candidate);
  } catch {
    return null;
  }
}
