[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][ValidateRange(1, 2147483647)][int]$RootProcessId,
  [Parameter(Mandatory = $true)][ValidateRange(1, 259201)][int]$SampleCount,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$OutputPath,
  [Parameter(Mandatory = $true)][ValidatePattern('^walltouch-qualification-control-[a-f0-9]{32,64}$')][string]$ControlPipeName,
  [Parameter(Mandatory = $true)][ValidatePattern('^[a-f0-9]{64}$')][string]$ControlSecretHex,
  [Parameter(Mandatory = $true)][ValidatePattern('^[a-f0-9]{64}$')][string]$InputAuthenticationSecretHex,
  [Parameter(Mandatory = $true)][ValidatePattern('^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$')][string]$TraceSessionId,
  [Parameter(Mandatory = $true)][ValidateRange(1, 10000000000)][long]$QpcFrequencyHz,
  [string]$SampleAdapterPath,
  [switch]$NoDelay
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

if ($ControlSecretHex -ceq $InputAuthenticationSecretHex) { throw "Qualification control and input authentication secrets must be distinct." }
if ((-not [string]::IsNullOrEmpty($SampleAdapterPath) -or $NoDelay) -and $env:WALLTOUCH_PERF_TEST -cne "1") {
  throw "A performance test adapter or NoDelay requires WALLTOUCH_PERF_TEST=1."
}

if ([string]::IsNullOrEmpty($SampleAdapterPath)) {
  . (Join-Path $PSScriptRoot "qualification-control.ps1")
} else {
  $resolvedAdapter = [IO.Path]::GetFullPath($SampleAdapterPath)
  if (-not [IO.File]::Exists($resolvedAdapter)) { throw "Performance test adapter does not exist." }
  . $resolvedAdapter
  if (-not (Get-Command Invoke-WallTouchQualificationPerformanceSample -CommandType Function -ErrorAction SilentlyContinue)) {
    throw "Performance test adapter does not define the required function."
  }
}

function Get-WallTouchProcessTreeIds {
  param([int]$RootId)
  $records = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId)
  if (-not ($records | Where-Object { [int]$_.ProcessId -eq $RootId })) { throw "Root process $RootId is not running." }
  $selected = [System.Collections.Generic.HashSet[int]]::new()
  $pending = [System.Collections.Generic.Queue[int]]::new()
  [void]$selected.Add($RootId)
  $pending.Enqueue($RootId)
  while ($pending.Count -gt 0) {
    $parentId = $pending.Dequeue()
    foreach ($record in $records) {
      $processId = [int]$record.ProcessId
      if ([int]$record.ParentProcessId -eq $parentId -and $selected.Add($processId)) { $pending.Enqueue($processId) }
    }
  }
  return @($selected | Sort-Object)
}

function Get-WallTouchAggregateSample {
  param([int]$RootId)
  $processIds = @(Get-WallTouchProcessTreeIds -RootId $RootId)
  [double]$cpuSeconds = 0
  [long]$workingSetBytes = 0
  [int]$processCount = 0
  foreach ($processId in $processIds) {
    try {
      $process = Get-Process -Id $processId -ErrorAction Stop
      $cpuSeconds += if ($null -eq $process.CPU) { 0 } else { [double]$process.CPU }
      $workingSetBytes += [long]$process.WorkingSet64
      $processCount += 1
    } catch [Microsoft.PowerShell.Commands.ProcessCommandException] {
      # A child may exit between the tree snapshot and aggregate read.
    }
  }
  if ($processCount -lt 1) { throw "The qualification process tree became empty." }
  return [ordered]@{
    processCount = $processCount
    cumulativeCpuSeconds = [Math]::Round($cpuSeconds, 6)
    workingSetBytes = $workingSetBytes
  }
}

function Get-WallTouchNamedProperty {
  param([Parameter(Mandatory = $true)][object]$Value, [Parameter(Mandatory = $true)][string]$Name)
  $property = $Value.PSObject.Properties[$Name]
  if ($null -eq $property) { throw "Performance response is missing $Name." }
  return $property.Value
}

function Assert-WallTouchExactProperties {
  param([Parameter(Mandatory = $true)][object]$Value, [Parameter(Mandatory = $true)][string[]]$Names, [Parameter(Mandatory = $true)][string]$Label)
  $actual = @($Value.PSObject.Properties.Name | Sort-Object)
  $expected = @($Names | Sort-Object)
  $differences = @(Compare-Object $actual $expected)
  if ($actual.Count -ne $expected.Count -or $differences.Count -ne 0) { throw "$Label has unknown or missing fields." }
}

function Get-WallTouchPerformanceSample {
  $arguments = @{
    Request = [ordered]@{ type = "sample-performance" }
    PipeName = $ControlPipeName
    ControlSecretHex = $ControlSecretHex
    InputAuthenticationSecretHex = $InputAuthenticationSecretHex
    TraceSessionId = $TraceSessionId
    RootProcessId = $RootProcessId
  }
  if ([string]::IsNullOrEmpty($SampleAdapterPath)) {
    $verified = Invoke-WallTouchQualificationControl @arguments
    return [pscustomobject]@{
      type = $verified.type
      qpcTicks = $verified.qpcTicks
      renderer = $verified.renderer
      safetyCounters = $verified.safetyCounters
    }
  }
  return Invoke-WallTouchQualificationPerformanceSample -Arguments $arguments
}

function ConvertTo-WallTouchRawSample {
  param([Parameter(Mandatory = $true)][object]$Response, [Parameter(Mandatory = $true)][object]$ProcessSample)
  Assert-WallTouchExactProperties -Value $Response -Names @("type", "qpcTicks", "renderer", "safetyCounters") -Label "Adapter performance response"
  if ([string](Get-WallTouchNamedProperty -Value $Response -Name "type") -cne "performance-sample") { throw "Performance response type is invalid." }
  $qpcTicks = [long](Get-WallTouchNamedProperty -Value $Response -Name "qpcTicks")
  if ($qpcTicks -lt 1 -or $qpcTicks -gt 9007199254740991) { throw "Performance response QPC timestamp is invalid." }
  $renderer = Get-WallTouchNamedProperty -Value $Response -Name "renderer"
  Assert-WallTouchExactProperties -Value $renderer -Names @("themeId", "decodedThemeBytes", "liveAudioNodeCount", "cacheBytes") -Label "Renderer performance response"
  $themeId = [string](Get-WallTouchNamedProperty -Value $renderer -Name "themeId")
  if ($themeId -notin @("open-house", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy")) { throw "Renderer performance theme is invalid." }
  foreach ($name in @("decodedThemeBytes", "liveAudioNodeCount", "cacheBytes")) {
    $value = [long](Get-WallTouchNamedProperty -Value $renderer -Name $name)
    if ($value -lt 0 -or $value -gt 9007199254740991) { throw "Renderer performance value is invalid." }
  }
  $safety = Get-WallTouchNamedProperty -Value $Response -Name "safetyCounters"
  Assert-WallTouchExactProperties -Value $safety -Names @("rendererCrashes", "unhandledRejections", "stuckPressedStates", "delayedAudioReplays") -Label "Performance safety counters"
  foreach ($name in @("rendererCrashes", "unhandledRejections", "stuckPressedStates", "delayedAudioReplays")) {
    $value = [long](Get-WallTouchNamedProperty -Value $safety -Name $name)
    if ($value -lt 0 -or $value -gt 9007199254740991) { throw "Performance safety counter is invalid." }
  }
  return [pscustomobject]@{
    sample = [ordered]@{
      themeId = $themeId
      qpcTicks = $qpcTicks
      rootProcessId = $RootProcessId
      processCount = [int]$ProcessSample.processCount
      cumulativeCpuSeconds = [double]$ProcessSample.cumulativeCpuSeconds
      workingSetBytes = [long]$ProcessSample.workingSetBytes
      renderer = [ordered]@{
        decodedThemeBytes = [long](Get-WallTouchNamedProperty -Value $renderer -Name "decodedThemeBytes")
        liveAudioNodeCount = [long](Get-WallTouchNamedProperty -Value $renderer -Name "liveAudioNodeCount")
        cacheBytes = [long](Get-WallTouchNamedProperty -Value $renderer -Name "cacheBytes")
      }
    }
    safetyCounters = $safety
  }
}

$absoluteOutputPath = [IO.Path]::GetFullPath($OutputPath)
$outputDirectory = [IO.Path]::GetDirectoryName($absoluteOutputPath)
if ([string]::IsNullOrWhiteSpace($outputDirectory)) { throw "OutputPath must include a directory." }
[IO.Directory]::CreateDirectory($outputDirectory) | Out-Null
if ([IO.File]::Exists($absoluteOutputPath)) { throw "OutputPath already exists." }
$temporaryPath = Join-Path $outputDirectory (([IO.Path]::GetFileName($absoluteOutputPath)) + "." + [Guid]::NewGuid().ToString("N") + ".tmp")

$writer = $null
try {
  $stream = [IO.File]::Open($temporaryPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
  $writer = [IO.StreamWriter]::new($stream, [Text.UTF8Encoding]::new($false, $true), 65536)
  $clock = [ordered]@{ domain = "qpc"; frequencyHz = $QpcFrequencyHz; traceSessionId = $TraceSessionId }
  $writer.Write('{"schemaVersion":2,"rootProcessId":')
  $writer.Write($RootProcessId)
  $writer.Write(',"sampleIntervalMs":1000,"clock":')
  $writer.Write(($clock | ConvertTo-Json -Compress))
  $writer.Write(',"samples":[')
  $cadence = [Diagnostics.Stopwatch]::StartNew()
  [long]$priorQpcTicks = 0
  $lastSafety = $null
  for ($index = 0; $index -lt $SampleCount; $index += 1) {
    if (-not $NoDelay -and $index -gt 0) {
      $targetMilliseconds = $index * 1000
      $remaining = $targetMilliseconds - [int64]$cadence.ElapsedMilliseconds
      if ($remaining -gt 0) { Start-Sleep -Milliseconds $remaining }
    }
    $processSample = Get-WallTouchAggregateSample -RootId $RootProcessId
    $converted = ConvertTo-WallTouchRawSample -Response (Get-WallTouchPerformanceSample) -ProcessSample $processSample
    $currentQpcTicks = [long]$converted.sample.qpcTicks
    if ($priorQpcTicks -gt 0 -and -not $NoDelay) {
      $delta = $currentQpcTicks - $priorQpcTicks
      if ($delta -lt ($QpcFrequencyHz * 0.9) -or $delta -gt ($QpcFrequencyHz * 1.1)) { throw "Performance response missed the bounded one-second QPC cadence." }
    }
    if ($index -gt 0) { $writer.Write(',') }
    $writer.Write(($converted.sample | ConvertTo-Json -Compress -Depth 5))
    $writer.Flush()
    $priorQpcTicks = $currentQpcTicks
    $lastSafety = $converted.safetyCounters
  }
  $writer.Write('],"safetyCounters":')
  $writer.Write(($lastSafety | ConvertTo-Json -Compress))
  $writer.Write('}')
  $writer.Flush()
  $writer.Dispose()
  $writer = $null
  [IO.File]::Move($temporaryPath, $absoluteOutputPath)
} finally {
  if ($null -ne $writer) { $writer.Dispose() }
  if ([IO.File]::Exists($temporaryPath)) { [IO.File]::Delete($temporaryPath) }
}
