# Performance report assembly boundary

`assemblePerformanceReport(evidence)` is the only Task 12 unit that should construct `report.json`. It is a pure function and accepts no caller-supplied baselines, transition peaks, derived metrics, threshold verdicts, or final report fields.

The benchmark runner owns assembly because the correlated compositor evidence exists only after WPR is stopped and `merge-trace.mjs` has produced `input-latency.json`. The Electron control pipe must therefore export renderer evidence, not a completed performance report.

## Required integration order

1. Pin and validate the complete qualification `build-manifest.json` before launch.
2. Capture the N100 CPU model, logical processor count, Windows build, native display resolution, and current supported scale from the local machine.
3. Establish one run QPC frequency and trace-session ID. Every process, renderer, transition, and input timestamp in the evidence document uses that clock.
4. Collect a Still baseline for every run theme. Each raw sample contains the qualified root PID, process count, cumulative process-tree CPU seconds, working-set bytes, and a renderer telemetry snapshot for the same QPC sample.
5. Collect the Cinematic or soak interval on a target one-second cadence using actual QPC timestamps. Adjacent samples must remain within 0.9 to 1.1 seconds, and no timestamp may be synthesized to hide timer or control latency. Do not reuse the Still samples as active samples. The N100 runner needs a second process-tree collection for this interval.
6. Export only renderer-owned measurements from the qualification process: decoded-theme bytes, live audio-node count, cache bytes, transition bounds, and the four safety counters. Join each renderer snapshot to the process-tree observation at the same QPC sample before assembly.
7. Stop WPR, export WPA tables, and run `merge-trace.mjs`. Supply its unchanged schema-V2 result as `inputLatency`. The trace PID, QPC frequency, trace-session ID, correlated count, and every latency are independently checked against QPC ticks. Fewer than 200 correlated samples fails assembly.
8. Build `walltouch-performance-evidence-v1` with exactly the fields accepted by `assemblePerformanceReport`, call the function, and atomically write its return value as `report.json`.
9. Run `validate-report.mjs` on the written report. A threshold failure is retained as a truthful failing report; a missing or incoherent source fails before a report is constructed.

## Control-pipe change required

Replace the current `export-performance-report` responsibility with a bounded `export-renderer-performance-evidence` response. It may return only the root PID, run clock identity, timestamped renderer measurements, timestamped transition intervals, and safety counters. It must not accept ETW samples, process-tree totals, hardware identity, build identity, baselines, derived values, or verdicts from the renderer.

The runner then remains the sole authority that combines independently collected process-tree, build, hardware, and ETW evidence. This removes the current impossible dependency where the app is asked to return a complete report before it has received the compositor correlation artifact.

## Existing validator defect

`validate-report.mjs` currently maps an empty `inputAcknowledgements` array to p95 and p99 latency values of zero. The report schema also permits an empty array. Until both are tightened, callers must not treat a standalone validator PASS as proof that input latency was measured. The assembler rejects fewer than 200 correlated input samples.
