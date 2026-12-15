import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import sharp from "sharp";
import type { Recipe } from "../shared/contracts";
import { RecipeImageService } from "./recipeImageService";
import { RecipeImageRuntime } from "./recipeImageRuntime";

const recipe = (overrides: Partial<Recipe> = {}): Recipe => ({
  id: "weeknight-lemon-chicken",
  title: "Weeknight lemon chicken",
  description: "A bright skillet dinner.",
  minutes: 35,
  servings: 4,
  ingredients: ["Chicken"],
  steps: ["Cook it"],
  sourceUrl: "",
  updatedAt: "2026-09-01T12:00:00.000Z",
  ...overrides
});

const publicAddresses = async (): Promise<readonly string[]> => ["93.184.216.34"];

describe("RecipeImageService", () => {
  let directoryPath = "";

  beforeEach(async () => {
    directoryPath = await mkdtemp(join(tmpdir(), "walltouch-recipe-images-"));
  });

  afterEach(async () => {
    await rm(directoryPath, { recursive: true, force: true });
  });

  // Decode actual fixture pixels: metadata alone would also accept truncated images.
  const readImageSize = async (bytes: Buffer): Promise<{ width: number; height: number }> => {
    const { info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
    return { width: info.width, height: info.height };
  };
  const imageFixture = (width: number, height: number): Promise<Buffer> => sharp({
    create: { width, height, channels: 3, background: "#b87932" }
  }).jpeg().toBuffer();

  it.each([
    [640, 360, "ready"], [360, 640, "ready"], [639, 360, "image-unavailable"],
    [640, 359, "image-unavailable"], [201, 251, "image-unavailable"], [1000, 200, "image-unavailable"]
  ] as const)("checks decoded new image dimensions %sx%s (%s)", async (width, height, status) => {
    const bytes = await imageFixture(width, height);
    const service = new RecipeImageService({ directoryPath, getApiKey: () => "key", lookupHost: publicAddresses,
      readImageSize,
      request: async input => new URL(input).hostname === "serpapi.com"
        ? Response.json({ images_results: [{ original: "https://images.example/first.jpg", original_width: 2000, original_height: 2000 }] })
        : new Response(new Uint8Array(bytes), { headers: { "content-type": "image/jpeg" } })
    });
    expect((await service.load(recipe())).status).toBe(status);
    const manifest = JSON.parse(await readFile(join(directoryPath, "manifest.json"), "utf8"));
    expect(manifest.entries).toHaveLength(status === "ready" ? 1 : 0);
  });

  it("rejects a tiny first-result thumbnail without advancing initial load to a later Google result", async () => {
    const tiny = await imageFixture(201, 251);
    const requested: string[] = [];
    const service = new RecipeImageService({ directoryPath, getApiKey: () => "key", lookupHost: publicAddresses,
      readImageSize,
      request: async input => {
        const url = new URL(input);
        if (url.hostname === "serpapi.com") return Response.json({ images_results: [
          { original: "https://images.example/broken.jpg", thumbnail: "https://images.example/tiny.jpg" },
          { original: "https://images.example/later.jpg" }
        ] });
        requested.push(url.pathname);
        return url.pathname === "/broken.jpg" ? new Response(null, { status: 404 })
          : new Response(new Uint8Array(tiny), { headers: { "content-type": "image/jpeg" } });
      }
    });
    await expect(service.load(recipe())).resolves.toEqual({ status: "image-unavailable" });
    expect(requested).toEqual(["/broken.jpg", "/tiny.jpg"]);
  });

  it("uses a suitable thumbnail from the same result after an unreadable original", async () => {
    const thumbnail = await imageFixture(360, 640);
    const service = new RecipeImageService({ directoryPath, getApiKey: () => "key", lookupHost: publicAddresses,
      readImageSize,
      request: async input => {
        const url = new URL(input);
        if (url.hostname === "serpapi.com") return Response.json({ images_results: [
          { original: "https://images.example/corrupt.jpg", thumbnail: "https://images.example/thumbnail.jpg" }
        ] });
        return new Response(new Uint8Array(url.pathname === "/corrupt.jpg" ? Buffer.from("not an image") : thumbnail),
          { headers: { "content-type": "image/jpeg" } });
      }
    });
    await expect(service.load(recipe())).resolves.toMatchObject({ status: "ready", bytes: thumbnail });
  });

  it("skips tiny and unreadable previews in Google order while preserving legacy cached artwork", async () => {
    const old = await imageFixture(201, 251);
    const good = await imageFixture(640, 360);
    const fingerprint = createHash("sha256").update(recipe().title).digest("hex");
    const filename = `${"a".repeat(64)}.bin`;
    await writeFile(join(directoryPath, filename), old);
    await writeFile(join(directoryPath, "manifest.json"), JSON.stringify({ version: 1, entries: [{
      recipeId: recipe().id, fingerprint, filename, contentType: "image/jpeg", size: old.length,
      source: "google-first", lastUsedAtMs: 0
    }] }));
    const requested: string[] = [];
    let suitableResults = true;
    const options = { directoryPath, getApiKey: () => "key", lookupHost: publicAddresses, readImageSize,
      request: async (input: string | URL) => {
        const url = new URL(input);
        if (url.hostname === "serpapi.com") return Response.json({ images_results: [
          { original: "https://images.example/tiny.jpg" }, { original: "https://images.example/corrupt.jpg" },
          { original: "https://images.example/good.jpg" }, { original: "https://images.example/later.jpg" }
        ] });
        requested.push(url.pathname);
        return new Response(new Uint8Array(url.pathname === "/tiny.jpg" || !suitableResults ? old : url.pathname === "/corrupt.jpg" ? good.subarray(0, 100) : good),
          { headers: { "content-type": "image/jpeg" } });
      }
    };
    const service = new RecipeImageService(options);
    await expect(service.load(recipe())).resolves.toMatchObject({ bytes: old });
    await expect(service.preview(recipe())).resolves.toMatchObject({ bytes: good });
    expect(requested).toEqual(["/tiny.jpg", "/corrupt.jpg", "/good.jpg"]);
    await expect(service.discard(recipe())).resolves.toMatchObject({ bytes: old });
    suitableResults = false;
    await expect(service.preview(recipe())).resolves.toEqual({ status: "image-unavailable" });
    await expect(service.accept(recipe())).resolves.toEqual({ status: "no-image" });
    await expect(new RecipeImageService(options).load(recipe())).resolves.toMatchObject({ bytes: old });
  });

  it("keeps an explicitly chosen low-resolution source restorable without a new search or dimension gate", async () => {
    const old = await imageFixture(201, 251);
    const fingerprint = createHash("sha256").update(recipe().title).digest("hex");
    const sourceUrl = "https://images.example/kept.jpg";
    await writeFile(join(directoryPath, "manifest.json"), JSON.stringify({ version: 1, entries: [], choices: [{
      recipeId: recipe().id, fingerprint, imageKey: "b".repeat(64), sourceUrl
    }] }));
    const service = new RecipeImageService({ directoryPath, getApiKey: () => { throw new Error("must not search"); },
      lookupHost: publicAddresses, readImageSize: () => { throw new Error("must not revalidate accepted choices"); },
      request: async input => input.toString() === sourceUrl
        ? new Response(new Uint8Array(old), { headers: { "content-type": "image/jpeg" } })
        : new Response(null, { status: 404 })
    });
    await expect(service.load(recipe())).resolves.toMatchObject({ status: "ready", bytes: old });
  });

  // Existing cache and deadline tests use byte markers and isolate the decoder boundary.
  const markerImageSize = (): { width: number; height: number } => ({ width: 1280, height: 720 });

  it("frees deleted recipes' pinned choices only after a verified library read", async () => {
    const options = { directoryPath, getApiKey: () => "test-key", lookupHost: publicAddresses, maxTotalBytes: 2,
      request: async (input: string | URL) => new URL(input).hostname === "serpapi.com"
        ? Response.json({ images_results: [{ original: "https://images.example/image.jpg" }] })
        : new Response(Uint8Array.from([2, 0]), { headers: { "content-type": "image/jpeg" } })
    };
    const service = new RecipeImageService({ ...options, readImageSize: markerImageSize });
    await service.preview(recipe());
    await service.accept(recipe());
    const other = recipe({ id: "other", title: "Other" });
    let libraryFailed = true;
    const runtime = new RecipeImageRuntime({ images: service, recipes: {
      list: async () => [], // A fallback empty library must never drive cleanup.
      listVerified: async () => { if (libraryFailed) throw new Error("read failed"); return [other]; }
    } });
    await expect(runtime.prune()).rejects.toThrow("read failed");
    await expect(new RecipeImageService({ readImageSize: markerImageSize, ...options, getApiKey: () => null }).load(recipe())).resolves.toMatchObject({ bytes: Buffer.from([2, 0]) });
    libraryFailed = false;
    await runtime.prune();
    const manifest = JSON.parse(await readFile(join(directoryPath, "manifest.json"), "utf8"));
    expect(manifest.choices).toEqual([]);
    expect(manifest.entries).toEqual([]);
    expect((await readdir(directoryPath)).filter(name => name.endsWith(".bin"))).toEqual([]);
    await service.preview(other);
    await expect(service.accept(other)).resolves.toMatchObject({ status: "ready" });
    await runtime.prune();
    await expect(new RecipeImageService({ readImageSize: markerImageSize, ...options, getApiKey: () => null }).load(other)).resolves.toMatchObject({ bytes: Buffer.from([2, 0]) });
  });

  it("retains an explicitly kept image under cache pressure and redownloads that choice if its bytes are missing", async () => {
    let offline = false;
    const options = { directoryPath, getApiKey: () => "test-key", lookupHost: publicAddresses, maxTotalBytes: 2,
      request: async (input: string | URL) => {
        if (offline) throw new Error("offline");
        const url = new URL(input);
        if (url.hostname === "serpapi.com") return Response.json({ images_results: [
          { original: "https://images.example/first.jpg" }, { original: "https://images.example/kept.jpg" }
        ] });
        return new Response(Uint8Array.from([url.pathname.includes("kept") ? 2 : 1, 0]), { headers: { "content-type": "image/jpeg" } });
      }
    };
    const service = new RecipeImageService({ ...options, readImageSize: markerImageSize });
    await service.load(recipe());
    await service.preview(recipe());
    await expect(service.accept(recipe())).resolves.toMatchObject({ bytes: Buffer.from([2, 0]) });
    await service.load(recipe({ id: "pressure", title: "Other recipe" }));
    offline = true;
    await expect(new RecipeImageService({ ...options, readImageSize: markerImageSize }).load(recipe())).resolves.toMatchObject({ bytes: Buffer.from([2, 0]) });
    const manifest = JSON.parse(await readFile(join(directoryPath, "manifest.json"), "utf8"));
    const entry = manifest.entries.find((value: { recipeId: string }) => value.recipeId === recipe().id);
    await rm(join(directoryPath, entry.filename));
    await expect(new RecipeImageService({ ...options, readImageSize: markerImageSize }).load(recipe())).resolves.toMatchObject({ status: "image-unavailable" });
    offline = false;
    await expect(new RecipeImageService({ ...options, readImageSize: markerImageSize }).load(recipe())).resolves.toMatchObject({ bytes: Buffer.from([2, 0]) });
  });

  it("refuses another Keep when pinned images fill capacity and preserves the existing choice", async () => {
    const options = { directoryPath, getApiKey: () => "test-key", lookupHost: publicAddresses, maxTotalBytes: 2,
      request: async (input: string | URL) => new URL(input).hostname === "serpapi.com"
        ? Response.json({ images_results: [{ original: "https://images.example/image.jpg" }] })
        : new Response(Uint8Array.from([2, 0]), { headers: { "content-type": "image/jpeg" } })
    };
    const service = new RecipeImageService({ ...options, readImageSize: markerImageSize });
    await service.preview(recipe());
    await service.accept(recipe());
    const other = recipe({ id: "other", title: "Other" });
    await service.preview(other);
    await expect(service.accept(other)).resolves.toEqual({ status: "error" });
    await expect(new RecipeImageService({ readImageSize: markerImageSize, ...options, getApiKey: () => null }).load(recipe())).resolves.toMatchObject({ bytes: Buffer.from([2, 0]) });
  });

  it("does not overwrite an unreadable choice index with a fresh first-result cache", async () => {
    const manifestPath = join(directoryPath, "manifest.json");
    await writeFile(manifestPath, '{"version":99}');
    const service = new RecipeImageService({ readImageSize: markerImageSize, directoryPath, getApiKey: () => null, request: async () => { throw new Error("Network must not be used"); } });
    await expect(service.load(recipe())).rejects.toThrow("Recipe image choices are unavailable");
    expect(await readFile(manifestPath, "utf8")).toBe('{"version":99}');
  });

  it("previews different search bytes without replacing accepted artwork until Keep", async () => {
    let offline = false;
    const options = {
      directoryPath, getApiKey: () => "test-key", lookupHost: publicAddresses,
      request: async (input: string | URL): Promise<Response> => {
        if (offline) throw new Error("offline");
        const url = new URL(input);
        if (url.hostname === "serpapi.com") return Response.json({ images_results: [
          { original: "https://images.example/first.jpg" },
          { original: "https://images.example/duplicate.jpg" },
          { original: "https://images.example/second.jpg" }
        ] });
        return new Response(Uint8Array.from([url.pathname.includes("second") ? 2 : 1]), { headers: { "content-type": "image/jpeg" } });
      }
    };
    const service = new RecipeImageService({ ...options, readImageSize: markerImageSize });
    await expect(service.load(recipe())).resolves.toMatchObject({ bytes: Buffer.from([1]) });
    await expect(service.preview(recipe())).resolves.toMatchObject({ bytes: Buffer.from([2]) });
    await expect(service.load(recipe())).resolves.toMatchObject({ bytes: Buffer.from([1]) });
    await service.discard(recipe());
    offline = true;
    await expect(service.preview(recipe())).resolves.toMatchObject({ status: "provider-unavailable" });
    await expect(service.load(recipe())).resolves.toMatchObject({ bytes: Buffer.from([1]) });
    offline = false;
    await service.preview(recipe());
    await expect(service.accept(recipe())).resolves.toMatchObject({ bytes: Buffer.from([2]) });
    offline = true;
    await expect(new RecipeImageService({ ...options, readImageSize: markerImageSize }).load(recipe())).resolves.toMatchObject({ bytes: Buffer.from([2]) });
  });

  it("skips the previously accepted search result even when its image bytes change", async () => {
    let firstBytes = 1;
    const service = new RecipeImageService({ readImageSize: markerImageSize, directoryPath, getApiKey: () => "test-key", lookupHost: publicAddresses,
      request: async input => {
        const url = new URL(input);
        if (url.hostname === "serpapi.com") return Response.json({ images_results: [
          { original: "https://images.example/first.jpg" }, { original: "https://images.example/second.jpg" }
        ] });
        return new Response(Uint8Array.from([url.pathname.includes("first") ? firstBytes : 3]), { headers: { "content-type": "image/jpeg" } });
      }
    });
    await service.load(recipe());
    firstBytes = 2;
    await expect(service.preview(recipe())).resolves.toMatchObject({ status: "ready", bytes: Buffer.from([3]) });
  });

  it("discarding a preview without an accepted image does not fetch or save an image", async () => {
    let requests = 0;
    const service = new RecipeImageService({ readImageSize: markerImageSize, directoryPath, getApiKey: () => "test-key", lookupHost: publicAddresses,
      request: async input => {
        requests += 1;
        if (new URL(input).hostname === "serpapi.com") return Response.json({ images_results: [{ original: "https://images.example/first.jpg" }] });
        return new Response(Uint8Array.from([1]), { headers: { "content-type": "image/jpeg" } });
      }
    });
    await service.preview(recipe());
    await expect(service.discard(recipe())).resolves.toEqual({ status: "no-image" });
    expect(requests).toBe(2);
    expect(await readdir(directoryPath)).not.toContain("manifest.json");
  });

  it("queries the exact title once and restores the selected first image from disk", async () => {
    const requests: string[] = [];
    const request = async (input: string | URL): Promise<Response> => {
      const url = new URL(input);
      requests.push(url.toString());
      if (url.hostname === "serpapi.com") {
        if (url.searchParams.get("engine") !== "google_images" || url.searchParams.get("q") !== "Weeknight lemon chicken") {
          return new Response("wrong query", { status: 400 });
        }
        return Response.json({
          images_results: [
            { position: 1, original: "https://images.example/first.jpg", thumbnail: "https://thumbs.example/first.jpg" },
            { position: 2, original: "https://images.example/second.jpg", thumbnail: "https://thumbs.example/second.jpg" }
          ]
        });
      }
      if (url.toString() === "https://images.example/first.jpg") {
        return new Response(Uint8Array.from([255, 216, 255, 42]), { headers: { "content-type": "image/jpeg" } });
      }
      throw new Error(`Unexpected request: ${url}`);
    };
    const first = new RecipeImageService({ readImageSize: markerImageSize, directoryPath, getApiKey: () => "private-key", request, lookupHost: publicAddresses });

    await expect(first.load(recipe())).resolves.toMatchObject({
      status: "ready",
      source: "google-first",
      contentType: "image/jpeg",
      bytes: Buffer.from([255, 216, 255, 42])
    });
    expect(requests.filter((url) => new URL(url).hostname === "serpapi.com")).toHaveLength(1);
    expect(requests).not.toContain("https://images.example/second.jpg");

    const restored = new RecipeImageService({ readImageSize: markerImageSize,
      directoryPath,
      getApiKey: () => "private-key",
      request: async () => { throw new Error("cache miss after restart"); },
      lookupHost: publicAddresses
    });
    await expect(restored.load(recipe())).resolves.toMatchObject({
      status: "ready",
      source: "google-first",
      bytes: Buffer.from([255, 216, 255, 42])
    });
  });

  it("invalidates cached bytes when the recipe title fingerprint changes", async () => {
    let searches = 0;
    const request = async (input: string | URL): Promise<Response> => {
      const url = new URL(input);
      if (url.hostname === "serpapi.com") {
        searches += 1;
        const title = url.searchParams.get("q");
        return Response.json({ images_results: [{ position: 1, original: `https://images.example/${title === "Renamed chicken" ? "renamed" : "original"}.jpg` }] });
      }
      const marker = url.pathname.includes("renamed") ? 2 : 1;
      return new Response(Uint8Array.from([255, 216, marker]), { headers: { "content-type": "image/jpeg" } });
    };
    const service = new RecipeImageService({ readImageSize: markerImageSize, directoryPath, getApiKey: () => "private-key", request, lookupHost: publicAddresses });

    await expect(service.load(recipe())).resolves.toMatchObject({ status: "ready", bytes: Buffer.from([255, 216, 1]) });
    await expect(service.load(recipe({ title: "Renamed chicken" }))).resolves.toMatchObject({ status: "ready", bytes: Buffer.from([255, 216, 2]) });
    expect(searches).toBe(2);
  });

  it("uses the first result thumbnail when that same result's original is unavailable", async () => {
    const requestedImages: string[] = [];
    const request = async (input: string | URL): Promise<Response> => {
      const url = new URL(input);
      if (url.hostname === "serpapi.com") return Response.json({
        images_results: [
          { position: 1, original: "https://images.example/broken.jpg", thumbnail: "https://thumbs.example/first.jpg" },
          { position: 2, original: "https://images.example/second.jpg", thumbnail: "https://thumbs.example/second.jpg" }
        ]
      });
      requestedImages.push(url.toString());
      if (url.toString() === "https://images.example/broken.jpg") return new Response(null, { status: 404 });
      if (url.toString() === "https://thumbs.example/first.jpg") return new Response(Uint8Array.from([1, 2, 3]), { headers: { "content-type": "image/png" } });
      throw new Error(`Unexpected request: ${url}`);
    };
    const service = new RecipeImageService({ readImageSize: markerImageSize, directoryPath, getApiKey: () => "private-key", request, lookupHost: publicAddresses });

    await expect(service.load(recipe())).resolves.toMatchObject({ status: "ready", source: "google-first", bytes: Buffer.from([1, 2, 3]) });
    expect(requestedImages).toEqual(["https://images.example/broken.jpg", "https://thumbs.example/first.jpg"]);
  });

  it("reports a missing key without making a network request", async () => {
    const service = new RecipeImageService({ readImageSize: markerImageSize,
      directoryPath,
      getApiKey: () => null,
      request: async () => { throw new Error("network should not be used"); },
      lookupHost: publicAddresses
    });

    await expect(service.load(recipe())).resolves.toEqual({ status: "missing-key" });
  });

  it.each([[401, "invalid-key"], [403, "invalid-key"], [429, "rate-limited"], [500, "provider-unavailable"]])(
    "preserves actionable status for SerpApi HTTP %s without returning provider text",
    async (httpStatus, status) => {
      const service = new RecipeImageService({ readImageSize: markerImageSize,
        directoryPath, getApiKey: () => "private-key",
        request: async () => new Response("private-key provider details", { status: Number(httpStatus) }),
        lookupHost: publicAddresses
      });
      await expect(service.load(recipe())).resolves.toEqual({ status });
    }
  );

  it("awaits saved key retrieval before sending a lookup", async () => {
    const requestedKeys: (string | null)[] = [];
    const service = new RecipeImageService({ readImageSize: markerImageSize,
      directoryPath, getApiKey: async () => "saved-private-key",
      request: async (input) => {
        requestedKeys.push(new URL(input).searchParams.get("api_key"));
        return Response.json({ images_results: [] });
      }, lookupHost: publicAddresses
    });
    await expect(service.load(recipe())).resolves.toEqual({ status: "no-image" });
    expect(requestedKeys).toEqual(["saved-private-key"]);
  });

  it("rejects a private redirect before requesting it", async () => {
    const requests: string[] = [];
    const request = async (input: string | URL): Promise<Response> => {
      const url = new URL(input);
      requests.push(url.toString());
      if (url.hostname === "serpapi.com") return Response.json({ images_results: [{ position: 1, original: "https://images.example/redirect" }] });
      if (url.toString() === "https://images.example/redirect") return new Response(null, { status: 302, headers: { location: "https://[::ffff:7f00:1]/private.jpg" } });
      throw new Error(`Private redirect was requested: ${url}`);
    };
    const service = new RecipeImageService({ readImageSize: markerImageSize, directoryPath, getApiKey: () => "private-key", request, lookupHost: publicAddresses });

    await expect(service.load(recipe())).resolves.toEqual({ status: "image-unavailable" });
    expect(requests).not.toContain("https://[::ffff:7f00:1]/private.jpg");
  });

  it("rejects an image whose streamed body exceeds the byte limit", async () => {
    const request = async (input: string | URL): Promise<Response> => {
      const url = new URL(input);
      if (url.hostname === "serpapi.com") return Response.json({ images_results: [{ position: 1, original: "https://images.example/large.jpg" }] });
      return new Response(Uint8Array.from([1, 2, 3, 4, 5]), { headers: { "content-type": "image/jpeg" } });
    };
    const service = new RecipeImageService({ readImageSize: markerImageSize,
      directoryPath,
      getApiKey: () => "private-key",
      request,
      lookupHost: publicAddresses,
      maxImageBytes: 4
    });

    await expect(service.load(recipe())).resolves.toEqual({ status: "image-unavailable" });
  });

  it("reports no image when Google returns no results", async () => {
    const service = new RecipeImageService({ readImageSize: markerImageSize,
      directoryPath,
      getApiKey: () => "private-key",
      request: async () => Response.json({ images_results: [] }),
      lookupHost: publicAddresses
    });

    await expect(service.load(recipe())).resolves.toEqual({ status: "no-image" });
  });

  it("cancels a stalled lookup at the end-to-end deadline and releases the next recipe", async () => {
    const request = async (input: string | URL, init: RequestInit): Promise<Response> => {
      const url = new URL(input);
      if (url.hostname === "serpapi.com" && url.searchParams.get("q") === "Stalled recipe") {
        return new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
        });
      }
      if (url.hostname === "serpapi.com") {
        return Response.json({ images_results: [{ position: 1, original: "https://images.example/fast.jpg" }] });
      }
      return new Response(Uint8Array.from([9, 8, 7]), { headers: { "content-type": "image/jpeg" } });
    };
    const service = new RecipeImageService({ readImageSize: markerImageSize,
      directoryPath,
      getApiKey: () => "private-key",
      request,
      lookupHost: publicAddresses,
      timeoutMs: 30
    });

    await expect(service.load(recipe({ id: "stalled-recipe", title: "Stalled recipe" }))).resolves.toEqual({ status: "provider-unavailable" });
    const fast = service.load(recipe({ id: "fast-recipe", title: "Fast recipe" }));
    await expect(fast).resolves.toMatchObject({ status: "ready", bytes: Buffer.from([9, 8, 7]) });
  });

  it("counts serialized queue wait against each caller's deadline", async () => {
    const request = async (_input: string | URL, init: RequestInit): Promise<Response> => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    });
    const service = new RecipeImageService({ readImageSize: markerImageSize,
      directoryPath,
      getApiKey: () => "private-key",
      request,
      lookupHost: publicAddresses,
      timeoutMs: 100
    });

    const outcomes = Promise.all([
      service.load(recipe({ id: "first-stalled", title: "First stalled" })),
      service.load(recipe({ id: "queued-stalled", title: "Queued stalled" }))
    ]);
    const winner = await Promise.race([
      outcomes.then((results) => ({ kind: "settled" as const, results })),
      new Promise<{ kind: "late" }>((resolve) => globalThis.setTimeout(() => resolve({ kind: "late" }), 170))
    ]);

    expect(winner).toEqual({
      kind: "settled",
      results: [
        { status: "provider-unavailable" },
        { status: "provider-unavailable" }
      ]
    });
  });

  it.each([
    ["dns", "resolve"], ["dns", "reject"], ["key", "resolve"], ["key", "reject"]
  ] as const)("bounds stalled %s and ignores its late %s after releasing the queue", async (dependency, settlement) => {
    let resolvePending!: () => void;
    let rejectPending!: (error: Error) => void;
    const pending = new Promise<{ key: string; addresses: readonly string[] }>((resolve, reject) => {
      resolvePending = () => resolve({ key: "private-key", addresses: ["93.184.216.34"] });
      rejectPending = reject;
    });
    let keyReads = 0;
    const requestedImages: string[] = [];
    const unhandled: unknown[] = [];
    const onUnhandled = (error: unknown): void => { unhandled.push(error); };
    process.on("unhandledRejection", onUnhandled);
    const service = new RecipeImageService({ readImageSize: markerImageSize,
      directoryPath, timeoutMs: 50,
      getApiKey: () => dependency === "key" && keyReads++ === 0 ? pending.then((value) => value.key) : "private-key",
      lookupHost: (hostname) => dependency === "dns" && hostname === "stalled.example" ? pending.then((value) => value.addresses) : publicAddresses(),
      request: async (input) => {
        const url = new URL(input);
        if (url.hostname === "serpapi.com") return Response.json({ images_results: [{
          original: `https://${url.searchParams.get("q") === "Stalled recipe" ? "stalled" : "fast"}.example/image.jpg`
        }] });
        requestedImages.push(url.hostname);
        return new Response(Uint8Array.from([9, 8, 7]), { headers: { "content-type": "image/jpeg" } });
      }
    });
    const stalled = service.load(recipe({ id: "stalled-recipe", title: "Stalled recipe" }));
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const settlePending = (): void => {
      if (settlement === "reject") rejectPending(new Error("Late dependency failure"));
      else resolvePending();
    };
    try {
      const result = await Promise.race([
        stalled,
        new Promise<"still-pending">((resolve) => { watchdog = setTimeout(() => resolve("still-pending"), 300); })
      ]);
      expect(result).toEqual({ status: "provider-unavailable" });
      expect(await readdir(directoryPath)).toEqual([]);
      await expect(service.load(recipe({ id: "fast-recipe", title: "Fast recipe" }))).resolves.toMatchObject({ status: "ready" });
      const manifest = await readFile(join(directoryPath, "manifest.json"), "utf8");
      const files = await readdir(directoryPath);
      settlePending();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(requestedImages).toEqual(["fast.example"]);
      expect(await readFile(join(directoryPath, "manifest.json"), "utf8")).toBe(manifest);
      expect(await readdir(directoryPath)).toEqual(files);
      expect(unhandled).toEqual([]);
    } finally {
      clearTimeout(watchdog);
      settlePending();
      await stalled;
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
