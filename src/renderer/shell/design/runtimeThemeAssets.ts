import type { ThemeAsset, ThemeManifest } from "../../../shared/themeManifest";
import type { VisualThemeId } from "../../../shared/themeContracts";
import manifestJson from "../../assets/themes/manifest.json";
import { ThemeAssetLoader, type DecodedThemeAsset, type LocalThemeAssetMap, type ThemeAssetLoaderLike } from "./themeAssetLoader";
import { runtimeAssetUrls } from "./runtimeThemeAssetUrls.generated";

export const installedRuntimeThemeIds = Object.freeze([
  "open-house", "gallery-two", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature",
  "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy", "living-canopy-cinematic", "aurora-falls-cinematic",
  "solstice", "orbital", "studio", "voltage", "stillwater", "playhouse", "regatta", "rainwild", "edition", "spellbound", "mixtape", "patchwork", "jarvis", "nightcap", "velvet"
] as const satisfies readonly VisualThemeId[]);

function mapFromManifest(manifest: ThemeManifest): LocalThemeAssetMap {
  const entries: Partial<Record<VisualThemeId, { id: string; relativePath: string; source: string }[]>> = {};
  for (const asset of manifest.assets) {
    if (!installedRuntimeThemeIds.includes(asset.themeId as (typeof installedRuntimeThemeIds)[number])) continue;
    if (asset.role === "fallback") continue;
    const source = `themes/${asset.relativePath}`;
    if (!(source in runtimeAssetUrls)) throw new Error(`Missing closed runtime URL for ${asset.relativePath}`);
    (entries[asset.themeId] ??= []).push({ id: asset.id, relativePath: asset.relativePath, source });
  }
  return Object.freeze(Object.fromEntries(Object.entries(entries).map(([theme, assets]) => [theme, Object.freeze(assets)]))) as LocalThemeAssetMap;
}

async function decodeBundledAsset(source: string, asset: ThemeAsset, signal?: AbortSignal): Promise<DecodedThemeAsset> {
  const bundledUrl = runtimeAssetUrls[source as keyof typeof runtimeAssetUrls];
  if (!bundledUrl) throw new Error(`Unregistered runtime theme source: ${source}`);
  let response: Response;
  try {
    response = await fetch(bundledUrl, { cache: "no-store", credentials: "omit", mode: "same-origin", signal });
  } catch (error) {
    throw new Error(signal?.aborted ? `Theme asset load aborted: ${asset.id}` : `Theme asset fetch failed: ${asset.id}`, { cause: error });
  }
  if (!response.ok) throw new Error(`Theme asset unavailable: ${asset.id}`);
  const blob = await response.blob();
  const bytes = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const sha256 = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(blob, { colorSpaceConversion: "default", imageOrientation: "none", premultiplyAlpha: "default" });
    return { width: bitmap.width, height: bitmap.height, bytes: bitmap.width * bitmap.height * 4, sha256, bitmap };
  }
  const objectUrl = URL.createObjectURL(blob);
  const image = new Image();
  image.decoding = "async";
  image.src = objectUrl;
  try {
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight, bytes: image.naturalWidth * image.naturalHeight * 4, sha256, image, objectUrl };
  } catch (error) {
    image.removeAttribute("src");
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

export function createRuntimeThemeAssetLoader(overrides: {
  readonly manifest?: unknown;
  readonly localAssets?: LocalThemeAssetMap;
  readonly decode?: (source: string, asset: ThemeAsset, signal?: AbortSignal) => Promise<DecodedThemeAsset>;
} = {}): ThemeAssetLoaderLike {
  const manifest = (overrides.manifest ?? manifestJson) as ThemeManifest;
  return new ThemeAssetLoader({
    manifest,
    localAssets: overrides.localAssets ?? mapFromManifest(manifest),
    decode: overrides.decode ?? decodeBundledAsset
  });
}
