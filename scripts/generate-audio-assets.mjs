import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const sampleRate = 48_000;
const outputDirectory = resolve(import.meta.dirname, "..", "src", "renderer", "assets", "audio");
const definitions = [
  { id: "commit", durationMs: 58, synth: (t, p) => envelope(p) * (Math.sin(2 * Math.PI * (720 + 260 * p) * t) + 0.28 * Math.sin(2 * Math.PI * 1440 * t)) },
  { id: "failure", durationMs: 82, synth: (t, p) => envelope(p) * (Math.sin(2 * Math.PI * (410 - 120 * p) * t) + 0.22 * Math.sin(2 * Math.PI * 205 * t)) },
  { id: "swipe", durationMs: 46, synth: (t, p) => envelope(p) * (Math.sin(2 * Math.PI * (1050 + 900 * p) * t) + 0.18 * deterministicNoise(Math.floor(t * sampleRate))) }
];

await mkdir(outputDirectory, { recursive: true });
const assets = [];
for (const definition of definitions) {
  const frames = Math.round(sampleRate * definition.durationMs / 1000);
  const samples = new Int16Array(frames);
  let rawPeak = 0;
  const raw = new Float64Array(frames);
  for (let index = 0; index < frames; index += 1) {
    const p = index / Math.max(1, frames - 1);
    raw[index] = definition.synth(index / sampleRate, p);
    rawPeak = Math.max(rawPeak, Math.abs(raw[index]));
  }
  const targetPeak = 14_000;
  for (let index = 0; index < frames; index += 1) samples[index] = Math.round(raw[index] / rawPeak * targetPeak);
  const wav = encodePcm16Mono(samples, sampleRate);
  const path = `${definition.id}.wav`;
  await writeFile(resolve(outputDirectory, path), wav);
  assets.push({
    id: definition.id,
    path,
    sha256: createHash("sha256").update(wav).digest("hex"),
    sampleRate,
    channels: 1,
    bitsPerSample: 16,
    frames,
    durationMs: Number((frames * 1000 / sampleRate).toFixed(6)),
    peakSample: targetPeak,
    decodedBytes: frames * 4,
    method: "deterministic-js-synthesis-v1",
    ownership: "WallTouch Project original",
    license: "CC0-1.0"
  });
}

const manifest = {
  schemaVersion: 1,
  gain: 0.08,
  generator: "scripts/generate-audio-assets.mjs",
  provenance: "docs/audio/PROVENANCE.md",
  assets
};
await writeFile(resolve(outputDirectory, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Generated ${assets.length} deterministic WallTouch audio assets.`);

function envelope(progress) {
  const attack = Math.min(1, progress / 0.08);
  const release = Math.max(0, 1 - progress) ** 2.4;
  return attack * release;
}

function deterministicNoise(index) {
  let value = (index + 1) * 0x45d9f3b;
  value = ((value >>> 16) ^ value) * 0x45d9f3b;
  value = (value >>> 16) ^ value;
  return ((value >>> 0) / 0xffffffff) * 2 - 1;
}

function encodePcm16Mono(samples, rate) {
  const dataSize = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataSize, 40);
  for (let index = 0; index < samples.length; index += 1) buffer.writeInt16LE(samples[index], 44 + index * 2);
  return buffer;
}
