import { createHash } from "node:crypto";
import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import writeFileAtomic from "write-file-atomic";

const defaultMaxEntryBytes = 8 * 1024 * 1024;
const defaultMaxTotalBytes = 20 * 1024 * 1024;
const capabilityPattern = /^walltouch-media:\/\/spotify\/([a-f0-9]{64})$/;

interface ArtworkEntry {
  readonly capability: string;
  readonly filePath: string;
  readonly contentType: string;
  readonly size: number;
  readonly sourceUrl: string;
  readonly etag: string | null;
  expiresAtMs: number;
  lastUsedAtMs: number;
}

export interface SpotifyArtworkCacheOptions {
  readonly directoryPath: string;
  readonly request: (url: string, init: RequestInit) => Promise<Response>;
  readonly now?: () => number;
  readonly maxEntryBytes?: number;
  readonly maxTotalBytes?: number;
}

export interface SpotifyArtworkPayload {
  readonly bytes: Buffer;
  readonly contentType: string;
}

/** Bounded, capability-addressed cache that never exposes provider artwork URLs. */
export class SpotifyArtworkCache {
  private readonly entries = new Map<string, ArtworkEntry>();
  private readonly now: () => number;
  private readonly maxEntryBytes: number;
  private readonly maxTotalBytes: number;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly options: SpotifyArtworkCacheOptions) {
    this.now = options.now ?? Date.now;
    this.maxEntryBytes = options.maxEntryBytes ?? defaultMaxEntryBytes;
    this.maxTotalBytes = options.maxTotalBytes ?? defaultMaxTotalBytes;
  }

  register(sourceUrl: string, signal: AbortSignal): Promise<string | null> {
    return this.serialize(async () => {
      signal.throwIfAborted();
      const parsedUrl = parseArtworkUrl(sourceUrl);
      if (!parsedUrl) return null;
      const hash = createHash("sha256").update(parsedUrl.toString()).digest("hex");
      const capability = `walltouch-media://spotify/${hash}`;
      const existing = this.entries.get(hash);
      if (existing && existing.expiresAtMs > this.now()) {
        existing.lastUsedAtMs = this.now();
        return capability;
      }

      const headers = new Headers();
      if (existing?.etag) headers.set("if-none-match", existing.etag);
      const response = await this.options.request(parsedUrl.toString(), {
        method: "GET",
        headers,
        redirect: "error",
        signal
      });
      signal.throwIfAborted();
      if (response.status === 304 && existing) {
        existing.expiresAtMs = expiryFrom(response.headers, this.now());
        existing.lastUsedAtMs = this.now();
        return capability;
      }
      if (!response.ok) return null;
      const contentType = normalizeContentType(response.headers.get("content-type"));
      if (!contentType) return null;
      const declaredLength = Number(response.headers.get("content-length"));
      if (Number.isFinite(declaredLength) && declaredLength > this.maxEntryBytes) return null;
      const bytes = Buffer.from(await response.arrayBuffer());
      signal.throwIfAborted();
      if (bytes.byteLength === 0 || bytes.byteLength > this.maxEntryBytes) return null;

      await mkdir(this.options.directoryPath, { recursive: true });
      const filePath = join(this.options.directoryPath, `${hash}.bin`);
      await this.evictUntilFits(bytes.byteLength, hash);
      await writeFileAtomic(filePath, bytes, { fsync: true });
      this.entries.set(hash, {
        capability,
        filePath,
        contentType,
        size: bytes.byteLength,
        sourceUrl: parsedUrl.toString(),
        etag: boundedHeader(response.headers.get("etag")),
        expiresAtMs: expiryFrom(response.headers, this.now()),
        lastUsedAtMs: this.now()
      });
      // Account for committed bytes even if the caller cancelled during storage.
      signal.throwIfAborted();
      return capability;
    }).catch(() => {
      // Artwork is optional: CDN/body/cache failures must not discard valid
      // playback metadata. Leave failures uncached so later polls can retry.
      signal.throwIfAborted();
      return null;
    });
  }

  async read(capability: string): Promise<SpotifyArtworkPayload | null> {
    await this.queue;
    const match = capability.match(capabilityPattern);
    if (!match) return null;
    const entry = this.entries.get(match[1]!);
    if (!entry) return null;
    try {
      const bytes = await readFile(entry.filePath);
      if (bytes.byteLength !== entry.size || bytes.byteLength > this.maxEntryBytes) return null;
      entry.lastUsedAtMs = this.now();
      return { bytes: Buffer.from(bytes), contentType: entry.contentType };
    } catch {
      this.entries.delete(match[1]!);
      return null;
    }
  }

  deleteAll(): Promise<void> {
    return this.serialize(async () => {
      this.entries.clear();
      await rm(this.options.directoryPath, { recursive: true, force: true });
    });
  }

  private async evictUntilFits(incomingBytes: number, replacementHash: string): Promise<void> {
    const replacing = this.entries.get(replacementHash);
    let total = [...this.entries.values()].reduce((sum, entry) => sum + entry.size, 0) - (replacing?.size ?? 0);
    if (replacing) {
      await rm(replacing.filePath, { force: true });
      this.entries.delete(replacementHash);
    }
    const oldestFirst = [...this.entries.entries()].sort((a, b) => a[1].lastUsedAtMs - b[1].lastUsedAtMs);
    for (const [hash, entry] of oldestFirst) {
      if (total + incomingBytes <= this.maxTotalBytes) break;
      await rm(entry.filePath, { force: true });
      this.entries.delete(hash);
      total -= entry.size;
    }
    if (incomingBytes > this.maxTotalBytes) throw new Error("Spotify artwork exceeds the total cache budget");
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation, operation);
    this.queue = next.then(() => undefined, () => undefined);
    return next;
  }
}

function parseArtworkUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    const approvedHost = hostname === "i.scdn.co"
      || hostname.endsWith(".scdn.co")
      || hostname === "spotifycdn.com"
      || hostname.endsWith(".spotifycdn.com");
    if (url.protocol !== "https:" || !approvedHost || url.username || url.password || url.port) return null;
    return url;
  } catch {
    return null;
  }
}

function normalizeContentType(value: string | null): string | null {
  const contentType = value?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return ["image/jpeg", "image/png", "image/webp"].includes(contentType) ? contentType : null;
}

function boundedHeader(value: string | null): string | null {
  return value && value.length <= 512 ? value : null;
}

function expiryFrom(headers: Headers, nowMs: number): number {
  const cacheControl = headers.get("cache-control") ?? "";
  const match = cacheControl.match(/(?:^|,)\s*max-age=(\d+)\b/i);
  if (!match) return nowMs;
  const seconds = Math.min(Number(match[1]), 86_400);
  return nowMs + seconds * 1_000;
}
