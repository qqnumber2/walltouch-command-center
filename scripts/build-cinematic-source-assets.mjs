import { mkdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import sharp from "sharp";
import { EXPECTED_GENERATION_INPUTS, validateSourceInputManifest } from "./validate-theme-assets.mjs";

const projectRoot = path.resolve(import.meta.dirname, "..");
const assetsRoot = path.join(projectRoot, "src", "renderer", "assets", "themes");
const sourceInputRoot = path.join(projectRoot, "docs", "theme-art", "source-inputs");
const sourceManifest = JSON.parse(await readFile(path.join(sourceInputRoot, "SOURCE_INPUT_MANIFEST.json"), "utf8"));
const sourceInputs = validateSourceInputManifest(sourceManifest, EXPECTED_GENERATION_INPUTS);
const verifiedSources = new Map();
for (const source of sourceInputs) {
  const bytes = await readFile(path.join(projectRoot, ...source.repositoryPath.split("/")));
  const actualHash = createHash("sha256").update(bytes).digest("hex");
  if (bytes.byteLength !== source.bytes || actualHash !== source.sha256) throw new Error(`Generation source hash mismatch: ${source.inputId}`);
  verifiedSources.set(source.inputId, path.join(projectRoot, ...source.repositoryPath.split("/")));
}

const sources = Object.freeze({
  "deep-space": verifiedSources.get("source-starfall-wallpaper-v1"),
  "deep-sea": verifiedSources.get("source-abyssal-wallpaper-v1"),
  fantasy: verifiedSources.get("source-skykeep-wallpaper-v1"),
  nature: verifiedSources.get("source-wildheart-wallpaper-v1")
});

const packages = Object.freeze({
  "deep-space": [
    ["base.webp", 1440, 2560, "opaque", "centre"], ["header.webp", 1440, 240, "opaque", "north"], ["frame.webp", 768, 1152, "frame", "centre"],
    ["ring-a.webp", 640, 640, "ring", "centre"], ["ring-b.webp", 640, 640, "ring", "north"], ["ring-c.webp", 640, 640, "ring", "south"],
    ["parallax-a.webp", 1440, 480, "band", "north"], ["vessel-a.webp", 640, 480, "ellipse", "centre"], ["meteor-a.webp", 1200, 300, "diagonal", "south"]
  ],
  "deep-sea": [
    ["base.webp", 1440, 2560, "opaque", "centre"], ["header.webp", 1440, 240, "opaque", "north"], ["frame.webp", 768, 1152, "frame", "centre"],
    ["current-a.webp", 1800, 480, "band", "north"], ["fish-a.webp", 600, 400, "ellipse", "northwest"], ["fish-b.webp", 600, 400, "ellipse", "north"],
    ["bubble-a.webp", 280, 480, "ellipse", "southwest"], ["bubble-b.webp", 280, 480, "ellipse", "south"], ["bubble-c.webp", 280, 480, "ellipse", "southeast"],
    ["bubble-d.webp", 280, 480, "ellipse", "northwest"], ["bubble-e.webp", 280, 480, "ellipse", "north"], ["bubble-f.webp", 280, 480, "ellipse", "northeast"]
  ],
  fantasy: [
    ["base.webp", 1440, 2560, "opaque", "centre"], ["header.webp", 1440, 240, "opaque", "north"], ["frame.webp", 768, 1152, "frame", "centre"],
    ["cloud-a.webp", 1000, 420, "band", "northwest"], ["cloud-b.webp", 1000, 420, "band", "northeast"], ["halo-a.webp", 800, 800, "ring", "north"],
    ["fall-a.webp", 480, 880, "waterfall", "west"], ["fall-b.webp", 480, 880, "waterfall", "east"], ["creature-a.webp", 540, 420, "ellipse", "northeast"]
  ],
  nature: [
    ["base.webp", 1440, 2560, "opaque", "centre"], ["header.webp", 1440, 240, "opaque", "north"], ["frame.webp", 768, 1152, "frame", "centre"],
    ["branch-a.webp", 700, 720, "rooted", "northwest"], ["branch-b.webp", 700, 720, "rooted", "northeast"], ["fall-a.webp", 480, 960, "waterfall", "west"], ["fall-b.webp", 480, 960, "waterfall", "east"],
    ["mist-a.webp", 1600, 480, "band", "north"], ["leaf-a.webp", 360, 520, "ellipse", "southwest"], ["leaf-b.webp", 360, 520, "ellipse", "southeast"],
    ["firefly-a.webp", 280, 280, "ellipse", "southwest"], ["firefly-b.webp", 280, 280, "ellipse", "south"], ["firefly-c.webp", 280, 280, "ellipse", "southeast"], ["wildlife-a.webp", 620, 420, "ellipse", "north"]
  ]
});

const clamp = (value) => Math.max(0, Math.min(255, Math.round(value)));
const smoothstep = (edge0, edge1, value) => {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

function alphaMask(width, height, kind) {
  const pixels = Buffer.alloc(width * height * 4);
  const write = (x, y, alpha) => { pixels[(y * width + x) * 4 + 3] = clamp(alpha); };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const nx = (x + 0.5) / width;
      const ny = (y + 0.5) / height;
      const edge = Math.min(nx, 1 - nx, ny, 1 - ny);
      if (kind === "frame") {
        const inner = Math.max(Math.abs(nx - 0.5) / 0.39, Math.abs(ny - 0.5) / 0.42);
        write(x, y, 255 * smoothstep(0.86, 1, inner) * smoothstep(0, 0.045, edge));
      } else if (kind === "ring") {
        const radius = Math.hypot((nx - 0.5) / 0.9, (ny - 0.5) / 0.9);
        write(x, y, 255 * (1 - smoothstep(0.075, 0.16, Math.abs(radius - 0.68))) * smoothstep(0, 0.035, edge));
      } else if (kind === "band") {
        write(x, y, 255 * smoothstep(0, 0.09, ny) * (1 - smoothstep(0.76, 1, ny)) * smoothstep(0, 0.025, Math.min(nx, 1 - nx)));
      } else if (kind === "diagonal") {
        const line = Math.abs(ny - (0.82 - 0.64 * nx));
        write(x, y, 255 * (1 - smoothstep(0.045, 0.22, line)) * smoothstep(0, 0.03, edge));
      } else if (kind === "waterfall") {
        const column = Math.abs(nx - 0.5);
        write(x, y, 255 * (1 - smoothstep(0.24, 0.5, column)) * smoothstep(0, 0.06, ny) * (1 - smoothstep(0.86, 1, ny)));
      } else if (kind === "rooted") {
        const canopy = 1 - smoothstep(0.58, 1, ny);
        write(x, y, 255 * canopy * smoothstep(0, 0.08, edge));
      } else {
        const radius = Math.hypot((nx - 0.5) / 0.9, (ny - 0.5) / 0.9);
        write(x, y, 255 * (1 - smoothstep(0.72, 1, radius)) * smoothstep(0, 0.025, edge));
      }
    }
  }
  return { data: pixels, raw: { width, height, channels: 4 } };
}

async function createAsset(source, output, width, height, kind, position) {
  const image = sharp(source, { sequentialRead: true, limitInputPixels: 16_777_216 })
    .resize(width, height, { fit: "cover", position });
  const mask = kind === "opaque" ? null : alphaMask(width, height, kind);
  const raster = mask ? image.ensureAlpha().composite([{ input: mask.data, raw: mask.raw, blend: "dest-in" }]) : image;
  await raster.webp({ quality: kind === "opaque" ? 82 : 76, alphaQuality: 84, effort: 6, smartSubsample: true }).toFile(output);
}

for (const [theme, assets] of Object.entries(packages)) {
  const destination = path.join(assetsRoot, theme);
  await mkdir(destination, { recursive: true });
  for (const [name, width, height, kind, position] of assets) {
    await createAsset(sources[theme], path.join(destination, name), width, height, kind, position);
  }
}
