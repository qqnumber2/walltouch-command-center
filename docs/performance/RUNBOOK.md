# WallTouch Proof-Theme Qualification Runbook

This runbook produces the Task 12 all-theme finite-layout evidence plus performance and physical-touch evidence for the three-theme `proof` profile: Gallery (`open-house`), Prism (`colorful`), and Neon Forge (`techno`). It must run on the mounted target N100 at native portrait resolution. A development-workstation result is useful for harness debugging but is not target-hardware evidence.

## Evidence boundary

- Process samples, Electron marks, strict trace provenance, and run manifests stay under ignored `artifacts/` directories. Raw ETL and WPA exports are hashed into the provenance record and deleted before the privacy scan and final assembly.
- Tracked review files contain canonical aggregate measurements and hashes only.
- Pointer coordinates, target rectangles, user identity, provider state, content, and free text must never appear in logs or artifacts.
- Qualification binaries contain diagnostics. Release binaries must not contain diagnostics, qualification routes, qualification preloads, pipe names, or touch-injection helpers.
- No screenshot, fixture, synthetic report, or developer-machine run can substitute for the mounted N100, five adult testers, 100 palm contacts, or 100 wake contacts.

## Prerequisites

1. Windows 11 on the mounted N100 and the 27-inch portrait touchscreen at native resolution.
2. Windows ADK Performance Toolkit with `wpr.exe` and `wpaexporter.exe` available.
3. Intel PresentMon 2.4.1 exactly, exposed to the current PowerShell session as `PresentMon.exe`.
4. A clean Task 12 source commit and a freshly built immutable qualification package.
5. Narrator, touch keyboard, Reduced Motion, and Forced Colors available for manual accessibility checks.
6. Five adult testers who have not been coached to avoid difficult targets.

Acquire the trace tools only from their official sources:

- Download the Windows ADK from [Microsoft's Windows ADK page](https://learn.microsoft.com/en-us/windows-hardware/get-started/adk-install), select the Windows Performance Toolkit feature, and apply the servicing patch Microsoft lists for that ADK version.
- Download the x64 console binary from the official [Intel PresentMon 2.4.1 release](https://github.com/GameTechDev/PresentMon/releases/tag/v2.4.1). Keep the downloaded artifact and provenance, place a verified copy in a dedicated local tools directory, name that copy `PresentMon.exe`, and add only that directory to the current PowerShell session's `Path`.

Verify discovery and the pinned parser version before starting the many-hour gate. The three commands must resolve files and the last command must report `2.4.1` exactly:

```powershell
$wallTouchWptRoot = Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFilesX86)) 'Windows Kits\10\Windows Performance Toolkit'
Get-Item -LiteralPath (Join-Path $wallTouchWptRoot 'wpr.exe')
Get-Item -LiteralPath (Join-Path $wallTouchWptRoot 'wpaexporter.exe')
PresentMon.exe --version
```

Build and verify the qualification package:

```powershell
npm ci
npm run check
npm run build:qualification
powershell -ExecutionPolicy Bypass -File scripts\perf\check-prerequisites.ps1 -QualificationAppPath dist-qualification
```

Save the Git commit, dirty-patch hash, common source-input hash, full qualification build-input hash, qualification bundle hash, CPU model, OS build, native resolution, and Windows scale before beginning a run. If any source input changes, discard the old run and rebuild.

## Automated proof matrix

Generate the finite-layout comparison and bounded review before performance collection. This command captures all eleven themes in canonical order across five layouts, three display scales, and two text scales, for 30 authenticated frames per theme and 330 total. It refuses to overwrite prior tracked evidence. Its only tracked outputs are `docs/theme-art/reviews/proof-matrix/comparison.png` and `docs/theme-art/reviews/proof-matrix/review.md`; the 330 authenticated raw frames and their eleven manifests remain under ignored `artifacts/theme-capture/proof-matrix-*` directories for review:

```powershell
npm run qa:ui:proof
```

## Automated benchmark matrix

Run every theme in the separate three-theme performance `proof` profile at 100, 125, and 150 percent Windows scale. The benchmark runner checks prerequisites, launches the exact qualification process tree, authenticates the V2 qualification route, runs the traced 12-tap preflight, warms for two minutes, records a ten-minute Still baseline, runs the traced 240-action Cinematic workload for ten minutes, converts the ETL, validates the report, clears the workload lease and nonce, and terminates only the launched process tree. Full eleven-theme performance coverage remains the later `all-themes` gate.

The performance controller applies a live scene with production occasional-effect schedules. It does not use screenshot capture phases or fixed test schedules. Every renderer sample fails closed if the requested theme or motion is no longer live, or if the production performance latch has suppressed animation.

```powershell
foreach($themeId in @('open-house','colorful','techno')) {
  foreach($scale in 100,125,150) {
    powershell -ExecutionPolicy Bypass -File scripts\perf\run-n100-benchmark.ps1 `
      -QualificationAppPath dist-qualification `
      -ThemeId $themeId `
      -ScalePercent $scale `
      -DurationMinutes 10 `
      -OutputDirectory "artifacts\perf\$themeId-$scale"
  }
}
```

A valid preflight has exactly 12 Electron acknowledgement marks plus nonempty Windows pointer and compositor-present tables. A valid benchmark schedules exactly 160 taps and 80 alternating horizontal swipes, correlates at least 200 of the 240 actions, contains no duplicate acknowledgement ID, and contains no coordinate-bearing output.

## Soaks

```powershell
powershell -ExecutionPolicy Bypass -File scripts\perf\run-soak.ps1 -QualificationAppPath dist-qualification -Profile interaction -DurationHours 2 -ScalePercent 100 -OutputDirectory artifacts\perf\interaction-2h
powershell -ExecutionPolicy Bypass -File scripts\perf\run-soak.ps1 -QualificationAppPath dist-qualification -Profile proof -DurationHours 4 -ScalePercent 100 -OutputDirectory artifacts\perf\proof-4h
```

The `proof` soak rotates Gallery, Prism, and Neon Forge every 20 minutes. Validation requires the exact declared order, every scheduled transition, steady samples for every theme, and the mean and p95 CPU delta thresholds to pass independently for each theme. A low global average cannot hide a hot theme. Working-set slope calculations exclude samples from transition start through 30 seconds after transition completion. The interaction profile applies the final-hour slope. The proof profile applies the final-two-hour slope. Eight-hour `all-themes` and 72-hour `appliance` runs are later full-release gates and cannot be inferred from the shorter proof run. Cache evidence is read from the code-owned theme asset loader; a missing or invalid cache metric fails qualification.

Validate and redact only after the raw manifests pass:

```powershell
node scripts\perf\validate-report.mjs --input artifacts\perf\interaction-2h\report.json
node scripts\perf\validate-report.mjs --input artifacts\perf\proof-4h\report.json
node scripts\perf\create-review-report.mjs --profile proof-hard-gate --input artifacts\perf\interaction-2h\run-manifest.json --input artifacts\perf\proof-4h\run-manifest.json --output docs\performance\reviews\proof-hard-gate.json
```

Create one tracked per-theme report from its three validated scale reports:

```powershell
foreach($themeId in @('open-house','colorful','techno')) {
  node scripts\perf\create-review-report.mjs --profile theme-benchmark `
    --input "artifacts\perf\$themeId-100\report.json" `
    --input "artifacts\perf\$themeId-125\report.json" `
    --input "artifacts\perf\$themeId-150\report.json" `
    --output "docs\theme-art\reviews\$themeId\performance.json"
}
```

## Physical touch, palm, wake, and accessibility trials

Use two PowerShell windows. PowerShell window 1 launches the qualification-only collector and must remain open until all touch and wake collection has finished:

```powershell
npm run qa:touch:start
```

Five adult testers each complete every workflow. Select only the closed workflow, layout, failure, and left or right hand controls. Perform the trial touch on the actual app target, then press Success or Record Failure. The collector derives upper or lower screen-half classification from that primary touchscreen contact, retains no coordinate, and consumes the classification once. Run all five finite-layout states, including `edge-dense`, damp-finger trials, all four screen edges, corner targets, taps, and directional swipes with both hands represented. Do not write names, notes, targets, coordinates, or provider content into the evidence. Record exactly 100 palm contacts.

PowerShell window 2 runs the wake sequence against the live collector first. After the runner proves exactly 100 distinct wake contacts and zero command commits, export the now-complete aggregate evidence without resetting the collector and validate the exact tracked file:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\perf\run-wake-touch-trial.ps1 -Cycles 100 -PipeName walltouch-qualification -OutputPath artifacts\touch\proof-wake-100.json
node scripts\perf\export-touch-trials.mjs --pipe \\.\pipe\walltouch-qualification --output docs\hardware\proof-touch-qualification.json
node scripts\perf\validate-touch-trials.mjs docs\hardware\proof-touch-qualification.json
```

The wake runner first requires a zero-contact, zero-commit baseline. After each of the 100 prompts it exports the aggregate again and fails immediately unless the wake-contact total advanced by exactly one while command commits remained zero. This binds every retained contact to one distinct dim or off cycle instead of accepting a pre-existing final total. Record the final raw artifact SHA-256 and qualification build identity in `docs/hardware/proof-wake-qualification.md`.

Manually verify and record Narrator, keyboard-only navigation, touch keyboard, Reduced Motion, Forced Colors, mounted-height reach, and both-hands operation in `docs/hardware/proof-accessibility.md`. Automated DOM tests are supporting evidence only.

## Failure handling

- Stop at the first failed stage. Later stages must not run.
- Preserve bounded non-coordinate diagnostics and raw hashes.
- Clear the active workload lease, target rectangle, and run nonce.
- Stop WPR if it was started.
- Terminate the exact qualification process tree only.
- Do not overwrite a prior run directory.
- Tracked report and proof writers use exclusive creation. If a canonical output already exists, stop. Preserve and review the existing evidence in Git before deliberately replacing it through a separate reviewed patch. Never let a rerun silently replace accepted evidence.
- Correct the owning source or harness lane, rebuild, and repeat the entire affected run.

## Master Hardware Gate C2

Hardware Gate C2: PENDING

The canonical tracked evidence contract is:

- `docs/hardware/proof-touch-qualification.json`
- `docs/hardware/proof-wake-qualification.md`
- `docs/hardware/proof-accessibility.md`
- `docs/theme-art/reviews/proof-matrix/comparison.png`
- `docs/theme-art/reviews/proof-matrix/review.md`
- `docs/performance/reviews/proof-hard-gate.json`
- `docs/theme-art/reviews/open-house/performance.json`
- `docs/theme-art/reviews/colorful/performance.json`
- `docs/theme-art/reviews/techno/performance.json`

The master reviews automated renderer and Electron suites, finite layouts, privacy frame ordering, accessibility evidence, physical thresholds, palm and wake trials, input latency, CPU deltas, transition exclusions, slope applicability, decoded-memory peaks, audio-node return, crashes, rejections, stuck states, delayed replay, report hashes, and qualification/release isolation.

Starfall cannot begin until the master records `PASS` for Hardware Gate C2 in `docs/MASTER_REVIEW.md`. Missing mounted-hardware or human-test evidence is a hard external blocker, not a reason to mark the gate passed.
