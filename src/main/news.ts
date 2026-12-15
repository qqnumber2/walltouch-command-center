import { createHash } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { XMLParser } from "fast-xml-parser";
import { z } from "zod";
import { isPublicNewsHostname, newsFeedUrlSchema, type NewsItem, type NewsSnapshot } from "../shared/contracts";
import { AtomicJsonStore } from "./storage";

const MAX_REDIRECTS = 5;
const MAX_FEED_BYTES = 5_000_000;
const MAX_CACHE_BYTES = 25 * 1024 * 1024;
const MAX_CACHE_ITEMS = 1000;
const MAX_CACHE_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface NewsNetworkAddress {
  address: string;
  family: 4 | 6;
}

export interface NewsServiceDependencies {
  lookup(hostname: string): Promise<NewsNetworkAddress[]>;
  request(url: URL, address: NewsNetworkAddress, signal: AbortSignal): Promise<Response>;
}

const defaultDependencies: NewsServiceDependencies = {
  lookup: async (hostname) => (await dnsLookup(hostname, { all: true, verbatim: true })).flatMap((entry) => entry.family === 4 || entry.family === 6 ? [{ address: entry.address, family: entry.family }] : []),
  request: requestPinnedFeed
};

const newsItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  source: z.string(),
  publishedAt: z.string().max(35).datetime({ offset: true }).nullable(),
  url: z.string(),
  summary: z.string()
});

const newsSnapshotSchema = z.object({
  items: z.array(newsItemSchema).max(1000),
  updatedAt: z.string().max(35).datetime({ offset: true }).nullable(),
  stale: z.boolean(),
  error: z.string().optional()
});

const storedNewsItemSchema = newsItemSchema.extend({
  cachedAt: z.string().max(35).datetime({ offset: true })
});

const newsCacheV1Schema = z.strictObject({
  version: z.literal(1),
  feedUrl: newsFeedUrlSchema.nullable(),
  items: z.array(storedNewsItemSchema).max(MAX_CACHE_ITEMS),
  updatedAt: z.string().max(35).datetime({ offset: true }).nullable()
});

const legacyNewsCacheSchema = newsSnapshotSchema.transform(() => emptyNewsCache());
const storedNewsCacheSchema = z.union([newsCacheV1Schema, legacyNewsCacheSchema]);
type StoredNewsCache = z.infer<typeof newsCacheV1Schema>;

export class NewsService {
  private readonly parser = new XMLParser({ ignoreAttributes: false, trimValues: true });
  private readonly store: AtomicJsonStore<StoredNewsCache>;
  private readonly dependencies: NewsServiceDependencies;
  private activeFeedUrl: string | undefined;
  private cachePrepared = false;
  private refreshQueue: Promise<void> = Promise.resolve();

  constructor(
    cachePath: string,
    dependencies: NewsServiceDependencies = defaultDependencies,
    configuredFeedUrl?: string
  ) {
    this.store = new AtomicJsonStore(cachePath, storedNewsCacheSchema, emptyNewsCache());
    this.dependencies = dependencies;
    if (configuredFeedUrl !== undefined) this.bindFeed(configuredFeedUrl);
  }

  bindFeed(feedUrl: string): void {
    this.activeFeedUrl = assertNewsFeedUrl(feedUrl).toString();
  }

  async get(): Promise<NewsSnapshot> {
    const cached = await this.store.read();
    const bounded = boundNewsCache(cached);
    const safeCache = this.activeFeedUrl && bounded.feedUrl !== this.activeFeedUrl
      ? emptyNewsCache(this.activeFeedUrl)
      : bounded;
    if (!this.cachePrepared || safeCache.items.length !== cached.items.length || safeCache.feedUrl !== cached.feedUrl) {
      await this.store.write(safeCache, { backup: safeCache });
      this.cachePrepared = true;
    }
    return toSnapshot(safeCache);
  }

  async refresh(feedUrl: string): Promise<NewsSnapshot> {
    const requestedFeedUrl = assertNewsFeedUrl(feedUrl).toString();
    this.bindFeed(requestedFeedUrl);
    const operation = (): Promise<NewsSnapshot> => this.refreshCurrentFeed(requestedFeedUrl);
    const result = this.refreshQueue.then(operation, operation);
    this.refreshQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async refreshCurrentFeed(requestedFeedUrl: string): Promise<NewsSnapshot> {
    const persisted = await this.store.read();
    let cached = boundNewsCache(persisted);
    try {
      if (cached.feedUrl !== requestedFeedUrl) {
        cached = emptyNewsCache(requestedFeedUrl);
        await this.store.write(cached, { backup: cached });
        this.cachePrepared = true;
      } else if (!this.cachePrepared || cached.items.length !== persisted.items.length) {
        await this.store.write(cached, { backup: cached });
        this.cachePrepared = true;
      }

      const response = await fetchNewsFeed(new URL(requestedFeedUrl), this.dependencies);
      if (!response.ok) throw new Error(`Feed returned ${response.status}`);

      const xml = await response.text();
      if (Buffer.byteLength(xml) > MAX_FEED_BYTES) throw new Error("Feed exceeded the 5 MB response limit");
      const parsed = this.parser.parse(xml) as Record<string, unknown>;
      const { source, rawItems } = extractChannel(parsed);
      const items = rawItems.slice(0, 50).flatMap((item) => normalizeItem(item, source));

      const updatedAt = new Date().toISOString();
      const newItems = items.map((item) => ({ ...item, cachedAt: updatedAt }));
      const stored = boundNewsCache({
        version: 1,
        feedUrl: requestedFeedUrl,
        items: mergeNewsItems(newItems, cached.items),
        updatedAt
      });

      if (this.activeFeedUrl !== requestedFeedUrl) return toSnapshot(emptyNewsCache(this.activeFeedUrl));
      await this.store.write(stored);
      this.cachePrepared = true;
      if (this.activeFeedUrl !== requestedFeedUrl) return toSnapshot(emptyNewsCache(this.activeFeedUrl));
      return toSnapshot(stored);
    } catch (error) {
      const latest = boundNewsCache(await this.store.read());
      const safeCache = this.activeFeedUrl === requestedFeedUrl && latest.feedUrl === requestedFeedUrl
        ? latest
        : emptyNewsCache(this.activeFeedUrl ?? requestedFeedUrl);
      return {
        ...toSnapshot(safeCache),
        stale: true,
        error: error instanceof Error ? error.message : "News refresh failed"
      };
    }
  }
}

function emptyNewsCache(feedUrl: string | null = null): StoredNewsCache {
  return { version: 1, feedUrl, items: [], updatedAt: null };
}

function toSnapshot(cache: StoredNewsCache): NewsSnapshot {
  return {
    items: cache.items.map((item) => ({
      id: item.id,
      title: item.title,
      source: item.source,
      publishedAt: item.publishedAt,
      url: item.url,
      summary: item.summary
    })),
    updatedAt: cache.updatedAt,
    stale: cache.updatedAt === null
  };
}

function mergeNewsItems(
  incoming: StoredNewsCache["items"],
  cached: StoredNewsCache["items"]
): StoredNewsCache["items"] {
  const seen = new Set<string>();
  return [...incoming, ...cached].filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function boundNewsCache(cache: StoredNewsCache, now = Date.now()): StoredNewsCache {
  const cutoff = now - MAX_CACHE_AGE_MS;
  const seen = new Set<string>();
  const items = cache.items.filter((item) => {
    if (Date.parse(item.cachedAt) < cutoff || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  }).slice(0, MAX_CACHE_ITEMS);
  const bounded = { ...cache, items };
  if (serializedCacheBytes(bounded) <= MAX_CACHE_BYTES) return bounded;

  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (serializedCacheBytes({ ...bounded, items: items.slice(0, middle) }) <= MAX_CACHE_BYTES) low = middle;
    else high = middle - 1;
  }
  return { ...bounded, items: items.slice(0, low) };
}

function serializedCacheBytes(cache: StoredNewsCache): number {
  return Buffer.byteLength(`${JSON.stringify(cache, null, 2)}\n`, "utf8");
}

async function fetchNewsFeed(initialUrl: URL, dependencies: NewsServiceDependencies): Promise<Response> {
  const signal = AbortSignal.timeout(8000);
  let url = initialUrl;
  for (let redirectCount = 0; ; redirectCount += 1) {
    const hostname = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = await dependencies.lookup(hostname);
    if (addresses.length === 0 || addresses.some((entry) => !isPublicNewsHostname(entry.address))) {
      throw new Error("News feed hostname did not resolve exclusively to public addresses");
    }
    const response = await dependencies.request(url, addresses[0], signal);
    if (!REDIRECT_STATUSES.has(response.status)) return response;
    if (redirectCount >= MAX_REDIRECTS) throw new Error("News feed redirect limit exceeded");
    const location = response.headers.get("location");
    if (!location) throw new Error("News feed redirect did not include a destination");
    url = assertNewsFeedUrl(new URL(location, url).toString());
  }
}

function requestPinnedFeed(url: URL, pinned: NewsNetworkAddress, signal: AbortSignal): Promise<Response> {
  return new Promise((resolve, reject) => {
    const originalHostname = url.hostname.replace(/^\[|\]$/g, "");
    const request = httpsRequest({
      protocol: "https:",
      hostname: pinned.address,
      port: url.port || 443,
      path: `${url.pathname}${url.search}`,
      method: "GET",
      servername: isIP(originalHostname) === 0 ? originalHostname : undefined,
      rejectUnauthorized: true,
      headers: { Host: url.host, "User-Agent": "WallTouch/0.1 RSS Reader" },
      signal
    }, (incoming) => {
      const chunks: Buffer[] = [];
      let bytes = 0;
      incoming.on("data", (chunk: Buffer | Uint8Array | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        bytes += buffer.byteLength;
        if (bytes > MAX_FEED_BYTES) {
          request.destroy(new Error("Feed exceeded the 5 MB response limit"));
          return;
        }
        chunks.push(buffer);
      });
      incoming.once("error", reject);
      incoming.once("end", () => {
        const status = incoming.statusCode ?? 500;
        const headers = new Headers();
        for (const [name, rawValue] of Object.entries(incoming.headers)) {
          for (const value of Array.isArray(rawValue) ? rawValue : rawValue === undefined ? [] : [rawValue]) headers.append(name, value);
        }
        const body = [204, 205, 304].includes(status) ? null : Buffer.concat(chunks);
        resolve(new Response(body, { status, headers }));
      });
    });
    request.once("error", reject);
    request.end();
  });
}

function assertNewsFeedUrl(value: string): URL {
  const parsed = newsFeedUrlSchema.safeParse(value);
  if (!parsed.success) throw new Error("News feeds must use a credential-free public HTTPS URL");
  return new URL(parsed.data);
}

function extractChannel(parsed: Record<string, unknown>): { source: string; rawItems: unknown[] } {
  const rss = isRecord(parsed.rss) ? parsed.rss : null;
  const channel = rss && isRecord(rss.channel) ? rss.channel : null;
  const feed = isRecord(parsed.feed) ? parsed.feed : null;
  const root = channel ?? feed ?? {};
  const source = plainText(root.title) || "News";
  const candidate = channel ? root.item : root.entry;
  return { source, rawItems: Array.isArray(candidate) ? candidate : candidate ? [candidate] : [] };
}

function normalizeItem(value: unknown, source: string): NewsItem[] {
  if (!isRecord(value)) return [];
  const title = plainText(value.title).slice(0, 240);
  const url = extractLink(value.link);
  if (!title || !url) return [];
  const summary = stripMarkup(plainText(value.description) || plainText(value.summary) || plainText(value.content)).slice(0, 500);
  const publishedText = plainText(value.pubDate) || plainText(value.published) || plainText(value.updated);
  const published = publishedText ? new Date(publishedText) : null;
  return [{
    id: createHash("sha256").update(`${url}|${title}`).digest("hex").slice(0, 20),
    title,
    source,
    publishedAt: published && !Number.isNaN(published.getTime()) ? published.toISOString() : null,
    url,
    summary
  }];
}

function extractLink(value: unknown): string | null {
  const raw = typeof value === "string" ? value : isRecord(value) ? value["@_href"] : null;
  if (typeof raw !== "string") return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function plainText(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  if (isRecord(value) && typeof value["#text"] === "string") return value["#text"].trim();
  return "";
}

function stripMarkup(value: string): string {
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
