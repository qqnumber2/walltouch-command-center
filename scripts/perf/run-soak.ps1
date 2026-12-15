[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][ValidateSet("interaction", "proof", "all-themes", "appliance")][string]$Profile,
  [Parameter(Mandatory = $true)][int]$DurationHours,
  [Parameter(Mandatory = $true)][ValidateSet("100", "125", "150")][string]$ScalePercent,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$QualificationAppPath,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$OutputDirectory,
  [string]$StageAdapterPath
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest
$expectedHours = @{ interaction = 2; proof = 4; "all-themes" = 8; appliance = 72 }[$Profile]
if ($DurationHours -ne $expectedHours) { throw "The $Profile soak requires exactly $expectedHours hours." }
$testMode = $env:WALLTOUCH_PERF_TEST -eq "1"
if ($StageAdapterPath -and -not $testMode) { throw "StageAdapterPath is test-only and requires WALLTOUCH_PERF_TEST=1." }
if ($testMode -and -not $StageAdapterPath) { throw "WALLTOUCH_PERF_TEST requires an explicit stage adapter." }

$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "../.."))
$allowedOutputRoot = [IO.Path]::GetFullPath((Join-Path $projectRoot "artifacts/perf"))
$OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)
$QualificationAppPath = [IO.Path]::GetFullPath($QualificationAppPath)
if ([IO.Path]::GetPathRoot($OutputDirectory).TrimEnd('\') -eq $OutputDirectory.TrimEnd('\')) { throw "OutputDirectory cannot be a filesystem root." }
if ($OutputDirectory.TrimEnd('\') -eq $QualificationAppPath.TrimEnd('\') -or $QualificationAppPath.StartsWith($OutputDirectory.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase) -or $OutputDirectory.StartsWith($QualificationAppPath.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { throw "OutputDirectory and QualificationAppPath must not overlap." }
if (-not $testMode -and -not $OutputDirectory.StartsWith($allowedOutputRoot.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { throw "Real soak output must be a new directory below artifacts/perf." }
if (Test-Path -LiteralPath $OutputDirectory) { throw "OutputDirectory must not already exist." }
if ($StageAdapterPath) {
  $StageAdapterPath = [IO.Path]::GetFullPath($StageAdapterPath); $item = Get-Item -LiteralPath $StageAdapterPath -Force
  if ($item.PSIsContainer -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint -or $item.Length -lt 1 -or $item.Length -gt 1048576) { throw "StageAdapterPath must be a bounded regular test file." }
}
[IO.Directory]::CreateDirectory($OutputDirectory) | Out-Null
$planPath = Join-Path $OutputDirectory "plan.json"
& node (Join-Path $PSScriptRoot "soak-contract.mjs") --profile $Profile --duration-hours $DurationHours --scale-percent $ScalePercent --output $planPath
if ($LASTEXITCODE -ne 0) { throw "The canonical soak plan could not be created." }

$script:plan = Get-Content -LiteralPath $planPath -Raw | ConvertFrom-Json
$script:stageFailure = 0; $script:stageResultPath = Join-Path $OutputDirectory ".stage-result.json"
$script:rootProcessId = 0; $script:preBinding = $null; $script:tooling = $null; $script:qualificationHardware = $null
$script:launchedProcess = $null; $script:workloadProcess = $null; $script:activeTrace = $false
$script:inputInvalidated = $false
$script:qpcFrequencyHz = [int64][Diagnostics.Stopwatch]::Frequency
if ($script:qpcFrequencyHz -lt 1 -or ([int64]1000000000 % $script:qpcFrequencyHz) -ne 0) { throw "The local QPC frequency cannot round-trip Node nanoseconds to raw ticks." }
$script:traceSessionId = [Guid]::NewGuid().ToString().ToLowerInvariant()
$script:startedQpcTicks = [int64]0; $script:warmupCompletedQpcTicks = [int64]0; $script:measurementStartedQpcTicks = [int64]0; $script:endedQpcTicks = [int64]0
$script:lastSafetyCounters = [ordered]@{ rendererCrashes = 0; unhandledRejections = 0; stuckPressedStates = 0; delayedAudioReplays = 0 }
$script:paths = @{
  baselines = Join-Path $OutputDirectory "baselines.jsonl"; samples = Join-Path $OutputDirectory "samples.jsonl"; transitions = Join-Path $OutputDirectory "transitions.jsonl"
  metadata = Join-Path $OutputDirectory "metadata.json"; build = Join-Path $OutputDirectory "qualification-build-manifest.json"
  trace = Join-Path $OutputDirectory "input-latency.etl"; marks = Join-Path $OutputDirectory "electron-marks.json"; wpa = Join-Path $OutputDirectory "wpa-input-latency"; input = Join-Path $OutputDirectory "input-latency.json"
  inputReady = Join-Path $OutputDirectory ".input-workload-ready.json"
  provenance = Join-Path $OutputDirectory "trace-provenance.json"; evidence = Join-Path $OutputDirectory "performance-evidence.json"; report = Join-Path $OutputDirectory "report.json"; manifest = Join-Path $OutputDirectory "run-manifest.json"
}
$script:runInputWorkloadPath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "run-input-workload.ps1"))

function New-RandomHex([int]$ByteCount) { $b = [byte[]]::new($ByteCount); $g = [Security.Cryptography.RandomNumberGenerator]::Create(); try { $g.GetBytes($b); [BitConverter]::ToString($b).Replace("-", "").ToLowerInvariant() } finally { [Array]::Clear($b, 0, $b.Length); $g.Dispose() } }
function Get-FileHashHex([string]$Path) { $s = [Security.Cryptography.SHA256]::Create(); try { [BitConverter]::ToString($s.ComputeHash([IO.File]::ReadAllBytes([IO.Path]::GetFullPath($Path)))).Replace("-", "").ToLowerInvariant() } finally { $s.Dispose() } }
$script:runInputWorkloadSha256 = Get-FileHashHex $script:runInputWorkloadPath
$script:inputSecret = New-RandomHex 32; do { $script:controlSecret = New-RandomHex 32 } while ($script:controlSecret -ceq $script:inputSecret)
$script:inputPipe = "walltouch-input-workload-$(New-RandomHex 16)"; $script:controlPipe = "walltouch-qualification-control-$(New-RandomHex 16)"
if (-not $testMode) { . (Join-Path $PSScriptRoot "qualification-control.ps1") }

function Assert-ExactProperties([object]$Value, [string[]]$Names, [string]$Label) {
  if ($null -eq $Value -or $Value -is [string] -or $Value -is [Array]) { throw "$Label has an unsupported schema." }
  if ((@($Value.PSObject.Properties.Name | Sort-Object) -join "`0") -ne (@($Names | Sort-Object) -join "`0")) { throw "$Label has an unsupported schema." }
}
function Assert-LowerHash([string]$Value, [string]$Label) { if ($Value -cnotmatch '^[a-f0-9]{64}$') { throw "$Label is invalid." } }
function ConvertTo-Literal([string]$Value) { "'" + $Value.Replace("'", "''") + "'" }

function Start-Child([string]$Command, [hashtable]$ChildEnvironment = @{}) {
  $info = [Diagnostics.ProcessStartInfo]::new(); $info.FileName = (Get-Command powershell.exe -ErrorAction Stop | Select-Object -First 1).Source
  $info.Arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command `"$($Command.Replace('`"', '```"'))`""; $info.UseShellExecute = $false; $info.CreateNoWindow = $true; $info.RedirectStandardOutput = $true; $info.RedirectStandardError = $true
  foreach ($entry in $ChildEnvironment.GetEnumerator()) { $info.EnvironmentVariables[[string]$entry.Key] = [string]$entry.Value }
  try { $p = [Diagnostics.Process]::Start($info); if ($null -eq $p) { throw "A required PowerShell child did not launch." }; [pscustomobject]@{ process = $p; stdout = $p.StandardOutput.ReadToEndAsync(); stderr = $p.StandardError.ReadToEndAsync() } }
  finally { foreach ($entry in $ChildEnvironment.GetEnumerator()) { $info.EnvironmentVariables[[string]$entry.Key] = "" } }
}
function Wait-Child([object]$Handle, [int]$TimeoutMs = 300000) {
  if (-not $Handle.process.WaitForExit($TimeoutMs)) { try { $Handle.process.Kill() } catch {}; throw "A required PowerShell child exceeded its time limit." }
  $stdout = $Handle.stdout.GetAwaiter().GetResult(); $stderr = $Handle.stderr.GetAwaiter().GetResult(); $code = $Handle.process.ExitCode; $Handle.process.Dispose()
  if ($code -ne 0) { $script:stageFailure = $code; if ($stderr) { [Console]::Error.WriteLine($stderr.Trim()) }; throw "A required PowerShell child failed with exit code $code." }
  @($stdout -split "`r?`n" | Where-Object { $_ })
}
function Invoke-Child([string]$Command, [hashtable]$ChildEnvironment = @{}, [int]$TimeoutMs = 300000) { Wait-Child (Start-Child $Command $ChildEnvironment) $TimeoutMs }
function Invoke-NodeJson([string[]]$Arguments, [hashtable]$ChildEnvironment = @{}) {
  if ($ChildEnvironment.Count -gt 0) { $node = ConvertTo-Literal ((Get-Command node -ErrorAction Stop).Source); $args = ($Arguments | ForEach-Object { ConvertTo-Literal $_ }) -join ' '; $lines = @(Invoke-Child "& $node $args" $ChildEnvironment) }
  else { $global:LASTEXITCODE = 0; $lines = @(& node @Arguments); if ($LASTEXITCODE -ne 0) { $script:stageFailure = $LASTEXITCODE; throw "Node evidence command failed with exit code $LASTEXITCODE." } }
  if ($lines.Count -lt 1) { throw "Node evidence command returned no result." }; try { $lines[-1] | ConvertFrom-Json } catch { throw "Node evidence command returned malformed JSON." }
}
function Read-BoundedJson([string]$Path, [long]$MaximumBytes = 67108864) {
  $item = Get-Item -LiteralPath ([IO.Path]::GetFullPath($Path)) -Force
  if ($item.PSIsContainer -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint -or $item.Length -lt 2 -or $item.Length -gt $MaximumBytes) { throw "A required evidence file is missing, linked, or outside its byte bound." }
  [IO.File]::ReadAllText($item.FullName, [Text.UTF8Encoding]::new($false, $true)) | ConvertFrom-Json
}

function Invoke-Control([hashtable]$Request) {
  if ($null -eq $script:launchedProcess) { throw "The qualification process is not launched." }
  Invoke-WallTouchQualificationControl -Request $Request -PipeName $script:controlPipe -ControlSecretHex $script:controlSecret -InputAuthenticationSecretHex $script:inputSecret -TraceSessionId $script:traceSessionId -RootProcessId $script:launchedProcess.Id -TimeoutMs 5000
}
function Set-Scene([string]$ThemeId, [string]$MotionLevel) {
  $r = Invoke-Control @{ type = "set-scene"; themeId = $ThemeId; motionLevel = $MotionLevel }
  if ($r.type -ne "scene-applied" -or $r.themeId -cne $ThemeId -or $r.motionLevel -cne $MotionLevel) { throw "Qualification scene control did not prove the requested scene." }
}
function Wait-UntilQpc([int64]$Target) {
  while (($now = [Diagnostics.Stopwatch]::GetTimestamp()) -lt $Target) { $ms = [Math]::Floor(($Target - $now) * 1000 / $script:qpcFrequencyHz); if ($ms -gt 2) { Start-Sleep -Milliseconds ([Math]::Min(250, $ms - 1)) } }
}
function Get-TreeIds([int]$RootId) {
  $records = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId)
  if (-not ($records | Where-Object { [int]$_.ProcessId -eq $RootId })) { throw "The qualification root process is not running." }
  $ids = [Collections.Generic.HashSet[int]]::new(); [void]$ids.Add($RootId); $pending = [Collections.Generic.Queue[int]]::new(); $pending.Enqueue($RootId)
  while ($pending.Count) { $parent = $pending.Dequeue(); foreach ($record in $records) { if ([int]$record.ParentProcessId -eq $parent -and $ids.Add([int]$record.ProcessId)) { $pending.Enqueue([int]$record.ProcessId) } } }
  @($ids)
}
function Get-RawSample([string]$ExpectedThemeId) {
  if ($script:launchedProcess.HasExited) { throw "The qualification root process exited unexpectedly." }
  [double]$cpu = 0; [int64]$workingSet = 0; [int]$count = 0
  foreach ($pidValue in @(Get-TreeIds $script:rootProcessId)) { try { $p = Get-Process -Id $pidValue -ErrorAction Stop; $cpu += if ($null -eq $p.CPU) { 0 } else { [double]$p.CPU }; $workingSet += [int64]$p.WorkingSet64; $count++ } catch [Microsoft.PowerShell.Commands.ProcessCommandException] {} }
  if ($count -lt 1) { throw "The qualification process tree became empty." }
  $r = Invoke-Control @{ type = "sample-performance" }
  if ($r.type -ne "performance-sample" -or $r.renderer.themeId -cne $ExpectedThemeId) { throw "The authenticated renderer sample differs from the scheduled theme." }
  foreach ($value in $r.safetyCounters.PSObject.Properties.Value) { if ([int64]$value -ne 0) { throw "A qualification safety counter became nonzero." } }
  $script:lastSafetyCounters = [ordered]@{ rendererCrashes = [int64]$r.safetyCounters.rendererCrashes; unhandledRejections = [int64]$r.safetyCounters.unhandledRejections; stuckPressedStates = [int64]$r.safetyCounters.stuckPressedStates; delayedAudioReplays = [int64]$r.safetyCounters.delayedAudioReplays }
  [ordered]@{ themeId = $ExpectedThemeId; qpcTicks = [int64]$r.qpcTicks; rootProcessId = $script:rootProcessId; processCount = $count; cumulativeCpuSeconds = [Math]::Round($cpu, 6); workingSetBytes = $workingSet; renderer = [ordered]@{ decodedThemeBytes = [int64]$r.renderer.decodedThemeBytes; liveAudioNodeCount = [int64]$r.renderer.liveAudioNodeCount; cacheBytes = [int64]$r.renderer.cacheBytes } }
}
function New-JsonlWriter([string]$Path) { [IO.StreamWriter]::new([IO.FileStream]::new($Path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read), [Text.UTF8Encoding]::new($false)) }
function Write-Jsonl([IO.StreamWriter]$Writer, [object]$Value) { $Writer.WriteLine(($Value | ConvertTo-Json -Compress -Depth 8)); $Writer.Flush() }

function Start-Trace {
  $traceScript = ConvertTo-Literal ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot "trace-input.ps1"))); $wpr = ConvertTo-Literal $script:tooling.wprPath; $profile = ConvertTo-Literal $script:tooling.wprProfilePath; $trace = ConvertTo-Literal $script:paths.trace
  [void](Invoke-Child "& $traceScript -Action Start -WprPath $wpr -ProfilePath $profile -TracePath $trace"); $script:activeTrace = $true
}
function Start-InputTraceWorkload {
  $helper = ConvertTo-Literal ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot "soak-input-trace.ps1"))); $workload = ConvertTo-Literal $script:runInputWorkloadPath; $traceScript = ConvertTo-Literal ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot "trace-input.ps1")))
  $wpr = ConvertTo-Literal $script:tooling.wprPath; $profile = ConvertTo-Literal $script:tooling.wprProfilePath; $trace = ConvertTo-Literal $script:paths.trace; $marks = ConvertTo-Literal $script:paths.marks; $ready = ConvertTo-Literal $script:paths.inputReady
  $mode = if ($script:plan.inputWorkload.mode -eq "interaction-soak") { "InteractionSoak" } else { "Benchmark" }
  $duration = [int]$script:plan.inputWorkload.durationSeconds
  Start-Child "& $helper -WorkloadScriptPath $workload -TraceScriptPath $traceScript -WprPath $wpr -ProfilePath $profile -TracePath $trace -MarksPath $marks -ReadyPath $ready -Mode $mode -DurationSeconds $duration" @{
    WALLTOUCH_INPUT_AUTH_TOKEN = $script:inputSecret
    WALLTOUCH_INPUT_PIPE_NAME = $script:inputPipe
    WALLTOUCH_TRACE_SESSION_ID = $script:traceSessionId
    WALLTOUCH_ROOT_PROCESS_ID = [string]$script:launchedProcess.Id
  }
}
function Stop-ActiveTrace {
  if (-not $script:activeTrace -or $null -eq $script:tooling) { return }
  if ($null -ne $script:workloadProcess -and -not $script:workloadProcess.process.HasExited) { try { $script:workloadProcess.process.Kill() } catch {}; [void]$script:workloadProcess.process.WaitForExit(5000) }
  $traceScript = ConvertTo-Literal ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot "trace-input.ps1"))); $wpr = ConvertTo-Literal $script:tooling.wprPath; $profile = ConvertTo-Literal $script:tooling.wprProfilePath; $trace = ConvertTo-Literal $script:paths.trace
  [void](Invoke-Child "& $traceScript -Action Stop -WprPath $wpr -ProfilePath $profile -TracePath $trace"); $script:activeTrace = $false
}
function Stop-QualificationTree {
  if ($null -ne $script:workloadProcess) { try { if (-not $script:workloadProcess.process.HasExited) { $script:workloadProcess.process.Kill() }; [void]$script:workloadProcess.process.WaitForExit(5000); [void]$script:workloadProcess.stdout.GetAwaiter().GetResult(); [void]$script:workloadProcess.stderr.GetAwaiter().GetResult(); $script:workloadProcess.process.Dispose() } catch {}; $script:workloadProcess = $null }
  if ($null -eq $script:launchedProcess) { return }
  $root = [int]$script:launchedProcess.Id
  for ($attempt = 0; $attempt -lt 3; $attempt++) { try { $ids = @(Get-TreeIds $root) } catch { $ids = @($root) }; foreach ($id in @($ids | Sort-Object -Descending)) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }; Start-Sleep -Milliseconds 100; if (-not (Get-Process -Id $root -ErrorAction SilentlyContinue)) { break } }
  if (Get-Process -Id $root -ErrorAction SilentlyContinue) { throw "The exact qualification process tree did not terminate." }
  $script:launchedProcess.Dispose(); $script:launchedProcess = $null
}

function Invoke-AdapterStage([string]$Name) {
  if (Test-Path -LiteralPath $script:stageResultPath) { [IO.File]::Delete($script:stageResultPath) }
  $global:LASTEXITCODE = 0; & $StageAdapterPath -Stage $Name -ArgumentsJson ($script:plan | ConvertTo-Json -Depth 16 -Compress) -ResultPath $script:stageResultPath; $code = $global:LASTEXITCODE
  if ($code -ne 0) { $script:stageFailure = $code; throw "Stage '$Name' failed with exit code $code." }
  if (-not (Test-Path -LiteralPath $script:stageResultPath -PathType Leaf)) { throw "Stage '$Name' did not create its result artifact." }
  $item = Get-Item -LiteralPath $script:stageResultPath -Force
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint -or $item.Length -lt 2 -or $item.Length -gt 1048576) { throw "Stage '$Name' returned an invalid result artifact." }
  try { Get-Content -LiteralPath $script:stageResultPath -Raw | ConvertFrom-Json } finally { [IO.File]::Delete($script:stageResultPath) }
}
function Assert-StageResult([string]$Name, [object]$Result) {
  switch ($Name) {
    "prerequisites" { Assert-ExactProperties $Result @("ready", "qualificationProfile") "Prerequisite result"; if (-not $Result.ready -or $Result.qualificationProfile -ne "qualification") { throw "Prerequisites did not bind a qualification package." } }
    "pre-bind-bundle" { Assert-ExactProperties $Result @("profile", "manifestSha256", "bundleSha256") "Pre-bind result"; if ($Result.profile -ne "qualification") { throw "Pre-bind package is not qualification." }; Assert-LowerHash $Result.manifestSha256 "Pre-bind manifest hash"; Assert-LowerHash $Result.bundleSha256 "Pre-bind bundle hash"; $script:preBinding = $Result }
    "launch" { Assert-ExactProperties $Result @("rootProcessId") "Launch result"; if ([int64]$Result.rootProcessId -lt 1) { throw "Launch did not return a root process." }; $script:rootProcessId = [int]$Result.rootProcessId }
    "ready" {
      Assert-ExactProperties $Result @("profile", "interfaceVersion", "route", "rootProcessId", "qualificationHardware") "Readiness result"
      if ($Result.profile -ne "qualification" -or $Result.interfaceVersion -ne 2 -or $Result.route -ne "qualification-input" -or $Result.rootProcessId -ne $script:rootProcessId) { throw "Authenticated readiness does not bind the launched qualification shell." }
      $h = $Result.qualificationHardware; Assert-ExactProperties $h @("id", "cpuModel", "logicalProcessorCount", "osBuild", "nativeResolution", "windowsScalePercent") "Qualification hardware"; Assert-ExactProperties $h.nativeResolution @("width", "height") "Qualification resolution"
      if ($h.cpuModel -notmatch '\bIntel\b' -or $h.cpuModel -notmatch '\bN100\b' -or $h.nativeResolution.width -ne 1440 -or $h.nativeResolution.height -ne 2560 -or $h.windowsScalePercent -ne [int]$ScalePercent) { throw "Qualification hardware is not the requested Intel N100 native 1440x2560 matrix." }
    }
    "warmup" { Assert-ExactProperties $Result @("warmupSeconds", "baselineSecondsPerTheme", "baselineThemeIds", "startedQpcTicks", "warmupCompletedQpcTicks") "Warmup result"; if ($Result.warmupSeconds -ne $script:plan.warmupSeconds -or $Result.baselineSecondsPerTheme -ne $script:plan.stillBaselineSecondsPerTheme -or (@($Result.baselineThemeIds) -join "`0") -ne (@($script:plan.themeIds) -join "`0") -or $Result.startedQpcTicks -ge $Result.warmupCompletedQpcTicks) { throw "Warmup did not prove the separate profile warmup and per-theme Still baseline plan." }; if (-not $testMode -and [Math]::Abs((($Result.warmupCompletedQpcTicks - $Result.startedQpcTicks) / $script:qpcFrequencyHz) - $script:plan.warmupSeconds) -gt 1) { throw "Observed profile warmup duration is outside tolerance." } }
    "input-start" {
      Assert-ExactProperties $Result @("started", "workloadReadyQpcTicks", "measurementStartedQpcTicks") "Input start result"
      $firstScheduledOffsetTicks = [int64][Math]::Round(([double]$script:plan.inputWorkload.firstScheduledAtMs * $script:qpcFrequencyHz) / 1000)
      if (-not $Result.started -or [int64]$Result.workloadReadyQpcTicks -lt 1 -or [int64]$Result.measurementStartedQpcTicks -lt [int64]$Result.workloadReadyQpcTicks -or [int64]$Result.measurementStartedQpcTicks -ge [int64]$Result.workloadReadyQpcTicks + $firstScheduledOffsetTicks) {
        throw "The measurement anchor must follow authenticated workload readiness and precede its first canonical action."
      }
      $script:measurementStartedQpcTicks = [int64]$Result.measurementStartedQpcTicks
    }
    "collect" { Assert-ExactProperties $Result @("rawMeasuredSampleCount", "transitionCount", "unexpectedExits", "safetyCounters") "Collection result"; if ($Result.rawMeasuredSampleCount -ne $script:plan.rawMeasuredSampleCount -or $Result.transitionCount -ne @($script:plan.transitions).Count -or $Result.unexpectedExits -ne 0) { throw "Collection did not cover the complete soak schedule." }; Assert-ExactProperties $Result.safetyCounters @("rendererCrashes", "unhandledRejections", "stuckPressedStates", "delayedAudioReplays") "Collection safety counters"; foreach ($value in $Result.safetyCounters.PSObject.Properties.Value) { if ($value -ne 0) { throw "Soak safety counters must remain zero." } } }
    "input-finalize" { Assert-ExactProperties $Result @("mode", "durationSeconds", "scheduledActions", "firstScheduledAtMs", "lastScheduledAtMs", "correlatedSampleCount") "Input result"; $expected = $script:plan.inputWorkload; if ($Result.mode -cne $expected.mode -or $Result.durationSeconds -ne $expected.durationSeconds -or $Result.scheduledActions -ne $expected.scheduledActions -or $Result.firstScheduledAtMs -ne $expected.firstScheduledAtMs -or $Result.lastScheduledAtMs -ne $expected.lastScheduledAtMs -or $Result.correlatedSampleCount -lt $expected.minimumCorrelatedSamples -or $Result.correlatedSampleCount -gt $expected.maximumCorrelatedSamples) { throw "Soak input evidence does not match the complete canonical workload schedule." } }
    "invalidate-and-sample" { Assert-ExactProperties $Result @("invalidated", "postInvalidationSampleQpcTicks", "safetyCounters") "Post-invalidation result"; if (-not $Result.invalidated -or [int64]$Result.postInvalidationSampleQpcTicks -lt 1) { throw "Input authority was not invalidated and sampled before assembly." }; Assert-ExactProperties $Result.safetyCounters @("rendererCrashes", "unhandledRejections", "stuckPressedStates", "delayedAudioReplays") "Post-invalidation safety counters"; foreach ($value in $Result.safetyCounters.PSObject.Properties.Value) { if ($value -ne 0) { throw "Post-invalidation safety counters must remain zero." } } }
    "assemble" { Assert-ExactProperties $Result @("evidenceWritten", "reportWritten", "manifestWritten") "Assembly result"; if (-not $Result.evidenceWritten -or -not $Result.reportWritten -or -not $Result.manifestWritten) { throw "Soak assembly did not produce every artifact." } }
    { $_ -in @("validate-report", "verify-manifest", "scan-privacy") } { Assert-ExactProperties $Result @("valid") "$Name result"; if (-not $Result.valid) { throw "$Name failed." } }
    "post-bind-bundle" { Assert-ExactProperties $Result @("profile", "manifestSha256", "bundleSha256") "Post-bind result"; if ($Result.profile -ne "qualification" -or $null -eq $script:preBinding -or $Result.manifestSha256 -cne $script:preBinding.manifestSha256 -or $Result.bundleSha256 -cne $script:preBinding.bundleSha256) { throw "Qualification bundle changed during the soak." } }
    "invalidate-input" { Assert-ExactProperties $Result @("invalidated") "Invalidation result"; if (-not $Result.invalidated) { throw "Input authority was not invalidated." } }
    "cleanup" { Assert-ExactProperties $Result @("terminated") "Cleanup result"; if (-not $Result.terminated) { throw "Qualification process cleanup failed." } }
    default { throw "Unsupported soak stage '$Name'." }
  }
}

function Invoke-RealStage([string]$Name) {
  switch ($Name) {
    "prerequisites" {
      $checker = ConvertTo-Literal ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot "check-prerequisites.ps1"))); $app = ConvertTo-Literal $QualificationAppPath
      $lines = @(Invoke-Child "& $checker -QualificationAppPath $app"); if ($lines.Count -lt 1) { throw "Qualification prerequisites returned no result." }; $script:tooling = $lines[-1] | ConvertFrom-Json
      [pscustomobject]@{ ready = [bool]$script:tooling.ready; qualificationProfile = [string]$script:tooling.qualificationProfile }
    }
    "pre-bind-bundle" {
      $v = Invoke-NodeJson @((Join-Path $PSScriptRoot "verify-qualification-bundle.mjs"), "--app", $QualificationAppPath); $source = Join-Path $QualificationAppPath "build-manifest.json"; $hash = Get-FileHashHex $source
      [IO.File]::Copy($source, $script:paths.build, $false); if ((Get-FileHashHex $script:paths.build) -cne $hash) { throw "The copied qualification manifest changed." }
      [pscustomobject]@{ profile = $v.profile; manifestSha256 = $hash; bundleSha256 = $v.bundleSha256 }
    }
    "launch" {
      $entry = Join-Path $QualificationAppPath "main\index.js"; $electron = Join-Path $projectRoot "node_modules\electron\dist\electron.exe"
      if (-not (Test-Path -LiteralPath $entry -PathType Leaf) -or -not (Test-Path -LiteralPath $electron -PathType Leaf)) { throw "The qualification main entry or local Electron executable is missing." }
      $info = [Diagnostics.ProcessStartInfo]::new(); $info.FileName = $electron; $info.Arguments = ('"{0}" --walltouch-qualification-route=qualification-input' -f $entry); $info.WorkingDirectory = $QualificationAppPath; $info.UseShellExecute = $false
      $values = [ordered]@{ WALLTOUCH_INPUT_PIPE_NAME = $script:inputPipe; WALLTOUCH_INPUT_AUTH_TOKEN = $script:inputSecret; WALLTOUCH_INPUT_DRIVER_SHA256 = $script:runInputWorkloadSha256; WALLTOUCH_QUALIFICATION_CONTROL_PIPE_NAME = $script:controlPipe; WALLTOUCH_QUALIFICATION_CONTROL_SECRET = $script:controlSecret; WALLTOUCH_QPC_FREQUENCY_HZ = [string]$script:qpcFrequencyHz; WALLTOUCH_TRACE_SESSION_ID = $script:traceSessionId }
      if ($Profile -eq "interaction") { $values["WALLTOUCH_INPUT_LEASE_DURATION_MS"] = [string](($script:plan.warmupSeconds + $script:plan.stillBaselineSecondsPerTheme + $script:plan.durationSeconds + 300) * 1000) }
      try { foreach ($e in $values.GetEnumerator()) { $info.EnvironmentVariables[$e.Key] = $e.Value }; $script:launchedProcess = [Diagnostics.Process]::Start($info); if ($null -eq $script:launchedProcess) { throw "The qualification Electron process did not launch." } } finally { foreach ($e in $values.GetEnumerator()) { $info.EnvironmentVariables[$e.Key] = "" }; $values = $null }
      [pscustomobject]@{ rootProcessId = [int]$script:launchedProcess.Id }
    }
    "ready" { $r = Invoke-Control @{ type = "ready" }; $script:qualificationHardware = $r.qualificationHardware; [pscustomobject]@{ profile = $r.profile; interfaceVersion = [int]$r.interfaceVersion; route = $r.route; rootProcessId = [int]$r.rootProcessId; qualificationHardware = $r.qualificationHardware } }
    "warmup" {
      Set-Scene $script:plan.warmupThemeId "still"
      $warmupOrigin = [Diagnostics.Stopwatch]::GetTimestamp()
      for ($index = 0; $index -le [int]$script:plan.warmupSeconds; $index++) {
        Wait-UntilQpc ($warmupOrigin + [int64]$index * $script:qpcFrequencyHz)
        $sample = Get-RawSample $script:plan.warmupThemeId
        if ($script:startedQpcTicks -eq 0) { $script:startedQpcTicks = [int64]$sample.qpcTicks }
      }
      $script:warmupCompletedQpcTicks = [int64]$sample.qpcTicks
      $writer = New-JsonlWriter $script:paths.baselines
      try {
        foreach ($allocation in @($script:plan.stillBaselineAllocations)) {
          Set-Scene $allocation.themeId "still"
          $baselineOrigin = [Diagnostics.Stopwatch]::GetTimestamp()
          for ($index = 0; $index -le [int]$allocation.seconds; $index++) { Wait-UntilQpc ($baselineOrigin + [int64]$index * $script:qpcFrequencyHz); Write-Jsonl $writer (Get-RawSample $allocation.themeId) }
        }
      } finally { $writer.Dispose() }
      Set-Scene $script:plan.segments[0].themeId "cinematic"
      [pscustomobject]@{ warmupSeconds = [int]$script:plan.warmupSeconds; baselineSecondsPerTheme = [int]$script:plan.stillBaselineSecondsPerTheme; baselineThemeIds = @($script:plan.themeIds); startedQpcTicks = $script:startedQpcTicks; warmupCompletedQpcTicks = $script:warmupCompletedQpcTicks }
    }
    "input-start" {
      Start-Trace
      if (Test-Path -LiteralPath $script:paths.inputReady) { throw "Workload readiness output already exists." }
      $script:workloadProcess = Start-InputTraceWorkload
      $readyDeadline = [Diagnostics.Stopwatch]::GetTimestamp() + 30 * $script:qpcFrequencyHz
      while (-not (Test-Path -LiteralPath $script:paths.inputReady -PathType Leaf)) {
        if ($script:workloadProcess.process.HasExited) { throw "The authenticated input workload exited before publishing readiness." }
        if ([Diagnostics.Stopwatch]::GetTimestamp() -ge $readyDeadline) { throw "The authenticated input workload did not publish readiness within 30 seconds." }
        Start-Sleep -Milliseconds 50
      }
      try { $ready = Read-BoundedJson $script:paths.inputReady 4096 }
      finally { if (Test-Path -LiteralPath $script:paths.inputReady) { Remove-Item -LiteralPath $script:paths.inputReady -Force } }
      Assert-ExactProperties $ready @("schemaVersion", "mode", "durationSeconds", "readyQpcTicks") "Workload readiness"
      $expectedMode = $script:plan.inputWorkload.mode -replace '-', ''
      if ($ready.schemaVersion -ne 1 -or $ready.mode -cne $expectedMode -or $ready.durationSeconds -ne $script:plan.inputWorkload.durationSeconds -or [int64]$ready.readyQpcTicks -lt 1) { throw "Workload readiness is not bound to the canonical authenticated input schedule." }
      $script:pendingSeedSample = Get-RawSample $script:plan.segments[0].themeId
      [pscustomobject]@{ started = $true; workloadReadyQpcTicks = [int64]$ready.readyQpcTicks; measurementStartedQpcTicks = [int64]$script:pendingSeedSample.qpcTicks }
    }
    "collect" {
      $samples = New-JsonlWriter $script:paths.samples; $transitions = New-JsonlWriter $script:paths.transitions
      try {
        Write-Jsonl $samples $script:pendingSeedSample; $prior = [int64]$script:pendingSeedSample.qpcTicks
        for ($index = 1; $index -le [int]$script:plan.durationSeconds; $index++) {
          $target = $script:measurementStartedQpcTicks + [int64]$index * $script:qpcFrequencyHz
          if ($index % 1200 -eq 0 -and $index -lt [int]$script:plan.durationSeconds -and @($script:plan.transitions).Count) { $t = @($script:plan.transitions)[([int]($index / 1200)) - 1]; Wait-UntilQpc $target; $start = [Diagnostics.Stopwatch]::GetTimestamp(); Set-Scene $t.toThemeId "cinematic"; $end = [Diagnostics.Stopwatch]::GetTimestamp(); Write-Jsonl $transitions ([ordered]@{ startedQpcTicks = $start; completedQpcTicks = $end; fromThemeId = $t.fromThemeId; toThemeId = $t.toThemeId }) } else { Wait-UntilQpc $target }
          $segment = [Math]::Min([int][Math]::Floor($index / 1200), @($script:plan.segments).Count - 1); $themeId = @($script:plan.segments)[$segment].themeId; $sample = Get-RawSample $themeId; $delta = [int64]$sample.qpcTicks - $prior
          if ($delta -lt $script:qpcFrequencyHz * 0.9 -or $delta -gt $script:qpcFrequencyHz * 1.1) { throw "An observed soak sample missed the bounded one-second QPC cadence." }
          Write-Jsonl $samples $sample; $prior = [int64]$sample.qpcTicks
        }
        $script:endedQpcTicks = $prior
      } finally { $samples.Dispose(); $transitions.Dispose() }
      [pscustomobject]@{ rawMeasuredSampleCount = [int]$script:plan.rawMeasuredSampleCount; transitionCount = @($script:plan.transitions).Count; unexpectedExits = 0; safetyCounters = [pscustomobject]$script:lastSafetyCounters }
    }
    "input-finalize" {
      if ($null -eq $script:workloadProcess) { throw "The input trace workload was not started." }; $lines = @(Wait-Child $script:workloadProcess 180000); $script:workloadProcess = $null; $script:activeTrace = $false; $completion = $null
      foreach ($line in $lines) { try { $candidate = $line | ConvertFrom-Json; if ($candidate.mode -eq ($script:plan.inputWorkload.mode -replace '-', '')) { $completion = $candidate } } catch {} }
      $expected = $script:plan.inputWorkload
      if ($null -eq $completion -or -not $completion.completed -or $completion.durationSeconds -ne $expected.durationSeconds -or $completion.scheduledActions -ne $expected.scheduledActions -or $completion.firstScheduledAtMs -ne $expected.firstScheduledAtMs -or $completion.lastScheduledAtMs -ne $expected.lastScheduledAtMs) { throw "The input workload did not complete the exact canonical soak schedule." }
      $converter = ConvertTo-Literal ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot "convert-etl.ps1"))); $trace = ConvertTo-Literal $script:paths.trace; $exporter = ConvertTo-Literal $script:tooling.wpaExporterPath; $presentMon = ConvertTo-Literal $script:tooling.presentMonPath; $profile = ConvertTo-Literal $script:tooling.wpaProfilePath; $wpa = ConvertTo-Literal $script:paths.wpa; $marks = ConvertTo-Literal $script:paths.marks; $output = ConvertTo-Literal $script:paths.input
      [void](Invoke-Child "& $converter -TracePath $trace -WpaExporterPath $exporter -PresentMonPath $presentMon -ProfilePath $profile -OutputDirectory $wpa -ElectronMarksPath $marks -OutputPath $output -TraceSessionId $($script:traceSessionId) -MinimumCorrelatedSamples $($expected.minimumCorrelatedSamples) -MaximumCorrelatedSamples $($expected.maximumCorrelatedSamples)")
      $c = Read-BoundedJson $script:paths.input; $count = @($c.samples).Count
      if ($c.schemaVersion -ne 2 -or $c.qualificationPid -ne $script:rootProcessId -or $c.clock.frequencyHz -ne $script:qpcFrequencyHz -or $c.clock.traceSessionId -cne $script:traceSessionId -or $c.correlatedSampleCount -ne $count -or $count -lt $expected.minimumCorrelatedSamples -or $count -gt $expected.maximumCorrelatedSamples) { throw "Input evidence is not bound to the canonical launched-process correlation envelope." }
      [void](Invoke-NodeJson @((Join-Path $PSScriptRoot "soak-trace-provenance.mjs"), "--root", $OutputDirectory, "--trace", $script:paths.trace, "--marks", $script:paths.marks, "--wpa", $script:paths.wpa, "--trace-session-id", $script:traceSessionId, "--output", $script:paths.provenance))
      foreach ($temporary in @($script:paths.trace, $script:paths.marks, $script:paths.wpa)) { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Recurse -Force } }
      [pscustomobject]@{ mode = [string]$expected.mode; durationSeconds = [int]$expected.durationSeconds; scheduledActions = [int]$expected.scheduledActions; firstScheduledAtMs = [int]$expected.firstScheduledAtMs; lastScheduledAtMs = [int]$expected.lastScheduledAtMs; correlatedSampleCount = $count }
    }
    "invalidate-and-sample" {
      $response = Invoke-Control @{ type = "invalidate-input" }
      if ($response.type -ne "input-invalidated") { throw "Qualification control did not invalidate input authority before assembly." }
      $script:inputInvalidated = $true
      $finalThemeId = @($script:plan.segments)[-1].themeId; $sample = Get-RawSample $finalThemeId
      [pscustomobject]@{ invalidated = $true; postInvalidationSampleQpcTicks = [int64]$sample.qpcTicks; safetyCounters = [pscustomobject]$script:lastSafetyCounters }
    }
    "assemble" {
      $metadata = [ordered]@{ schemaVersion = "walltouch-soak-capture-v1"; qualificationHardware = $script:qualificationHardware; run = [ordered]@{ rootProcessId = $script:rootProcessId; clock = [ordered]@{ domain = "qpc"; frequencyHz = $script:qpcFrequencyHz; traceSessionId = $script:traceSessionId }; startedQpcTicks = $script:startedQpcTicks; warmupCompletedQpcTicks = $script:warmupCompletedQpcTicks; measurementStartedQpcTicks = $script:measurementStartedQpcTicks; endedQpcTicks = $script:endedQpcTicks; motionLevel = "cinematic"; declaredThemeCacheBytes = 0 }; safetyCounters = $script:lastSafetyCounters }
      [IO.File]::WriteAllText($script:paths.metadata, ($metadata | ConvertTo-Json -Depth 12), [Text.UTF8Encoding]::new($false))
      [void](Invoke-NodeJson @((Join-Path $PSScriptRoot "soak-finalize.mjs"), "--plan", $planPath, "--metadata", $script:paths.metadata, "--baselines", $script:paths.baselines, "--samples", $script:paths.samples, "--transitions", $script:paths.transitions, "--build-manifest", $script:paths.build, "--input-latency", $script:paths.input, "--trace-provenance", $script:paths.provenance, "--evidence-out", $script:paths.evidence, "--report-out", $script:paths.report, "--manifest-out", $script:paths.manifest))
      [pscustomobject]@{ evidenceWritten = (Test-Path -LiteralPath $script:paths.evidence -PathType Leaf); reportWritten = (Test-Path -LiteralPath $script:paths.report -PathType Leaf); manifestWritten = (Test-Path -LiteralPath $script:paths.manifest -PathType Leaf) }
    }
    "validate-report" { $r = Invoke-NodeJson @((Join-Path $PSScriptRoot "validate-report.mjs"), "--input", $script:paths.report); [pscustomobject]@{ valid = [bool]$r.valid } }
    "verify-manifest" { $r = Invoke-NodeJson @((Join-Path $PSScriptRoot "soak-verify-manifest.mjs"), "--directory", $OutputDirectory); [pscustomobject]@{ valid = [bool]$r.valid } }
    "scan-privacy" { $r = Invoke-NodeJson @((Join-Path $PSScriptRoot "scan-performance-artifacts.mjs"), "--root", $OutputDirectory, "--secret-env", "WALLTOUCH_CONTROL_SECRET", "--secret-env", "WALLTOUCH_INPUT_SECRET") @{ WALLTOUCH_CONTROL_SECRET = $script:controlSecret; WALLTOUCH_INPUT_SECRET = $script:inputSecret }; [pscustomobject]@{ valid = ($r.verdict -eq "PASS") } }
    "post-bind-bundle" { $v = Invoke-NodeJson @((Join-Path $PSScriptRoot "verify-qualification-bundle.mjs"), "--app", $QualificationAppPath, "--expected-bundle-sha256", $script:preBinding.bundleSha256); [pscustomobject]@{ profile = $v.profile; manifestSha256 = Get-FileHashHex (Join-Path $QualificationAppPath "build-manifest.json"); bundleSha256 = $v.bundleSha256 } }
    "invalidate-input" { if ($script:inputInvalidated -or $null -eq $script:launchedProcess -or $script:launchedProcess.HasExited) { [pscustomobject]@{ invalidated = $true } } else { $r = Invoke-Control @{ type = "invalidate-input" }; $script:inputInvalidated = ($r.type -eq "input-invalidated"); [pscustomobject]@{ invalidated = $script:inputInvalidated } } }
    "cleanup" {
      $traceError = $null; $treeError = $null
      try { Stop-ActiveTrace } catch { $traceError = $_ }
      try { Stop-QualificationTree } catch { $treeError = $_ }
      if (Test-Path -LiteralPath $script:paths.inputReady) { Remove-Item -LiteralPath $script:paths.inputReady -Force }
      if ($null -ne $traceError) { throw $traceError }; if ($null -ne $treeError) { throw $treeError }
      [pscustomobject]@{ terminated = $true }
    }
    default { throw "Unsupported real soak stage '$Name'." }
  }
}
function Invoke-Stage([string]$Name) { $result = if ($testMode) { Invoke-AdapterStage $Name } else { Invoke-RealStage $Name }; Assert-StageResult $Name $result }

$runError = $null
try {
  foreach ($stage in @("prerequisites", "pre-bind-bundle", "launch", "ready", "warmup", "input-start", "collect", "input-finalize", "invalidate-and-sample", "assemble", "validate-report", "verify-manifest", "scan-privacy", "post-bind-bundle")) { Invoke-Stage $stage }
  if ($testMode) { [Console]::Out.WriteLine('{"testHarnessComplete":true,"hardwareQualified":false}') }
} catch { $runError = $_ }
finally {
  foreach ($stage in @("invalidate-input", "cleanup")) { try { Invoke-Stage $stage } catch { if ($null -eq $runError) { $runError = $_ } } }
  $script:inputSecret = $null; $script:controlSecret = $null; $script:inputPipe = $null; $script:controlPipe = $null
}
if ($script:stageFailure -ne 0) { exit $script:stageFailure }
if ($null -ne $runError) { throw $runError }
