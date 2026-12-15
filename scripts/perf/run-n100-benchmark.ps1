[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [Alias("Theme")]
  [ValidateSet("open-house", "colorful", "deep-space")]
  [string]$ThemeId,
  [Parameter(Mandatory = $true)]
  [Alias("Scale")]
  [ValidateSet("100", "125", "150")]
  [string]$ScalePercent,
  [ValidateScript({ $_ -eq 10 })]
  [int]$DurationMinutes = 10,
  [Parameter(Mandatory = $true)][string]$QualificationAppPath,
  [Parameter(Mandatory = $true)][string]$OutputDirectory,
  [string]$StageAdapterPath
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest
if ($StageAdapterPath -and $env:WALLTOUCH_PERF_TEST -ne "1") { throw "StageAdapterPath is test-only." }
$resolvedOutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)
if ([IO.Path]::GetPathRoot($resolvedOutputDirectory).TrimEnd('\') -eq $resolvedOutputDirectory.TrimEnd('\')) { throw "OutputDirectory cannot be a filesystem root." }
if (Test-Path -LiteralPath $resolvedOutputDirectory) { throw "OutputDirectory must not already exist." }
[IO.Directory]::CreateDirectory($resolvedOutputDirectory) | Out-Null
$OutputDirectory = $resolvedOutputDirectory
$runInputWorkloadPath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "run-input-workload.ps1"))
$sha256 = [Security.Cryptography.SHA256]::Create()
try { $script:runInputWorkloadSha256 = [BitConverter]::ToString($sha256.ComputeHash([IO.File]::ReadAllBytes($runInputWorkloadPath))).Replace("-", "").ToLowerInvariant() }
finally { $sha256.Dispose() }
function New-WallTouchRandomHex {
  param([ValidateRange(16, 64)][int]$ByteCount)
  $bytes = [byte[]]::new($ByteCount)
  $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $generator.GetBytes($bytes)
    return [BitConverter]::ToString($bytes).Replace("-", "").ToLowerInvariant()
  } finally {
    [Array]::Clear($bytes, 0, $bytes.Length)
    $generator.Dispose()
  }
}

$script:inputAuthenticationSecretHex = New-WallTouchRandomHex -ByteCount 32
do { $script:controlSecretHex = New-WallTouchRandomHex -ByteCount 32 } while ($script:controlSecretHex -eq $script:inputAuthenticationSecretHex)
$script:inputPipeName = "walltouch-input-workload-$(New-WallTouchRandomHex -ByteCount 16)"
do { $script:controlPipeName = "walltouch-qualification-control-$(New-WallTouchRandomHex -ByteCount 16)" } while ($script:controlPipeName -eq $script:inputPipeName)
$authorityHash = [Security.Cryptography.SHA256]::Create()
try {
  $authorityBytes = [Text.Encoding]::UTF8.GetBytes("$($script:inputPipeName)`0$($script:controlPipeName)`0$($script:inputAuthenticationSecretHex)`0$($script:controlSecretHex)")
  $script:runAuthorityFingerprint = [BitConverter]::ToString($authorityHash.ComputeHash($authorityBytes)).Replace("-", "").ToLowerInvariant()
  [Array]::Clear($authorityBytes, 0, $authorityBytes.Length)
} finally { $authorityHash.Dispose() }
$script:qpcFrequencyHz = [Int64][Diagnostics.Stopwatch]::Frequency
if ($script:qpcFrequencyHz -lt 1 -or ([Int64]1000000000 % $script:qpcFrequencyHz) -ne 0) { throw "The local QPC frequency cannot round-trip Node nanoseconds to raw ticks." }
$script:traceSessionId = [Guid]::NewGuid().ToString()
$script:stageFailure = 0
$script:tooling = $null
$script:tracePath = Join-Path $OutputDirectory "input-latency.etl"
$script:marksPath = Join-Path $OutputDirectory "electron-marks.json"
$script:mergedTracePath = Join-Path $OutputDirectory "input-latency.json"
$script:wpaOutputDirectory = Join-Path $OutputDirectory "wpa-input-latency"
$script:preflightTracePath = Join-Path $OutputDirectory "preflight.etl"
$script:preflightMarksPath = Join-Path $OutputDirectory "preflight-electron-marks.json"
$script:preflightMergedTracePath = Join-Path $OutputDirectory "preflight-input-latency.json"
$script:preflightWpaOutputDirectory = Join-Path $OutputDirectory "preflight-wpa-input-latency"
$script:stillProcessPath = Join-Path $OutputDirectory "still-process-tree.json"
$script:ambientProcessPath = Join-Path $OutputDirectory "ambient-process-tree.json"
$script:cinematicProcessPath = Join-Path $OutputDirectory "cinematic-process-tree.json"
$script:readinessPath = Join-Path $OutputDirectory "qualification-hardware.json"
$script:warmupStartPath = Join-Path $OutputDirectory "warmup-start.json"
$script:finalSafetyPath = Join-Path $OutputDirectory "post-invalidation-safety.json"
$script:evidencePath = Join-Path $OutputDirectory "performance-evidence.json"
$script:reportPath = Join-Path $OutputDirectory "report.json"
$script:launchedProcess = $null
$script:qualificationJob = $null
$script:workloadProcess = $null
$script:activeTracePath = $null
. (Join-Path $PSScriptRoot "qualification-control.ps1")
. (Join-Path $PSScriptRoot "qualification-process-job.ps1")

function Invoke-QualificationControlRequest {
  param([hashtable]$Request)
  return Invoke-WallTouchQualificationControl -Request $Request -PipeName $script:controlPipeName -ControlSecretHex $script:controlSecretHex -InputAuthenticationSecretHex $script:inputAuthenticationSecretHex -TraceSessionId $script:traceSessionId -RootProcessId $script:launchedProcess.Id -TimeoutMs 5000
}

function Assert-QualificationManifest {
  $manifestPath = Join-Path ([IO.Path]::GetFullPath($QualificationAppPath)) "build-manifest.json"
  $file = Get-Item -LiteralPath $manifestPath -Force
  if ($file.PSIsContainer -or $file.Length -lt 2 -or $file.Length -gt 1048576) { throw "Qualification build manifest is missing or outside its bounded size." }
  $bytes = [IO.File]::ReadAllBytes($manifestPath)
  if ($bytes.LongLength -ne $file.Length) { throw "Qualification build manifest changed while being read." }
  try { $manifest = [Text.UTF8Encoding]::new($false, $true).GetString($bytes) | ConvertFrom-Json }
  catch { throw "Qualification build manifest is not strict UTF-8 JSON." }
  if ($manifest.schemaVersion -ne 1 -or $manifest.profile -ne "qualification" -or $manifest.gitCommit -notmatch '^[a-f0-9]{40}$' -or $manifest.dirtyPatchHash -notmatch '^[a-f0-9]{64}$' -or $manifest.commonSourceInputHash -notmatch '^[a-f0-9]{64}$' -or $manifest.fullBuildInputHash -notmatch '^[a-f0-9]{64}$' -or $manifest.bundleSha256 -notmatch '^[a-f0-9]{64}$') {
    throw "Qualification build manifest does not prove the required build identity."
  }
  $identityBytes = [Text.Encoding]::UTF8.GetBytes(("commonSourceInputHash={0}`nprofile=qualification`n" -f $manifest.commonSourceInputHash))
  $hash = [Security.Cryptography.SHA256]::Create()
  try { $expectedFullBuildInputHash = [BitConverter]::ToString($hash.ComputeHash($identityBytes)).Replace("-", "").ToLowerInvariant() }
  finally { $hash.Dispose() }
  if ($manifest.fullBuildInputHash -ne $expectedFullBuildInputHash) { throw "Qualification build manifest has an invalid derived full input hash." }
}

function Assert-QualificationReady {
  $response = Invoke-QualificationControlRequest @{ type = "ready" }
  if ($response.schemaVersion -ne 2 -or $response.type -ne "ready" -or $response.profile -ne "qualification" -or $response.interfaceVersion -ne 2 -or $response.route -ne "qualification-input" -or $response.rootProcessId -ne $script:launchedProcess.Id) {
    throw "Qualification readiness does not prove the launched V2 qualification input shell."
  }
  return $response
}

function Assert-QualificationHardwareMatchesRun {
  param([Parameter(Mandatory = $true)][object]$Response)
  $hardware = Get-WallTouchPropertyValue -Value $Response -Name "qualificationHardware"
  Assert-WallTouchQualificationControlProperties -Value $hardware -Names @("id", "cpuModel", "logicalProcessorCount", "osBuild", "nativeResolution", "windowsScalePercent") -Label "Qualification hardware"
  $resolution = Get-WallTouchPropertyValue -Value $hardware -Name "nativeResolution"
  Assert-WallTouchQualificationControlProperties -Value $resolution -Names @("width", "height") -Label "Qualification native resolution"
  $cpuModel = [string](Get-WallTouchPropertyValue -Value $hardware -Name "cpuModel")
  $logicalProcessorCount = [int](Get-WallTouchPropertyValue -Value $hardware -Name "logicalProcessorCount")
  $nativeWidth = [int](Get-WallTouchPropertyValue -Value $resolution -Name "width")
  $nativeHeight = [int](Get-WallTouchPropertyValue -Value $resolution -Name "height")
  $actualScale = [int](Get-WallTouchPropertyValue -Value $hardware -Name "windowsScalePercent")
  if ($cpuModel -notmatch '(?i)\bIntel(?:\(R\))?.*\bN100\b' -or $logicalProcessorCount -lt 1) { throw "Qualification readiness is not from an Intel N100." }
  if ($nativeWidth -ne 1440 -or $nativeHeight -ne 2560) { throw "Qualification readiness native resolution must be exactly 1440x2560." }
  if ($actualScale -ne [int]$ScalePercent) { throw "Qualification readiness scale does not match the requested scale." }
  $script:qualificationHardware = $hardware
}

function Assert-QualificationBundleVerification {
  param(
    [Parameter(Mandatory = $true)][object]$Result,
    [string]$ExpectedBundleSha256
  )
  Assert-WallTouchQualificationControlProperties -Value $Result -Names @("schemaVersion", "profile", "bundleSha256", "fileCount") -Label "Qualification bundle verification"
  $bundleSha256 = [string](Get-WallTouchPropertyValue -Value $Result -Name "bundleSha256")
  if ([int](Get-WallTouchPropertyValue -Value $Result -Name "schemaVersion") -ne 1 -or [string](Get-WallTouchPropertyValue -Value $Result -Name "profile") -ne "qualification" -or $bundleSha256 -cnotmatch '^[a-f0-9]{64}$' -or [int](Get-WallTouchPropertyValue -Value $Result -Name "fileCount") -lt 1) {
    throw "Qualification bundle verification result is invalid."
  }
  if (-not [string]::IsNullOrWhiteSpace($ExpectedBundleSha256) -and $bundleSha256 -cne $ExpectedBundleSha256) {
    throw "Postlaunch qualification bundle identity differs from the prelaunch verification."
  }
  return $bundleSha256
}

function Invoke-WallTouchNodeJson {
  param([Parameter(Mandatory = $true)][string[]]$Arguments)
  $global:LASTEXITCODE = 0
  $lines = @(& node @Arguments)
  $exitCode = $global:LASTEXITCODE
  if ($exitCode -ne 0) {
    $script:stageFailure = $exitCode
    throw "Node evidence command failed with exit code $exitCode."
  }
  if ($lines.Count -eq 0) { throw "Node evidence command returned no result." }
  try { return ($lines[-1] | ConvertFrom-Json) }
  catch { throw "Node evidence command returned malformed JSON." }
}

function Invoke-WallTouchChildNodeJson {
  param(
    [Parameter(Mandatory = $true)][string[]]$Arguments,
    [hashtable]$ChildEnvironment = @{}
  )
  $node = ConvertTo-WallTouchPowerShellLiteral -Value ((Get-Command node -ErrorAction Stop | Select-Object -First 1).Source)
  $argumentLiterals = @($Arguments | ForEach-Object { ConvertTo-WallTouchPowerShellLiteral -Value $_ })
  $command = "& $node $($argumentLiterals -join ' '); if (`$LASTEXITCODE -ne 0) { exit `$LASTEXITCODE }"
  $lines = @(Invoke-WallTouchPowerShellCommand -Command $command -ChildEnvironment $ChildEnvironment)
  if ($lines.Count -eq 0) { throw "Child Node evidence command returned no result." }
  try { return ($lines[-1] | ConvertFrom-Json) }
  catch { throw "Child Node evidence command returned malformed JSON." }
}

function ConvertTo-WallTouchPowerShellLiteral {
  param([Parameter(Mandatory = $true)][string]$Value)
  return "'" + $Value.Replace("'", "''") + "'"
}

function Start-WallTouchPowerShellCommand {
  param(
    [Parameter(Mandatory = $true)][string]$Command,
    [hashtable]$ChildEnvironment = @{}
  )
  $executable = (Get-Command powershell.exe -ErrorAction Stop | Select-Object -First 1).Source
  $startInfo = [Diagnostics.ProcessStartInfo]::new()
  $startInfo.FileName = $executable
  $startInfo.Arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command `"$($Command.Replace('`"', '```"'))`""
  $startInfo.UseShellExecute = $false
  $startInfo.CreateNoWindow = $true
  $startInfo.RedirectStandardOutput = $true
  $startInfo.RedirectStandardError = $true
  foreach ($entry in $ChildEnvironment.GetEnumerator()) { $startInfo.EnvironmentVariables[[string]$entry.Key] = [string]$entry.Value }
  try {
    $process = [Diagnostics.Process]::Start($startInfo)
    if ($null -eq $process) { throw "A required PowerShell child did not launch." }
    return [pscustomobject]@{
      process = $process
      stdout = $process.StandardOutput.ReadToEndAsync()
      stderr = $process.StandardError.ReadToEndAsync()
    }
  } finally {
    foreach ($entry in $ChildEnvironment.GetEnumerator()) { $startInfo.EnvironmentVariables[[string]$entry.Key] = "" }
  }
}

function Wait-WallTouchPowerShellCommand {
  param(
    [Parameter(Mandatory = $true)][object]$Handle,
    [ValidateRange(1000, 1800000)][int]$TimeoutMs = 300000
  )
  if (-not $Handle.process.WaitForExit($TimeoutMs)) {
    try { $Handle.process.Kill() } catch {}
    throw "A required PowerShell child exceeded its time limit."
  }
  $stdout = $Handle.stdout.GetAwaiter().GetResult()
  $stderr = $Handle.stderr.GetAwaiter().GetResult()
  $exitCode = $Handle.process.ExitCode
  $Handle.process.Dispose()
  if ($exitCode -ne 0) {
    $script:stageFailure = $exitCode
    if (-not [string]::IsNullOrWhiteSpace($stderr)) { [Console]::Error.WriteLine($stderr.Trim()) }
    throw "A required PowerShell child failed with exit code $exitCode."
  }
  return @($stdout -split "`r?`n" | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
}

function Invoke-WallTouchPowerShellCommand {
  param(
    [Parameter(Mandatory = $true)][string]$Command,
    [hashtable]$ChildEnvironment = @{},
    [ValidateRange(1000, 1800000)][int]$TimeoutMs = 300000
  )
  return Wait-WallTouchPowerShellCommand -Handle (Start-WallTouchPowerShellCommand -Command $Command -ChildEnvironment $ChildEnvironment) -TimeoutMs $TimeoutMs
}

function Read-WallTouchBoundedJsonFile {
  param(
    [Parameter(Mandatory = $true)][string]$Path,
    [ValidateRange(2, 268435456)][long]$MaximumBytes = 67108864
  )
  $absolute = [IO.Path]::GetFullPath($Path)
  $item = Get-Item -LiteralPath $absolute -Force
  if ($item.PSIsContainer -or $item.Length -lt 2 -or $item.Length -gt $MaximumBytes) { throw "A required evidence file is missing, empty, or oversized." }
  $bytes = [IO.File]::ReadAllBytes($absolute)
  if ($bytes.LongLength -ne $item.Length) { throw "A required evidence file changed while being read." }
  try { return ([Text.UTF8Encoding]::new($false, $true).GetString($bytes) | ConvertFrom-Json) }
  finally { [Array]::Clear($bytes, 0, $bytes.Length) }
}

function Invoke-WallTouchQpcWait {
  param([ValidateRange(1, 86400)][int]$Seconds)
  $started = [Diagnostics.Stopwatch]::GetTimestamp()
  $target = $started + [Int64]$Seconds * $script:qpcFrequencyHz
  while ([Diagnostics.Stopwatch]::GetTimestamp() -lt $target) {
    $remainingTicks = $target - [Diagnostics.Stopwatch]::GetTimestamp()
    $remainingMilliseconds = [Math]::Floor($remainingTicks * 1000 / $script:qpcFrequencyHz)
    if ($remainingMilliseconds -gt 1) { Start-Sleep -Milliseconds ([Math]::Min(1000, $remainingMilliseconds)) }
  }
}

function Start-WallTouchInputWorkload {
  param([ValidateSet("Preflight", "Benchmark")][string]$Mode, [Parameter(Mandatory = $true)][string]$MarksPath)
  $scriptPath = ConvertTo-WallTouchPowerShellLiteral -Value $runInputWorkloadPath
  $marks = ConvertTo-WallTouchPowerShellLiteral -Value ([IO.Path]::GetFullPath($MarksPath))
  $command = "& $scriptPath -Mode $Mode -AuthenticationToken `$env:WALLTOUCH_INPUT_AUTH_TOKEN -PipeName `$env:WALLTOUCH_INPUT_PIPE_NAME -ElectronMarksOutput $marks -TraceSessionId `$env:WALLTOUCH_TRACE_SESSION_ID -RootProcessId `$env:WALLTOUCH_ROOT_PROCESS_ID"
  return Start-WallTouchPowerShellCommand -Command $command -ChildEnvironment @{
    WALLTOUCH_INPUT_AUTH_TOKEN = $script:inputAuthenticationSecretHex
    WALLTOUCH_INPUT_PIPE_NAME = $script:inputPipeName
    WALLTOUCH_TRACE_SESSION_ID = $script:traceSessionId
    WALLTOUCH_ROOT_PROCESS_ID = [string]$script:launchedProcess.Id
  }
}

function Invoke-WallTouchProcessCollection {
  param([Parameter(Mandatory = $true)][string]$OutputPath)
  $collector = ConvertTo-WallTouchPowerShellLiteral -Value ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot "collect-process-tree.ps1")))
  $output = ConvertTo-WallTouchPowerShellLiteral -Value ([IO.Path]::GetFullPath($OutputPath))
  $command = "& $collector -RootProcessId $($script:launchedProcess.Id) -SampleCount 601 -OutputPath $output -ControlPipeName `$env:WALLTOUCH_CONTROL_PIPE -ControlSecretHex `$env:WALLTOUCH_CONTROL_SECRET -InputAuthenticationSecretHex `$env:WALLTOUCH_INPUT_SECRET -TraceSessionId `$env:WALLTOUCH_TRACE_SESSION -QpcFrequencyHz $($script:qpcFrequencyHz)"
  [void](Invoke-WallTouchPowerShellCommand -Command $command -ChildEnvironment @{
    WALLTOUCH_CONTROL_PIPE = $script:controlPipeName
    WALLTOUCH_CONTROL_SECRET = $script:controlSecretHex
    WALLTOUCH_INPUT_SECRET = $script:inputAuthenticationSecretHex
    WALLTOUCH_TRACE_SESSION = $script:traceSessionId
  } -TimeoutMs 900000)
}

function Invoke-WallTouchTraceCommand {
  param([ValidateSet("Start", "Stop")][string]$Action, [Parameter(Mandatory = $true)][string]$TracePath)
  $scriptPath = ConvertTo-WallTouchPowerShellLiteral -Value ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot "trace-input.ps1")))
  $wpr = ConvertTo-WallTouchPowerShellLiteral -Value ([string]$script:tooling.wprPath)
  $profile = ConvertTo-WallTouchPowerShellLiteral -Value ([string]$script:tooling.wprProfilePath)
  $trace = ConvertTo-WallTouchPowerShellLiteral -Value ([IO.Path]::GetFullPath($TracePath))
  [void](Invoke-WallTouchPowerShellCommand -Command "& $scriptPath -Action $Action -WprPath $wpr -ProfilePath $profile -TracePath $trace")
}

function Invoke-WallTouchConvertTrace {
  param(
    [Parameter(Mandatory = $true)][string]$TracePath,
    [Parameter(Mandatory = $true)][string]$MarksPath,
    [Parameter(Mandatory = $true)][string]$WpaDirectory,
    [Parameter(Mandatory = $true)][string]$OutputPath,
    [Parameter(Mandatory = $true)][int]$MinimumSamples
  )
  $scriptPath = ConvertTo-WallTouchPowerShellLiteral -Value ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot "convert-etl.ps1")))
  $trace = ConvertTo-WallTouchPowerShellLiteral -Value ([IO.Path]::GetFullPath($TracePath))
  $exporter = ConvertTo-WallTouchPowerShellLiteral -Value ([string]$script:tooling.wpaExporterPath)
  $presentMon = ConvertTo-WallTouchPowerShellLiteral -Value ([string]$script:tooling.presentMonPath)
  $profile = ConvertTo-WallTouchPowerShellLiteral -Value ([string]$script:tooling.wpaProfilePath)
  $wpa = ConvertTo-WallTouchPowerShellLiteral -Value ([IO.Path]::GetFullPath($WpaDirectory))
  $marks = ConvertTo-WallTouchPowerShellLiteral -Value ([IO.Path]::GetFullPath($MarksPath))
  $output = ConvertTo-WallTouchPowerShellLiteral -Value ([IO.Path]::GetFullPath($OutputPath))
  [void](Invoke-WallTouchPowerShellCommand -Command "& $scriptPath -TracePath $trace -WpaExporterPath $exporter -PresentMonPath $presentMon -ProfilePath $profile -OutputDirectory $wpa -ElectronMarksPath $marks -OutputPath $output -TraceSessionId $($script:traceSessionId) -MinimumCorrelatedSamples $MinimumSamples")
}

function Set-QualificationScene {
  param([ValidateSet("still", "ambient", "cinematic")][string]$MotionLevel)
  $response = Invoke-QualificationControlRequest @{ type = "set-scene"; themeId = $ThemeId; motionLevel = $MotionLevel }
  if ($response.schemaVersion -ne 2 -or $response.type -ne "scene-applied" -or $response.themeId -ne $ThemeId -or $response.motionLevel -ne $MotionLevel) { throw "Qualification scene control did not apply the requested theme and motion level." }
}

function Stop-ActiveTrace {
  if ($null -eq $script:activeTracePath -or $null -eq $script:tooling) { return }
  Invoke-WallTouchTraceCommand -Action Stop -TracePath $script:activeTracePath
  $script:activeTracePath = $null
}

function Stop-WallTouchWorkloadProcess {
  if ($null -eq $script:workloadProcess) { return }
  try {
    if (-not $script:workloadProcess.process.HasExited) { $script:workloadProcess.process.Kill() }
    [void]$script:workloadProcess.process.WaitForExit(5000)
    [void]$script:workloadProcess.stdout.GetAwaiter().GetResult()
    [void]$script:workloadProcess.stderr.GetAwaiter().GetResult()
    $script:workloadProcess.process.Dispose()
  } catch {}
  $script:workloadProcess = $null
}

function Clear-WallTouchPrivateTraceArtifacts {
  if (Test-Path -LiteralPath $script:preflightTracePath) { Remove-Item -LiteralPath $script:preflightTracePath -Force }
  if (Test-Path -LiteralPath $script:preflightMarksPath) { Remove-Item -LiteralPath $script:preflightMarksPath -Force }
  if (Test-Path -LiteralPath $script:preflightWpaOutputDirectory) { Remove-Item -LiteralPath $script:preflightWpaOutputDirectory -Recurse -Force }
  if (Test-Path -LiteralPath $script:tracePath) { Remove-Item -LiteralPath $script:tracePath -Force }
  if (Test-Path -LiteralPath $script:marksPath) { Remove-Item -LiteralPath $script:marksPath -Force }
  if (Test-Path -LiteralPath $script:wpaOutputDirectory) { Remove-Item -LiteralPath $script:wpaOutputDirectory -Recurse -Force }
}

function Stop-LaunchedQualificationProcessTree {
  Stop-WallTouchWorkloadProcess
  if ($null -eq $script:qualificationJob -and $null -eq $script:launchedProcess) { return }
  $cleanupError = $null
  try {
    if ($null -eq $script:qualificationJob) { throw "The launched qualification process is missing its race-safe job authority." }
    Stop-WallTouchQualificationProcessJob -Job $script:qualificationJob -TimeoutMs 5000
  } catch {
    $cleanupError = $_
  } finally {
    if ($null -ne $script:launchedProcess) { $script:launchedProcess.Dispose(); $script:launchedProcess = $null }
    if ($null -ne $script:qualificationJob) { $script:qualificationJob.Dispose(); $script:qualificationJob = $null }
  }
  if ($null -ne $cleanupError) { throw $cleanupError }
}

function Invoke-Stage {
  param([string]$Name, [hashtable]$StageArguments)
  if ($StageAdapterPath) {
    $global:LASTEXITCODE = 0
    $adapterOutput = @(& $StageAdapterPath -Stage $Name -ArgumentsJson ($StageArguments | ConvertTo-Json -Compress))
    $exitCode = $global:LASTEXITCODE
    if ($exitCode -ne 0) {
      $script:stageFailure = $exitCode
      throw "Stage '$Name' failed with exit code $exitCode."
    }
    if ($adapterOutput.Count -gt 0) {
      try { return ($adapterOutput[-1] | ConvertFrom-Json) }
      catch { throw "Stage '$Name' returned a malformed adapter result." }
    }
    return $null
  }

  switch ($Name) {
    "prerequisites" {
      $scriptPath = ConvertTo-WallTouchPowerShellLiteral -Value ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot "check-prerequisites.ps1")))
      $appPath = ConvertTo-WallTouchPowerShellLiteral -Value ([IO.Path]::GetFullPath($QualificationAppPath))
      $prerequisiteOutput = @(Invoke-WallTouchPowerShellCommand -Command "& $scriptPath -QualificationAppPath $appPath")
      if ($prerequisiteOutput.Count -eq 0) { throw "Qualification prerequisites returned no tooling identity." }
      try { $script:tooling = $prerequisiteOutput[-1] | ConvertFrom-Json }
      catch { throw "Qualification prerequisites returned malformed tooling identity." }
    }
    "verify-bundle-prelaunch" {
      return Invoke-WallTouchNodeJson -Arguments @((Join-Path $PSScriptRoot "verify-qualification-bundle.mjs"), "--app", [IO.Path]::GetFullPath($QualificationAppPath))
    }
    "verify-bundle-postlaunch" {
      return Invoke-WallTouchNodeJson -Arguments @((Join-Path $PSScriptRoot "verify-qualification-bundle.mjs"), "--app", [IO.Path]::GetFullPath($QualificationAppPath), "--expected-bundle-sha256", $script:prelaunchBundleSha256)
    }
    "preflight-trace-start" {
      Invoke-WallTouchTraceCommand -Action Start -TracePath $script:preflightTracePath
      $script:activeTracePath = $script:preflightTracePath
    }
    "preflight-workload" {
      $output = @(Wait-WallTouchPowerShellCommand -Handle (Start-WallTouchInputWorkload -Mode Preflight -MarksPath $script:preflightMarksPath) -TimeoutMs 30000)
      if ($output.Count -eq 0) { throw "Preflight workload returned no completion record." }
      $completion = $output[-1] | ConvertFrom-Json
      if ($completion.mode -ne "preflight" -or $completion.scheduledActions -ne 12 -or $completion.completed -ne $true) { throw "Preflight workload did not complete exactly 12 actions." }
    }
    "preflight-trace-stop" { Stop-ActiveTrace }
    "preflight-convert" {
      Invoke-WallTouchConvertTrace -TracePath $script:preflightTracePath -MarksPath $script:preflightMarksPath -WpaDirectory $script:preflightWpaOutputDirectory -OutputPath $script:preflightMergedTracePath -MinimumSamples 12
    }
    "preflight-correlate" {
      $correlation = Read-WallTouchBoundedJsonFile -Path $script:preflightMergedTracePath
      if ($correlation.schemaVersion -ne 2 -or $correlation.qualificationPid -ne $script:launchedProcess.Id -or $correlation.correlatedSampleCount -ne 12 -or @($correlation.samples).Count -ne 12) { throw "Preflight correlation did not prove exactly 12 samples from the launched qualification process." }
    }
    "convert-etl" {
      if (-not (Test-Path -LiteralPath $script:marksPath -PathType Leaf)) { throw "Electron marks are required before ETL conversion." }
      Invoke-WallTouchConvertTrace -TracePath $script:tracePath -MarksPath $script:marksPath -WpaDirectory $script:wpaOutputDirectory -OutputPath $script:mergedTracePath -MinimumSamples 200
    }
    "launch" {
      $mainEntry = Join-Path ([IO.Path]::GetFullPath($QualificationAppPath)) "main\index.js"
      $electron = Join-Path ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\.."))) "node_modules\electron\dist\electron.exe"
      if (-not (Test-Path -LiteralPath $mainEntry -PathType Leaf) -or -not (Test-Path -LiteralPath $electron -PathType Leaf)) { throw "The explicit qualification main entry or local Electron executable is missing." }
      $childValues = [ordered]@{
        WALLTOUCH_INPUT_PIPE_NAME = $script:inputPipeName
        WALLTOUCH_INPUT_AUTH_TOKEN = $script:inputAuthenticationSecretHex
        WALLTOUCH_INPUT_DRIVER_SHA256 = $script:runInputWorkloadSha256
        WALLTOUCH_QUALIFICATION_CONTROL_PIPE_NAME = $script:controlPipeName
        WALLTOUCH_QUALIFICATION_CONTROL_SECRET = $script:controlSecretHex
        WALLTOUCH_QPC_FREQUENCY_HZ = [string]$script:qpcFrequencyHz
        WALLTOUCH_TRACE_SESSION_ID = $script:traceSessionId
      }
      try {
        $script:qualificationJob = New-WallTouchQualificationProcessJob
        $script:launchedProcess = Start-WallTouchQualificationJobProcess `
          -Job $script:qualificationJob `
          -FileName $electron `
          -Arguments ('"{0}" --walltouch-qualification-route=qualification-input' -f $mainEntry) `
          -WorkingDirectory ([IO.Path]::GetFullPath($QualificationAppPath)) `
          -Environment $childValues
        if ($null -eq $script:launchedProcess) { throw "The explicit qualification Electron process did not launch." }
      } catch {
        if ($null -ne $script:qualificationJob) { $script:qualificationJob.Dispose(); $script:qualificationJob = $null }
        throw
      } finally {
        foreach ($entry in $childValues.GetEnumerator()) { $childValues[$entry.Key] = "" }
        $childValues = $null
      }
    }
    "assert-qualification" { Assert-QualificationManifest; return Assert-QualificationReady }
    "warmup" {
      Set-QualificationScene -MotionLevel "still"
      $sample = Invoke-QualificationControlRequest @{ type = "sample-performance" }
      if ($sample.schemaVersion -ne 2 -or $sample.type -ne "performance-sample" -or [long]$sample.qpcTicks -lt 1 -or $sample.renderer.themeId -ne $ThemeId) { throw "Authenticated warmup-start sampling failed." }
      if (Test-Path -LiteralPath $script:warmupStartPath) { throw "Warmup-start evidence already exists." }
      [IO.File]::WriteAllText($script:warmupStartPath, (([ordered]@{ qpcTicks = [long]$sample.qpcTicks }) | ConvertTo-Json -Compress), [Text.UTF8Encoding]::new($false))
      Invoke-WallTouchQpcWait -Seconds 120
    }
    "still-baseline" { Set-QualificationScene -MotionLevel "still"; Invoke-WallTouchProcessCollection -OutputPath $script:stillProcessPath }
    "ambient-samples" { Set-QualificationScene -MotionLevel "ambient"; Invoke-WallTouchProcessCollection -OutputPath $script:ambientProcessPath }
    "cinematic-trace-start" {
      Set-QualificationScene -MotionLevel "cinematic"
      Invoke-WallTouchTraceCommand -Action Start -TracePath $script:tracePath
      $script:activeTracePath = $script:tracePath
    }
    "cinematic-workload-start" {
      if ($null -ne $script:workloadProcess) { throw "A benchmark workload is already active." }
      $script:workloadProcess = Start-WallTouchInputWorkload -Mode Benchmark -MarksPath $script:marksPath
    }
    "cinematic-samples" { Invoke-WallTouchProcessCollection -OutputPath $script:cinematicProcessPath }
    "cinematic-workload-await" {
      if ($null -eq $script:workloadProcess) { throw "The benchmark workload was not started." }
      $output = @(Wait-WallTouchPowerShellCommand -Handle $script:workloadProcess -TimeoutMs 120000)
      $script:workloadProcess = $null
      if ($output.Count -eq 0) { throw "Benchmark workload returned no completion record." }
      $completion = $output[-1] | ConvertFrom-Json
      if ($completion.mode -ne "benchmark" -or $completion.scheduledActions -ne 240 -or $completion.completed -ne $true) { throw "Benchmark workload did not complete exactly 240 actions." }
    }
    "cinematic-trace-stop" { Stop-ActiveTrace }
    "correlate" {
      $correlation = Read-WallTouchBoundedJsonFile -Path $script:mergedTracePath
      $sampleCount = @($correlation.samples).Count
      if ($correlation.schemaVersion -ne 2 -or $correlation.qualificationPid -ne $script:launchedProcess.Id -or $correlation.correlatedSampleCount -ne $sampleCount -or $sampleCount -lt 200 -or $sampleCount -gt 240) { throw "Benchmark correlation does not contain 200 to 240 samples from the launched qualification process." }
    }
    "final-safety-check" {
      $invalidated = Invoke-QualificationControlRequest @{ type = "invalidate-input" }
      if ($invalidated.schemaVersion -ne 2 -or $invalidated.type -ne "input-invalidated") { throw "Qualification control did not complete the measured input invalidation." }
      $sample = Invoke-QualificationControlRequest @{ type = "sample-performance" }
      if ($sample.schemaVersion -ne 2 -or $sample.type -ne "performance-sample") { throw "Qualification control did not return the post-invalidation safety sample." }
      Assert-WallTouchQualificationControlProperties -Value $sample.safetyCounters -Names @("rendererCrashes", "unhandledRejections", "stuckPressedStates", "delayedAudioReplays") -Label "Post-invalidation safety counters"
      if (Test-Path -LiteralPath $script:finalSafetyPath) { throw "Post-invalidation safety evidence already exists." }
      [IO.File]::WriteAllText($script:finalSafetyPath, (([ordered]@{ safetyCounters = $sample.safetyCounters }) | ConvertTo-Json -Depth 4 -Compress), [Text.UTF8Encoding]::new($false))
    }
    "construct-evidence" {
      $readiness = [ordered]@{ qualificationHardware = $script:qualificationHardware }
      $readinessJson = $readiness | ConvertTo-Json -Depth 6
      if (Test-Path -LiteralPath $script:readinessPath) { throw "Qualification hardware evidence already exists." }
      [IO.File]::WriteAllText($script:readinessPath, $readinessJson, [Text.UTF8Encoding]::new($false))
      return Invoke-WallTouchNodeJson -Arguments @(
        (Join-Path $PSScriptRoot "performance-benchmark-evidence.mjs"),
        "--theme", $ThemeId, "--scale", $ScalePercent,
        "--manifest", (Join-Path ([IO.Path]::GetFullPath($QualificationAppPath)) "build-manifest.json"),
        "--readiness", $script:readinessPath,
        "--warmup-start", $script:warmupStartPath,
        "--still", $script:stillProcessPath,
        "--ambient", $script:ambientProcessPath,
        "--cinematic", $script:cinematicProcessPath,
        "--final-safety", $script:finalSafetyPath,
        "--input-latency", $script:mergedTracePath,
        "--output", $script:evidencePath
      )
    }
    "assemble-report" {
      return Invoke-WallTouchNodeJson -Arguments @((Join-Path $PSScriptRoot "assemble-performance-report-cli.mjs"), "--input", $script:evidencePath, "--output", $script:reportPath)
    }
    "invalidate-input" {
      if ($null -ne $script:launchedProcess) {
        $response = Invoke-QualificationControlRequest @{ type = "invalidate-input" }
        if ($response.schemaVersion -ne 2 -or $response.type -ne "input-invalidated") { throw "Qualification control did not invalidate input authority." }
      }
    }
    "cleanup" { Stop-LaunchedQualificationProcessTree }
    "validate-report" { return Invoke-WallTouchNodeJson -Arguments @((Join-Path $PSScriptRoot "validate-report.mjs"), "--input", $script:reportPath) }
    "scan-artifacts" {
      Clear-WallTouchPrivateTraceArtifacts
      $result = Invoke-WallTouchChildNodeJson -Arguments @(
        (Join-Path $PSScriptRoot "scan-performance-artifacts.mjs"),
        "--root", $OutputDirectory,
        "--secret-env", "WALLTOUCH_CONTROL_SECRET",
        "--secret-env", "WALLTOUCH_INPUT_SECRET"
      ) -ChildEnvironment @{
        WALLTOUCH_CONTROL_SECRET = $script:controlSecretHex
        WALLTOUCH_INPUT_SECRET = $script:inputAuthenticationSecretHex
      }
      Assert-WallTouchQualificationControlProperties -Value $result -Names @("schemaVersion", "scannedFiles", "skippedBinaryFiles", "verdict") -Label "Performance artifact privacy scan"
      if ([int]$result.schemaVersion -ne 1 -or [int]$result.scannedFiles -lt 1 -or [int]$result.skippedBinaryFiles -lt 0 -or [string]$result.verdict -ne "PASS") {
        throw "Performance artifact privacy scan did not return a valid PASS result."
      }
      return $result
    }
    default { throw "Unknown benchmark stage '$Name'." }
  }
  if ((Test-Path variable:global:LASTEXITCODE) -and $global:LASTEXITCODE -ne 0) {
    $script:stageFailure = $LASTEXITCODE
    throw "Stage '$Name' failed with exit code $LASTEXITCODE."
  }
}

$stageArguments = [ordered]@{
  profile = "theme-benchmark"
  themeId = $ThemeId
  scalePercent = [int]$ScalePercent
  durationMinutes = $DurationMinutes
  warmupSeconds = 120
  sampleIntervalMilliseconds = 1000
  stillSampleCount = 601
  ambientSampleCount = 601
  cinematicSampleCount = 601
  motionLevels = @("ambient", "cinematic")
  scheduledActions = 240
  minimumCorrelatedSamples = 200
  requiredCpuModel = "Intel N100"
  requirePortraitNativeResolution = $true
  traceSessionId = $script:traceSessionId
  runInputWorkloadSha256 = $script:runInputWorkloadSha256
  inputPipeIsUnpredictable = $script:inputPipeName -match '^walltouch-input-workload-[a-f0-9]{32,64}$'
  controlPipeIsUnpredictable = $script:controlPipeName -match '^walltouch-qualification-control-[a-f0-9]{32,64}$'
  pipeNamesAreDistinct = $script:inputPipeName -ne $script:controlPipeName
  authenticationAuthoritiesAreDistinct = $script:inputAuthenticationSecretHex -ne $script:controlSecretHex
  runAuthorityFingerprint = $script:runAuthorityFingerprint
  electronEnvironmentNames = @(
    "WALLTOUCH_INPUT_PIPE_NAME",
    "WALLTOUCH_INPUT_AUTH_TOKEN",
    "WALLTOUCH_INPUT_DRIVER_SHA256",
    "WALLTOUCH_QUALIFICATION_CONTROL_PIPE_NAME",
    "WALLTOUCH_QUALIFICATION_CONTROL_SECRET",
    "WALLTOUCH_QPC_FREQUENCY_HZ",
    "WALLTOUCH_TRACE_SESSION_ID"
  )
}
$runError = $null
$runCompleted = $false
try {
  foreach ($stage in @(
    "prerequisites", "verify-bundle-prelaunch", "launch", "assert-qualification",
    "preflight-trace-start", "preflight-workload", "preflight-trace-stop", "preflight-convert", "preflight-correlate",
    "warmup", "still-baseline", "ambient-samples", "cinematic-trace-start", "cinematic-workload-start", "cinematic-samples",
    "cinematic-workload-await", "cinematic-trace-stop", "convert-etl", "correlate", "final-safety-check", "construct-evidence",
    "assemble-report", "validate-report", "scan-artifacts", "verify-bundle-postlaunch"
  )) {
    $stageResult = Invoke-Stage -Name $stage -StageArguments $stageArguments
    if ($stage -eq "verify-bundle-prelaunch") { $script:prelaunchBundleSha256 = Assert-QualificationBundleVerification -Result $stageResult }
    if ($stage -eq "assert-qualification") { Assert-QualificationHardwareMatchesRun -Response $stageResult }
    if ($stage -eq "verify-bundle-postlaunch") { [void](Assert-QualificationBundleVerification -Result $stageResult -ExpectedBundleSha256 $script:prelaunchBundleSha256) }
    if ($stage -eq "assemble-report") {
      if (-not (Test-Path -LiteralPath $script:reportPath -PathType Leaf) -or (Get-Item -LiteralPath $script:reportPath).Length -lt 2) {
        throw "The report assembler did not publish a non-empty report.json."
      }
    }
  }
  $runCompleted = $true
} catch {
  $runError = $_
} finally {
  try {
    Stop-ActiveTrace
  } catch {
    if ($null -eq $runError) { $runError = $_ }
  }
  try {
    Invoke-Stage -Name "invalidate-input" -StageArguments @{}
  } catch {
    if ($null -eq $runError) { $runError = $_ }
  }
  try {
    Invoke-Stage -Name "cleanup" -StageArguments @{}
  } catch {
    if ($null -eq $runError) { $runError = $_ }
  }
  $script:inputAuthenticationSecretHex = $null
  $script:controlSecretHex = $null
  $script:inputPipeName = $null
  $script:controlPipeName = $null
  $script:runAuthorityFingerprint = $null
}
if ($script:stageFailure -ne 0) { exit $script:stageFailure }
if ($null -ne $runError) { throw $runError }
if ($runCompleted) {
  if ($StageAdapterPath) { [Console]::Out.WriteLine('{"testHarnessComplete":true,"hardwareQualified":false}') }
  else { [Console]::Out.WriteLine('{"benchmarkComplete":true,"hardwareQualified":true}') }
}
