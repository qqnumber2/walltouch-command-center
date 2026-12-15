import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isLoopbackAddress, startQualificationCaptureServer } from "./qualification-capture-server.mjs";

const cleanups = [];

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()();
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "walltouch-capture-server-"));
  await mkdir(join(root, "assets"));
  const html = '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'self\'">proof';
  await writeFile(join(root, "shell.html"), html);
  await writeFile(join(root, "assets", "app.js"), "globalThis.proof = true;\n");
  await writeFile(join(root, "assets", "shell-CQl3ZFGI.js"), "globalThis.bundle = true;\n");
  const files = [
    ["renderer/shell.html", html],
    ["renderer/assets/app.js", "globalThis.proof = true;\n"],
    ["renderer/assets/shell-CQl3ZFGI.js", "globalThis.bundle = true;\n"]
  ].map(([path, bytes]) => Object.freeze({ path, sha256: createHash("sha256").update(bytes).digest("hex") }));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  return { root, html, files };
}

describe("qualification capture server", () => {
  it("binds a random loopback port and serves built bytes without changing CSP", async () => {
    const { root, html, files } = await fixture();
    const completeBuildManifest = [
      { path: "main/index.js", sha256: "a".repeat(64) },
      { path: "preload/shell.mjs", sha256: "b".repeat(64) },
      ...files
    ];
    const server = await startQualificationCaptureServer({ rendererRoot: root, bundleFiles: completeBuildManifest });
    cleanups.push(() => server.close());

    expect(server.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const response = await fetch(`${server.origin}/shell.html`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await response.text()).toBe(html);
  });

  it("supports HEAD but rejects mutation methods", async () => {
    const { root, files } = await fixture();
    const server = await startQualificationCaptureServer({ rendererRoot: root, bundleFiles: files });
    cleanups.push(() => server.close());

    const head = await fetch(`${server.origin}/assets/app.js`, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-length")).toBe(String(Buffer.byteLength("globalThis.proof = true;\n")));
    expect(await head.text()).toBe("");

    const post = await fetch(`${server.origin}/shell.html`, { method: "POST" });
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET, HEAD");
  });

  it("serves exact mixed-case Vite content-hash filenames", async () => {
    const { root, files } = await fixture();
    const server = await startQualificationCaptureServer({ rendererRoot: root, bundleFiles: files });
    cleanups.push(() => server.close());
    const response = await fetch(`${server.origin}/assets/shell-CQl3ZFGI.js`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("globalThis.bundle = true;\n");
  });

  it("does not list directories or serve missing files", async () => {
    const { root, files } = await fixture();
    const server = await startQualificationCaptureServer({ rendererRoot: root, bundleFiles: files });
    cleanups.push(() => server.close());

    const directory = await fetch(`${server.origin}/assets/`);
    expect(directory.status).not.toBe(200);
    expect(await directory.text()).not.toContain("app.js");
    expect((await fetch(`${server.origin}/missing.js`)).status).toBe(404);
  });

  it.each([
    "/../secret.txt",
    "/%2e%2e/secret.txt",
    "/%252e%252e%252fsecret.txt",
    "/assets%2f..%2fshell.html",
    "/assets%5c..%5cshell.html",
    "/%00shell.html"
  ])("rejects traversal or encoded traversal %s", async (path) => {
    const { root, files } = await fixture();
    const server = await startQualificationCaptureServer({ rendererRoot: root, bundleFiles: files });
    cleanups.push(() => server.close());
    expect(await rawStatus(server.origin, path)).toBe(400);
  });

  it("refuses a renderer file absent from the verified build manifest", async () => {
    const { root, files } = await fixture();
    await writeFile(join(root, "assets", "undeclared.js"), "globalThis.undeclared = true;\n");
    const server = await startQualificationCaptureServer({ rendererRoot: root, bundleFiles: files });
    cleanups.push(() => server.close());

    expect((await fetch(`${server.origin}/assets/undeclared.js`)).status).toBe(404);
  });

  it("refuses listed renderer bytes after they change from the verified manifest hash", async () => {
    const { root, files } = await fixture();
    await writeFile(join(root, "assets", "app.js"), "globalThis.tampered = true;\n");
    const server = await startQualificationCaptureServer({ rendererRoot: root, bundleFiles: files });
    cleanups.push(() => server.close());

    expect((await fetch(`${server.origin}/assets/app.js`)).status).toBe(404);
  });

  it("requires a nonempty exact renderer subset from the verified build manifest", async () => {
    const { root, files } = await fixture();
    await expect(startQualificationCaptureServer({ rendererRoot: root })).rejects.toThrow(/manifest/i);
    await expect(startQualificationCaptureServer({
      rendererRoot: root,
      bundleFiles: [...files, { path: "renderer/assets/app.js", sha256: "c".repeat(64), extra: true }]
    })).rejects.toThrow(/manifest/i);
    await expect(startQualificationCaptureServer({
      rendererRoot: root,
      bundleFiles: [{ path: "main/index.js", sha256: "a".repeat(64) }]
    })).rejects.toThrow(/manifest/i);
  });

  it("recognizes only IPv4 and IPv6 loopback peers", () => {
    expect(isLoopbackAddress("127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("::1")).toBe(true);
    expect(isLoopbackAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("192.168.1.10")).toBe(false);
    expect(isLoopbackAddress(undefined)).toBe(false);
  });
});

function rawStatus(origin, path) {
  return new Promise((resolvePromise, reject) => {
    const target = new URL(origin);
    const outgoing = request({ host: target.hostname, port: target.port, path, method: "GET" }, (response) => {
      response.resume();
      response.on("end", () => resolvePromise(response.statusCode));
    });
    outgoing.on("error", reject);
    outgoing.end();
  });
}
