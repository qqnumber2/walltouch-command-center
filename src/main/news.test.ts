import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NewsService, type NewsNetworkAddress, type NewsServiceDependencies } from "./news";

const roots: string[] = [];

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function createNetworkService(
  lookup: NewsServiceDependencies["lookup"] = vi.fn(async () => [{ address: "93.184.216.34", family: 4 as const }]),
  request: NewsServiceDependencies["request"] = vi.fn()
): Promise<{ service: NewsService; lookup: NewsServiceDependencies["lookup"]; request: NewsServiceDependencies["request"] }> {
  const root = await mkdtemp(join(tmpdir(), "walltouch-news-"));
  roots.push(root);
  return { service: new NewsService(join(root, "news.json"), { lookup, request }), lookup, request };
}

const rss = `<?xml version="1.0"?><rss><channel><title>Example News</title><item><title>Safe redirect</title><link>https://example.com/story</link><description>Summary</description></item></channel></rss>`;

describe("NewsService persisted cache", () => {
  it("does not expose another feed's cache on the first startup read", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-news-"));
    roots.push(root);
    const path = join(root, "news.json");
    await writeFile(path, JSON.stringify({
      version: 1,
      feedUrl: "https://old.example.com/feed.xml",
      items: [{
        id: "old-feed-story",
        title: "Old feed story",
        source: "Old feed",
        publishedAt: null,
        url: "https://old.example.com/story",
        summary: "Must not cross feed identities.",
        cachedAt: new Date().toISOString()
      }],
      updatedAt: new Date().toISOString()
    }), "utf8");

    const service = new NewsService(path, undefined, "https://new.example.com/feed.xml");

    await expect(service.get()).resolves.toEqual({ items: [], updatedAt: null, stale: true });
    await expect(readFile(path, "utf8").then((raw) => JSON.parse(raw))).resolves.toMatchObject({
      version: 1,
      feedUrl: "https://new.example.com/feed.xml",
      items: []
    });
  });

  it("invalidates the visible cache as soon as the configured feed changes", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-news-"));
    roots.push(root);
    const path = join(root, "news.json");
    await writeFile(path, JSON.stringify({
      version: 1,
      feedUrl: "https://old.example.com/feed.xml",
      items: [{
        id: "old-feed-story",
        title: "Old feed story",
        source: "Old feed",
        publishedAt: null,
        url: "https://old.example.com/story",
        summary: "Must not cross feed identities.",
        cachedAt: new Date().toISOString()
      }],
      updatedAt: new Date().toISOString()
    }), "utf8");
    const service = new NewsService(path, undefined, "https://old.example.com/feed.xml");

    service.bindFeed("https://new.example.com/feed.xml");

    await expect(service.get()).resolves.toEqual({ items: [], updatedAt: null, stale: true });
  });

  it("rejects malformed and unbounded persisted timestamps", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-news-"));
    roots.push(root);
    const path = join(root, "news.json");
    const service = new NewsService(path);

    await writeFile(path, JSON.stringify({ items: [], updatedAt: "yesterday", stale: false }), "utf8");
    await expect(service.get()).resolves.toEqual({ items: [], updatedAt: null, stale: true });

    await writeFile(path, JSON.stringify({
      items: [],
      updatedAt: `2026-08-30T00:00:00.${"0".repeat(1_000)}Z`,
      stale: false
    }), "utf8");
    await expect(service.get()).resolves.toEqual({ items: [], updatedAt: null, stale: true });
  });

  it("does not expose legacy stories whose feed identity cannot be proven", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-news-"));
    roots.push(root);
    const path = join(root, "news.json");
    await writeFile(path, JSON.stringify({
      items: [{
        id: "legacy-story",
        title: "Legacy story",
        source: "Legacy source",
        publishedAt: "2026-08-30T00:00:00.000Z",
        url: "https://legacy.example/story",
        summary: "This cache predates feed identity."
      }],
      updatedAt: "2026-08-30T00:00:00.000Z",
      stale: false
    }), "utf8");

    await expect(new NewsService(path).get()).resolves.toEqual({
      items: [],
      updatedAt: null,
      stale: true
    });
    await expect(readFile(path, "utf8").then((raw) => JSON.parse(raw))).resolves.toEqual({
      version: 1,
      feedUrl: null,
      items: [],
      updatedAt: null
    });
  });

  it("expires cached entries after 30 days and persists the bounded version", async () => {
    vi.useFakeTimers();
    vi.setSystemTime("2026-09-01T12:00:00.000Z");
    const root = await mkdtemp(join(tmpdir(), "walltouch-news-"));
    roots.push(root);
    const path = join(root, "news.json");
    const item = (id: string, cachedAt: string) => ({
      id,
      title: id,
      source: "Example",
      publishedAt: null,
      url: `https://example.com/${id}`,
      summary: "Summary",
      cachedAt
    });
    await writeFile(path, JSON.stringify({
      version: 1,
      feedUrl: "https://news.example.com/feed.xml",
      items: [
        item("expired", "2026-08-02T11:59:59.999Z"),
        item("current", "2026-08-02T12:00:00.000Z")
      ],
      updatedAt: "2026-09-01T11:00:00.000Z"
    }), "utf8");

    await expect(new NewsService(path).get()).resolves.toMatchObject({
      items: [expect.objectContaining({ id: "current" })]
    });
    expect(JSON.parse(await readFile(path, "utf8")).items.map((entry: { id: string }) => entry.id)).toEqual(["current"]);
  });
});

describe("NewsService network boundary", () => {
  it("follows a bounded relative HTTPS redirect and parses the resulting feed", async () => {
    const requester = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "/rss/current.xml" } }))
      .mockResolvedValueOnce(new Response(rss, { status: 200 }));
    const { service, lookup, request } = await createNetworkService(undefined, requester);

    const snapshot = await service.refresh("https://news.example.com/feed.xml");

    expect(snapshot).toMatchObject({ stale: false });
    expect(snapshot.error).toBeUndefined();
    expect(snapshot.items).toHaveLength(1);
    expect(lookup).toHaveBeenNthCalledWith(1, "news.example.com");
    expect(lookup).toHaveBeenNthCalledWith(2, "news.example.com");
    expect(request).toHaveBeenNthCalledWith(1, new URL("https://news.example.com/feed.xml"), { address: "93.184.216.34", family: 4 }, expect.any(AbortSignal));
    expect(request).toHaveBeenNthCalledWith(2, new URL("https://news.example.com/rss/current.xml"), { address: "93.184.216.34", family: 4 }, expect.any(AbortSignal));
  });

  it("clears stories from a different feed before a replacement fetch can fail", async () => {
    const requester = vi.fn()
      .mockResolvedValueOnce(new Response(rss, { status: 200 }))
      .mockRejectedValueOnce(new Error("offline"));
    const { service } = await createNetworkService(undefined, requester);
    await expect(service.refresh("https://first.example.com/feed.xml")).resolves.toMatchObject({
      items: [expect.objectContaining({ title: "Safe redirect" })],
      stale: false
    });

    await expect(service.refresh("https://second.example.com/feed.xml")).resolves.toEqual({
      items: [],
      updatedAt: null,
      stale: true,
      error: "offline"
    });
    await expect(service.get()).resolves.toEqual({ items: [], updatedAt: null, stale: true });
  });

  it("persists retention pruning before a same-feed fetch can fail", async () => {
    vi.useFakeTimers();
    vi.setSystemTime("2026-09-01T12:00:00.000Z");
    const root = await mkdtemp(join(tmpdir(), "walltouch-news-"));
    roots.push(root);
    const path = join(root, "news.json");
    const feedUrl = "https://news.example.com/feed.xml";
    await writeFile(path, JSON.stringify({
      version: 1,
      feedUrl,
      items: [{
        id: "expired",
        title: "Expired",
        source: "Example",
        publishedAt: null,
        url: "https://example.com/expired",
        summary: "Summary",
        cachedAt: "2026-08-01T00:00:00.000Z"
      }],
      updatedAt: "2026-08-31T00:00:00.000Z"
    }), "utf8");
    const service = new NewsService(path, {
      lookup: vi.fn(async () => [{ address: "93.184.216.34", family: 4 as const }]),
      request: vi.fn(async () => { throw new Error("offline"); })
    });

    await expect(service.refresh(feedUrl)).resolves.toMatchObject({ items: [], stale: true, error: "offline" });
    expect(JSON.parse(await readFile(path, "utf8")).items).toEqual([]);
  });

  it("merges same-feed refreshes without exceeding 1000 cached entries", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-news-"));
    roots.push(root);
    const path = join(root, "news.json");
    const feedUrl = "https://news.example.com/feed.xml";
    const cachedAt = "2026-08-31T00:00:00.000Z";
    await writeFile(path, JSON.stringify({
      version: 1,
      feedUrl,
      items: Array.from({ length: 1000 }, (_, index) => ({
        id: `cached-${index}`,
        title: `Cached ${index}`,
        source: "Example",
        publishedAt: null,
        url: `https://example.com/cached-${index}`,
        summary: "Summary",
        cachedAt
      })),
      updatedAt: cachedAt
    }), "utf8");
    const requester = vi.fn(async () => new Response(rss, { status: 200 }));
    const service = new NewsService(path, {
      lookup: vi.fn(async () => [{ address: "93.184.216.34", family: 4 as const }]),
      request: requester
    });

    const refreshed = await service.refresh(feedUrl);

    expect(refreshed.items).toHaveLength(1000);
    expect(refreshed.items[0]).toMatchObject({ title: "Safe redirect" });
    expect(refreshed.items.some((entry) => entry.id === "cached-999")).toBe(false);
  });

  it("keeps each persisted cache document within 25 MiB", async () => {
    const hugeSource = "S".repeat(540_000);
    const items = Array.from({ length: 50 }, (_, index) =>
      `<item><title>Story ${index}</title><link>https://example.com/story-${index}</link><description>Summary</description></item>`
    ).join("");
    const oversizedWhenExpanded = `<?xml version="1.0"?><rss><channel><title>${hugeSource}</title>${items}</channel></rss>`;
    const { service } = await createNetworkService(undefined, vi.fn(async () => new Response(oversizedWhenExpanded, { status: 200 })));

    const snapshot = await service.refresh("https://news.example.com/feed.xml");
    const cacheRoot = roots.at(-1) as string;
    const bytes = (await readFile(join(cacheRoot, "news.json"))).byteLength;

    expect(snapshot.items.length).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(25 * 1024 * 1024);
  });

  it("keeps the last requested feed authoritative when refreshes overlap", async () => {
    const firstRss = rss.replace("Safe redirect", "First feed story").replace("https://example.com/story", "https://example.com/first");
    const secondRss = rss.replace("Safe redirect", "Second feed story").replace("https://example.com/story", "https://example.com/second");
    const requester = vi.fn(async (url: URL) => {
      if (url.hostname === "first.example.com") {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return new Response(firstRss, { status: 200 });
      }
      return new Response(secondRss, { status: 200 });
    });
    const { service } = await createNetworkService(undefined, requester);

    await Promise.all([
      service.refresh("https://first.example.com/feed.xml"),
      service.refresh("https://second.example.com/feed.xml")
    ]);

    await expect(service.get()).resolves.toMatchObject({
      items: [expect.objectContaining({ title: "Second feed story" })],
      stale: false
    });
  });

  it.each([
    "http://news.example.com/feed.xml",
    "https://127.0.0.1/feed.xml",
    "https://192.168.1.20/feed.xml",
    "https://[::1]/feed.xml"
  ])("rejects an unsafe redirect target before requesting it: %s", async (location) => {
    const requester = vi.fn().mockResolvedValueOnce(new Response(null, { status: 302, headers: { location } }));
    const { service, request } = await createNetworkService(undefined, requester);

    const snapshot = await service.refresh("https://news.example.com/feed.xml");

    expect(snapshot).toMatchObject({ stale: true, error: expect.stringMatching(/public HTTPS/i) });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("stops after the bounded redirect limit", async () => {
    const requester = vi.fn();
    for (let index = 0; index < 6; index += 1) {
      requester.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: `https://news.example.com/feed-${index + 1}.xml` } }));
    }
    const { service, request } = await createNetworkService(undefined, requester);

    const snapshot = await service.refresh("https://news.example.com/feed.xml");

    expect(snapshot).toMatchObject({ stale: true, error: expect.stringMatching(/redirect limit/i) });
    expect(request).toHaveBeenCalledTimes(6);
  });

  it.each<{ addresses: NewsNetworkAddress[] }>([
    { addresses: [{ address: "127.0.0.1", family: 4 }] },
    { addresses: [{ address: "192.168.1.20", family: 4 }] },
    { addresses: [{ address: "::1", family: 6 }] },
    { addresses: [{ address: "fec0::1", family: 6 }] },
    { addresses: [{ address: "64:ff9b:1::c0a8:101", family: 6 }] },
    { addresses: [{ address: "100::1", family: 6 }] },
    { addresses: [{ address: "2001:2::1", family: 6 }] },
    { addresses: [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.8", family: 4 }] }
  ])("rejects a hostname when DNS returns a private address before opening a socket", async ({ addresses }) => {
    const lookup = vi.fn(async () => addresses);
    const { service, request } = await createNetworkService(lookup);

    const snapshot = await service.refresh("https://news.example.com/feed.xml");

    expect(snapshot).toMatchObject({ stale: true, error: expect.stringMatching(/public address/i) });
    expect(request).not.toHaveBeenCalled();
  });
});
