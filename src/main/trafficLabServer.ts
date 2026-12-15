import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import type { ResourceManifest, ResourceManifestFile } from "./provisioning/resourceManifest";

export const TRAFFIC_LAB_URL = "http://127.0.0.1:47831/" as const;
const trafficLabHost = "127.0.0.1";
const trafficLabPort = 47831;
const maximumRequestTargetBytes = 2048;
const trafficLabPrefix = "traffic-lab/app/";
export const TRAFFIC_LAB_CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self' https://api.openstreetmap.org",
  "worker-src 'self'",
  "child-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "manifest-src 'none'",
  "media-src 'none'",
  "sandbox allow-scripts allow-same-origin"
].join("; ");

export const TRAFFIC_LAB_RESPONSE_HEADERS = Object.freeze({
  "content-security-policy": TRAFFIC_LAB_CONTENT_SECURITY_POLICY,
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), browsing-topics=()",
  "cache-control": "no-store",
  "x-frame-options": "DENY"
} as const);

export interface TrafficLabServerReceipt {
  url: typeof TRAFFIC_LAB_URL;
}

export interface TrafficLabAssetReader {
  readVerifiedAsset(resourceRoot: string, manifestFile: ResourceManifestFile): Promise<Buffer>;
  readVerifiedAssets?(resourceRoot: string, manifestFiles: readonly ResourceManifestFile[]): Promise<readonly Buffer[]>;
}

export interface TrafficLabServerOptions {
  assetReader: TrafficLabAssetReader;
  createHttpServer?: (requestListener: (request: IncomingMessage, response: ServerResponse) => void) => Server;
}

export class TrafficLabServer {
  private readonly resourceRoot: string;
  private readonly routes: ReadonlyMap<string, ResourceManifestFile>;
  private readonly assetReader: TrafficLabAssetReader;
  private readonly createHttpServer: NonNullable<TrafficLabServerOptions["createHttpServer"]>;
  private server: Server | undefined;
  private snapshot: ReadonlyMap<string, Buffer> | undefined;
  private desiredState: "started" | "stopped" = "stopped";
  private operationGeneration = 0;
  private lifecycleTail: Promise<void> = Promise.resolve();
  private currentStartOperation: Promise<TrafficLabServerReceipt> | undefined;
  private currentStopOperation: Promise<void> | undefined;
  private readonly alreadyStopped = Promise.resolve();

  constructor(resourceRoot: string, manifest: ResourceManifest, options: TrafficLabServerOptions) {
    this.resourceRoot = resolve(resourceRoot);
    this.routes = buildRoutes(manifest);
    this.assetReader = options.assetReader;
    this.createHttpServer = options.createHttpServer ?? createServer;
  }

  start(): Promise<TrafficLabServerReceipt> {
    if (this.desiredState === "started" && this.currentStartOperation) return this.currentStartOperation;
    this.desiredState = "started";
    const generation = ++this.operationGeneration;
    const pending = this.lifecycleTail.then(() => this.performStart(generation));
    this.lifecycleTail = pending.then(() => undefined, () => undefined);
    this.currentStartOperation = pending;
    void pending.then(
      () => { if (this.currentStartOperation === pending) this.currentStartOperation = undefined; },
      () => { if (this.currentStartOperation === pending) this.currentStartOperation = undefined; }
    );
    return pending;
  }

  private async performStart(generation: number): Promise<TrafficLabServerReceipt> {
    if (!this.isCurrentStart(generation)) throw new Error("TRAFFIC_LAB_START_CANCELLED");
    if (this.server?.listening) return { url: TRAFFIC_LAB_URL };
    const snapshot = await this.readVerifiedSnapshot();
    if (!this.isCurrentStart(generation)) throw new Error("TRAFFIC_LAB_START_CANCELLED");

    const candidate = this.createHttpServer((request, response) => {
      void this.respond(request, response);
    });
    candidate.on("clientError", (_error, socket) => {
      if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    });

    return new Promise<TrafficLabServerReceipt>((resolveStart, rejectStart) => {
      const fail = (error: NodeJS.ErrnoException): void => {
        candidate.removeListener("listening", succeed);
        if (this.server === candidate) this.server = undefined;
        rejectStart(new Error(error.code === "EADDRINUSE" ? "TRAFFIC_LAB_PORT_IN_USE" : "TRAFFIC_LAB_SERVER_UNAVAILABLE"));
      };
      const succeed = (): void => {
        candidate.removeListener("error", fail);
        this.server = candidate;
        this.snapshot = snapshot;
        resolveStart({ url: TRAFFIC_LAB_URL });
      };
      candidate.once("error", fail);
      candidate.once("listening", succeed);
      candidate.listen(trafficLabPort, trafficLabHost);
    });
  }

  stop(): Promise<void> {
    if (this.desiredState === "stopped") return this.currentStopOperation ?? this.alreadyStopped;
    this.desiredState = "stopped";
    ++this.operationGeneration;
    const pending = this.lifecycleTail.then(() => this.performStop());
    this.lifecycleTail = pending.then(() => undefined, () => undefined);
    this.currentStopOperation = pending;
    void pending.then(
      () => { if (this.currentStopOperation === pending) this.currentStopOperation = undefined; },
      () => { if (this.currentStopOperation === pending) this.currentStopOperation = undefined; }
    );
    return pending;
  }

  private isCurrentStart(generation: number): boolean {
    return this.desiredState === "started" && this.operationGeneration === generation;
  }

  private async readVerifiedSnapshot(): Promise<ReadonlyMap<string, Buffer>> {
    const files = [...new Map([...this.routes.values()].map((file) => [file.path, file])).values()];
    const batch = this.assetReader.readVerifiedAssets
      ? await this.assetReader.readVerifiedAssets(this.resourceRoot, files)
      : undefined;
    if (batch !== undefined && (!Array.isArray(batch) || batch.length !== files.length)) {
      throw new Error("TRAFFIC_LAB_ASSET_INTEGRITY");
    }
    const byPath = new Map<string, Buffer>();
    for (const [index, manifestFile] of files.entries()) {
      const bytes = Buffer.from(batch ? batch[index]! : await this.assetReader.readVerifiedAsset(this.resourceRoot, manifestFile));
      const digest = createHash("sha256").update(bytes).digest("hex");
      if (bytes.byteLength !== manifestFile.bytes || digest !== manifestFile.sha256) {
        throw new Error("TRAFFIC_LAB_ASSET_INTEGRITY");
      }
      byPath.set(manifestFile.path, bytes);
    }
    return new Map([...this.routes].map(([route, file]) => [route, byPath.get(file.path)!]));
  }

  private async performStop(): Promise<void> {
    const owned = this.server;
    this.server = undefined;
    this.snapshot = undefined;
    if (!owned?.listening) return;
    await new Promise<void>((resolveClose) => {
      owned.close(() => resolveClose());
      owned.closeAllConnections();
    });
  }

  private async respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
    setPolicyHeaders(response);
    if (request.headers.host !== "127.0.0.1:47831") {
      finishEmpty(response, 400);
      return;
    }
    const method = request.method ?? "";
    if (method !== "GET" && method !== "HEAD") {
      response.setHeader("Allow", "GET, HEAD");
      finishEmpty(response, 405);
      return;
    }
    if (request.headers.range !== undefined) {
      finishEmpty(response, 416);
      return;
    }

    const requestTarget = request.url ?? "";
    if (Buffer.byteLength(requestTarget, "utf8") > maximumRequestTargetBytes) {
      finishEmpty(response, 414);
      return;
    }
    const routePath = validateRequestTarget(requestTarget);
    if (!routePath) {
      finishEmpty(response, 400);
      return;
    }
    const manifestFile = this.routes.get(routePath);
    if (!manifestFile) {
      finishEmpty(response, 404);
      return;
    }

    const bytes = this.snapshot?.get(routePath);
    if (!bytes) {
      finishEmpty(response, 404);
      return;
    }
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (bytes.byteLength !== manifestFile.bytes || digest !== manifestFile.sha256) {
      finishEmpty(response, 409);
      return;
    }

    response.statusCode = 200;
    response.setHeader("Content-Type", manifestFile.mediaType);
    response.setHeader("Content-Length", String(bytes.byteLength));
    if (method === "HEAD") response.end();
    else response.end(bytes);
  }
}

function buildRoutes(manifest: ResourceManifest): ReadonlyMap<string, ResourceManifestFile> {
  if (manifest.version !== 1) throw new Error("TRAFFIC_LAB_MANIFEST_INVALID");
  const routes = new Map<string, ResourceManifestFile>();
  for (const file of manifest.files) {
    if (!file.path.startsWith(trafficLabPrefix)) continue;
    const relativePath = file.path.slice(trafficLabPrefix.length);
    if (!isSafeRelativePath(relativePath)) throw new Error("TRAFFIC_LAB_MANIFEST_INVALID");
    const route = `/${relativePath}`;
    if (routes.has(route)) throw new Error("TRAFFIC_LAB_MANIFEST_INVALID");
    routes.set(route, file);
    if (relativePath === "index.html") routes.set("/", file);
  }
  if (!routes.has("/")) throw new Error("TRAFFIC_LAB_MANIFEST_INVALID");
  return routes;
}

function validateRequestTarget(target: string): string | undefined {
  if (!target.startsWith("/") || target.includes("?") || target.includes("#") || target.includes("%") || target.includes("\\")) {
    return undefined;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(target);
  } catch {
    return undefined;
  }
  if (decoded !== target || decoded.includes("//")) return undefined;
  if (decoded === "/") return decoded;
  const segments = decoded.slice(1).split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === ".." || !/^[A-Za-z0-9._-]+$/.test(segment))) {
    return undefined;
  }
  return decoded;
}

function isSafeRelativePath(path: string): boolean {
  if (!path || path.startsWith("/") || path.includes("\\") || path.includes(":")) return false;
  return path.split("/").every((segment) => Boolean(segment) && segment !== "." && segment !== ".." && /^[A-Za-z0-9._-]+$/.test(segment));
}

function setPolicyHeaders(response: ServerResponse): void {
  for (const [header, value] of Object.entries(TRAFFIC_LAB_RESPONSE_HEADERS)) response.setHeader(header, value);
}

function finishEmpty(response: ServerResponse, status: number): void {
  response.statusCode = status;
  response.setHeader("Content-Length", "0");
  response.end();
}
