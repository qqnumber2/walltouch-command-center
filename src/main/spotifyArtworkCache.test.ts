import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SpotifyArtworkCache } from "./spotifyArtworkCache";
import writeFileAtomic from "write-file-atomic";

vi.mock("write-file-atomic", { spy: true });

function artworkResponse(bytes: Uint8Array, headers: Record<string, string> = {}): Response {
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: { "content-type": "image/jpeg", ...headers }
  });
}

describe("SpotifyArtworkCache", () => {
  let root = "";

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "walltouch-spotify-artwork-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("returns a local capability and preserves the exact artwork bytes", async () => {
    const original = Uint8Array.from([255, 216, 255, 0, 22, 44]);
    const request = vi.fn(async () => artworkResponse(original, { "cache-control": "max-age=60", etag: "v1" }));
    const cache = new SpotifyArtworkCache({ directoryPath: root, request });

    const capability = await cache.register("https://i.scdn.co/image/one", new AbortController().signal);

    expect(capability).toMatch(/^walltouch-media:\/\/spotify\/[a-f0-9]{64}$/);
    const payload = await cache.read(capability!);
    expect(payload?.contentType).toBe("image/jpeg");
    expect(payload?.bytes).toEqual(Buffer.from(original));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("rejects arbitrary hosts, non-images, and oversized responses", async () => {
    const request = vi.fn(async () => new Response(new Uint8Array(9), {
      status: 200,
      headers: { "content-type": "image/jpeg", "content-length": "9" }
    }));
    const cache = new SpotifyArtworkCache({ directoryPath: root, request, maxEntryBytes: 8 });

    await expect(cache.register("https://example.com/not-spotify", new AbortController().signal)).resolves.toBeNull();
    await expect(cache.register("https://i.scdn.co/image/large", new AbortController().signal)).resolves.toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each(["fetch", "body", "storage"] as const)("omits unavailable artwork after a %s failure and retries on the next registration", async failure => {
    let failing = true;
    const directoryPath = join(root, "cache");
    if (failure === "storage") await writeFile(directoryPath, "blocks the cache directory");
    const cache = new SpotifyArtworkCache({
      directoryPath,
      request: async () => {
        if (failing && failure === "fetch") throw new TypeError("fetch failed");
        if (failing && failure === "body") {
          return new Response(new ReadableStream({ start(controller) { controller.error(new TypeError("body failed")); } }), {
            headers: { "content-type": "image/jpeg" }
          });
        }
        return artworkResponse(Uint8Array.from([1, 2, 3]));
      }
    });
    const url = "https://i.scdn.co/image/retry";
    const signal = new AbortController().signal;

    await expect(cache.register(url, signal)).resolves.toBeNull();
    failing = false;
    if (failure === "storage") await rm(directoryPath);
    const capability = await cache.register(url, signal);
    expect(capability).toMatch(/^walltouch-media:\/\/spotify\/[a-f0-9]{64}$/);
    expect((await cache.read(capability!))?.bytes).toEqual(Buffer.from([1, 2, 3]));
  });

  it.each(["reject", "resolve"] as const)("preserves caller cancellation when an artwork request later %ss", async outcome => {
    const controller = new AbortController();
    const reason = new DOMException("Caller cancelled artwork", "AbortError");
    const cache = new SpotifyArtworkCache({ directoryPath: root, request: async () => {
      controller.abort(reason);
      if (outcome === "reject") throw new TypeError("fetch aborted");
      return artworkResponse(Uint8Array.from([1, 2, 3]));
    } });

    await expect(cache.register("https://i.scdn.co/image/cancel", controller.signal)).rejects.toBe(reason);
  });

  it("does not return a cached capability to an already cancelled caller", async () => {
    const cache = new SpotifyArtworkCache({ directoryPath: root,
      request: async () => artworkResponse(Uint8Array.from([1, 2, 3])) });
    const url = "https://i.scdn.co/image/cached";
    await cache.register(url, new AbortController().signal);
    const controller = new AbortController();
    controller.abort();

    await expect(cache.register(url, controller.signal)).rejects.toBe(controller.signal.reason);
  });

  it("accounts for bytes committed during cancellation when evicting later artwork", async () => {
    const controller = new AbortController();
    const reason = new DOMException("Cancelled during storage", "AbortError");
    const actual = await vi.importActual<{ default: typeof writeFileAtomic }>("write-file-atomic");
    vi.mocked(writeFileAtomic).mockImplementationOnce(async (filename, data, options) => {
      await actual.default(filename, data, options);
      controller.abort(reason);
    });
    const cache = new SpotifyArtworkCache({ directoryPath: root, maxTotalBytes: 3,
      request: async () => artworkResponse(Uint8Array.from([1, 2, 3])) });

    await expect(cache.register("https://i.scdn.co/image/cancelled-write", controller.signal)).rejects.toBe(reason);
    const [committedFile] = await readdir(root);
    expect(committedFile).toMatch(/^[a-f0-9]{64}\.bin$/);
    const next = await cache.register("https://i.scdn.co/image/next-write", new AbortController().signal);

    expect(next).toMatch(/^walltouch-media:\/\/spotify\/[a-f0-9]{64}$/);
    expect((await cache.read(next!))?.bytes).toEqual(Buffer.from([1, 2, 3]));
    await expect(readFile(join(root, committedFile!))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readdir(root)).toHaveLength(1);
  });

  it("revalidates stale entries with ETag and honors 304 without rewriting bytes", async () => {
    let now = 1_000;
    const request = vi.fn()
      .mockResolvedValueOnce(artworkResponse(Uint8Array.from([1, 2, 3]), {
        "cache-control": "max-age=1",
        etag: "art-v1"
      }))
      .mockResolvedValueOnce(new Response(null, {
        status: 304,
        headers: { "cache-control": "max-age=30" }
      }));
    const cache = new SpotifyArtworkCache({ directoryPath: root, request, now: () => now });
    const url = "https://mosaic.scdn.co/640/one";
    const capability = await cache.register(url, new AbortController().signal);
    now = 2_001;
    await expect(cache.register(url, new AbortController().signal)).resolves.toBe(capability);

    const secondHeaders = request.mock.calls[1]![1]?.headers as Headers;
    expect(secondHeaders.get("if-none-match")).toBe("art-v1");
    expect((await cache.read(capability!))?.bytes).toEqual(Buffer.from([1, 2, 3]));
  });

  it("evicts least-recently-used bytes to the total budget and clears only its directory", async () => {
    let now = 1;
    const request = vi.fn(async () => artworkResponse(Uint8Array.from([now, now, now, now])));
    const cache = new SpotifyArtworkCache({
      directoryPath: root,
      request,
      now: () => now,
      maxEntryBytes: 8,
      maxTotalBytes: 6
    });
    const first = await cache.register("https://i.scdn.co/image/first", new AbortController().signal);
    now = 2;
    const second = await cache.register("https://i.scdn.co/image/second", new AbortController().signal);

    await expect(cache.read(first!)).resolves.toBeNull();
    await expect(cache.read(second!)).resolves.toMatchObject({ contentType: "image/jpeg" });
    await cache.deleteAll();
    await expect(cache.read(second!)).resolves.toBeNull();
    await expect(readFile(join(root, "unrelated"), "utf8")).rejects.toBeTruthy();
  });
});
