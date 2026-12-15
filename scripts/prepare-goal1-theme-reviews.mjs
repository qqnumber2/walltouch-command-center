import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

const projectRoot = process.cwd();
const newThemes = [
  "deep-space", "deep-sea", "fantasy", "nature",
  "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"
];
const references = JSON.parse(await readFile(join(projectRoot, "docs", "theme-art", "references", "SOURCE_MANIFEST.json"), "utf8")).references;
const manifest = JSON.parse(await readFile(join(projectRoot, "src", "renderer", "assets", "themes", "manifest.json"), "utf8"));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const tick = String.fromCharCode(96);

for (const themeId of newThemes) {
  const base = manifest.assets.find((asset) => asset.themeId === themeId && asset.role === "basePlate");
  const reference = references.find((record) => record.referenceId === {
    "deep-space": "ref-starfall-cinematic-v1",
    "deep-sea": "ref-abyssal-kingdom-cinematic-v1",
    fantasy: "ref-skykeep-cinematic-v1",
    nature: "ref-wildheart-cinematic-v1",
    "signal-lattice": "ref-signal-lattice-illustrated-v1",
    bathysphere: "ref-bathysphere-illustrated-v1",
    "moonlit-archive": "ref-moonlit-archive-illustrated-v1",
    "living-canopy": "ref-living-canopy-illustrated-v1"
  }[themeId]);
  if (!base || !reference) throw new Error("Missing review input for " + themeId);
  const referenceBytes = await readFile(join(projectRoot, ...reference.repositoryPath.split("/")));
  const baseBytes = await readFile(join(projectRoot, "src", "renderer", "assets", "themes", ...base.relativePath.split("/")));
  const [left, right] = await Promise.all([
    sharp(referenceBytes).resize({ width: 704, height: 1120, fit: "contain", background: "#071017" }).png().toBuffer(),
    sharp(baseBytes).resize({ width: 704, height: 1120, fit: "contain", background: "#071017" }).png().toBuffer()
  ]);
  const comparisonBytes = await sharp({
    create: { width: 1432, height: 1136, channels: 3, background: "#071017" }
  }).composite([
    { input: left, left: 8, top: 8 },
    { input: right, left: 720, top: 8 }
  ]).png({ compressionLevel: 9 }).toBuffer();

  const reviewDirectory = join(projectRoot, "docs", "theme-art", "reviews", themeId);
  await mkdir(reviewDirectory, { recursive: true });
  const comparisonPath = "docs/theme-art/reviews/" + themeId + "/comparison.png";
  const reviewPath = "docs/theme-art/reviews/" + themeId + "/review.md";
  await writeFile(join(reviewDirectory, "comparison.png"), comparisonBytes);
  const reviewText = [
    "# " + themeId + " proof review",
    "",
    "Status: candidate pending integrated visual review.",
    "",
    "- Theme ID: " + tick + themeId + tick,
    "- Reference: " + tick + reference.repositoryPath + tick,
    "- Reference SHA-256: " + tick + reference.sha256 + tick,
    "- Qualification build profile: " + tick + "qualification" + tick,
    "- Full build input SHA-256: " + tick + "0".repeat(64) + tick,
    "- Bundle SHA-256: " + tick + "0".repeat(64) + tick,
    "- Qualified asset manifest SHA-256: " + tick + "0".repeat(64) + tick,
    "- Authenticated capture evidence SHA-256: " + tick + "0".repeat(64) + tick,
    "- Integrated evidence coverage: " + tick + "not-integrated" + tick,
    "- Raw capture evidence: " + tick + "source-to-runtime comparison" + tick,
    "- Primary raw frame count: " + tick + "1" + tick,
    "- Supplemental raw frame count: " + tick + "0" + tick,
    "- Total raw frame count: " + tick + "1" + tick,
    "- Comparison: " + tick + comparisonPath + tick,
    "- Comparison SHA-256: " + tick + hash(comparisonBytes) + tick,
    "",
    "Candidate assessment: the approved reference is compared directly with the bundled opaque base artwork. Integrated interface, overlay placement, and motion review remain pending.",
    "",
    "Master verdict: PENDING.",
    "",
    "Unresolved findings: integrated visual gate pending.",
    ""
  ].join("\n");
  const reviewBytes = Buffer.from(reviewText);
  await writeFile(join(reviewDirectory, "review.md"), reviewBytes);
  const checksumRows = [
    { path: comparisonPath, sha256: hash(comparisonBytes) },
    { path: reviewPath, sha256: hash(reviewBytes) }
  ].sort((leftEntry, rightEntry) => leftEntry.path.localeCompare(rightEntry.path));
  await writeFile(join(reviewDirectory, "SHA256SUMS.txt"), checksumRows.map((entry) => entry.sha256 + "  " + entry.path).join("\n") + "\n", "utf8");
}

console.log("Prepared deferred Goal 1 comparison evidence for " + newThemes.length + " themes.");
