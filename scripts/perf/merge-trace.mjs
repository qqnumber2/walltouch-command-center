import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_TEXT_INPUT_BYTES = 256 * 1024 * 1024;
const MAX_BENCHMARK_ACTIONS = 240;
const MAX_INPUT_ACTIONS = 1024;
const MAX_UNMATCHED_ACTIONS = 40;
const coordinateKey = /^(?:x|y|left|top|right|bottom|width|height|cssrect|targetrect|coordinate|coordinates|pointerx|pointery)$/i;
const traceSessionIdPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const wpaLayout = ["Provider Id", "Task Name", "Opcode Name", "Id", "Process Id", "Time"];
const presentMonLayout = [
  "Application", "ProcessID", "SwapChainAddress", "PresentRuntime", "SyncInterval", "PresentFlags",
  "AllowsTearing", "PresentMode", "CPUStartQPC", "FrameTime", "CPUBusy", "CPUWait", "GPULatency",
  "GPUTime", "GPUBusy", "GPUWait", "DisplayLatency", "DisplayedTime", "AnimationError", "AnimationTime",
  "MsFlipDelay", "AllInputToPhotonLatency", "ClickToPhotonLatency"
];
const requiredWpaDescriptors = Object.freeze([
  Object.freeze({ key: "pointer", providerId: "8c416c79-d49b-4f01-a467-e56d3aa8234c", taskName: "PointerMessageRetrieve", opcodeName: "Stop", eventId: 142 }),
  Object.freeze({ key: "client-present", providerId: "ca11c036-0102-4a2d-a6ad-f03cfed5d3c9", taskName: "Present", opcodeName: "Stop", eventId: 43 }),
  Object.freeze({ key: "dwm-present", providerId: "9e9bba3c-2e38-40cb-99f4-9e8281425164", taskName: "ETWGUID_PRESENT", opcodeName: "Info", eventId: 304 })
]);

export function parseMergeTraceArgs(argv) {
  if (!Array.isArray(argv)) throw new Error("Arguments must be an array.");
  const required = ["--wpa-source", "--presentmon", "--process-lineage", "--electron", "--canonical-wpa", "--out", "--trace-session-id"];
  const allowed = new Set([...required, "--minimum-samples", "--maximum-actions"]);
  const result = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index]; const value = argv[index + 1];
    if (!allowed.has(key) || key in result || typeof value !== "string" || value.length === 0 || value.startsWith("--") || value.includes("\0")) throw new Error(`Invalid argument: ${String(key)}`);
    result[key] = value;
  }
  if (required.some((key) => !result[key])) throw new Error(`Exactly ${required.join(", ")} are required.`);
  const minimumSamples = result["--minimum-samples"] === undefined ? 12 : positiveInteger(Number(result["--minimum-samples"]), "--minimum-samples");
  const maximumActions = result["--maximum-actions"] === undefined ? MAX_BENCHMARK_ACTIONS : positiveInteger(Number(result["--maximum-actions"]), "--maximum-actions");
  if (maximumActions > MAX_INPUT_ACTIONS || minimumSamples > maximumActions) throw new Error("--maximum-actions must be at most 1024 and no smaller than --minimum-samples.");
  if (!traceSessionIdPattern.test(result["--trace-session-id"])) throw new Error("--trace-session-id must be a UUID.");
  return {
    wpaSource: resolve(result["--wpa-source"]),
    presentmon: resolve(result["--presentmon"]),
    processLineage: resolve(result["--process-lineage"]),
    electron: resolve(result["--electron"]),
    canonicalWpa: resolve(result["--canonical-wpa"]),
    out: resolve(result["--out"]),
    traceSessionId: result["--trace-session-id"].toLowerCase(),
    minimumSamples,
    maximumActions
  };
}

function assertExactKeys(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  const actual = Object.keys(value).sort(); const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) throw new Error(`${label} has unknown or missing fields.`);
}

function assertNoCoordinates(value, path = "input") {
  if (Array.isArray(value)) return value.forEach((entry, index) => assertNoCoordinates(entry, `${path}[${index}]`));
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (coordinateKey.test(key)) throw new Error(`Coordinate-bearing field is forbidden at ${path}.${key}.`);
    assertNoCoordinates(child, `${path}.${key}`);
  }
}

function positiveInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${label} must be a positive safe integer.`);
  return value;
}

function nonnegativeFinite(value, label) {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${label} must be finite and nonnegative.`);
  return value;
}

async function readBounded(path) {
  const stats = await lstat(path);
  if (!stats.isFile() || stats.isSymbolicLink() || stats.size < 1 || stats.size > MAX_TEXT_INPUT_BYTES) throw new Error(`Invalid or oversized input: ${path}`);
  return readFile(path, "utf8");
}

function parseCsv(text, label) {
  const source = text.replace(/^\uFEFF/, "");
  const rows = []; let row = []; let field = ""; let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"') {
        if (source[index + 1] === '"') { field += '"'; index += 1; } else { quoted = false; }
      } else {
        if (character === "\r" || character === "\n") throw new Error(`${label} contains a multiline CSV field.`);
        field += character;
      }
    } else if (character === '"') {
      if (field.length !== 0) throw new Error(`${label} contains a malformed quoted field.`);
      quoted = true;
    } else if (character === ",") {
      row.push(field); field = "";
    } else if (character === "\n") {
      row.push(field); field = "";
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
    } else if (character !== "\r") {
      field += character;
    }
  }
  if (quoted) throw new Error(`${label} contains an unterminated quoted field.`);
  if (field.length > 0 || row.length > 0) { row.push(field); if (row.some((cell) => cell.length > 0)) rows.push(row); }
  if (rows.length < 2) throw new Error(`${label} table is missing or empty.`);
  const width = rows[0].length;
  if (rows.some((candidate) => candidate.length !== width)) throw new Error(`${label} contains a malformed row.`);
  return rows;
}

function normalizedGuid(value) {
  const normalized = value.toLowerCase().replace(/^\{/, "").replace(/\}$/, "");
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(normalized)) throw new Error("A WPA provider identifier is invalid.");
  return normalized;
}

async function validateWpaDiagnostics(directory) {
  const directoryStats = await lstat(directory);
  if (!directoryStats.isDirectory() || directoryStats.isSymbolicLink()) throw new Error("WPA diagnostic source must be a real directory.");
  const names = (await readdir(directory)).sort();
  if (names.length !== 3 || names.some((name) => !name.toLowerCase().endsWith(".csv"))) throw new Error("WPA diagnostic export must contain exactly three CSV tables.");
  const observed = new Set();
  for (const name of names) {
    const rows = parseCsv(await readBounded(join(directory, name)), `WPA diagnostic ${name}`);
    if (JSON.stringify(rows[0]) !== JSON.stringify(wpaLayout)) throw new Error(`WPA diagnostic ${name} has an unsupported export schema.`);
    let fileDescriptor = null;
    for (const cells of rows.slice(1)) {
      const row = {
        providerId: normalizedGuid(cells[0]), taskName: cells[1], opcodeName: cells[2],
        eventId: positiveInteger(Number(cells[3]), "WPA event Id"),
        processId: positiveInteger(Number(cells[4]), "WPA Process Id"),
        time: nonnegativeFinite(Number(cells[5]), "WPA Time")
      };
      const descriptor = requiredWpaDescriptors.find((candidate) => candidate.providerId === row.providerId && candidate.taskName === row.taskName && candidate.opcodeName === row.opcodeName && candidate.eventId === row.eventId);
      if (!descriptor) throw new Error(`WPA diagnostic ${name} contains an unsupported provider descriptor.`);
      if (fileDescriptor && fileDescriptor !== descriptor.key) throw new Error(`WPA diagnostic ${name} mixes provider descriptors.`);
      fileDescriptor = descriptor.key;
    }
    if (!fileDescriptor || observed.has(fileDescriptor)) throw new Error("WPA diagnostic tables do not form the exact descriptor set.");
    observed.add(fileDescriptor);
  }
  if (observed.size !== requiredWpaDescriptors.length) throw new Error("WPA diagnostic tables are missing a required provider descriptor.");
}

function parseLineage(text, expectedRootProcessId) {
  let value; try { value = JSON.parse(text); } catch { throw new Error("Process lineage is invalid JSON."); }
  assertExactKeys(value, ["schemaVersion", "rootProcessId", "processIds"], "Process lineage");
  if (value.schemaVersion !== 1 || positiveInteger(value.rootProcessId, "Process lineage rootProcessId") !== expectedRootProcessId || !Array.isArray(value.processIds) || value.processIds.length < 1) throw new Error("Process lineage is not bound to the qualification root.");
  const processIds = value.processIds.map((entry) => positiveInteger(entry, "Process lineage process ID"));
  const descendants = processIds.slice(1);
  if (processIds[0] !== expectedRootProcessId || descendants.includes(expectedRootProcessId)
    || descendants.some((entry, index) => index > 0 && entry <= descendants[index - 1])) throw new Error("Process lineage IDs must be sorted, unique, and rooted at the qualification process.");
  return new Set(processIds);
}

function parseMarks(text) {
  let marks; try { marks = JSON.parse(text); } catch { throw new Error("Electron marks are invalid JSON."); }
  assertNoCoordinates(marks);
  assertExactKeys(marks, ["schemaVersion", "qualificationPid", "clock", "correlation", "acknowledgements"], "Electron marks");
  if (marks.schemaVersion !== 2) throw new Error("Unsupported Electron marks schema version.");
  const qualificationPid = positiveInteger(marks.qualificationPid, "qualificationPid");
  assertExactKeys(marks.clock, ["domain", "frequencyHz", "traceSessionId"], "clock");
  if (marks.clock.domain !== "qpc") throw new Error("Only the explicit QPC shared time domain is supported.");
  const frequencyHz = positiveInteger(marks.clock.frequencyHz, "clock.frequencyHz");
  if (typeof marks.clock.traceSessionId !== "string" || !traceSessionIdPattern.test(marks.clock.traceSessionId)) throw new Error("clock.traceSessionId is invalid.");
  assertExactKeys(marks.correlation, ["maxPointerToAcknowledgementMs", "maxAcknowledgementToPresentMs"], "correlation");
  const pointerWindowTicks = Math.floor(positiveInteger(marks.correlation.maxPointerToAcknowledgementMs, "correlation.maxPointerToAcknowledgementMs") * frequencyHz / 1_000);
  const presentWindowTicks = Math.floor(positiveInteger(marks.correlation.maxAcknowledgementToPresentMs, "correlation.maxAcknowledgementToPresentMs") * frequencyHz / 1_000);
  if (pointerWindowTicks <= 0 || presentWindowTicks <= 0) throw new Error("Correlation windows are too small for the declared QPC frequency.");
  if (!Array.isArray(marks.acknowledgements) || marks.acknowledgements.length === 0) throw new Error("Electron acknowledgements are empty.");
  let lastSequence = 0; let lastAcknowledged = -1; let lastVisualStateVersion = 0;
  const acknowledgementHashes = new Set();
  const acknowledgements = marks.acknowledgements.map((raw) => {
    assertExactKeys(raw, ["sequenceId", "acknowledgementIdSha256", "acknowledgedQpcTicks", "visualStateVersion"], "Acknowledgement");
    const acknowledgement = {
      sequenceId: positiveInteger(raw.sequenceId, "sequenceId"), acknowledgementIdSha256: raw.acknowledgementIdSha256,
      acknowledgedQpcTicks: positiveInteger(raw.acknowledgedQpcTicks, "acknowledgedQpcTicks"), visualStateVersion: positiveInteger(raw.visualStateVersion, "visualStateVersion")
    };
    if (typeof acknowledgement.acknowledgementIdSha256 !== "string" || !/^[a-f0-9]{64}$/i.test(acknowledgement.acknowledgementIdSha256)) throw new Error("acknowledgementIdSha256 is invalid.");
    if (acknowledgementHashes.has(acknowledgement.acknowledgementIdSha256.toLowerCase())) throw new Error("Electron marks contain a duplicate acknowledgement hash.");
    if (acknowledgement.visualStateVersion <= lastVisualStateVersion) throw new Error("Electron marks contain a duplicate visual-state version or stale visual-state order.");
    if (acknowledgement.sequenceId <= lastSequence || acknowledgement.acknowledgedQpcTicks <= lastAcknowledged) throw new Error("Acknowledgements contain duplicate, stale, or non-monotonic timestamps.");
    acknowledgementHashes.add(acknowledgement.acknowledgementIdSha256.toLowerCase());
    lastSequence = acknowledgement.sequenceId; lastAcknowledged = acknowledgement.acknowledgedQpcTicks; lastVisualStateVersion = acknowledgement.visualStateVersion;
    return acknowledgement;
  });
  return { qualificationPid, frequencyHz, traceSessionId: marks.clock.traceSessionId, pointerWindowTicks, presentWindowTicks, acknowledgements };
}

function parseOptionalMilliseconds(value, label) {
  if (value === "NA") return null;
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(value)) throw new Error(`${label} is not a supported PresentMon millisecond value.`);
  return nonnegativeFinite(Number(value), label);
}

function millisecondsToTicks(milliseconds, frequencyHz, label) {
  const ticks = Math.round(milliseconds * frequencyHz / 1_000);
  if (!Number.isSafeInteger(ticks) || ticks < 0) throw new Error(`${label} cannot be represented in QPC ticks.`);
  return ticks;
}

function parsePresentMon(text, processLineage, frequencyHz) {
  const rows = parseCsv(text, "PresentMon");
  if (JSON.stringify(rows[0]) !== JSON.stringify(presentMonLayout)) throw new Error("PresentMon CSV has an unsupported schema; qualification requires the pinned 2.4.1 v2 metrics layout.");
  const parsed = [];
  let inputCoupledOutsideLineage = 0;
  for (const cells of rows.slice(1)) {
    const processId = positiveInteger(Number(cells[1]), "PresentMon ProcessID");
    if (!processLineage.has(processId)) {
      if (cells[16] !== "NA" && cells[17] !== "NA" && cells[21] !== "NA") inputCoupledOutsideLineage += 1;
      continue;
    }
    if (cells[0].toLowerCase() !== "electron.exe") throw new Error("A qualification process-tree PresentMon row has an unexpected application identity.");
    if (!/^0x[0-9a-f]{1,16}$/i.test(cells[2])) throw new Error("PresentMon SwapChainAddress is invalid.");
    if (cells[3] !== "DXGI" || cells[7].length === 0 || cells[7] === "Unknown") throw new Error("PresentMon row is not a supported DXGI display lineage.");
    positiveInteger(Number(cells[4]), "PresentMon SyncInterval");
    if (!Number.isSafeInteger(Number(cells[5])) || !["0", "1"].includes(cells[6])) throw new Error("PresentMon present flags are invalid.");
    const cpuStartQpc = positiveInteger(Number(cells[8]), "PresentMon CPUStartQPC");
    const displayLatencyMs = parseOptionalMilliseconds(cells[16], "PresentMon DisplayLatency");
    const displayedTimeMs = parseOptionalMilliseconds(cells[17], "PresentMon DisplayedTime");
    const inputLatencyMs = parseOptionalMilliseconds(cells[21], "PresentMon AllInputToPhotonLatency");
    parseOptionalMilliseconds(cells[22], "PresentMon ClickToPhotonLatency");
    if (displayLatencyMs === null || displayedTimeMs === null || inputLatencyMs === null || displayedTimeMs <= 0 || inputLatencyMs <= 0) continue;
    const presentQpcTicks = cpuStartQpc + millisecondsToTicks(displayLatencyMs, frequencyHz, "PresentMon DisplayLatency");
    const inputTicks = millisecondsToTicks(inputLatencyMs, frequencyHz, "PresentMon AllInputToPhotonLatency");
    const pointerQpcTicks = presentQpcTicks - inputTicks;
    if (!Number.isSafeInteger(presentQpcTicks) || pointerQpcTicks < 1 || pointerQpcTicks > presentQpcTicks || cpuStartQpc > presentQpcTicks) throw new Error("PresentMon input/display QPC lineage is invalid.");
    parsed.push({ processId, swapChainAddress: cells[2].toLowerCase(), pointerQpcTicks, presentQpcTicks });
  }
  if (parsed.length === 0 && inputCoupledOutsideLineage > 0) throw new Error("PresentMon input-coupled frames are outside the captured qualification process tree lineage.");
  parsed.sort((left, right) => left.presentQpcTicks - right.presentQpcTicks);
  for (let index = 1; index < parsed.length; index += 1) if (parsed[index].presentQpcTicks <= parsed[index - 1].presentQpcTicks) throw new Error("PresentMon displayed QPC timestamps are stale or non-monotonic.");
  return parsed;
}

function uniqueCandidate(rows, predicate, label) {
  const matches = [];
  for (let index = 0; index < rows.length; index += 1) if (predicate(rows[index])) matches.push({ index, row: rows[index] });
  if (matches.length > 1) throw new Error(`${label} has an ambiguous bounded displayed-frame match.`);
  return matches[0] ?? null;
}

async function writeEvidenceAtomically({ canonicalWpa, out, document, samples }) {
  const outStats = await lstat(out).catch(() => null);
  const canonicalStats = await lstat(canonicalWpa).catch(() => null);
  if (outStats || canonicalStats) throw new Error("Trace correlation outputs must not already exist.");
  await mkdir(dirname(out), { recursive: true });
  await mkdir(canonicalWpa, { recursive: false });
  const temporaryOut = `${out}.tmp-${process.pid}`;
  try {
    const pointerTable = `ProcessId,QpcTimestamp\n${samples.map((sample) => `${sample.processId},${sample.pointerQpcTicks}`).join("\n")}\n`;
    const compositorTable = `EmitterProcessId,ClientProcessId,QpcTimestamp\n${samples.map((sample) => `${sample.processId},${sample.processId},${sample.presentQpcTicks}`).join("\n")}\n`;
    await Promise.all([
      writeFile(join(canonicalWpa, "PointerEvents.csv"), pointerTable, { encoding: "utf8", flag: "wx" }),
      writeFile(join(canonicalWpa, "CompositorPresents.csv"), compositorTable, { encoding: "utf8", flag: "wx" }),
      writeFile(temporaryOut, `${JSON.stringify(document, null, 2)}\n`, { encoding: "utf8", flag: "wx" })
    ]);
    await rename(temporaryOut, out);
  } catch (error) {
    await rm(canonicalWpa, { recursive: true, force: true });
    throw error;
  } finally {
    await rm(temporaryOut, { force: true });
  }
}

export async function mergeTrace({ wpaSource, presentmon, processLineage, electron, canonicalWpa, out, traceSessionId, minimumSamples = 12, maximumActions = MAX_BENCHMARK_ACTIONS }) {
  const [presentText, lineageText, marksText] = await Promise.all([readBounded(presentmon), readBounded(processLineage), readBounded(electron)]);
  const marks = parseMarks(marksText);
  if (typeof traceSessionId !== "string" || !traceSessionIdPattern.test(traceSessionId) || marks.traceSessionId.toLowerCase() !== traceSessionId.toLowerCase()) throw new Error("Electron marks do not match the expected trace session.");
  if (!Number.isSafeInteger(maximumActions) || maximumActions < minimumSamples || maximumActions > MAX_INPUT_ACTIONS || marks.acknowledgements.length > maximumActions) throw new Error(`Electron marks exceed the scheduled ${maximumActions} actions.`);
  await validateWpaDiagnostics(wpaSource);
  const processIds = parseLineage(lineageText, marks.qualificationPid);
  const presents = parsePresentMon(presentText, processIds, marks.frequencyHz);
  const usedRows = new Set(); let unmatchedActionCount = 0;
  const correlated = [];
  for (const acknowledgement of marks.acknowledgements) {
    const match = uniqueCandidate(presents, (row) => row.pointerQpcTicks <= acknowledgement.acknowledgedQpcTicks
      && acknowledgement.acknowledgedQpcTicks <= row.presentQpcTicks
      && acknowledgement.acknowledgedQpcTicks - row.pointerQpcTicks <= marks.pointerWindowTicks
      && row.presentQpcTicks - acknowledgement.acknowledgedQpcTicks <= marks.presentWindowTicks,
    `Acknowledgement ${acknowledgement.sequenceId}`);
    if (!match) { unmatchedActionCount += 1; continue; }
    if (usedRows.has(match.index)) throw new Error(`Acknowledgement ${acknowledgement.sequenceId} would remap a previously consumed displayed frame.`);
    usedRows.add(match.index);
    correlated.push({ acknowledgement, frame: match.row });
  }
  const maximumUnmatchedActions = Math.min(MAX_UNMATCHED_ACTIONS, maximumActions - minimumSamples);
  if (unmatchedActionCount > maximumUnmatchedActions) throw new Error(`More than ${maximumUnmatchedActions} unmatched acknowledgement actions were found.`);
  if (correlated.length < minimumSamples) throw new Error(`Too few input-coupled displayed-frame samples: expected at least ${minimumSamples}, received ${correlated.length}.`);
  const lineageKeys = new Set(correlated.map(({ frame }) => `${frame.processId}:${frame.swapChainAddress}`));
  if (lineageKeys.size !== 1) throw new Error("Correlated frames cross process or swap chain lineage.");
  const samples = correlated.map(({ acknowledgement, frame }) => {
    const toMs = (ticks) => Number((ticks * 1_000 / marks.frequencyHz).toFixed(6));
    return {
      processId: frame.processId,
      sequenceId: acknowledgement.sequenceId,
      acknowledgementIdSha256: acknowledgement.acknowledgementIdSha256,
      pointerQpcTicks: frame.pointerQpcTicks,
      acknowledgedQpcTicks: acknowledgement.acknowledgedQpcTicks,
      presentQpcTicks: frame.presentQpcTicks,
      pointerToAcknowledgementMs: toMs(acknowledgement.acknowledgedQpcTicks - frame.pointerQpcTicks),
      visibleLatencyMs: toMs(frame.presentQpcTicks - frame.pointerQpcTicks),
      visualStateVersion: acknowledgement.visualStateVersion
    };
  });
  for (let index = 1; index < samples.length; index += 1) if (samples[index].pointerQpcTicks <= samples[index - 1].pointerQpcTicks || samples[index].presentQpcTicks <= samples[index - 1].presentQpcTicks) throw new Error("Correlated input/display QPC timestamps are stale or non-monotonic.");
  const documentSamples = samples.map((sample) => {
    const outputSample = { ...sample };
    delete outputSample.processId;
    return outputSample;
  });
  const document = { schemaVersion: 2, qualificationPid: marks.qualificationPid, clock: { domain: "qpc", frequencyHz: marks.frequencyHz, traceSessionId: marks.traceSessionId }, correlatedSampleCount: documentSamples.length, samples: documentSamples };
  await writeEvidenceAtomically({ canonicalWpa, out, document, samples });
  return document;
}

async function main() {
  try { await mergeTrace(parseMergeTraceArgs(process.argv.slice(2))); } catch (error) { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
