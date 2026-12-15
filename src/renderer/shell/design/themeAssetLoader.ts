import { themeManifestSchema, type ThemeAsset } from "../../../shared/themeManifest";
import type { VisualThemeId } from "../../../shared/themeContracts";

export const CANDIDATE_DECODED_LIMIT = 64 * 1024 * 1024;
export const SWITCH_DECODED_LIMIT = 128 * 1024 * 1024;
export const CANDIDATE_DEADLINE_MS = 1_200;

export interface LocalThemeAsset {
  readonly id: string;
  readonly relativePath: string;
  readonly source: string;
}

export type LocalThemeAssetMap = Readonly<Partial<Record<VisualThemeId, readonly LocalThemeAsset[]>>>;

export interface DecodedThemeAsset {
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly sha256: string;
  readonly bitmap?: ImageBitmap;
  readonly image?: HTMLImageElement;
  readonly objectUrl?: string;
  readonly release?: () => void;
}

export type ThemeAssetSurface = Readonly<{
  id: string;
  role: ThemeAsset["role"];
  sha256: string;
  width: number;
  height: number;
} & (
  | { kind: "bitmap"; bitmap: ImageBitmap }
  | { kind: "image"; image: HTMLImageElement }
)>;

export interface ThemeAssetHandle {
  readonly theme: VisualThemeId;
  readonly decodedBytes: number;
  readonly sources: readonly string[];
  readonly surfaces: readonly ThemeAssetSurface[];
  readonly released: boolean;
  release(): void;
}

export interface ThemeLoadOptions {
  readonly currentDecodedBytes?: number;
}

export interface ThemeAssetLoaderLike {
  load(theme: VisualThemeId, options?: ThemeLoadOptions): Promise<ThemeAssetHandle>;
  cancel(): void;
  cacheBytes?(): number;
}

interface OwnedAsset {
  readonly decoded: DecodedThemeAsset;
  readonly source: string;
  readonly release: () => void;
}

interface ActiveLoad {
  readonly generation: number;
  readonly controller: AbortController;
  state: "loading" | "ready" | "failed";
  readonly decoded: OwnedAsset[];
  rejectCancellation?: (error: Error) => void;
}

const normalizedLocalPath = /^(?![/\\])(?![A-Za-z]:)(?!.*(?:^|[/\\])\.\.(?:[/\\]|$))(?!.*:\/\/)(?!.*\\)[A-Za-z0-9._/-]+$/;

function isSafeLocalPath(value: string): boolean {
  return normalizedLocalPath.test(value) && !value.split("/").some((part) => part === "" || part === "." || part === "..");
}

function releaseDecoded(decoded: DecodedThemeAsset, revokeObjectURL: (url: string) => void): () => void {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    decoded.bitmap?.close();
    if (decoded.image) {
      decoded.image.removeAttribute("src");
    }
    if (decoded.objectUrl) revokeObjectURL(decoded.objectUrl);
    decoded.release?.();
  };
}

function releaseAll(assets: readonly OwnedAsset[]): void {
  for (const asset of assets) asset.release();
}

export class ThemeAssetLoader implements ThemeAssetLoaderLike {
  private generation = 0;
  private active: ActiveLoad | null = null;

  constructor(private readonly deps: {
    readonly manifest: unknown;
    readonly localAssets: LocalThemeAssetMap;
    readonly decode: (source: string, asset: ThemeAsset, signal?: AbortSignal) => Promise<DecodedThemeAsset>;
    readonly revokeObjectURL?: (url: string) => void;
  }) {}

  cacheBytes(): number {
    // No compressed or decoded cache survives outside caller-owned handles.
    // Qualification reads the owner metric so it cannot substitute a constant.
    return 0;
  }

  cancel(): void {
    this.generation += 1;
    const active = this.active;
    if (!active || active.state !== "loading") return;
    active.state = "failed";
    releaseAll(active.decoded);
    active.rejectCancellation?.(new Error("Theme candidate cancelled"));
    active.controller.abort();
    this.active = null;
  }

  async load(theme: VisualThemeId, options: ThemeLoadOptions = {}): Promise<ThemeAssetHandle> {
    this.cancel();
    const generation = ++this.generation;
    const parsed = themeManifestSchema.safeParse(this.deps.manifest);
    if (!parsed.success) throw new Error("Invalid theme manifest");

    const assetIds = new Set<string>();
    const assetPaths = new Set<string>();
    for (const asset of parsed.data.assets) {
      if (assetIds.has(asset.id)) throw new Error(`Duplicate theme asset ID: ${asset.id}`);
      if (assetPaths.has(asset.relativePath)) throw new Error(`Duplicate theme asset path: ${asset.relativePath}`);
      assetIds.add(asset.id);
      assetPaths.add(asset.relativePath);
    }

    const declared = parsed.data.assets.filter((asset) => asset.themeId === theme && asset.role !== "fallback");
    if (!declared.length) throw new Error("Missing theme candidate");
    const local = this.deps.localAssets[theme];
    if (!local) throw new Error("Missing build-owned local theme map");
    if (local.length !== declared.length) throw new Error("Unexpected local theme asset");

    const localById = new Map<string, LocalThemeAsset>();
    const localPaths = new Set<string>();
    for (const entry of local) {
      if (localById.has(entry.id) || localPaths.has(entry.relativePath)) throw new Error("Duplicate local theme asset");
      if (!isSafeLocalPath(entry.relativePath) || !isSafeLocalPath(entry.source)) throw new Error("Unsafe local theme asset path");
      localById.set(entry.id, entry);
      localPaths.add(entry.relativePath);
    }

    const resolved = declared.map((asset) => {
      const entry = localById.get(asset.id);
      if (!entry || entry.relativePath !== asset.relativePath) throw new Error(`Missing exact local theme asset: ${asset.id}`);
      return { asset, source: entry.source };
    });
    if (resolved.some(({ asset }) => !isSafeLocalPath(asset.relativePath))) throw new Error("Unsafe theme asset path");
    if (resolved.filter(({ asset }) => asset.role === "basePlate").length > 1) throw new Error("Theme candidate has multiple base plates");

    const candidateBytes = resolved.reduce((total, { asset }) => total + asset.decodedBytes, 0);
    const currentBytes = options.currentDecodedBytes ?? 0;
    if (!Number.isSafeInteger(currentBytes) || currentBytes < 0) throw new Error("Invalid current decoded residency");
    if (candidateBytes > CANDIDATE_DECODED_LIMIT) throw new Error("Theme candidate exceeds decoded budget");
    if (candidateBytes + currentBytes > SWITCH_DECODED_LIMIT) throw new Error("Theme switch exceeds decoded residency budget");

    const record: ActiveLoad = { generation, controller: new AbortController(), state: "loading", decoded: [] };
    this.active = record;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancellation = new Promise<never>((_, reject) => { record.rejectCancellation = reject; });
    const deadline = new Promise<never>((_, reject) => {
      timer = globalThis.setTimeout(() => {
        if (record.state !== "loading") return;
        record.state = "failed";
        releaseAll(record.decoded);
        reject(new Error("Theme candidate deadline exceeded"));
        record.controller.abort();
      }, CANDIDATE_DEADLINE_MS);
    });

    const decodeAll = Promise.all(resolved.map(async ({ asset, source }) => {
      const decoded = await this.deps.decode(source, asset, record.controller.signal);
      const owned: OwnedAsset = {
        decoded,
        source,
        release: releaseDecoded(decoded, this.deps.revokeObjectURL ?? ((url) => URL.revokeObjectURL(url)))
      };
      if (record.state !== "loading" || generation !== this.generation) {
        owned.release();
        throw new Error("Theme candidate cancelled");
      }
      if (decoded.width !== asset.width || decoded.height !== asset.height || !Number.isSafeInteger(decoded.bytes) || decoded.bytes < 0 || decoded.bytes > asset.decodedBytes) {
        owned.release();
        throw new Error("Theme asset decode mismatch");
      }
      if (decoded.sha256 !== asset.sha256) {
        owned.release();
        throw new Error("Theme asset hash mismatch");
      }
      if ((!decoded.bitmap && !decoded.image) || (decoded.bitmap && decoded.image)) {
        owned.release();
        throw new Error("Theme asset decode must expose exactly one paintable surface");
      }
      record.decoded.push(owned);
      return owned;
    }));

    try {
      const owned = await Promise.race([decodeAll, deadline, cancellation]);
      if (record.state !== "loading" || generation !== this.generation) {
        releaseAll(owned);
        throw new Error("Theme candidate cancelled");
      }
      const actualBytes = owned.reduce((total, item) => total + item.decoded.bytes, 0);
      if (actualBytes > CANDIDATE_DECODED_LIMIT || actualBytes + currentBytes > SWITCH_DECODED_LIMIT) {
        releaseAll(owned);
        throw new Error("Decoded theme assets exceed residency budget");
      }
      record.state = "ready";
      if (this.active === record) this.active = null;
      let assets: OwnedAsset[] | null = owned;
      let released = false;
      return {
        theme,
        decodedBytes: actualBytes,
        sources: Object.freeze(owned.map((item) => item.source)),
        surfaces: Object.freeze(owned.map((item, index): ThemeAssetSurface => {
          const asset = resolved[index].asset;
          if (item.decoded.image) {
            item.decoded.image.alt = "";
            item.decoded.image.draggable = false;
            item.decoded.image.classList.add("theme-retained-image");
          }
          return item.decoded.bitmap
            ? Object.freeze({ id: asset.id, role: asset.role, sha256: item.decoded.sha256, width: asset.width, height: asset.height, kind: "bitmap", bitmap: item.decoded.bitmap })
            : Object.freeze({ id: asset.id, role: asset.role, sha256: item.decoded.sha256, width: asset.width, height: asset.height, kind: "image", image: item.decoded.image! });
        })),
        get released() { return released; },
        release: () => {
          if (released) return;
          released = true;
          if (assets) releaseAll(assets);
          assets = null;
        }
      };
    } catch (error) {
      if (record.state === "loading") record.state = "failed";
      record.controller.abort();
      releaseAll(record.decoded);
      if (this.active === record) this.active = null;
      throw error;
    } finally {
      if (timer !== undefined) globalThis.clearTimeout(timer);
      record.rejectCancellation = undefined;
    }
  }
}
