import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

const MAX_FILE_BYTES = 32 * 1024 * 1024;
const sha256Pattern = /^[a-f0-9]{64}$/;
const bundlePathPattern = /^(?:main|preload|renderer)\/(?:[A-Za-z0-9][A-Za-z0-9._-]*)(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const mimeTypes = Object.freeze({
  ".avif": "image/avif",
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp"
});

export function isLoopbackAddress(address) {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

export async function startQualificationCaptureServer({ rendererRoot, bundleFiles, host = "127.0.0.1", port = 0 } = {}) {
  if (host !== "127.0.0.1" || port !== 0) throw new Error("Qualification capture server must bind 127.0.0.1 on port zero");
  const root = resolveRequiredPath(rendererRoot, "renderer root");
  const rendererFiles = verifiedRendererFiles(bundleFiles);
  const rootStats = await lstat(root);
  if (!rootStats.isDirectory() || rootStats.isSymbolicLink()) throw new Error("Qualification renderer root must be a real directory");
  const canonicalRoot = await realpath(root);
  if (canonicalRoot !== root) throw new Error("Qualification renderer root must not traverse a link");

  const server = createServer((request, response) => {
    void serveRequest({ request, response, root, rendererFiles }).catch(() => {
      if (!response.headersSent) response.writeHead(500, securityHeaders("text/plain; charset=utf-8", 0));
      response.end();
    });
  });
  server.requestTimeout = 10_000;
  server.headersTimeout = 5_000;
  server.keepAliveTimeout = 1_000;
  await new Promise((resolvePromise, reject) => {
    const onError = (error) => { server.off("listening", onListening); reject(error); };
    const onListening = () => { server.off("error", onError); resolvePromise(); };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen({ host, port, exclusive: true });
  });
  const address = server.address();
  if (!address || typeof address === "string" || address.address !== host) {
    await closeServer(server);
    throw new Error("Qualification capture server did not bind the required loopback address");
  }
  let closed = false;
  return Object.freeze({
    origin: `http://${host}:${address.port}`,
    close: async () => {
      if (closed) return;
      closed = true;
      await closeServer(server);
    }
  });
}

async function serveRequest({ request, response, root, rendererFiles }) {
  if (!isLoopbackAddress(request.socket.remoteAddress)) return send(response, 403, "Forbidden");
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.setHeader("Allow", "GET, HEAD");
    return send(response, 405, "Method Not Allowed");
  }
  const relativePath = decodeRequestPath(request.url);
  if (relativePath === null) return send(response, 400, "Bad Request");
  const expectedSha256 = rendererFiles.get(relativePath);
  if (!expectedSha256) return send(response, 404, "Not Found");
  const absolutePath = resolve(root, ...relativePath.split("/"));
  if (absolutePath !== root && !absolutePath.startsWith(`${root}${sep}`)) return send(response, 400, "Bad Request");

  const file = await openVerifiedFile(root, absolutePath);
  if (!file) return send(response, 404, "Not Found");
  try {
    const stats = await file.stat();
    if (!stats.isFile() || stats.size > MAX_FILE_BYTES) return send(response, 404, "Not Found");
    const body = await file.readFile();
    if (createHash("sha256").update(body).digest("hex") !== expectedSha256) return send(response, 404, "Not Found");
    const contentType = mimeTypes[extname(absolutePath)] ?? "application/octet-stream";
    response.writeHead(200, securityHeaders(contentType, body.byteLength));
    response.end(request.method === "HEAD" ? undefined : body);
  } finally {
    await file.close();
  }
}

function verifiedRendererFiles(bundleFiles) {
  if (!Array.isArray(bundleFiles) || bundleFiles.length === 0) throw new Error("Qualification renderer manifest is invalid");
  const files = new Map();
  for (const entry of bundleFiles) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || Object.keys(entry).sort().join(",") !== "path,sha256") throw new Error("Qualification renderer manifest is invalid");
    if (typeof entry.path !== "string" || !bundlePathPattern.test(entry.path) || !sha256Pattern.test(entry.sha256 ?? "")) throw new Error("Qualification renderer manifest is invalid");
    if (!entry.path.startsWith("renderer/")) continue;
    const relativePath = entry.path.slice("renderer/".length);
    if (files.has(relativePath)) throw new Error("Qualification renderer manifest contains duplicate paths");
    files.set(relativePath, entry.sha256);
  }
  if (files.size === 0) throw new Error("Qualification renderer manifest is invalid");
  return files;
}

function decodeRequestPath(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.length === 0 || rawUrl.includes("?") || rawUrl.includes("#") || rawUrl.includes("\\") || rawUrl.includes("\0")) return null;
  let decoded = rawUrl;
  for (let index = 0; index < 3; index += 1) {
    let next;
    try { next = decodeURIComponent(decoded); } catch { return null; }
    if (next === decoded) break;
    decoded = next;
  }
  if (decoded.includes("%") || decoded.includes("\\") || decoded.includes("\0") || [...decoded].some((character) => character.charCodeAt(0) <= 31 || character.charCodeAt(0) === 127)) return null;
  if (!decoded.startsWith("/")) return null;
  if (decoded === "/") return "shell.html";
  const parts = decoded.slice(1).split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || !/^[A-Za-z0-9._-]+$/.test(part))) return null;
  return parts.join("/");
}

async function openVerifiedFile(root, absolutePath) {
  const relative = absolutePath === root ? "" : absolutePath.slice(root.length + 1);
  let current = root;
  for (const component of relative.split(sep).filter(Boolean)) {
    const exactNames = await readdir(current);
    if (!exactNames.includes(component)) return null;
    current = resolve(current, component);
    let stats;
    try { stats = await lstat(current); } catch (error) { if (error?.code === "ENOENT") return null; throw error; }
    if (stats.isSymbolicLink()) return null;
  }
  try {
    return await open(absolutePath, "r");
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "EISDIR" || error?.code === "EPERM") return null;
    throw error;
  }
}

function securityHeaders(contentType, length) {
  return {
    "Cache-Control": "no-store",
    "Content-Length": String(length),
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff"
  };
}

function send(response, status, message) {
  const body = Buffer.from(message, "utf8");
  response.writeHead(status, securityHeaders("text/plain; charset=utf-8", body.byteLength));
  response.end(body);
}

function closeServer(server) {
  return new Promise((resolvePromise, reject) => server.close((error) => error ? reject(error) : resolvePromise()));
}

function resolveRequiredPath(value, label) {
  if (typeof value !== "string" || value.includes("\0")) throw new Error(`${label} is invalid`);
  return resolve(value);
}
