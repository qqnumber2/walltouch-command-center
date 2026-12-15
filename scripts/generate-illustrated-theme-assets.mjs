import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import sharp from "sharp";
import { EXPECTED_GENERATION_INPUTS, validateSourceInputManifest } from "./validate-theme-assets.mjs";

// The source is the approved, component-level illustrated scene sheet. This
// script deliberately rasterizes its SVG groups at build time: no SVG is shipped
// and no runtime composition depends on SVG/CSS art.
const projectRoot = resolve(import.meta.dirname, "..");
const sourceManifest = JSON.parse(await readFile(join(projectRoot, "docs", "theme-art", "source-inputs", "SOURCE_INPUT_MANIFEST.json"), "utf8"));
const sourceInput = validateSourceInputManifest(sourceManifest, EXPECTED_GENERATION_INPUTS).find((record) => record.inputId === "source-immersive-worlds-scene-v1");
if (!sourceInput) throw new Error("Illustrated generation source authority is missing.");
const sourcePath = join(projectRoot, ...sourceInput.repositoryPath.split("/"));
const sourceBytes = await readFile(sourcePath);
if (sourceBytes.byteLength !== sourceInput.bytes || createHash("sha256").update(sourceBytes).digest("hex") !== sourceInput.sha256) throw new Error("Illustrated generation source hash mismatch.");
const themeRoot = resolve("src/renderer/assets/themes");
const sourceHtml = sourceBytes.toString("utf8");
const onlyTheme = process.env.WALLTOUCH_ILLUSTRATED_THEME;
const shouldExport = (theme) => !onlyTheme || onlyTheme === theme;

function sceneFor(sourceTheme) {
  const marker = `<svg class="wt2-scene wt2-scene-${sourceTheme}"`;
  const start = sourceHtml.indexOf(marker);
  if (start < 0) throw new Error(`Could not find approved ${sourceTheme} scene source.`);
  const end = sourceHtml.indexOf("</svg>", start);
  if (end < 0) throw new Error(`Could not close approved ${sourceTheme} scene source.`);
  return sourceHtml.slice(start, end + "</svg>".length);
}

function defsFor(scene) {
  const defs = scene.match(/<defs>[\s\S]*?<\/defs>/)?.[0];
  if (!defs) throw new Error("Approved scene source has no SVG definitions.");
  return defs;
}

function elementForClass(scene, className) {
  const match = new RegExp(`<([A-Za-z][\\w:-]*)\\b[^>]*\\bclass="[^"]*\\b${className}\\b[^"]*"[^>]*>`, "g").exec(scene);
  if (!match || match.index === undefined) throw new Error(`Could not find source group ${className}.`);
  const tagName = match[1];
  const tagStart = match.index;
  const token = new RegExp(`<\\/?${tagName}\\b[^>]*>`, "g");
  token.lastIndex = tagStart;
  let depth = 0;
  let tokenMatch;
  while ((tokenMatch = token.exec(scene))) {
    const value = tokenMatch[0];
    if (value.startsWith("</")) depth -= 1;
    else if (!value.endsWith("/>")) depth += 1;
    if (depth === 0) return scene.slice(tagStart, token.lastIndex);
  }
  throw new Error(`Could not close source group ${className}.`);
}

function sourceSvg(scene, elements, viewBox = "0 0 430 764") {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="430" height="764">${defsFor(scene)}${elements.join("")}</svg>`;
}

async function exportWebp(path, svg, width, height, opaque = false) {
  await mkdir(dirname(path), { recursive: true });
  let image = sharp(Buffer.from(svg)).resize(width, height, { fit: "fill" });
  if (opaque) image = image.flatten({ background: "#000000" });
  await image.webp({ quality: 84, alphaQuality: 100, effort: 6, smartSubsample: true }).toFile(path);
}

async function exportScene(theme, sourceTheme, frameClasses, assets) {
  const scene = sceneFor(sourceTheme);
  const destination = join(themeRoot, theme);
  const fullSvg = sourceSvg(scene, [scene.replace(/^<svg[^>]*>|<\/svg>$/g, "")]);
  const basePath = join(destination, "base.webp");
  await exportWebp(basePath, fullSvg, 1440, 2560, true);

  // Header is a real raster crop of the same approved full scene, rather than a
  // synthetic color strip. It has no alpha and carries no UI/status text.
  await sharp(basePath).extract({ left: 0, top: 0, width: 1440, height: 240 })
    .webp({ quality: 84, effort: 6, smartSubsample: true }).toFile(join(destination, "header.webp"));

  const frame = frameClasses.map((className) => elementForClass(scene, className));
  await exportWebp(join(destination, "frame.webp"), sourceSvg(scene, frame), 1152, 768);

  for (const asset of assets) {
    const elements = asset.classes.map((className) => elementForClass(scene, className));
    await exportWebp(join(destination, `${asset.name}.webp`), sourceSvg(scene, elements, asset.viewBox), asset.width, asset.height);
  }
}

const copies = (names, classes, width, height, viewBox) => names.map((name) => ({ name, classes, width, height, viewBox }));

if (shouldExport("signal-lattice")) await exportScene("signal-lattice", "techno", ["wt2-tech-rails", "wt2-tech-glyphs"], [
  ...copies(["instrument-a", "instrument-b"], ["wt2-tech-radar"], 320, 320, "0 540 150 160"),
  { name: "node-a", classes: ["wt2-tech-orbit"], width: 96, height: 96, viewBox: "245 70 52 52" },
  { name: "node-b", classes: ["wt2-tech-orbit"], width: 96, height: 96, viewBox: "388 125 52 52" },
  { name: "node-c", classes: ["wt2-tech-radar"], width: 96, height: 96, viewBox: "75 580 50 50" },
  { name: "node-d", classes: ["wt2-tech-orbit"], width: 96, height: 96, viewBox: "330 82 58 58" },
  { name: "packet-a", classes: ["wt2-tech-pulses"], width: 220, height: 84, viewBox: "0 300 155 86" }
]);

if (shouldExport("bathysphere")) await exportScene("bathysphere", "sea", ["wt2-sea-caustics", "wt2-sea-particles", "wt2-sea-kelp"], [
  { name: "current-a", classes: ["wt2-sea-current"], width: 1440, height: 640, viewBox: "0 180 430 470" },
  ...copies(["fish-a", "fish-b"], ["wt2-sea-fish-school"], 720, 220, "-220 175 400 135"),
  { name: "bubble-a", classes: ["wt2-sea-bubbles"], width: 160, height: 220, viewBox: "18 730 96 130" },
  { name: "bubble-b", classes: ["wt2-sea-bubbles"], width: 160, height: 220, viewBox: "322 730 96 130" },
  { name: "bubble-c", classes: ["wt2-sea-bubbles"], width: 160, height: 220, viewBox: "18 714 96 130" },
  { name: "bubble-d", classes: ["wt2-sea-bubbles"], width: 160, height: 220, viewBox: "322 714 96 130" },
  { name: "bubble-e", classes: ["wt2-sea-bubbles"], width: 160, height: 220, viewBox: "18 698 96 130" },
  { name: "bubble-f", classes: ["wt2-sea-bubbles"], width: 160, height: 220, viewBox: "322 698 96 130" }
]);

if (shouldExport("moonlit-archive")) await exportScene("moonlit-archive", "fantasy", ["wt2-fantasy-arch", "wt2-fantasy-constellation"], [
  ...copies(["astrolabe-a", "astrolabe-b"], ["wt2-fantasy-astrolabe"], 384, 384, "235 500 195 205"),
  { name: "page-a", classes: ["wt2-fantasy-pages"], width: 260, height: 180, viewBox: "30 492 105 58" },
  { name: "page-b", classes: ["wt2-fantasy-pages"], width: 260, height: 180, viewBox: "352 412 50 46" },
  { name: "rune-a", classes: ["wt2-fantasy-runes"], width: 180, height: 96, viewBox: "15 148 110 42" },
  { name: "rune-b", classes: ["wt2-fantasy-runes"], width: 180, height: 96, viewBox: "302 318 102 42" },
  { name: "rune-c", classes: ["wt2-fantasy-runes"], width: 180, height: 96, viewBox: "275 696 120 42" },
  { name: "rune-d", classes: ["wt2-fantasy-runes"], width: 180, height: 96, viewBox: "88 145 38 38" }
]);

if (shouldExport("living-canopy")) await exportScene("living-canopy", "nature", ["wt2-nature-trunks", "wt2-nature-vines", "wt2-nature-ferns"], [
  { name: "branch-a", classes: ["wt2-nature-branch-top"], width: 720, height: 320, viewBox: "140 24 290 160" },
  { name: "branch-b", classes: ["wt2-nature-branch-mid"], width: 720, height: 320, viewBox: "0 390 275 105" },
  { name: "leaf-a", classes: ["wt2-nature-leaves"], width: 200, height: 140, viewBox: "45 -55 55 45" },
  { name: "leaf-b", classes: ["wt2-nature-leaves"], width: 200, height: 140, viewBox: "175 -94 52 42" },
  { name: "leaf-c", classes: ["wt2-nature-leaves"], width: 200, height: 140, viewBox: "316 -128 54 45" },
  { name: "firefly-a", classes: ["wt2-nature-fireflies"], width: 96, height: 96, viewBox: "18 316 38 38" },
  { name: "firefly-b", classes: ["wt2-nature-fireflies"], width: 96, height: 96, viewBox: "376 366 38 38" },
  { name: "firefly-c", classes: ["wt2-nature-fireflies"], width: 96, height: 96, viewBox: "48 580 38 38" },
  { name: "firefly-d", classes: ["wt2-nature-fireflies"], width: 96, height: 96, viewBox: "338 632 38 38" },
  { name: "firefly-e", classes: ["wt2-nature-fireflies"], width: 96, height: 96, viewBox: "168 684 38 38" }
]);
