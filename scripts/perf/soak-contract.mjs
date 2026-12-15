import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const installedThemes = Object.freeze([
  "open-house", "gallery-two", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature",
  "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"
]);

const profiles = Object.freeze({
  interaction: Object.freeze({ durationHours: 2, warmupSeconds: 15 * 60, themeIds: Object.freeze(["open-house"]) }),
  proof: Object.freeze({ durationHours: 4, warmupSeconds: 2 * 60, themeIds: Object.freeze(["open-house", "colorful", "techno"]) }),
  "all-themes": Object.freeze({ durationHours: 8, warmupSeconds: 2 * 60, themeIds: installedThemes }),
  appliance: Object.freeze({ durationHours: 72, warmupSeconds: 2 * 60, themeIds: installedThemes })
});
const stillBaselineSecondsPerTheme = 10 * 60;

export function createSoakPlan(profile, durationHours, scalePercent) {
  const definition = profiles[profile];
  if (!definition) throw new Error("Unsupported soak profile.");
  if (durationHours !== definition.durationHours) throw new Error(`The ${profile} profile requires exactly ${definition.durationHours} hours.`);
  if (![100, 125, 150].includes(scalePercent)) throw new Error("Soak scale must be 100, 125, or 150 percent.");
  const durationSeconds = durationHours * 60 * 60;
  const stillBaselineAllocations = definition.themeIds.map((themeId) => Object.freeze({
    themeId,
    seconds: stillBaselineSecondsPerTheme
  }));
  const segmentSeconds = 20 * 60;
  const segmentCount = profile === "interaction" ? 1 : durationSeconds / segmentSeconds;
  const segments = Array.from({ length: segmentCount }, (_, index) => Object.freeze({
    startsAtSecond: index * segmentSeconds,
    themeId: definition.themeIds[index % definition.themeIds.length]
  }));
  const transitions = segments.slice(1).map((segment, index) => Object.freeze({
    atSecond: segment.startsAtSecond,
    fromThemeId: segments[index].themeId,
    toThemeId: segment.themeId
  }));
  const inputWorkload = profile === "interaction"
    ? Object.freeze({ mode: "interaction-soak", durationSeconds, scheduledActions: 481, firstScheduledAtMs: 2_000, lastScheduledAtMs: durationSeconds * 1_000 - 250, minimumCorrelatedSamples: 441, maximumCorrelatedSamples: 481 })
    : Object.freeze({ mode: "benchmark", durationSeconds: 0, scheduledActions: 240, firstScheduledAtMs: 2_000, lastScheduledAtMs: 61_750, minimumCorrelatedSamples: 200, maximumCorrelatedSamples: 240 });
  return Object.freeze({
    schemaVersion: "walltouch-soak-plan-v1",
    profile,
    durationHours,
    durationSeconds,
    scalePercent,
    warmupSeconds: definition.warmupSeconds,
    warmupThemeId: definition.themeIds[0],
    stillBaselineSecondsPerTheme,
    stillBaselineAllocations: Object.freeze(stillBaselineAllocations),
    inputWorkload,
    transitionExclusionSeconds: 30,
    themeIds: Object.freeze([...definition.themeIds]),
    rawMeasuredSampleCount: durationSeconds + 1,
    segments: Object.freeze(segments),
    transitions: Object.freeze(transitions)
  });
}

function parseArguments(argv) {
  const allowed = new Set(["--profile", "--duration-hours", "--scale-percent", "--output"]);
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index]; const value = argv[index + 1];
    if (!allowed.has(key) || key in values || typeof value !== "string" || value.length === 0 || value.startsWith("--") || value.includes("\0")) throw new Error(`Invalid soak-plan argument: ${String(key)}`);
    values[key] = value;
  }
  if (Object.keys(values).length !== 4) throw new Error("Exactly --profile, --duration-hours, --scale-percent, and --output are required.");
  return { profile: values["--profile"], durationHours: Number(values["--duration-hours"]), scalePercent: Number(values["--scale-percent"]), output: resolve(values["--output"]) };
}

async function main() {
  const arguments_ = parseArguments(process.argv.slice(2));
  const plan = createSoakPlan(arguments_.profile, arguments_.durationHours, arguments_.scalePercent);
  await mkdir(dirname(arguments_.output), { recursive: true });
  await writeFile(arguments_.output, `${JSON.stringify(plan, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
}
