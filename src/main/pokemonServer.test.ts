import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PokemonGuideServer } from "./pokemonServer";

async function rawGet(url: string): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }> {
  const target = new URL(url);
  return rawGetPath(target, target.pathname + target.search);
}

async function rawGetPath(target: URL, path: string): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }> {
  return await new Promise((resolve, reject) => {
    const req = request({ hostname: target.hostname, port: target.port, path, method: "GET" }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("PokemonGuideServer", () => {
  let root: string;
  let server: PokemonGuideServer;
  let url: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "walltouch-pokemon-"));
    await mkdir(join(root, "source"));
    await mkdir(join(root, "guide-assets"));
    await writeFile(join(root, "source", "index.html"), "<!doctype html><img src=\"../guide-assets/test.png\">");
    await writeFile(join(root, "guide-assets", "test.png"), Buffer.from([137, 80, 78, 71]));
    await writeFile(join(root, "secret.txt"), "secret");
    server = new PokemonGuideServer(root);
    url = (await server.start()).url;
  });

  afterEach(async () => {
    await server.stop();
    await server.stop();
    await rm(root, { recursive: true, force: true });
  });

  it("serves health and the guide root on loopback with security headers", async () => {
    const health = await rawGet(`${url}health`);
    expect(health.status).toBe(200);
    expect(health.body.toString()).toBe('{"status":"ok"}');
    expect(health.headers["content-type"]).toContain("application/json");

    const page = await rawGet(url);
    expect(page.status).toBe(200);
    expect(page.body.toString()).toContain("../guide-assets/test.png");
    expect(page.headers["x-content-type-options"]).toBe("nosniff");
    expect(page.headers["referrer-policy"]).toBe("no-referrer");
    expect(page.headers["content-security-policy"]).toBe("default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'");
  });

  it("exposes its exact launch URL only while the server is active", async () => {
    const lifecycleServer = new PokemonGuideServer(root);
    const getLaunchUrl = Reflect.get(lifecycleServer, "getLaunchUrl");
    expect(getLaunchUrl).toBeTypeOf("function");
    expect(getLaunchUrl.call(lifecycleServer)).toBeUndefined();

    const started = await lifecycleServer.start();
    expect(getLaunchUrl.call(lifecycleServer)).toBe(started.url);

    await lifecycleServer.stop();
    expect(getLaunchUrl.call(lifecycleServer)).toBeUndefined();
  });

  it("serves PNG assets and rejects unsafe or unsupported paths", async () => {
    expect((await rawGet(`${url}guide-assets/test.png`)).status).toBe(200);
    const target = new URL(url);
    for (const path of ["/%2e%2e/secret.txt", "/../secret.txt", "/%2e%2e%2fsecret.txt", "/guide-assets%5ctest.png", "/guide-assets\\test.png", "/guide-assets/%00test.png", "/guide-assets/test.txt", "/guide-assets/", "/guide-assets/%E0%A4%A", "/C:/outside.png", "/D:/outside.png", "/%43%3A/outside.png", "/tmp/outside.png"]) {
      expect((await rawGetPath(target, path)).status).toBe(404);
    }
    expect((await rawGetPath(target, "/health?x=1")).status).toBe(404);
  });

  it("makes duplicate start explicit and releases its port on stop", async () => {
    await expect(server.start()).rejects.toThrow(/already started/i);
    const port = new URL(url).port;
    await server.stop();
    const result = await new Promise<number>((resolve) => {
      const probe = request({ hostname: "127.0.0.1", port, path: "/", method: "GET" });
      probe.on("response", (response) => { response.resume(); resolve(0); });
      probe.on("error", () => resolve(1));
      probe.end();
    });
    expect(result).toBe(1);
  });

  it("closes the exact server when stop overlaps startup", async () => {
    const overlapServer = new PokemonGuideServer(root);
    const starting = overlapServer.start();
    const stopping = overlapServer.stop();
    const [started] = await Promise.all([starting, stopping]);
    const target = new URL(started.url);
    const result = await new Promise<number>((resolve) => {
      const probe = request({ hostname: target.hostname, port: target.port, path: "/", method: "GET" });
      probe.on("response", (response) => { response.resume(); resolve(0); });
      probe.on("error", () => resolve(1));
      probe.end();
    });
    expect(result).toBe(1);
  });
});
