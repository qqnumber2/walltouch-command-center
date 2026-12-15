import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { createServer as createNetServer } from "node:net";
import { request as httpRequest, type Server } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ResourceManifest, ResourceManifestFile } from "./provisioning/resourceManifest";
import {
  TRAFFIC_LAB_RESPONSE_HEADERS,
  TRAFFIC_LAB_URL,
  TrafficLabServer,
  type TrafficLabAssetReader,
  type TrafficLabServerOptions
} from "./trafficLabServer";

const roots: string[] = [];
const servers: TrafficLabServer[] = [];

async function fixture(files: Record<string, { body: string; mediaType: string }> = {
  "index.html": { body: "<!doctype html><title>Traffic Lab</title>", mediaType: "text/html; charset=utf-8" },
  "assets/app.js": { body: "globalThis.trafficLab = true;", mediaType: "text/javascript; charset=utf-8" },
  "favicon.svg": { body: "<svg xmlns=\"http://www.w3.org/2000/svg\"/>", mediaType: "image/svg+xml" }
}): Promise<{ root: string; manifest: ResourceManifest }> {
  const root = await mkdtemp(join(tmpdir(), "walltouch-traffic-lab-"));
  roots.push(root);
  const entries: ResourceManifestFile[] = [];
  for (const [relativePath, file] of Object.entries(files)) {
    const manifestPath = `traffic-lab/app/${relativePath}`;
    const bytes = Buffer.from(file.body);
    await mkdir(join(root, "traffic-lab", "app", ...relativePath.split("/").slice(0, -1)), { recursive: true });
    await writeFile(join(root, ...manifestPath.split("/")), bytes);
    entries.push({
      path: manifestPath,
      bytes: bytes.byteLength,
      mediaType: file.mediaType,
      sha256: createHash("sha256").update(bytes).digest("hex")
    });
  }
  entries.sort((left, right) => left.path.localeCompare(right.path));
  return { root, manifest: { version: 1, files: entries } };
}

async function closeNetServer(server: ReturnType<typeof createNetServer>): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

async function rawRequestStatus(path: string, headers: Record<string, string> = {}): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = httpRequest({ hostname: "127.0.0.1", port: 47831, method: "GET", path: `/${path}`, headers }, (response) => {
      response.resume();
      response.once("end", () => resolve(response.statusCode ?? 0));
    });
    request.once("error", reject);
    request.end();
  });
}

const nodeTestAssetReader: TrafficLabAssetReader = {
  readVerifiedAsset: (resourceRoot, file) => readFile(join(resourceRoot, ...file.path.split("/")))
};

function createTestTrafficLabServer(
  root: string,
  manifest: ResourceManifest,
  options: Omit<TrafficLabServerOptions, "assetReader"> & { assetReader?: TrafficLabAssetReader } = {}
): TrafficLabServer {
  return new TrafficLabServer(root, manifest, { assetReader: nodeTestAssetReader, ...options });
}

function controlledHttpServer(holdClose: boolean): {
  server: Server;
  beginListening(): void;
  finishClose(): void;
  close: ReturnType<typeof vi.fn>;
} {
  const emitter = new EventEmitter();
  let listening = false;
  let closeCallback: (() => void) | undefined;
  Object.defineProperty(emitter, "listening", { get: () => listening });
  const close = vi.fn((callback?: () => void) => {
    listening = false;
    if (holdClose) closeCallback = callback;
    else queueMicrotask(() => callback?.());
    return emitter;
  });
  Object.assign(emitter, {
    listen: vi.fn(() => emitter),
    close,
    closeAllConnections: vi.fn()
  });
  return {
    server: emitter as unknown as Server,
    beginListening: () => { listening = true; emitter.emit("listening"); },
    finishClose: () => { closeCallback?.(); closeCallback = undefined; },
    close
  };
}

afterEach(async () => {
  await Promise.allSettled(servers.splice(0).map((server) => server.stop()));
  await Promise.allSettled(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe.sequential("TrafficLabServer", () => {
  it.each(["missing", "extra", "corrupt"])("rejects a %s batch before creating a listener", async (mode) => {
    const { root, manifest } = await fixture();
    const createHttpServer = vi.fn();
    const server = createTestTrafficLabServer(root, manifest, {
      createHttpServer,
      assetReader: {
        readVerifiedAsset: async () => { throw new Error("Unexpected per-file helper"); },
        readVerifiedAssets: async (resourceRoot, files) => {
          const bytes = await Promise.all(files.map((file) => readFile(join(resourceRoot, ...file.path.split("/")))));
          if (mode === "missing") bytes.pop();
          else if (mode === "extra") bytes.push(Buffer.from("extra"));
          else bytes[0] = Buffer.alloc(bytes[0]!.length, 0);
          return bytes;
        }
      }
    });
    servers.push(server);
    await expect(server.start()).rejects.toThrow("TRAFFIC_LAB_ASSET_INTEGRITY");
    expect(createHttpServer).not.toHaveBeenCalled();
  });

  it("loads each distinct asset once in a batch before serving verified bytes", async () => {
    const { root, manifest } = await fixture();
    const batched = vi.fn(async (resourceRoot: string, files: readonly ResourceManifestFile[]) =>
      Promise.all(files.map((file) => readFile(join(resourceRoot, ...file.path.split("/"))))));
    const server = createTestTrafficLabServer(root, manifest, { assetReader: {
      readVerifiedAsset: async () => { throw new Error("Unexpected per-file helper"); },
      readVerifiedAssets: batched
    } });
    servers.push(server);
    await expect(server.start()).resolves.toEqual({ url: TRAFFIC_LAB_URL });
    expect(batched).toHaveBeenCalledOnce();
    expect(batched.mock.calls[0]![1].map((file) => file.path).sort()).toEqual(manifest.files.map((file) => file.path).sort());
    await expect((await fetch(TRAFFIC_LAB_URL)).text()).resolves.toBe("<!doctype html><title>Traffic Lab</title>");
  });

  it("binds one shared start promise only to the fixed loopback origin and stops idempotently", async () => {
    const { root, manifest } = await fixture();
    const server = createTestTrafficLabServer(root, manifest);
    servers.push(server);

    const first = server.start();
    const second = server.start();
    expect(second).toBe(first);
    await expect(first).resolves.toEqual({ url: TRAFFIC_LAB_URL });
    await expect(fetch(TRAFFIC_LAB_URL)).resolves.toMatchObject({ status: 200 });

    await server.stop();
    await server.stop();
    await expect(fetch(TRAFFIC_LAB_URL)).rejects.toThrow();
  });

  it("fails on an occupied fixed port without a random fallback, leaves the foreign socket open, and retries later", async () => {
    const foreign = createNetServer();
    await new Promise<void>((resolve, reject) => {
      foreign.once("error", reject);
      foreign.listen(47831, "127.0.0.1", resolve);
    });
    try {
      const { root, manifest } = await fixture();
      const server = createTestTrafficLabServer(root, manifest);
      servers.push(server);

      await expect(server.start()).rejects.toThrow("TRAFFIC_LAB_PORT_IN_USE");
      await server.stop();
      expect(foreign.listening).toBe(true);
      await closeNetServer(foreign);

      await expect(server.start()).resolves.toEqual({ url: "http://127.0.0.1:47831/" });
    } finally {
      if (foreign.listening) await closeNetServer(foreign);
    }
  });

  it("waits for an in-flight stop to finish before it starts a replacement listener", async () => {
    const { root, manifest } = await fixture();
    const server = createTestTrafficLabServer(root, manifest);
    servers.push(server);
    await server.start();

    const owned = (server as unknown as { server: Server }).server;
    const originalClose = owned.close.bind(owned);
    let releaseClose: (() => void) | undefined;
    let closeReached: (() => void) | undefined;
    const closeStarted = new Promise<void>((resolve) => { closeReached = resolve; });
    owned.close = ((callback?: (error?: Error) => void) => {
      return originalClose((error) => {
        closeReached?.();
        releaseClose = () => callback?.(error);
      });
    }) as Server["close"];

    const stopping = server.stop();
    await closeStarted;
    let replacementStarted = false;
    const starting = server.start().then((receipt) => { replacementStarted = true; return receipt; });
    try {
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(replacementStarted).toBe(false);
    } finally {
      releaseClose?.();
    }

    await stopping;
    await expect(starting).resolves.toEqual({ url: TRAFFIC_LAB_URL });
  });

  it("lets an active stop supersede a pending original start before scheduling one replacement bind", async () => {
    const { root, manifest } = await fixture();
    const firstCandidate = controlledHttpServer(true);
    const secondCandidate = controlledHttpServer(false);
    const createHttpServer = vi.fn()
      .mockReturnValueOnce(firstCandidate.server)
      .mockReturnValueOnce(secondCandidate.server);
    const server = createTestTrafficLabServer(root, manifest, { createHttpServer });
    servers.push(server);

    const originalStart = server.start();
    await vi.waitFor(() => expect(createHttpServer).toHaveBeenCalledTimes(1));
    const stopping = server.stop();
    const replacementStart = server.start();
    expect(replacementStart).not.toBe(originalStart);

    firstCandidate.beginListening();
    await vi.waitFor(() => expect(firstCandidate.close).toHaveBeenCalledTimes(1));
    expect(createHttpServer).toHaveBeenCalledTimes(1);
    firstCandidate.finishClose();
    await stopping;
    await vi.waitFor(() => expect(createHttpServer).toHaveBeenCalledTimes(2));
    secondCandidate.beginListening();

    await expect(originalStart).resolves.toEqual({ url: TRAFFIC_LAB_URL });
    await expect(replacementStart).resolves.toEqual({ url: TRAFFIC_LAB_URL });
  });

  it("keeps the server closed when a later stop cancels a replacement start queued behind close", async () => {
    const { root, manifest } = await fixture();
    const firstCandidate = controlledHttpServer(true);
    const unexpectedReplacement = controlledHttpServer(false);
    const createHttpServer = vi.fn()
      .mockReturnValueOnce(firstCandidate.server)
      .mockReturnValueOnce(unexpectedReplacement.server);
    const server = createTestTrafficLabServer(root, manifest, { createHttpServer });
    servers.push(server);

    const initialStart = server.start();
    await vi.waitFor(() => expect(createHttpServer).toHaveBeenCalledTimes(1));
    firstCandidate.beginListening();
    await initialStart;

    const firstStop = server.stop();
    await vi.waitFor(() => expect(firstCandidate.close).toHaveBeenCalledTimes(1));
    const queuedStart = server.start();
    const sameQueuedStart = server.start();
    const finalStop = server.stop();
    const sameFinalStop = server.stop();
    const queuedOutcomePromise = queuedStart.then(
      () => "started",
      (error: unknown) => error instanceof Error ? error.message : "unknown"
    );
    const sameQueuedOperation = sameQueuedStart === queuedStart;
    const finalStopSupersededFirst = finalStop !== firstStop;
    const sameFinalOperation = sameFinalStop === finalStop;
    firstCandidate.finishClose();

    await firstStop;
    await Promise.resolve();
    if (createHttpServer.mock.calls.length > 1) unexpectedReplacement.beginListening();
    const queuedOutcome = await queuedOutcomePromise;
    await finalStop;
    expect(sameQueuedOperation).toBe(true);
    expect(finalStopSupersededFirst).toBe(true);
    expect(sameFinalOperation).toBe(true);
    expect(queuedOutcome).toBe("TRAFFIC_LAB_START_CANCELLED");
    expect(createHttpServer).toHaveBeenCalledTimes(1);
  });

  it("serves exact manifest GET and HEAD files with exact types and restrictive policy", async () => {
    const { root, manifest } = await fixture();
    const server = createTestTrafficLabServer(root, manifest);
    servers.push(server);
    await server.start();

    const indexResponse = await fetch(TRAFFIC_LAB_URL);
    expect(await indexResponse.text()).toBe("<!doctype html><title>Traffic Lab</title>");
    expect(indexResponse.headers.get("content-type")).toBe("text/html; charset=utf-8");
    for (const [header, expected] of Object.entries(TRAFFIC_LAB_RESPONSE_HEADERS)) {
      expect(indexResponse.headers.get(header), header).toBe(expected);
    }
    expect(indexResponse.headers.get("content-disposition")).toBeNull();

    const head = await fetch(new URL("assets/app.js", TRAFFIC_LAB_URL), { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(head.headers.get("content-length")).toBe(String(Buffer.byteLength("globalThis.trafficLab = true;")));
    expect(await head.text()).toBe("");
  });

  it("serves an immutable verified snapshot without reopening mutable paths during requests", async () => {
    const { root, manifest } = await fixture();
    const verifiedBytes = new Map<string, Buffer>([
      ["traffic-lab/app/index.html", Buffer.from("<!doctype html><title>Traffic Lab</title>")],
      ["traffic-lab/app/assets/app.js", Buffer.from("globalThis.trafficLab = true;")],
      ["traffic-lab/app/favicon.svg", Buffer.from("<svg xmlns=\"http://www.w3.org/2000/svg\"/>")]
    ]);
    let readerAvailable = true;
    const assetReader = {
      readVerifiedAsset: async (_resourceRoot: string, file: ResourceManifestFile) => {
        if (!readerAvailable) throw new Error("MUTABLE_PATH_REOPENED");
        const bytes = verifiedBytes.get(file.path);
        if (!bytes) throw new Error("UNVERIFIED_ASSET");
        return Buffer.from(bytes);
      }
    };
    const server = createTestTrafficLabServer(root, manifest, { assetReader });
    servers.push(server);
    await server.start();

    readerAvailable = false;
    await rm(join(root, "traffic-lab", "app", "assets", "app.js"));
    const response = await fetch(new URL("assets/app.js", TRAFFIC_LAB_URL));

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("globalThis.trafficLab = true;");
  });

  it.each([
    ["case mismatch", "Index.html", 404],
    ["unknown path", "missing.js", 404],
    ["directory listing", "assets/", 400],
    ["encoded segment", "%69ndex.html", 400],
    ["encoded traversal", "assets/%2e%2e/index.html", 400],
    ["double-encoded traversal", "assets/%252e%252e/index.html", 400],
    ["encoded separator", "assets%2fapp.js", 400],
    ["encoded mixed separator", "assets%5capp.js", 400],
    ["literal mixed separator", "assets\\app.js", 400]
  ])("rejects %s without resolving an alternate file", async (_name, path, status) => {
    const { root, manifest } = await fixture();
    const server = createTestTrafficLabServer(root, manifest);
    servers.push(server);
    await server.start();

    expect(await rawRequestStatus(path)).toBe(status);
  });

  it("rejects unsupported methods, ranges, queries, and oversized request targets", async () => {
    const { root, manifest } = await fixture();
    const server = createTestTrafficLabServer(root, manifest);
    servers.push(server);
    await server.start();

    const unsupported = await fetch(TRAFFIC_LAB_URL, { method: "POST", body: "ignored" });
    expect(unsupported.status).toBe(405);
    expect(unsupported.headers.get("allow")).toBe("GET, HEAD");
    expect((await fetch(TRAFFIC_LAB_URL, { headers: { range: "bytes=0-3" } })).status).toBe(416);
    expect((await fetch(`${TRAFFIC_LAB_URL}?download=1`)).status).toBe(400);
    expect((await fetch(`${TRAFFIC_LAB_URL}${"a".repeat(4096)}`)).status).toBe(414);
  });

  it("rejects every authority except the exact fixed origin host and port", async () => {
    const { root, manifest } = await fixture();
    const server = createTestTrafficLabServer(root, manifest);
    servers.push(server);
    await server.start();

    expect(await rawRequestStatus("", { host: "localhost:47831" })).toBe(400);
    expect(await rawRequestStatus("", { host: "127.0.0.1" })).toBe(400);
    expect(await rawRequestStatus("", { host: "attacker.example:47831" })).toBe(400);
    expect(await rawRequestStatus("", { host: "127.0.0.1:47831" })).toBe(200);
  });

  it("refuses to bind when the verified reader returns bytes that do not match the manifest", async () => {
    const { root, manifest } = await fixture();
    const assetReader: TrafficLabAssetReader = {
      readVerifiedAsset: async (_resourceRoot, file) => file.path.endsWith("app.js")
        ? Buffer.from("digest mismatch")
        : nodeTestAssetReader.readVerifiedAsset(root, file)
    };
    const server = createTestTrafficLabServer(root, manifest, { assetReader });
    servers.push(server);

    await expect(server.start()).rejects.toThrow("TRAFFIC_LAB_ASSET_INTEGRITY");
    await expect(fetch(TRAFFIC_LAB_URL)).rejects.toThrow();
  });
});
