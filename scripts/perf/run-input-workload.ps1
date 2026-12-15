[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("Preflight", "Benchmark", "InteractionSoak")]
  [string]$Mode,

  [ValidateRange(0, 7200)]
  [int]$DurationSeconds = 0,

  [Parameter(Mandatory = $true)]
  [ValidatePattern("^[a-f0-9]{64}$")]
  [string]$AuthenticationToken,

  [Parameter(Mandatory = $true)]
  [ValidatePattern("^walltouch-input-workload-[a-f0-9]{32,64}$")]
  [string]$PipeName,

  [string]$TestScheduleOutput,

  [string]$ElectronMarksOutput,

  [string]$ReadyOutput,

  [string]$TraceSessionId = $env:WALLTOUCH_TRACE_SESSION_ID,

  [int]$RootProcessId = $(if ([string]::IsNullOrWhiteSpace($env:WALLTOUCH_ROOT_PROCESS_ID)) { 0 } else { [int]$env:WALLTOUCH_ROOT_PROCESS_ID })
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

function New-WallTouchInputSchedule {
  param([string]$ScheduleMode, [int]$ScheduleDurationSeconds)

  $actions = [System.Collections.Generic.List[object]]::new()
  if ($ScheduleMode -eq "Preflight") {
    for ($index = 0; $index -lt 12; $index += 1) {
      $actions.Add([ordered]@{ sequenceId = $index + 1; action = "tap"; scheduledAtMs = 2000 + $index * 250 })
    }
  } elseif ($ScheduleMode -eq "Benchmark") {
    for ($index = 0; $index -lt 240; $index += 1) {
      if ($index % 3 -eq 2) {
        $action = if ([Math]::Floor($index / 3) % 2 -eq 0) { "swipe-right" } else { "swipe-left" }
      } else {
        $action = "tap"
      }
      $actions.Add([ordered]@{ sequenceId = $index + 1; action = $action; scheduledAtMs = 2000 + $index * 250 })
    }
  } else {
    for ($index = 0; $index -lt 480; $index += 1) {
      $action = if ($index % 3 -eq 2) { if ([Math]::Floor($index / 3) % 2 -eq 0) { "swipe-right" } else { "swipe-left" } } else { "tap" }
      $actions.Add([ordered]@{ sequenceId = $index + 1; action = $action; scheduledAtMs = 2000 + $index * 15000 })
    }
    $terminalIndex = 480
    $terminalAction = if ($terminalIndex % 3 -eq 2) { if ([Math]::Floor($terminalIndex / 3) % 2 -eq 0) { "swipe-right" } else { "swipe-left" } } else { "tap" }
    $actions.Add([ordered]@{ sequenceId = $terminalIndex + 1; action = $terminalAction; scheduledAtMs = $ScheduleDurationSeconds * 1000 - 250 })
  }
  $schedule = [ordered]@{
    schemaVersion = 1
    mode = $ScheduleMode.ToLowerInvariant()
    startDelayMs = 2000
    intervalMs = if ($ScheduleMode -eq "InteractionSoak") { 15000 } else { 250 }
    swipeDistanceRatio = 0.25
    actions = @($actions)
  }
  if ($ScheduleMode -eq "InteractionSoak") {
    $schedule.durationSeconds = $ScheduleDurationSeconds
    $schedule.endGuardMs = 250
  }
  return $schedule
}

function Assert-ExactProperties {
  param([object]$Value, [string[]]$Names, [string]$Label)
  if ($null -eq $Value) { throw "$Label is missing." }
  $actual = @($Value.PSObject.Properties.Name | Sort-Object)
  $expected = @($Names | Sort-Object)
  if (($actual -join "`0") -ne ($expected -join "`0")) { throw "$Label has an unsupported schema." }
}

function Get-WallTouchInputAuthenticationHmac {
  param(
    [ValidateSet("server", "driver")][string]$Role,
    [object]$Binding,
    [string]$ClientNonce
  )
  $protocolLabel = if ($Role -eq "server") { "walltouch-input-server-v1" } else { "walltouch-input-driver-v1" }
  $message = @(
    $protocolLabel,
    "traceSessionId=$($Binding.traceSessionId)",
    "rootProcessId=$($Binding.rootProcessId)",
    "leaseId=$($Binding.leaseId)",
    "runNonce=$($Binding.runNonce)",
    "expiresAtMs=$($Binding.expiresAtMs)",
    "clientNonce=$ClientNonce",
    "serverNonce=$($Binding.serverNonce)"
    "driverExecutableSha256=$($Binding.driverExecutableSha256)"
  ) -join "`n"
  try { return [WallTouch.Authentication]::HmacSha256Hex($AuthenticationToken, $message) }
  finally { $message = $null; $protocolLabel = $null }
}

function Test-WallTouchFixedTimeHexEquals {
  param([string]$Left, [string]$Right)
  return [WallTouch.Authentication]::FixedTimeEqualsHex($Left, $Right)
}

if (($Mode -eq "InteractionSoak" -and $DurationSeconds -ne 7200) -or ($Mode -ne "InteractionSoak" -and $DurationSeconds -ne 0)) {
  throw "InteractionSoak requires exactly 7200 seconds and other workload modes do not accept a duration."
}
$schedule = New-WallTouchInputSchedule -ScheduleMode $Mode -ScheduleDurationSeconds $DurationSeconds
if (-not [string]::IsNullOrWhiteSpace($TestScheduleOutput)) {
  if ($env:WALLTOUCH_PERF_TEST -ne "1") {
    throw "TestScheduleOutput is available only to the isolated test process."
  }
  $testOutput = [IO.Path]::GetFullPath($TestScheduleOutput)
  if (Test-Path -LiteralPath $testOutput) { throw "Test schedule output already exists." }
  [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($testOutput)) | Out-Null
  [IO.File]::WriteAllText($testOutput, ($schedule | ConvertTo-Json -Depth 6), [Text.UTF8Encoding]::new($false))
  exit 0
}

if ($env:OS -ne "Windows_NT") {
  throw "Touch injection requires Windows."
}
if ([string]::IsNullOrWhiteSpace($ElectronMarksOutput)) {
  throw "ElectronMarksOutput is required for a qualification workload run."
}
if ([string]::IsNullOrWhiteSpace($ReadyOutput)) {
  throw "ReadyOutput is required for a qualification workload run."
}
$traceIdentity = [Guid]::Empty
if (-not [Guid]::TryParse($TraceSessionId, [ref]$traceIdentity) -or $RootProcessId -lt 1) {
  throw "The exact trace and qualification root identities are required."
}
$marksOutput = [IO.Path]::GetFullPath($ElectronMarksOutput)
if (Test-Path -LiteralPath $marksOutput) { throw "Electron marks output already exists." }
$readyOutput = [IO.Path]::GetFullPath($ReadyOutput)
if ($readyOutput.Equals($marksOutput, [StringComparison]::OrdinalIgnoreCase)) { throw "ReadyOutput and ElectronMarksOutput must be distinct." }
if (Test-Path -LiteralPath $readyOutput) { throw "Workload readiness output already exists." }

$nativeTouchSource = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "WallTouch.NativeTouchInjection.cs"))
if (-not ("WallTouch.NativeTouchInjection" -as [type])) { Add-Type -Path $nativeTouchSource }

$pipe = [IO.Pipes.NamedPipeClientStream]::new(".", $PipeName, [IO.Pipes.PipeDirection]::InOut, [IO.Pipes.PipeOptions]::None)
$writer = $null
$claim = $null
$completed = $null
$marksTemp = $null
$readyTemp = $null
$pendingResponse = $null
$activeCoordinates = $null
try {
  $pipe.Connect(2000)
  $writer = [IO.StreamWriter]::new($pipe, [Text.UTF8Encoding]::new($false), 1024, $true)
  $writer.NewLine = "`n"
  $writer.AutoFlush = $true

  $driverHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $PSCommandPath).Hash.ToLowerInvariant()
  $clientNonce = [Guid]::NewGuid().ToString()
  $writer.WriteLine(([ordered]@{
    type = "challenge"; executableSha256 = $driverHash; clientNonce = $clientNonce
  } | ConvertTo-Json -Compress))
  $challengeLine = [WallTouch.BoundedUtf8LineReader]::ReadAsync($pipe, 4096).GetAwaiter().GetResult()
  if ([string]::IsNullOrWhiteSpace($challengeLine)) { throw "Invalid workload server challenge." }
  $challenge = $challengeLine | ConvertFrom-Json
  Assert-ExactProperties $challenge @("status", "leaseId", "runNonce", "expiresAtMs", "traceSessionId", "rootProcessId", "serverNonce", "driverExecutableSha256", "serverHmacSha256") "Workload server challenge"
  if ($challenge.status -ne "challenge" -or $challenge.traceSessionId -cne $TraceSessionId -or [int]$challenge.rootProcessId -ne $RootProcessId -or $challenge.driverExecutableSha256 -cne $driverHash) {
    throw "The workload server challenge is not bound to the exact qualification process and trace."
  }
  foreach ($identity in @($challenge.leaseId, $challenge.runNonce, $challenge.serverNonce)) {
    $parsedIdentity = [Guid]::Empty
    if (-not [Guid]::TryParse([string]$identity, [ref]$parsedIdentity)) { throw "The workload server challenge contains an invalid identity." }
  }
  $expectedServerHmac = Get-WallTouchInputAuthenticationHmac -Role server -Binding $challenge -ClientNonce $clientNonce
  if (-not (Test-WallTouchFixedTimeHexEquals -Left ([string]$challenge.serverHmacSha256) -Right $expectedServerHmac)) {
    throw "The workload server did not authenticate with the run-scoped input authority."
  }
  $driverHmac = Get-WallTouchInputAuthenticationHmac -Role driver -Binding $challenge -ClientNonce $clientNonce
  $writer.WriteLine(([ordered]@{
    type = "claim"; leaseId = $challenge.leaseId; runNonce = $challenge.runNonce
    clientNonce = $clientNonce; serverNonce = $challenge.serverNonce; authenticationHmacSha256 = $driverHmac
  } | ConvertTo-Json -Compress))
  $claimLine = [WallTouch.BoundedUtf8LineReader]::ReadAsync($pipe, 4096).GetAwaiter().GetResult()
  if ([string]::IsNullOrWhiteSpace($claimLine)) { throw "Invalid workload claim response." }
  $claim = $claimLine | ConvertFrom-Json
  Assert-ExactProperties $claim @("status", "leaseId", "runNonce", "expiresAtMs") "Workload claim"
  if ($claim.status -ne "claimed" -or $claim.leaseId -cne $challenge.leaseId -or $claim.runNonce -cne $challenge.runNonce) {
    throw "The workload driver was not granted the challenged lease."
  }
  $challenge = $null; $challengeLine = $null; $expectedServerHmac = $null; $driverHmac = $null; $driverHash = $null; $clientNonce = $null

  [WallTouch.NativeTouchInjection]::Initialize()
  $readyDirectory = [IO.Path]::GetDirectoryName($readyOutput)
  [IO.Directory]::CreateDirectory($readyDirectory) | Out-Null
  $workloadReadyQpcTicks = [Diagnostics.Stopwatch]::GetTimestamp()
  $readyTemp = Join-Path $readyDirectory ("." + [IO.Path]::GetFileName($readyOutput) + "." + [Guid]::NewGuid().ToString("N") + ".tmp")
  $readyJson = [ordered]@{
    schemaVersion = 1
    mode = $Mode.ToLowerInvariant()
    durationSeconds = $DurationSeconds
    readyQpcTicks = $workloadReadyQpcTicks
  } | ConvertTo-Json -Compress
  [IO.File]::WriteAllText($readyTemp, $readyJson, [Text.UTF8Encoding]::new($false))
  [IO.File]::Move($readyTemp, $readyOutput)
  $readyTemp = $null
  $frequencyHz = [int64][Diagnostics.Stopwatch]::Frequency
  foreach ($entry in $schedule.actions) {
    $targetQpcTicks = $workloadReadyQpcTicks + [int64][Math]::Round(([double]$entry.scheduledAtMs * $frequencyHz) / 1000)
    while (($nowQpcTicks = [Diagnostics.Stopwatch]::GetTimestamp()) -lt $targetQpcTicks) {
      $remainingMs = [Math]::Floor((($targetQpcTicks - $nowQpcTicks) * 1000) / $frequencyHz)
      Start-Sleep -Milliseconds ([Math]::Min(25, [Math]::Max(1, $remainingMs)))
    }

    $writer.WriteLine(([ordered]@{
      type = "action"; leaseId = $claim.leaseId; runNonce = $claim.runNonce
      sequenceId = $entry.sequenceId; action = $entry.action
    } | ConvertTo-Json -Compress))
    if ($null -eq $pendingResponse) { $pendingResponse = [WallTouch.BoundedUtf8LineReader]::ReadAsync($pipe, 4096) }
    $armedLine = $pendingResponse.GetAwaiter().GetResult()
    $pendingResponse = $null
    if ([string]::IsNullOrWhiteSpace($armedLine)) { throw "Invalid workload action response." }
    $armed = $armedLine | ConvertFrom-Json
    Assert-ExactProperties $armed @("status", "sequenceId", "contact") "Workload action response"
    Assert-ExactProperties $armed.contact @("startX", "endX", "y") "Workload active contact"
    if ($armed.status -ne "armed" -or $armed.sequenceId -ne $entry.sequenceId) { throw "The workload action was not armed." }
    foreach ($value in @($armed.contact.startX, $armed.contact.endX, $armed.contact.y)) {
      if ($value -isnot [int] -and $value -isnot [long]) { throw "The active workload contact is invalid." }
    }
    $activeCoordinates = [int[]]@([int]$armed.contact.startX, [int]$armed.contact.endX, [int]$armed.contact.y)
    $armed.contact.startX = 0; $armed.contact.endX = 0; $armed.contact.y = 0
    $armed = $null; $armedLine = $null
    $responseLimit = if ($entry.sequenceId -eq $schedule.actions.Count) { 262144 } else { 4096 }
    $pendingResponse = [WallTouch.BoundedUtf8LineReader]::ReadAsync($pipe, $responseLimit)
    try {
      if ($entry.action -eq "tap") { [WallTouch.NativeTouchInjection]::Tap($activeCoordinates, $pendingResponse) }
      else { [WallTouch.NativeTouchInjection]::Swipe($activeCoordinates, $pendingResponse) }
    } finally {
      if ($null -ne $activeCoordinates) { [Array]::Clear($activeCoordinates, 0, $activeCoordinates.Length) }
      $activeCoordinates = $null
      $responseLimit = $null
    }
  }

  $writer.WriteLine(([ordered]@{ type = "complete"; leaseId = $claim.leaseId; runNonce = $claim.runNonce } | ConvertTo-Json -Compress))
  $completedLine = $pendingResponse.GetAwaiter().GetResult()
  $pendingResponse = $null
  if ([string]::IsNullOrWhiteSpace($completedLine)) {
    throw "The workload did not complete cleanly."
  }
  $completed = $completedLine | ConvertFrom-Json
  Assert-ExactProperties $completed @("status", "marks") "Workload completion"
  if ($completed.status -ne "completed" -or $null -eq $completed.marks) { throw "The workload did not complete cleanly." }
  $marks = $completed.marks
  Assert-ExactProperties $marks @("schemaVersion", "qualificationPid", "clock", "correlation", "acknowledgements") "Electron marks"
  Assert-ExactProperties $marks.clock @("domain", "frequencyHz", "traceSessionId") "Electron marks clock"
  Assert-ExactProperties $marks.correlation @("maxPointerToAcknowledgementMs", "maxAcknowledgementToPresentMs") "Electron marks correlation"
  if ($marks.schemaVersion -ne 2 -or $marks.qualificationPid -lt 1 -or $marks.clock.domain -ne "qpc" -or $marks.clock.frequencyHz -lt 1) {
    throw "Electron marks authority is invalid."
  }
  $traceSessionId = [Guid]::Empty
  if (-not [Guid]::TryParse([string]$marks.clock.traceSessionId, [ref]$traceSessionId)) { throw "Electron marks trace identity is invalid." }
  if ($marks.correlation.maxPointerToAcknowledgementMs -lt 1 -or $marks.correlation.maxAcknowledgementToPresentMs -lt 1) {
    throw "Electron marks correlation bounds are invalid."
  }
  if (@($marks.acknowledgements).Count -ne $schedule.actions.Count) { throw "Electron marks count does not match the scheduled workload." }
  $priorSequence = 0
  $priorQpcTicks = 0
  $priorVisualVersion = 0
  foreach ($mark in @($marks.acknowledgements)) {
    Assert-ExactProperties $mark @("sequenceId", "acknowledgementIdSha256", "acknowledgedQpcTicks", "visualStateVersion") "Electron acknowledgement mark"
    if ($mark.sequenceId -le $priorSequence -or $mark.acknowledgedQpcTicks -le $priorQpcTicks -or $mark.visualStateVersion -le $priorVisualVersion) {
      throw "Electron acknowledgement marks are not strictly monotonic."
    }
    if ([string]$mark.acknowledgementIdSha256 -cnotmatch "^[a-f0-9]{64}$") { throw "Electron acknowledgement identity is invalid." }
    $priorSequence = $mark.sequenceId
    $priorQpcTicks = $mark.acknowledgedQpcTicks
    $priorVisualVersion = $mark.visualStateVersion
  }
  $marksJson = $marks | ConvertTo-Json -Depth 8
  if ($marksJson -match '"(?:runNonce|leaseId|clientX|clientY|screenX|screenY|left|right|top|bottom|target|geometry|rendererEventTimestampMs)"\s*:') {
    throw "Electron marks contain forbidden authority or coordinate data."
  }
  $marksDirectory = [IO.Path]::GetDirectoryName($marksOutput)
  [IO.Directory]::CreateDirectory($marksDirectory) | Out-Null
  $marksTemp = Join-Path $marksDirectory ("." + [IO.Path]::GetFileName($marksOutput) + "." + [Guid]::NewGuid().ToString("N") + ".tmp")
  [IO.File]::WriteAllText($marksTemp, $marksJson, [Text.UTF8Encoding]::new($false))
  [IO.File]::Move($marksTemp, $marksOutput)
  $marksTemp = $null
  [Console]::Out.WriteLine(([ordered]@{ schemaVersion = 1; mode = $Mode.ToLowerInvariant(); durationSeconds = $DurationSeconds; scheduledActions = $schedule.actions.Count; firstScheduledAtMs = [int]$schedule.actions[0].scheduledAtMs; lastScheduledAtMs = [int]$schedule.actions[-1].scheduledAtMs; completed = $true } | ConvertTo-Json -Compress))
} finally {
  if ($null -ne $activeCoordinates) { [Array]::Clear($activeCoordinates, 0, $activeCoordinates.Length) }
  $activeCoordinates = $null
  $claim = $null
  $completed = $null
  if ($null -ne $marksTemp -and (Test-Path -LiteralPath $marksTemp)) { Remove-Item -LiteralPath $marksTemp -Force }
  if ($null -ne $readyTemp -and (Test-Path -LiteralPath $readyTemp)) { Remove-Item -LiteralPath $readyTemp -Force }
  if ($null -ne $writer) { $writer.Dispose() }
  $pipe.Dispose()
}
