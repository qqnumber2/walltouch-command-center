import { createHash } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import writeFileAtomic from "write-file-atomic";
import { z } from "zod";
import { recipeSchema, type Recipe, type RecipeImageResult } from "../shared/contracts";

const DEFAULT_MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const DEFAULT_MAX_METADATA_BYTES = 1024 * 1024;
const DEFAULT_MAX_TOTAL_BYTES = 64 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 4;
const IMAGE_CONTENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

const cacheEntrySchema = z.strictObject({
  recipeId: z.string().min(1).max(80),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  filename: z.string().regex(/^[a-f0-9]{64}\.bin$/),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]),
  size: z.number().int().positive(),
  source: z.literal("google-first"),
  imageKey: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  lastUsedAtMs: z.number().int().nonnegative()
});

const cacheManifestSchema = z.strictObject({
  version: z.literal(1),
  entries: z.array(cacheEntrySchema).max(500),
  // Owner choices outlive cached bytes and never fall back to a new first result.
  choices: z.array(z.strictObject({
    recipeId: z.string().min(1).max(80),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    imageKey: z.string().regex(/^[a-f0-9]{64}$/),
    sourceUrl: z.string().url().max(4096)
  })).max(500).default([])
});

type CacheEntry = z.infer<typeof cacheEntrySchema>;
type CacheManifest = z.infer<typeof cacheManifestSchema>;

export type RecipeImageLoadResult =
  | {
    readonly status: "ready";
    readonly source: "google-first";
    readonly bytes: Buffer;
    readonly contentType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  }
  | Exclude<RecipeImageResult, { status: "ready" }>;

export interface RecipeImageServiceOptions {
  readonly directoryPath: string;
  readonly getApiKey: () => string | null | undefined | Promise<string | null | undefined>;
  readonly request: (input: string | URL, init: RequestInit) => Promise<Response>;
  readonly readImageSize: (bytes: Buffer, contentType: ImagePayload["contentType"]) => { width: number; height: number } | null | Promise<{ width: number; height: number } | null>;
  readonly lookupHost?: (hostname: string) => Promise<readonly string[]>;
  readonly now?: () => number;
  readonly maxImageBytes?: number;
  readonly maxMetadataBytes?: number;
  readonly maxTotalBytes?: number;
  readonly timeoutMs?: number;
}

interface ImagePayload {
  readonly bytes: Buffer;
  readonly contentType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  readonly imageKey?: string;
  readonly sourceUrl?: string;
}

/** Main-process-only Google-first recipe artwork resolver with a bounded durable cache. */
export class RecipeImageService {
  private readonly manifestPath: string;
  private readonly lookupHost: (hostname: string) => Promise<readonly string[]>;
  private readonly now: () => number;
  private readonly maxImageBytes: number;
  private readonly maxMetadataBytes: number;
  private readonly maxTotalBytes: number;
  private readonly timeoutMs: number;
  private manifest: CacheManifest | null = null;
  private queue: Promise<void> = Promise.resolve();
  private readonly previews = new Map<string, { fingerprint: string; payload: ImagePayload }>();

  constructor(private readonly options: RecipeImageServiceOptions) {
    this.manifestPath = join(options.directoryPath, "manifest.json");
    this.lookupHost = options.lookupHost ?? lookupPublicAddresses;
    this.now = options.now ?? Date.now;
    this.maxImageBytes = options.maxImageBytes ?? DEFAULT_MAX_IMAGE_BYTES;
    this.maxMetadataBytes = options.maxMetadataBytes ?? DEFAULT_MAX_METADATA_BYTES;
    this.maxTotalBytes = options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
    this.timeoutMs = Math.max(1, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  }

  load(recipe: Pick<Recipe, "id" | "title">, signal = new AbortController().signal): Promise<RecipeImageLoadResult> {
    const timeoutController = new AbortController();
    const timeout = globalThis.setTimeout(() => timeoutController.abort(new DOMException("Recipe image lookup timed out", "TimeoutError")), this.timeoutMs);
    const operationSignal = AbortSignal.any([signal, timeoutController.signal]);
    const operation = this.serialize<RecipeImageLoadResult>(async () => {
      try {
        return await this.loadWithinDeadline(recipe, operationSignal);
      } catch (error) {
        if (signal.aborted) {
          throwIfAborted(signal, error);
        }
        if (timeoutController.signal.aborted) return { status: "provider-unavailable" };
        throw error;
      }
    });
    return operation.finally(() => globalThis.clearTimeout(timeout));
  }

  preview(recipe: Pick<Recipe, "id" | "title">, signal = new AbortController().signal): Promise<RecipeImageLoadResult> {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]);
    return this.serialize(async () => {
      try {
        const manifest = await this.readManifest();
        const accepted = manifest.entries.find(entry => entry.recipeId === recipe.id);
        const old = accepted ? await this.readCached(accepted) : null;
        const previous = this.previews.get(recipe.id);
        this.previews.delete(recipe.id);
        const excluded = [old?.bytes, previous?.payload.bytes].filter((bytes): bytes is Buffer => !!bytes);
        const excludedKeys = [old?.imageKey, previous?.payload.imageKey].filter((key): key is string => !!key);
        const payload = await this.loadGoogleFirst(recipe.title, deadline, excluded, excludedKeys);
        throwIfAborted(deadline);
        if (!("bytes" in payload)) return payload;
        // Keep previews bounded separately; accepted cache entries remain untouched.
        while (this.previews.size >= 8) this.previews.delete(this.previews.keys().next().value!);
        this.previews.set(recipe.id, { fingerprint: recipeFingerprint(recipe), payload });
        return { status: "ready", source: "google-first", ...payload };
      } catch (error) {
        if (signal.aborted) throwIfAborted(signal, error);
        return { status: "provider-unavailable" };
      }
    });
  }

  accept(recipe: Pick<Recipe, "id" | "title">): Promise<RecipeImageLoadResult> {
    return this.serialize(async () => {
      const preview = this.previews.get(recipe.id);
      if (!preview || preview.fingerprint !== recipeFingerprint(recipe)) return { status: "no-image" };
      const result = await this.cacheReady(recipe.id, preview.fingerprint, preview.payload, true);
      if (result.status === "ready") this.previews.delete(recipe.id);
      return result;
    });
  }

  discard(recipe: Pick<Recipe, "id" | "title">): Promise<RecipeImageLoadResult> {
    return this.serialize(async () => {
      this.previews.delete(recipe.id);
      const manifest = await this.readManifest();
      const accepted = manifest.entries.find(entry => entry.recipeId === recipe.id && entry.fingerprint === recipeFingerprint(recipe));
      const payload = accepted ? await this.readCached(accepted) : null;
      return payload ? { status: "ready", source: "google-first", ...payload } : { status: "no-image" };
    });
  }

  prune(rawRecipes: readonly Pick<Recipe, "id" | "title">[]): Promise<void> {
    const recipes = z.array(recipeSchema.pick({ id: true, title: true })).max(500).parse(rawRecipes);
    return this.serialize(async () => {
      const manifest = await this.readManifest();
      const current = new Map(recipes.map(recipe => [recipe.id, recipeFingerprint(recipe)]));
      const retained = (entry: { recipeId: string; fingerprint: string }): boolean => current.get(entry.recipeId) === entry.fingerprint;
      const removed = manifest.entries.filter(entry => !retained(entry));
      const choices = manifest.choices.filter(retained);
      if (removed.length || choices.length !== manifest.choices.length) {
        this.manifest = { ...manifest, entries: manifest.entries.filter(retained), choices };
        try { await this.writeManifest(); }
        catch (error) { this.manifest = manifest; throw error; }
        for (const entry of removed) await rm(join(this.options.directoryPath, entry.filename), { force: true }).catch(() => undefined);
      }
      for (const [id, preview] of this.previews) {
        if (current.get(id) !== preview.fingerprint) this.previews.delete(id);
      }
    });
  }

  private async loadWithinDeadline(recipe: Pick<Recipe, "id" | "title">, signal: AbortSignal): Promise<RecipeImageLoadResult> {
    throwIfAborted(signal);
    const manifest = await this.readManifest();
    const fingerprint = recipeFingerprint(recipe);
    const cached = manifest.entries.find((entry) => entry.recipeId === recipe.id);
    if (cached?.fingerprint === fingerprint) {
      const payload = await this.readCached(cached);
      if (payload) {
        cached.lastUsedAtMs = this.now();
        await this.writeManifest();
        return { status: "ready", source: cached.source, ...payload };
      }
    }
    if (cached) await this.removeEntry(cached);

    const choice = manifest.choices.find(entry => entry.recipeId === recipe.id && entry.fingerprint === fingerprint);
    if (choice) {
      const restored = await this.fetchImage(choice.sourceUrl, signal);
      if (!restored) return { status: "image-unavailable" };
      return this.cacheReady(recipe.id, fingerprint, { ...restored, imageKey: choice.imageKey, sourceUrl: choice.sourceUrl }, true);
    }

    const google = await this.loadGoogleFirst(recipe.title, signal);
    if ("bytes" in google) return this.cacheReady(recipe.id, fingerprint, google);
    await this.writeManifest();
    return google;
  }

  private async loadGoogleFirst(title: string, signal: AbortSignal, excluded?: readonly Buffer[], excludedKeys: readonly string[] = []): Promise<
    ImagePayload | Exclude<RecipeImageResult, { status: "ready" }>
  > {
    try {
      const apiKey = (await awaitDependency(() => this.options.getApiKey(), signal))?.trim();
      throwIfAborted(signal);
      if (!apiKey) return { status: "missing-key" };
      const url = new URL("https://serpapi.com/search.json");
      url.searchParams.set("engine", "google_images");
      url.searchParams.set("q", title);
      url.searchParams.set("api_key", apiKey);
      const response = await this.options.request(url, {
        method: "GET",
        redirect: "error",
        signal,
        headers: { accept: "application/json" }
      });
      if (response.status === 401 || response.status === 403) return { status: "invalid-key" };
      if (response.status === 429) return { status: "rate-limited" };
      if (!response.ok || normalizeContentType(response.headers.get("content-type")) !== "application/json") {
        return { status: "provider-unavailable" };
      }
      const bytes = await readBounded(response, this.maxMetadataBytes, signal);
      if (!bytes) return { status: "provider-unavailable" };
      const parsed = JSON.parse(bytes.toString("utf8")) as unknown;
      const results = googleImages(parsed).slice(0, excluded ? 20 : 1);
      if (!results.length) return { status: "no-image" };
      for (const result of results) {
        const imageKey = createHash("sha256").update(result.original ?? result.thumbnail!).digest("hex");
        if (excludedKeys.includes(imageKey)) continue;
        for (const candidate of [result.original, result.thumbnail]) {
          if (!candidate) continue;
          const image = await this.fetchImage(candidate, signal);
          if (!image) continue;
          // An original matching the accepted bytes also excludes its thumbnail.
          if (excluded?.some(bytes => bytes.equals(image.bytes))) break;
          if (await this.isSuitableSearchImage(image, signal)) return { ...image, imageKey, sourceUrl: candidate };
        }
      }
      return { status: "image-unavailable" };
    } catch (error) {
      throwIfAborted(signal, error);
      return { status: "provider-unavailable" };
    }
  }

  private fetchImage(url: string, signal: AbortSignal): Promise<ImagePayload | null> {
    return this.fetchPublicResource(url, IMAGE_CONTENT_TYPES, this.maxImageBytes, signal).then((value) => value
      ? { bytes: value.bytes, contentType: value.contentType as ImagePayload["contentType"] }
      : null);
  }

  // Only new search candidates are screened; cached artwork and kept source URLs remain authoritative.
  private async isSuitableSearchImage(image: ImagePayload, signal: AbortSignal): Promise<boolean> {
    try {
      const size = await awaitDependency(() => this.options.readImageSize(image.bytes, image.contentType), signal);
      return !!size && Number.isFinite(size.width) && Number.isFinite(size.height)
        && Math.max(size.width, size.height) >= 640 && Math.min(size.width, size.height) >= 360;
    } catch (error) {
      throwIfAborted(signal, error);
      return false;
    }
  }

  private async fetchPublicResource(
    rawUrl: string,
    allowedContentTypes: ReadonlySet<string>,
    maxBytes: number,
    signal: AbortSignal
  ): Promise<{ bytes: Buffer; contentType: string } | null> {
    let current: URL;
    try {
      current = new URL(rawUrl);
    } catch {
      return null;
    }

    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
      throwIfAborted(signal);
      if (!await isPublicHttpsUrl(current, this.lookupHost, signal)) return null;
      throwIfAborted(signal);
      let response: Response;
      try {
        response = await this.options.request(current, {
          method: "GET",
          redirect: "manual",
          signal,
          headers: { accept: [...allowedContentTypes].join(", ") }
        });
      } catch (error) {
        throwIfAborted(signal, error);
        return null;
      }

      if (isRedirect(response.status)) {
        const location = response.headers.get("location");
        if (!location || redirectCount === MAX_REDIRECTS) return null;
        try {
          current = new URL(location, current);
        } catch {
          return null;
        }
        continue;
      }
      if (!response.ok) return null;
      const contentType = normalizeContentType(response.headers.get("content-type"));
      if (!contentType || !allowedContentTypes.has(contentType)) return null;
      const bytes = await readBounded(response, maxBytes, signal);
      return bytes ? { bytes, contentType } : null;
    }
    return null;
  }

  private async cacheReady(
    recipeId: string,
    fingerprint: string,
    payload: ImagePayload,
    keepChoice = false
  ): Promise<RecipeImageLoadResult> {
    if (keepChoice && (!payload.imageKey || !payload.sourceUrl
      || this.manifest!.choices.filter(choice => choice.recipeId !== recipeId).length >= 500)) return { status: "error" };
    const filename = `${createHash("sha256").update(`${recipeId}\0${fingerprint}`).update(payload.bytes).digest("hex")}.bin`;
    await mkdir(this.options.directoryPath, { recursive: true });
    if (!await this.evictUntilFits(payload.bytes.byteLength, recipeId)) {
      return keepChoice ? { status: "error" } : { status: "ready", source: "google-first", ...payload };
    }
    await writeFileAtomic(join(this.options.directoryPath, filename), payload.bytes, { fsync: true });
    const previous = this.manifest!.entries;
    const previousChoices = this.manifest!.choices;
    const replaced = previous.filter(entry => entry.recipeId === recipeId);
    this.manifest!.entries = previous.filter(entry => entry.recipeId !== recipeId);
    this.manifest!.entries.push({
      recipeId,
      fingerprint,
      filename,
      contentType: payload.contentType,
      size: payload.bytes.byteLength,
      source: "google-first",
      ...(payload.imageKey ? { imageKey: payload.imageKey } : {}),
      lastUsedAtMs: this.now()
    });
    if (keepChoice) this.manifest!.choices = [
      ...previousChoices.filter(choice => choice.recipeId !== recipeId),
      { recipeId, fingerprint, imageKey: payload.imageKey!, sourceUrl: payload.sourceUrl! }
    ];
    try {
      await this.writeManifest();
    } catch (error) {
      this.manifest!.entries = previous;
      this.manifest!.choices = previousChoices;
      throw error;
    }
    for (const entry of replaced) {
      if (entry.filename !== filename) await rm(join(this.options.directoryPath, entry.filename), { force: true }).catch(() => undefined);
    }
    return { status: "ready", source: "google-first", ...payload };
  }

  private async readManifest(): Promise<CacheManifest> {
    if (this.manifest) return this.manifest;
    try {
      this.manifest = cacheManifestSchema.parse(JSON.parse(await readFile(this.manifestPath, "utf8")));
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
        throw new Error("Recipe image choices are unavailable and have not been changed.", { cause: error });
      }
      this.manifest = { version: 1, entries: [], choices: [] };
    }
    return this.manifest;
  }

  private async readCached(entry: CacheEntry): Promise<ImagePayload | null> {
    try {
      const bytes = await readFile(join(this.options.directoryPath, entry.filename));
      if (bytes.byteLength !== entry.size || bytes.byteLength > this.maxImageBytes) return null;
      return { bytes: Buffer.from(bytes), contentType: entry.contentType, ...(entry.imageKey ? { imageKey: entry.imageKey } : {}) };
    } catch {
      return null;
    }
  }

  private async removeEntry(entry: CacheEntry): Promise<void> {
    this.manifest!.entries = this.manifest!.entries.filter((candidate) => candidate !== entry);
    await rm(join(this.options.directoryPath, entry.filename), { force: true });
  }

  private async evictUntilFits(incomingBytes: number, replacingId: string): Promise<boolean> {
    const oldestFirst = this.manifest!.entries.filter(entry => entry.recipeId !== replacingId).sort((left, right) => left.lastUsedAtMs - right.lastUsedAtMs);
    const pinned = new Set(this.manifest!.choices.map(choice => `${choice.recipeId}\0${choice.fingerprint}`));
    const isPinned = (entry: CacheEntry): boolean => pinned.has(`${entry.recipeId}\0${entry.fingerprint}`);
    const pinnedEntries = oldestFirst.filter(isPinned);
    if (pinnedEntries.reduce((sum, entry) => sum + entry.size, 0) + incomingBytes > this.maxTotalBytes || pinnedEntries.length >= 500) return false;
    let totalBytes = oldestFirst.reduce((sum, entry) => sum + entry.size, 0);
    let count = oldestFirst.length;
    for (const entry of oldestFirst) {
      if (totalBytes + incomingBytes <= this.maxTotalBytes && count < 500) break;
      if (isPinned(entry)) continue;
      await this.removeEntry(entry);
      totalBytes -= entry.size;
      count -= 1;
    }
    return true;
  }

  private async writeManifest(): Promise<void> {
    if (!this.manifest) return;
    await mkdir(this.options.directoryPath, { recursive: true });
    await writeFileAtomic(this.manifestPath, `${JSON.stringify(cacheManifestSchema.parse(this.manifest))}\n`, { encoding: "utf8", fsync: true });
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation, operation);
    this.queue = next.then(() => undefined, () => undefined);
    return next;
  }
}

function recipeFingerprint(recipe: Pick<Recipe, "title">): string {
  return createHash("sha256").update(recipe.title).digest("hex");
}

function googleImages(value: unknown): { original: string | null; thumbnail: string | null }[] {
  if (!value || typeof value !== "object" || !("images_results" in value)) return [];
  const results = (value as { images_results?: unknown }).images_results;
  if (!Array.isArray(results)) return [];
  return results.slice(0, 20).flatMap(result => {
    if (!result || typeof result !== "object") return [];
    const first = result as { original?: unknown; thumbnail?: unknown };
    const original = typeof first.original === "string" && first.original.length <= 4096 ? first.original : null;
    const thumbnail = typeof first.thumbnail === "string" && first.thumbnail.length <= 4096 ? first.thumbnail : null;
    return original || thumbnail ? [{ original, thumbnail }] : [];
  });
}

async function readBounded(response: Response, maxBytes: number, signal: AbortSignal): Promise<Buffer | null> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) return null;
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    throwIfAborted(signal);
    const { done, value } = await readChunk(reader, signal);
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  if (total === 0) return null;
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), total);
}

function readChunk(reader: ReadableStreamDefaultReader<Uint8Array>, signal: AbortSignal): Promise<ReadableStreamReadResult<Uint8Array>> {
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      void reader.cancel(signal.reason).catch(() => undefined);
      reject(signal.reason instanceof Error ? signal.reason : new DOMException("The operation was aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    void reader.read().then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

function normalizeContentType(value: string | null): string | null {
  const normalized = value?.split(";", 1)[0]?.trim().toLowerCase();
  return normalized || null;
}

function isRedirect(status: number): boolean {
  return [301, 302, 303, 307, 308].includes(status);
}

async function isPublicHttpsUrl(url: URL, lookupHost: (hostname: string) => Promise<readonly string[]>, signal: AbortSignal): Promise<boolean> {
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) return false;
  if (isIP(hostname)) return isPublicAddress(hostname);
  try {
    const addresses = await awaitDependency(() => lookupHost(hostname), signal);
    return addresses.length > 0 && addresses.every(isPublicAddress);
  } catch (error) {
    throwIfAborted(signal, error);
    return false;
  }
}

/** Bounds read-only dependencies that cannot themselves accept an AbortSignal. */
async function awaitDependency<T>(operation: () => T | Promise<T>, signal: AbortSignal): Promise<T> {
  throwIfAborted(signal);
  const value = await new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      signal.removeEventListener("abort", onAbort);
      reject(signal.reason instanceof Error ? signal.reason : new DOMException("The operation was aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    // Both handlers remain attached after cancellation, observing any late rejection.
    void Promise.resolve().then(() => {
      throwIfAborted(signal);
      return operation();
    }).then((result) => {
      signal.removeEventListener("abort", onAbort);
      resolve(result);
    }, (error: unknown) => {
      signal.removeEventListener("abort", onAbort);
      reject(error);
    });
  });
  throwIfAborted(signal);
  return value;
}

function isPublicAddress(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, "");
  const version = isIP(normalized);
  if (version === 4) {
    const parts = normalized.split(".").map(Number);
    const [a, b] = parts;
    return !(a === 0
      || a === 10
      || a === 127
      || (a === 100 && b! >= 64 && b! <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b! >= 16 && b! <= 31)
      || (a === 192 && (b === 0 || b === 168))
      || (a === 198 && (b === 18 || b === 19 || b === 51))
      || (a === 203 && b === 0)
      || a! >= 224);
  }
  if (version === 6) {
    const mapped = ipv4MappedAddress(normalized);
    if (mapped) return isPublicAddress(mapped);
    return !(normalized === "::" || normalized === "::1"
      || /^(?:fc|fd)/.test(normalized)
      || /^fe[89ab]/.test(normalized)
      || /^ff/.test(normalized)
      || normalized.startsWith("2001:db8:"));
  }
  return false;
}

function ipv4MappedAddress(address: string): string | null {
  const prefix = "::ffff:";
  if (!address.startsWith(prefix)) return null;
  const tail = address.slice(prefix.length);
  if (isIP(tail) === 4) return tail;
  const hextets = tail.split(":");
  if (hextets.length !== 2 || hextets.some((part) => !/^[a-f0-9]{1,4}$/.test(part))) return null;
  const high = Number.parseInt(hextets[0]!, 16);
  const low = Number.parseInt(hextets[1]!, 16);
  return `${high >>> 8}.${high & 0xff}.${low >>> 8}.${low & 0xff}`;
}

async function lookupPublicAddresses(hostname: string): Promise<readonly string[]> {
  return (await dnsLookup(hostname, { all: true, verbatim: true })).map((entry) => entry.address);
}

function throwIfAborted(signal: AbortSignal, caught?: unknown): void {
  if (!signal.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  if (caught instanceof Error && caught.name === "AbortError") throw caught;
  throw new DOMException("The operation was aborted", "AbortError");
}
