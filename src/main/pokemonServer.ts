import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { isAbsolute, relative, resolve } from "node:path";

const CSP = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

export class PokemonGuideServer {
  private server: Server | undefined;
  private active: { url: string; port: number } | undefined;
  private startPromise: Promise<{ url: string; port: number }> | undefined;
  private stopPromise: Promise<void> | undefined;
  private readonly resourceRoot: string;

  constructor(resourceRoot: string) {
    this.resourceRoot = resolve(resourceRoot);
  }

  getLaunchUrl(): string | undefined {
    return this.active?.url;
  }

  start(): Promise<{ url: string; port: number }> {
    if (this.server || this.startPromise || this.stopPromise) return Promise.reject(new Error("Pokemon guide server is already started or stopping"));
    const server = createServer((request, response) => { void this.handle(request.url, response); });
    this.server = server;
    const startPromise = (async () => {
      try {
      await new Promise<void>((resolveStart, reject) => {
        const onError = (error: Error) => { server.off("listening", onListening); reject(error); };
        const onListening = () => { server.off("error", onError); resolveStart(); };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(0, "127.0.0.1");
      });
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Unable to determine guide server port");
      const active = { url: `http://127.0.0.1:${address.port}/`, port: address.port };
      this.active = active;
      return active;
      } catch (error) {
        if (this.server === server) this.server = undefined;
        this.active = undefined;
        server.close();
        throw error;
      }
    })();
    this.startPromise = startPromise;
    void startPromise.then(() => { if (this.startPromise === startPromise) this.startPromise = undefined; }, () => { if (this.startPromise === startPromise) this.startPromise = undefined; });
    return startPromise;
  }

  stop(): Promise<void> {
    if (this.stopPromise) return this.stopPromise;
    const stopPromise = (async () => {
      const startup = this.startPromise;
      if (startup) await startup.catch(() => undefined);
      const server = this.server;
      this.active = undefined;
      if (!server) return;
      this.server = undefined;
      if (!server.listening) return;
      await new Promise<void>((resolveStop) => server.close(() => resolveStop()));
    })();
    this.stopPromise = stopPromise;
    void stopPromise.then(() => { if (this.stopPromise === stopPromise) this.stopPromise = undefined; }, () => { if (this.stopPromise === stopPromise) this.stopPromise = undefined; });
    return stopPromise;
  }

  private async handle(rawUrl: string | undefined, response: import("node:http").ServerResponse): Promise<void> {
    const headers = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Content-Security-Policy": CSP };
    try {
      if (rawUrl === "/health") {
        response.writeHead(200, { ...headers, "Content-Type": "application/json; charset=utf-8" });
        response.end('{"status":"ok"}');
        return;
      }
      if (!rawUrl || rawUrl.includes("?") || rawUrl.includes("#")) return this.notFound(response, headers);
      const decoded = decodeURIComponent(rawUrl);
      if (decoded.includes("\0") || decoded.includes("\\") || !decoded.startsWith("/") || decoded.split("/").some((segment) => segment === "." || segment === "..")) {
        return this.notFound(response, headers);
      }
      const relativePath = decoded === "/" ? "source/index.html" : decoded.slice(1);
      if (relativePath.includes(":") || isAbsolute(relativePath)) return this.notFound(response, headers);
      if (!relativePath.endsWith(".html") && !relativePath.endsWith(".png")) return this.notFound(response, headers);
      const root = await realpath(this.resourceRoot);
      const candidate = resolve(root, relativePath);
      const resolved = await realpath(candidate);
      const relativeResolved = relative(root, resolved);
      const outside = isAbsolute(relativeResolved) || relativeResolved === ".." || relativeResolved.startsWith("..\\") || relativeResolved.startsWith("../") || resolve(root, relativeResolved) !== resolved;
      if (outside || !(await stat(resolved)).isFile()) return this.notFound(response, headers);
      const contentType = resolved.endsWith(".html") ? "text/html; charset=utf-8" : "image/png";
      response.writeHead(200, { ...headers, "Content-Type": contentType });
      createReadStream(resolved).on("error", () => { if (!response.headersSent) this.serverError(response, headers); else response.destroy(); }).pipe(response);
    } catch {
      this.notFound(response, headers);
    }
  }

  private notFound(response: import("node:http").ServerResponse, headers: Record<string, string>): void {
    response.writeHead(404, { ...headers, "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
  }

  private serverError(response: import("node:http").ServerResponse, headers: Record<string, string>): void {
    response.writeHead(500, { ...headers, "Content-Type": "text/plain; charset=utf-8" });
    response.end("Internal server error");
  }
}
