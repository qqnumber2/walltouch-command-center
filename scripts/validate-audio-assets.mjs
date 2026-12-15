import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const assetDirectory = resolve(root, "src", "renderer", "assets", "audio");
const manifestPath = resolve(assetDirectory, "manifest.json");
const provenancePath = resolve(root, "docs", "audio", "PROVENANCE.md");
const expectedIds = ["commit", "failure", "swipe"];

const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
assertExactKeys(manifest, ["schemaVersion", "gain", "generator", "provenance", "assets"], "manifest");
if (manifest.schemaVersion !== 1) fail("manifest schemaVersion must be 1");
if (manifest.gain !== 0.08) fail("manifest gain must be exactly 0.08");
if (manifest.generator !== "scripts/generate-audio-assets.mjs") fail("manifest generator is not reviewed");
if (manifest.provenance !== "docs/audio/PROVENANCE.md") fail("manifest provenance path is not reviewed");
if (!Array.isArray(manifest.assets) || manifest.assets.length !== 3) fail("manifest must describe exactly three assets");
const provenance = await readFile(provenancePath, "utf8");
if (!provenance.includes("Original deterministic synthesis") || !provenance.includes("CC0-1.0")) fail("provenance is incomplete");

let decodedTotal = 0;
for (let index = 0; index < expectedIds.length; index += 1) {
  const expectedId = expectedIds[index];
  const asset = manifest.assets[index];
  assertExactKeys(asset, ["id", "path", "sha256", "sampleRate", "channels", "bitsPerSample", "frames", "durationMs", "peakSample", "decodedBytes", "method", "ownership", "license"], `asset ${expectedId}`);
  if (asset.id !== expectedId || asset.path !== `${expectedId}.wav`) fail(`asset order or path mismatch for ${expectedId}`);
  if (asset.method !== "deterministic-js-synthesis-v1" || asset.ownership !== "WallTouch Project original" || asset.license !== "CC0-1.0") fail(`asset provenance mismatch for ${expectedId}`);
  const bytes = await readFile(resolve(assetDirectory, asset.path));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (sha256 !== asset.sha256) fail(`hash mismatch for ${expectedId}`);
  const wav = parseWav(bytes);
  if (wav.sampleRate !== 48_000 || wav.channels !== 1 || wav.bitsPerSample !== 16 || wav.audioFormat !== 1) fail(`unsupported WAV format for ${expectedId}`);
  if (wav.durationMs >= 90) fail(`duration exceeds boundary for ${expectedId}`);
  const peakSample = peakPcm16(bytes.subarray(wav.dataOffset, wav.dataOffset + wav.dataSize));
  if (peakSample > Math.floor(32_767 * 10 ** (-6 / 20))) fail(`peak exceeds -6 dBFS for ${expectedId}`);
  const decodedBytes = wav.frames * wav.channels * 4;
  decodedTotal += decodedBytes;
  const actual = { sampleRate: wav.sampleRate, channels: wav.channels, bitsPerSample: wav.bitsPerSample, frames: wav.frames, durationMs: Number(wav.durationMs.toFixed(6)), peakSample, decodedBytes };
  for (const [key, value] of Object.entries(actual)) if (asset[key] !== value) fail(`${key} mismatch for ${expectedId}`);
}
if (decodedTotal >= 1_000_000) fail("decoded audio total must remain below 1 MB");
console.log(`Validated 3 deterministic audio assets: ${decodedTotal} decoded bytes, fixed gain ${manifest.gain}.`);

function parseWav(bytes) {
  if (bytes.length < 44 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") fail("invalid WAV container");
  let offset = 12;
  let format;
  let dataOffset = -1;
  let dataSize = -1;
  while (offset + 8 <= bytes.length) {
    const id = bytes.toString("ascii", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (body + size > bytes.length) fail("truncated WAV chunk");
    if (id === "fmt ") format = { audioFormat: bytes.readUInt16LE(body), channels: bytes.readUInt16LE(body + 2), sampleRate: bytes.readUInt32LE(body + 4), bitsPerSample: bytes.readUInt16LE(body + 14) };
    if (id === "data") { dataOffset = body; dataSize = size; }
    offset = body + size + (size & 1);
  }
  if (!format || dataOffset < 0 || dataSize < 0 || dataSize % 2) fail("missing or invalid WAV chunks");
  const frames = dataSize / (format.channels * (format.bitsPerSample / 8));
  return { ...format, dataOffset, dataSize, frames, durationMs: frames * 1000 / format.sampleRate };
}

function peakPcm16(bytes) {
  let peak = 0;
  for (let offset = 0; offset < bytes.length; offset += 2) peak = Math.max(peak, Math.abs(bytes.readInt16LE(offset)));
  return peak;
}

function assertExactKeys(value, expected, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${label} must be an object`);
  const actual = Object.keys(value).sort();
  const sortedExpected = [...expected].sort();
  if (JSON.stringify(actual) !== JSON.stringify(sortedExpected)) fail(`${label} has unknown or missing keys`);
}

function fail(message) { throw new Error(`Audio asset validation failed: ${message}`); }
