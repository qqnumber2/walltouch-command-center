[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$TracePath,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$WpaExporterPath,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$ProfilePath,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$OutputDirectory,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$ElectronMarksPath,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$OutputPath,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$TraceSessionId,
  [ValidateRange(1, 100000)][int]$MinimumCorrelatedSamples = 12,
  [ValidateRange(1, 1024)][int]$MaximumCorrelatedSamples = 240,
  [string]$PresentMonPath,
  [string]$NodePath = "node",
  [string]$MergeScriptPath
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

function Resolve-PresentMon {
  param([string]$ExplicitPath)
  if (-not [string]::IsNullOrWhiteSpace($ExplicitPath)) {
    $candidate = [IO.Path]::GetFullPath($ExplicitPath)
    if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
    throw "Pinned PresentMon 2.4.1 was not found: $candidate"
  }
  foreach ($name in @("PresentMon-2.4.1-x64.exe", "PresentMon.exe")) {
    $command = Get-Command $name -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -ne $command) { return [IO.Path]::GetFullPath($command.Source) }
  }
  throw "Pinned Intel PresentMon 2.4.1 is required for deterministic input-to-display ETL correlation."
}

if ([string]::IsNullOrWhiteSpace($MergeScriptPath)) { $MergeScriptPath = Join-Path $PSScriptRoot "merge-trace.mjs" }

$resolvedTrace = [IO.Path]::GetFullPath($TracePath)
$resolvedExporter = [IO.Path]::GetFullPath($WpaExporterPath)
$resolvedPresentMon = Resolve-PresentMon -ExplicitPath $PresentMonPath
$resolvedProfile = [IO.Path]::GetFullPath($ProfilePath)
$resolvedOutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)
$resolvedMarks = [IO.Path]::GetFullPath($ElectronMarksPath)
$resolvedOutput = [IO.Path]::GetFullPath($OutputPath)
$resolvedMergeScript = [IO.Path]::GetFullPath($MergeScriptPath)
$parsedTraceSessionId = [Guid]::Empty
if (-not [Guid]::TryParseExact($TraceSessionId, "D", [ref]$parsedTraceSessionId)) { throw "TraceSessionId must be a canonical UUID." }
if ($MinimumCorrelatedSamples -gt $MaximumCorrelatedSamples) { throw "MinimumCorrelatedSamples cannot exceed MaximumCorrelatedSamples." }

foreach ($requiredFile in @($resolvedTrace, $resolvedExporter, $resolvedPresentMon, $resolvedProfile, $resolvedMarks, $resolvedMergeScript)) {
  if (-not (Test-Path -LiteralPath $requiredFile -PathType Leaf)) { throw "Required ETL conversion input is missing: $requiredFile" }
}
if ([IO.Path]::GetPathRoot($resolvedOutputDirectory).TrimEnd('\') -eq $resolvedOutputDirectory.TrimEnd('\')) { throw "OutputDirectory cannot be a filesystem root." }
if ((Test-Path -LiteralPath $resolvedOutputDirectory) -or (Test-Path -LiteralPath $resolvedOutput)) { throw "Trace correlation outputs must not already exist." }

$marksText = [IO.File]::ReadAllText($resolvedMarks, [Text.Encoding]::UTF8)
try { $marks = $marksText | ConvertFrom-Json } catch { throw "Electron marks are invalid JSON." }
if ($null -eq $marks.qualificationPid -or $marks.qualificationPid -isnot [int] -or $marks.qualificationPid -lt 1) { throw "Electron marks do not contain a valid qualificationPid." }
$qualificationPid = [int]$marks.qualificationPid

# Capture the living Electron process tree before the offline tools run. The root
# is Electron main while the process that presents is normally a renderer child.
$processes = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId)
if (-not ($processes | Where-Object { [int]$_.ProcessId -eq $qualificationPid })) { throw "The qualification root process is no longer running; process lineage cannot be proven." }
$descendants = [Collections.Generic.HashSet[int]]::new()
$queue = [Collections.Generic.Queue[int]]::new()
$queue.Enqueue($qualificationPid)
while ($queue.Count -gt 0) {
  $parent = $queue.Dequeue()
  foreach ($child in $processes | Where-Object { [int]$_.ParentProcessId -eq $parent }) {
    $childPid = [int]$child.ProcessId
    if ($childPid -ne $qualificationPid -and $descendants.Add($childPid)) { $queue.Enqueue($childPid) }
  }
}
$lineageIds = @($qualificationPid) + @($descendants | Sort-Object)
$lineageDocument = [ordered]@{ schemaVersion = 1; rootProcessId = $qualificationPid; processIds = $lineageIds }

$workingDirectory = "$resolvedOutputDirectory.working-$([Guid]::NewGuid().ToString('N'))"
$rawWpaDirectory = Join-Path $workingDirectory "wpa-diagnostics"
$presentMonCsv = Join-Path $workingDirectory "presentmon-2.4.1.csv"
$lineagePath = Join-Path $workingDirectory "process-lineage.json"
$succeeded = $false
try {
  [IO.Directory]::CreateDirectory($workingDirectory) | Out-Null
  $utf8WithoutBom = [Text.UTF8Encoding]::new($false)
  [IO.File]::WriteAllText($lineagePath, (($lineageDocument | ConvertTo-Json -Depth 3 -Compress) + [Environment]::NewLine), $utf8WithoutBom)

  & $resolvedExporter -i $resolvedTrace -profile $resolvedProfile -outputFolder $rawWpaDirectory
  $exportExitCode = $LASTEXITCODE
  if ($exportExitCode -ne 0) { [Console]::Error.WriteLine("wpaexporter.exe failed with exit code $exportExitCode."); exit $exportExitCode }

  & $resolvedPresentMon --etl_file $resolvedTrace --output_file $presentMonCsv --qpc_time --v2_metrics --exclude_dropped --no_console_stats
  $presentMonExitCode = $LASTEXITCODE
  if ($presentMonExitCode -ne 0) { [Console]::Error.WriteLine("PresentMon 2.4.1 failed with exit code $presentMonExitCode."); exit $presentMonExitCode }
  if (-not (Test-Path -LiteralPath $presentMonCsv -PathType Leaf) -or (Get-Item -LiteralPath $presentMonCsv).Length -eq 0) { throw "PresentMon 2.4.1 did not produce a nonempty offline ETL export." }

  $outputParent = [IO.Path]::GetDirectoryName($resolvedOutput)
  [IO.Directory]::CreateDirectory($outputParent) | Out-Null
  & $NodePath $resolvedMergeScript --wpa-source $rawWpaDirectory --presentmon $presentMonCsv --process-lineage $lineagePath --electron $resolvedMarks --canonical-wpa $resolvedOutputDirectory --out $resolvedOutput --trace-session-id $parsedTraceSessionId.ToString("D") --minimum-samples $MinimumCorrelatedSamples --maximum-actions $MaximumCorrelatedSamples
  $mergeExitCode = $LASTEXITCODE
  if ($mergeExitCode -ne 0) { [Console]::Error.WriteLine("merge-trace.mjs failed with exit code $mergeExitCode."); exit $mergeExitCode }

  $succeeded = $true
  $result = [ordered]@{ schemaVersion = 2; correlationEngine = "PresentMon-2.4.1"; tracePath = $resolvedTrace; wpaOutputDirectory = $resolvedOutputDirectory; outputPath = $resolvedOutput }
  [Console]::Out.WriteLine(($result | ConvertTo-Json -Compress))
} finally {
  if (Test-Path -LiteralPath $workingDirectory -PathType Container) { [IO.Directory]::Delete($workingDirectory, $true) }
  if (-not $succeeded) {
    if (Test-Path -LiteralPath $resolvedOutput) { [IO.File]::Delete($resolvedOutput) }
    if (Test-Path -LiteralPath $resolvedOutputDirectory -PathType Container) { [IO.Directory]::Delete($resolvedOutputDirectory, $true) }
  }
}
