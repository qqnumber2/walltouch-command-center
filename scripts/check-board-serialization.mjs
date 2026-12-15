// CPU-only synthetic probe; this does not measure physical touch-to-paint latency.
// Run from the repository root: node scripts/check-board-serialization.mjs
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
globalThis.window = {};
globalThis.document = { baseURI: "http://localhost/" };

async function loadModule(entry) {
  const result = await build({
    entryPoints: [entry], bundle: true, platform: "node", format: "cjs",
    packages: "external", loader: { ".css": "empty" }, write: false
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", result.outputFiles[0].text)(require, module, module.exports);
  return module.exports;
}

function positiveArgument(name, fallback, maximum) {
  const argument = process.argv.find((value) => value.startsWith(`--${name}=`));
  const value = argument ? Number(argument.slice(name.length + 3)) : fallback;
  if (!Number.isInteger(value) || value < 1 || value > maximum) throw new Error(`Invalid --${name}`);
  return value;
}

const strokes = positiveArgument("strokes", 100, 20_000);
const points = positiveArgument("points", 500, 10_000);
const samples = positiveArgument("samples", 10, 100);
const { serializeExcalidrawScene } = await loadModule("src/renderer/shell/board/BoardCanvas.tsx");
const { createBoardSceneController } = await loadModule("src/renderer/shell/board/boardSceneController.ts");
const { createBoardSceneCapture } = await loadModule("src/renderer/shell/board/boardSceneCapture.ts");
const elements = Array.from({ length: strokes }, (_, index) => ({
  id: `stroke${index}`, type: "freedraw", x: 10, y: 20, width: 120, height: 80,
  angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "hachure",
  strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [],
  frameId: null, seed: 1, version: 1, versionNonce: 2, isDeleted: false,
  boundElements: null, updated: 1_788_369_600_000, locked: false, roundness: null,
  index: "a0", link: null, points: Array.from({ length: points }, (_, point) => [point % 120, point % 80]),
  pressures: Array(points).fill(0.5), simulatePressure: false, lastCommittedPoint: null
}));
const serialize = () => {
  const scene = serializeExcalidrawScene("scene-probe", elements, {}, {});
  if (!scene) throw new Error("Synthetic drawing failed scene validation");
  return scene;
};
const scene = serialize();
const durations = [];
for (let index = 0; index < samples; index++) {
  const start = performance.now();
  serialize();
  durations.push(performance.now() - start);
}
durations.sort((left, right) => left - right);
let saves = 0;
let serializations = 0;
let notifications = 0;
const controller = createBoardSceneController({
  loadScene: async () => ({ status: "loaded", scene }),
  saveScene: async () => { saves++; return { status: "saved" }; },
  flushBoard: async () => ({ status: "flushed" }),
  retryBoard: async () => ({ status: "flushed" })
});
await controller.select("scene-probe");
const capture = createBoardSceneCapture(controller, () => { serializations++; return serialize(); }, () => { notifications++; });
const captureStart = performance.now();
for (let frame = 0; frame < 60; frame++) capture.queue(elements);
const captureMs = performance.now() - captureStart;
const synchronousSerializations = serializations;
if (!await capture.flush()) throw new Error("Deferred drawing failed to save");
console.log(JSON.stringify({
  kind: "synthetic-cpu-only", strokes, pointsPerStroke: points, samples,
  fullSerializationMs: {
    p50: +durations[Math.floor(samples * 0.5)].toFixed(2),
    p95: +durations[Math.min(samples - 1, Math.floor(samples * 0.95))].toFixed(2)
  },
  sixtyCaptureCallbacksMs: +captureMs.toFixed(2), synchronousSerializations,
  serializationsAfterFlush: serializations, saves, pendingStateNotifications: notifications
}, null, 2));
