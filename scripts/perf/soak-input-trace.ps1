[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$WorkloadScriptPath,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$TraceScriptPath,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$WprPath,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$ProfilePath,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$TracePath,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$MarksPath,
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$ReadyPath,
  [Parameter(Mandatory = $true)][ValidateSet("Benchmark", "InteractionSoak")][string]$Mode,
  [Parameter(Mandatory = $true)][ValidateRange(0, 7200)][int]$DurationSeconds
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$authenticationToken = [string]$env:WALLTOUCH_INPUT_AUTH_TOKEN
$pipeName = [string]$env:WALLTOUCH_INPUT_PIPE_NAME
$traceSessionId = [string]$env:WALLTOUCH_TRACE_SESSION_ID
$rootProcessId = if ([string]::IsNullOrWhiteSpace($env:WALLTOUCH_ROOT_PROCESS_ID)) { 0 } else { [int]$env:WALLTOUCH_ROOT_PROCESS_ID }
if ($authenticationToken -cnotmatch '^[a-f0-9]{64}$') { throw "The child input authority is missing." }
if ($pipeName -cnotmatch '^walltouch-input-workload-[a-f0-9]{32,64}$') { throw "The child input pipe identity is missing." }
$parsedTraceSessionId = [Guid]::Empty
if (-not [Guid]::TryParse($traceSessionId, [ref]$parsedTraceSessionId) -or $rootProcessId -lt 1) { throw "The child input trace or root identity is missing." }
if (($Mode -eq "InteractionSoak" -and $DurationSeconds -ne 7200) -or ($Mode -eq "Benchmark" -and $DurationSeconds -ne 0)) { throw "The child workload mode and duration are inconsistent." }

$workloadError = $null
$traceError = $null
try {
  & ([IO.Path]::GetFullPath($WorkloadScriptPath)) -Mode $Mode -DurationSeconds $DurationSeconds -AuthenticationToken $authenticationToken -PipeName $pipeName -ElectronMarksOutput ([IO.Path]::GetFullPath($MarksPath)) -ReadyOutput ([IO.Path]::GetFullPath($ReadyPath)) -TraceSessionId $traceSessionId -RootProcessId $rootProcessId
  if (-not $?) { throw "The benchmark input workload failed." }
} catch {
  $workloadError = $_
} finally {
  try {
    & ([IO.Path]::GetFullPath($TraceScriptPath)) -Action Stop -WprPath ([IO.Path]::GetFullPath($WprPath)) -ProfilePath ([IO.Path]::GetFullPath($ProfilePath)) -TracePath ([IO.Path]::GetFullPath($TracePath))
    if (-not $?) { throw "Stopping the benchmark ETW trace failed." }
  } catch { $traceError = $_ }
  $authenticationToken = $null
  $pipeName = $null
  $traceSessionId = $null
  $rootProcessId = 0
}
if ($null -ne $workloadError) { throw $workloadError }
if ($null -ne $traceError) { throw $traceError }
