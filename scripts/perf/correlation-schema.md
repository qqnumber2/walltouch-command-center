# WallTouch ETW correlation contract

The qualification join uses one ETL, one native QPC domain, and three independent proofs. WPA Generic Events proves that the trace contains the intended local provider descriptors. Pinned Intel PresentMon 2.4.1 reconstructs the Win32k, DXGI, DxgKrnl, and DWM presentation token lineage. Electron supplies only a hashed acknowledgement identity and native QPC timestamp.

## Why WPA is diagnostic, not the display-lineage parser

Local authoritative provider metadata was queried with `wevtutil gp /ge:true /gm:true /f:xml`. The qualification contract is:

| Provider | GUID | Task | Opcode | Event |
| --- | --- | --- | --- | --- |
| Microsoft-Windows-Win32k | `8c416c79-d49b-4f01-a467-e56d3aa8234c` | PointerMessageRetrieve | Stop | 142 |
| Microsoft-Windows-DXGI | `ca11c036-0102-4a2d-a6ad-f03cfed5d3c9` | Present | Stop | 43 |
| Microsoft-Windows-Dwm-Core | `9e9bba3c-2e38-40cb-99f4-9e8281425164` | ETWGUID_PRESENT | Info | 304 |

Dwm-Core event 304 has no manifest payload that identifies the client process. Its event-header process is DWM, not the WallTouch surface owner. Therefore `ClientProcessId` is not, and must never be described as, a native DWM payload. The previous two-table contract was not runnable because it asked WPAExporter to invent that field and a raw-QPC client display row.

`input-latency.wpaProfile` now emits exactly three diagnostic CSV tables. Each must have this exact layout:

```text
Provider Id,Task Name,Opcode Name,Id,Process Id,Time
```

The merger requires exactly one nonempty table for each descriptor above. Unexpected columns, descriptors, files, or mixed descriptor rows fail closed. WPA `Time` is retained only as trace-content evidence. It is not used as the end-to-end correlation timestamp.

## PresentMon deviation and deterministic boundary

WPAExporter cannot express the required client-to-displayed-frame fields. The Windows-native ETW consumer used for that part is pinned Intel PresentMon 2.4.1, run offline against the same ETL with:

```text
--qpc_time --v2_metrics --exclude_dropped --no_console_stats
```

The merger accepts only the exact PresentMon 2.4.1 v2-metrics column layout checked into `merge-trace.mjs`. It uses `ProcessID`, `SwapChainAddress`, `CPUStartQPC`, `DisplayLatency`, and `AllInputToPhotonLatency`. A frame is eligible only when it was displayed, has input-to-photon data, belongs to the captured live Electron process tree, and identifies a DXGI presentation path. Correlated samples must resolve to exactly one process and one swap chain. Unknown schemas, undisplayed frames, identity mismatches, multiple bounded candidates, cross-swap-chain results, and non-monotonic QPC values fail closed.

`convert-etl.ps1` captures the live Electron root and descendants before offline conversion. The root PID comes from the marks file, while the presenting renderer may be a child PID. This avoids the incorrect assumption that Win32k pointer retrieval or DXGI presentation must be emitted by Electron main.

## Electron marks

The exact non-coordinate envelope remains schema version 2. The controller's canonical trace-session UUID must equal `clock.traceSessionId`. `acknowledgedQpcTicks` must come from native `QueryPerformanceCounter` at acknowledgement acceptance. Raw nonce, lease identity, free text, target rectangles, pointer coordinates, renderer clocks, and wall-clock timestamps are forbidden.

For each acknowledgement, the merger derives:

```text
displayedQpc = CPUStartQPC + DisplayLatency
pointerQpc   = displayedQpc - AllInputToPhotonLatency
```

The derived pointer must be at or before the acknowledgement, and the acknowledgement must be at or before the displayed frame. Both sides must fit the declared bounds. More than one eligible displayed frame is ambiguous and fails. A displayed frame may be consumed once. More than 40 unmatched actions fails, the requested sample minimum is independent, and a benchmark request of at least 200 samples accepts no more than the scheduled 240 acknowledgements.

## Canonical provenance tables

After successful correlation, the raw WPA and PresentMon staging exports are removed. The converter writes exactly two bounded, coordinate-free derived tables for the existing soak provenance closure:

```text
PointerEvents.csv
ProcessId,QpcTimestamp
```

```text
CompositorPresents.csv
EmitterProcessId,ClientProcessId,QpcTimestamp
```

These are derived compatibility tables, not raw WPA or DWM payload exports. In `CompositorPresents.csv`, both PID columns carry the presenting WallTouch client PID already proven by PresentMon, and the timestamp is its displayed-frame QPC. `EmitterProcessId` is a legacy canonical column name here. It does not claim that DWM emitted a native client PID. `soak-trace-provenance.mjs` requires exactly these two files and headers, so no unbounded raw converter export enters the retained provenance directory.

## Qualification gates

`check-prerequisites.ps1` fails unless local provider metadata matches the exact GUID, task, opcode, and event IDs above and PresentMon reports version 2.4.1. `wpr.exe -profiles input-latency.wprp` must parse the checked-in profile. Before any latency claim, the mounted N100 must additionally prove a real elevated WPR capture, real ADK WPAExporter output from the checked-in profile, PresentMon offline conversion, 12-sample preflight, and at least 200 of 240 benchmark correlations. Fixture exporters and this development workstation do not satisfy that hardware gate.

Primary implementation references:

- Microsoft WPAExporter: https://learn.microsoft.com/windows-hardware/test/wpt/exporter
- Microsoft sample WPA Version 2 profile: https://github.com/microsoft/WindowsAppSDK-Samples/blob/main/Samples/WindowsML/capture-logs/WindowsMLProfile.wpaProfile
- Intel PresentMon: https://github.com/GameTechDev/PresentMon
- PresentMon console options: https://github.com/GameTechDev/PresentMon/blob/main/README-ConsoleApplication.md
