import { link, lstat, mkdir, open, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const proofThemes = new Set(["open-house", "colorful", "deep-space"]);
const safetyCounterKeys = ["rendererCrashes", "unhandledRejections", "stuckPressedStates", "delayedAudioReplays"];
const maximumInputBytes = 64 * 1024 * 1024;
const maximumOutputBytes = 128 * 1024 * 1024;

function fail(message) { throw new Error(message); }
function isObject(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function exactKeys(value, expected, label) {
  if (!isObject(value)) fail(`${label} must be an object.`);
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) fail(`${label} has unknown or missing fields.`);
}
function assertSafeInteger(value, label, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) fail(`${label} is invalid.`);
}
function validateCollection(collection, label, themeId) {
  exactKeys(collection, ["schemaVersion", "rootProcessId", "sampleIntervalMs", "clock", "samples", "safetyCounters"], label);
  if (collection.schemaVersion !== 2 || collection.sampleIntervalMs !== 1000) fail(`${label} schema or interval is invalid.`);
  assertSafeInteger(collection.rootProcessId, `${label} root process ID`, 1);
  exactKeys(collection.clock, ["domain", "frequencyHz", "traceSessionId"], `${label} clock`);
  if (collection.clock.domain !== "qpc") fail(`${label} clock must use QPC.`);
  assertSafeInteger(collection.clock.frequencyHz, `${label} QPC frequency`, 1);
  if (typeof collection.clock.traceSessionId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(collection.clock.traceSessionId)) fail(`${label} trace session ID is invalid.`);
  if (!Array.isArray(collection.samples) || collection.samples.length !== 601) fail(`${label} must contain exactly 601 raw samples.`);
  for (const sample of collection.samples) {
    if (!isObject(sample) || sample.themeId !== themeId) fail(`${label} contains a sample for the wrong theme.`);
  }
  exactKeys(collection.safetyCounters, safetyCounterKeys, `${label} safety counters`);
  for (const key of safetyCounterKeys) assertSafeInteger(collection.safetyCounters[key], `${label} ${key}`);
}

export function buildPerformanceBenchmarkEvidence(input) {
  exactKeys(input, ["themeId", "scalePercent", "buildManifest", "readiness", "warmupStart", "still", "ambient", "cinematic", "finalSafety", "inputLatency"], "benchmark assembly input");
  if (!proofThemes.has(input.themeId)) fail("Benchmark theme is not a proof theme.");
  if (![100, 125, 150].includes(input.scalePercent)) fail("Benchmark scale is unsupported.");
  exactKeys(input.readiness, ["qualificationHardware"], "readiness evidence");
  const hardware = input.readiness.qualificationHardware;
  if (!isObject(hardware) || hardware.windowsScalePercent !== input.scalePercent) fail("Readiness scale differs from the requested scale.");
  validateCollection(input.still, "Still collection", input.themeId);
  validateCollection(input.ambient, "Ambient collection", input.themeId);
  validateCollection(input.cinematic, "Cinematic collection", input.themeId);
  exactKeys(input.warmupStart, ["qpcTicks"], "Warmup-start evidence");
  assertSafeInteger(input.warmupStart.qpcTicks, "Warmup-start QPC timestamp", 1);
  if (safetyCounterKeys.some((key) => input.ambient.safetyCounters[key] < input.still.safetyCounters[key]
    || input.cinematic.safetyCounters[key] < input.ambient.safetyCounters[key])) fail("Renderer safety counters regressed between Still, Ambient, and Cinematic collection.");
  exactKeys(input.finalSafety, ["safetyCounters"], "post-invalidation safety evidence");
  exactKeys(input.finalSafety.safetyCounters, safetyCounterKeys, "post-invalidation safety counters");
  for (const key of safetyCounterKeys) {
    assertSafeInteger(input.finalSafety.safetyCounters[key], `Post-invalidation ${key}`);
    if (input.finalSafety.safetyCounters[key] < input.cinematic.safetyCounters[key]) fail("Post-invalidation safety counters regressed.");
  }
  if (input.still.rootProcessId !== input.ambient.rootProcessId || input.ambient.rootProcessId !== input.cinematic.rootProcessId) fail("Collection root process IDs differ.");
  if (JSON.stringify(input.still.clock) !== JSON.stringify(input.ambient.clock) || JSON.stringify(input.ambient.clock) !== JSON.stringify(input.cinematic.clock)) fail("Collection clocks differ.");
  const warmupDeltaTicks = input.still.samples[0].qpcTicks - input.warmupStart.qpcTicks;
  if (warmupDeltaTicks < input.still.clock.frequencyHz * 120 || warmupDeltaTicks > input.still.clock.frequencyHz * 130) fail("Observed warmup must be at least 120 seconds and within the bounded startup tolerance.");
  const first = input.cinematic.samples[0];
  const last = input.cinematic.samples.at(-1);
  if (!isObject(input.inputLatency) || input.inputLatency.qualificationPid !== input.cinematic.rootProcessId || JSON.stringify(input.inputLatency.clock) !== JSON.stringify(input.cinematic.clock)) fail("Input latency identity differs from the measured run.");

  return Object.freeze({
    schemaVersion: "walltouch-performance-evidence-v1",
    qualificationHardware: hardware,
    buildManifest: input.buildManifest,
    run: {
      profile: "theme-benchmark",
      rootProcessId: input.cinematic.rootProcessId,
      clock: input.cinematic.clock,
      startedQpcTicks: input.warmupStart.qpcTicks,
      warmupCompletedQpcTicks: input.still.samples[0].qpcTicks,
      measurementStartedQpcTicks: first.qpcTicks,
      endedQpcTicks: last.qpcTicks,
      themeIds: [input.themeId],
      motionLevel: "cinematic",
      declaredThemeCacheBytes: 0
    },
    stillBaselines: [{
      themeId: input.themeId,
      samples: input.still.samples.map((entry) => {
        const sample = { ...entry };
        delete sample.themeId;
        return sample;
      })
    }],
    ambientMeasurements: [{ themeId: input.themeId, samples: input.ambient.samples }],
    transitionIntervals: [],
    processSamples: input.cinematic.samples,
    inputLatency: input.inputLatency,
    safetyCounters: input.finalSafety.safetyCounters
  });
}

function parseArguments(argv) {
  const flags = new Set(["--theme", "--scale", "--manifest", "--readiness", "--warmup-start", "--still", "--ambient", "--cinematic", "--final-safety", "--input-latency", "--output"]);
  if (!Array.isArray(argv) || argv.length !== flags.size * 2) fail("Performance benchmark evidence arguments are invalid.");
  const values = new Map();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!flags.has(flag) || values.has(flag) || typeof value !== "string" || value.length === 0 || value.includes("\0") || value.startsWith("--")) fail("Performance benchmark evidence arguments are invalid.");
    values.set(flag, value);
  }
  return {
    themeId: values.get("--theme"),
    scalePercent: Number(values.get("--scale")),
    manifest: resolve(values.get("--manifest")),
    readiness: resolve(values.get("--readiness")),
    warmupStart: resolve(values.get("--warmup-start")),
    still: resolve(values.get("--still")),
    ambient: resolve(values.get("--ambient")),
    cinematic: resolve(values.get("--cinematic")),
    finalSafety: resolve(values.get("--final-safety")),
    inputLatency: resolve(values.get("--input-latency")),
    output: resolve(values.get("--output"))
  };
}

async function readBoundedStableJson(path) {
  const pathStats = await lstat(path);
  if (!pathStats.isFile() || pathStats.isSymbolicLink() || pathStats.size < 2 || pathStats.size > maximumInputBytes) fail("Benchmark evidence input is missing, linked, empty, or oversized.");
  const handle = await open(path, "r");
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size !== pathStats.size) fail("Benchmark evidence input changed before reading.");
    const bytes = Buffer.alloc(before.size);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    const after = await handle.stat();
    if (bytesRead !== bytes.length || after.size !== before.size || after.mtimeMs !== before.mtimeMs) fail("Benchmark evidence input changed while reading.");
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } finally { await handle.close(); }
}

async function writeCanonicalExclusive(path, value) {
  const bytes = Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8");
  if (bytes.length > maximumOutputBytes) fail("Benchmark evidence output exceeds its size bound.");
  await mkdir(dirname(path), { recursive: true });
  try {
    await lstat(path);
    fail("Benchmark evidence output already exists.");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}`;
  try {
    await writeFile(temporary, bytes, { flag: "wx" });
    await link(temporary, path);
  } finally { await rm(temporary, { force: true }); }
}

async function main() {
  const arguments_ = parseArguments(process.argv.slice(2));
  const [buildManifest, readiness, warmupStart, still, ambient, cinematic, finalSafety, inputLatency] = await Promise.all([
    readBoundedStableJson(arguments_.manifest),
    readBoundedStableJson(arguments_.readiness),
    readBoundedStableJson(arguments_.warmupStart),
    readBoundedStableJson(arguments_.still),
    readBoundedStableJson(arguments_.ambient),
    readBoundedStableJson(arguments_.cinematic),
    readBoundedStableJson(arguments_.finalSafety),
    readBoundedStableJson(arguments_.inputLatency)
  ]);
  const evidence = buildPerformanceBenchmarkEvidence({ themeId: arguments_.themeId, scalePercent: arguments_.scalePercent, buildManifest, readiness, warmupStart, still, ambient, cinematic, finalSafety, inputLatency });
  await writeCanonicalExclusive(arguments_.output, evidence);
  process.stdout.write('{"evidenceWritten":true}\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
