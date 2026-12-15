Set-StrictMode -Version Latest

$script:wallTouchQualificationControlMaximumRequestBytes = 4096
$script:wallTouchQualificationControlMaximumResponseBytes = 64 * 1024
$script:wallTouchQualificationControlPipePattern = '^walltouch-qualification-control-[a-f0-9]{32,64}$'
$script:wallTouchQualificationControlHashPattern = '^[a-f0-9]{64}$'
$script:wallTouchQualificationControlUuidPattern = '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'

function Get-WallTouchPropertyNames {
  param([Parameter(Mandatory = $true)][object]$Value)
  if ($Value -is [Collections.IDictionary]) { return @($Value.Keys | ForEach-Object { [string]$_ }) }
  return @($Value.PSObject.Properties.Name)
}

function Get-WallTouchPropertyValue {
  param([Parameter(Mandatory = $true)][object]$Value, [Parameter(Mandatory = $true)][string]$Name)
  if ($Value -is [Collections.IDictionary]) { return $Value[$Name] }
  return $Value.PSObject.Properties[$Name].Value
}

function Assert-WallTouchQualificationControlProperties {
  param(
    [Parameter(Mandatory = $true)][object]$Value,
    [Parameter(Mandatory = $true)][string[]]$Names,
    [Parameter(Mandatory = $true)][string]$Label
  )
  if ($null -eq $Value -or $Value -is [string] -or $Value -is [Array]) { throw "$Label has an unsupported schema." }
  $actual = @(Get-WallTouchPropertyNames -Value $Value | Sort-Object)
  $expected = @($Names | Sort-Object)
  if (($actual -join "`0") -ne ($expected -join "`0")) { throw "$Label has an unsupported schema." }
}

function ConvertFrom-WallTouchHex {
  param([Parameter(Mandatory = $true)][string]$Hex, [Parameter(Mandatory = $true)][string]$Label)
  if ($Hex -cnotmatch $script:wallTouchQualificationControlHashPattern) { throw "$Label must be exactly 64 lowercase hexadecimal characters." }
  $bytes = [byte[]]::new(32)
  for ($index = 0; $index -lt $bytes.Length; $index += 1) { $bytes[$index] = [Convert]::ToByte($Hex.Substring($index * 2, 2), 16) }
  return ,$bytes
}

function ConvertTo-WallTouchHex {
  param([Parameter(Mandatory = $true)][byte[]]$Bytes)
  return [BitConverter]::ToString($Bytes).Replace('-', '').ToLowerInvariant()
}

function Test-WallTouchFixedTimeEqual {
  param([Parameter(Mandatory = $true)][byte[]]$Left, [Parameter(Mandatory = $true)][byte[]]$Right)
  if ($Left.Length -ne $Right.Length) { return $false }
  [int]$difference = 0
  for ($index = 0; $index -lt $Left.Length; $index += 1) { $difference = $difference -bor ($Left[$index] -bxor $Right[$index]) }
  return $difference -eq 0
}

function Get-WallTouchHmacSha256 {
  param([Parameter(Mandatory = $true)][byte[]]$Secret, [Parameter(Mandatory = $true)][string]$Value)
  $hmac = [Security.Cryptography.HMACSHA256]::new($Secret)
  $inputBytes = [Text.UTF8Encoding]::new($false, $true).GetBytes($Value)
  $digest = $null
  try {
    $digest = $hmac.ComputeHash($inputBytes)
    return ConvertTo-WallTouchHex -Bytes $digest
  } finally {
    if ($null -ne $digest) { [Array]::Clear($digest, 0, $digest.Length) }
    [Array]::Clear($inputBytes, 0, $inputBytes.Length)
    $hmac.Dispose()
  }
}

function Assert-WallTouchPipeName {
  param([Parameter(Mandatory = $true)][string]$PipeName)
  if ($PipeName -cnotmatch $script:wallTouchQualificationControlPipePattern) { throw "Qualification control pipe name is invalid or predictable." }
}

function Assert-WallTouchTraceSessionId {
  param([Parameter(Mandatory = $true)][string]$TraceSessionId)
  if ($TraceSessionId -cnotmatch $script:wallTouchQualificationControlUuidPattern) { throw "Qualification control trace session ID must be a lowercase UUID." }
  $parsed = [Guid]::Empty
  if (-not [Guid]::TryParseExact($TraceSessionId, 'D', [ref]$parsed) -or $parsed.ToString('D') -cne $TraceSessionId) { throw "Qualification control trace session ID is invalid." }
}

function Assert-WallTouchPositiveInteger {
  param([Parameter(Mandatory = $true)][object]$Value, [Parameter(Mandatory = $true)][string]$Label)
  [long]$parsed = 0
  if (-not [long]::TryParse([string]$Value, [Globalization.NumberStyles]::None, [Globalization.CultureInfo]::InvariantCulture, [ref]$parsed) -or $parsed -lt 1 -or $parsed -gt 9007199254740991) { throw "$Label must be a positive safe integer." }
  return $parsed
}

function Assert-WallTouchNonNegativeInteger {
  param([Parameter(Mandatory = $true)][object]$Value, [Parameter(Mandatory = $true)][string]$Label)
  [long]$parsed = 0
  if (-not [long]::TryParse([string]$Value, [Globalization.NumberStyles]::None, [Globalization.CultureInfo]::InvariantCulture, [ref]$parsed) -or $parsed -lt 0 -or $parsed -gt 9007199254740991) { throw "$Label must be a non-negative safe integer." }
  return $parsed
}

function Get-WallTouchQualificationControlRequestAuthenticationInput {
  param([Parameter(Mandatory = $true)][object]$Request)
  $type = [string](Get-WallTouchPropertyValue -Value $Request -Name 'type')
  $expected = @('schemaVersion', 'type', 'traceSessionId', 'rootProcessId', 'requestNonce')
  if ($type -eq 'set-scene') { $expected += @('themeId', 'motionLevel') }
  elseif ($type -notin @('ready', 'sample-performance', 'invalidate-input')) { throw "Qualification control request type is unsupported." }
  Assert-WallTouchQualificationControlProperties -Value $Request -Names $expected -Label 'Qualification control unsigned request'
  $lines = @(
    'walltouch-qualification-control-request-v2',
    ('traceSessionId={0}' -f (Get-WallTouchPropertyValue -Value $Request -Name 'traceSessionId')),
    ('rootProcessId={0}' -f (Get-WallTouchPropertyValue -Value $Request -Name 'rootProcessId')),
    ('requestNonce={0}' -f (Get-WallTouchPropertyValue -Value $Request -Name 'requestNonce')),
    ('type={0}' -f $type)
  )
  if ($type -eq 'set-scene') {
    $lines += @(
      ('themeId={0}' -f (Get-WallTouchPropertyValue -Value $Request -Name 'themeId')),
      ('motionLevel={0}' -f (Get-WallTouchPropertyValue -Value $Request -Name 'motionLevel'))
    )
  }
  return ($lines -join "`n") + "`n"
}

function New-WallTouchQualificationControlRequest {
  param(
    [Parameter(Mandatory = $true)][object]$Request,
    [Parameter(Mandatory = $true)][string]$PipeName,
    [Parameter(Mandatory = $true)][string]$ControlSecretHex,
    [Parameter(Mandatory = $true)][string]$InputAuthenticationSecretHex,
    [Parameter(Mandatory = $true)][string]$TraceSessionId,
    [Parameter(Mandatory = $true)][ValidateRange(1, 2147483647)][int]$RootProcessId,
    [string]$RequestNonce
  )
  Assert-WallTouchPipeName -PipeName $PipeName
  Assert-WallTouchTraceSessionId -TraceSessionId $TraceSessionId
  $controlBytes = ConvertFrom-WallTouchHex -Hex $ControlSecretHex -Label 'Qualification control secret'
  $inputBytes = ConvertFrom-WallTouchHex -Hex $InputAuthenticationSecretHex -Label 'Input authentication secret'
  $generatedNonceBytes = $null
  try {
    if (Test-WallTouchFixedTimeEqual -Left $controlBytes -Right $inputBytes) { throw "Qualification control and input authentication secrets must be distinct." }
    if ([string]::IsNullOrEmpty($RequestNonce)) {
      $generatedNonceBytes = [byte[]]::new(32)
      $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
      try { $generator.GetBytes($generatedNonceBytes) } finally { $generator.Dispose() }
      $RequestNonce = ConvertTo-WallTouchHex -Bytes $generatedNonceBytes
    }
    if ($RequestNonce -cnotmatch $script:wallTouchQualificationControlHashPattern) { throw "Qualification control request nonce is invalid." }
    $type = [string](Get-WallTouchPropertyValue -Value $Request -Name 'type')
    $requestFields = if ($type -eq 'set-scene') { @('type', 'themeId', 'motionLevel') } else { @('type') }
    Assert-WallTouchQualificationControlProperties -Value $Request -Names $requestFields -Label 'Qualification control request'
    $unsigned = [ordered]@{ schemaVersion = 2; type = $type; traceSessionId = $TraceSessionId; rootProcessId = $RootProcessId; requestNonce = $RequestNonce }
    if ($type -eq 'set-scene') {
      $themeId = [string](Get-WallTouchPropertyValue -Value $Request -Name 'themeId')
      $motionLevel = [string](Get-WallTouchPropertyValue -Value $Request -Name 'motionLevel')
      if ($themeId -notin @('open-house', 'colorful', 'techno', 'deep-space', 'deep-sea', 'fantasy', 'nature', 'signal-lattice', 'bathysphere', 'moonlit-archive', 'living-canopy')) { throw "Qualification control theme ID is invalid." }
      if ($motionLevel -notin @('still', 'cinematic')) { throw "Qualification control motion level is invalid." }
      $unsigned.themeId = $themeId
      $unsigned.motionLevel = $motionLevel
    } elseif ($type -notin @('ready', 'sample-performance', 'invalidate-input')) { throw "Qualification control request type is unsupported." }
    $authenticationInput = Get-WallTouchQualificationControlRequestAuthenticationInput -Request $unsigned
    $envelope = [ordered]@{}
    foreach ($key in $unsigned.Keys) { $envelope[$key] = $unsigned[$key] }
    $envelope.hmacSha256 = Get-WallTouchHmacSha256 -Secret $controlBytes -Value $authenticationInput
    return [pscustomobject]$envelope
  } finally {
    if ($null -ne $generatedNonceBytes) { [Array]::Clear($generatedNonceBytes, 0, $generatedNonceBytes.Length) }
    [Array]::Clear($controlBytes, 0, $controlBytes.Length)
    [Array]::Clear($inputBytes, 0, $inputBytes.Length)
  }
}

function Assert-WallTouchHardwareEvidence {
  param([Parameter(Mandatory = $true)][object]$Hardware)
  Assert-WallTouchQualificationControlProperties -Value $Hardware -Names @('id', 'cpuModel', 'logicalProcessorCount', 'osBuild', 'nativeResolution', 'windowsScalePercent') -Label 'Qualification hardware'
  foreach ($name in @('id', 'cpuModel', 'osBuild')) {
    $text = [string](Get-WallTouchPropertyValue -Value $Hardware -Name $name)
    if ($text.Length -lt 1 -or $text.Length -gt 512 -or $text -match '[\x00-\x1f\x7f]') { throw "Qualification hardware $name is invalid." }
  }
  $cpuModel = [string](Get-WallTouchPropertyValue -Value $Hardware -Name 'cpuModel')
  if ($cpuModel -notmatch '\bIntel\b' -or $cpuModel -notmatch '\bN100\b') { throw "Qualification CPU must be an Intel N100." }
  [void](Assert-WallTouchPositiveInteger -Value (Get-WallTouchPropertyValue -Value $Hardware -Name 'logicalProcessorCount') -Label 'Logical processor count')
  $resolution = Get-WallTouchPropertyValue -Value $Hardware -Name 'nativeResolution'
  Assert-WallTouchQualificationControlProperties -Value $resolution -Names @('width', 'height') -Label 'Qualification native resolution'
  $width = Assert-WallTouchPositiveInteger -Value (Get-WallTouchPropertyValue -Value $resolution -Name 'width') -Label 'Qualification native width'
  $height = Assert-WallTouchPositiveInteger -Value (Get-WallTouchPropertyValue -Value $resolution -Name 'height') -Label 'Qualification native height'
  if ($height -le $width) { throw "Qualification native resolution must be portrait." }
  if ([int](Get-WallTouchPropertyValue -Value $Hardware -Name 'windowsScalePercent') -notin @(100, 125, 150)) { throw "Qualification Windows scale is unsupported." }
}

function Get-WallTouchQualificationControlResponseAuthenticationInput {
  param([Parameter(Mandatory = $true)][object]$Response)
  $type = [string](Get-WallTouchPropertyValue -Value $Response -Name 'type')
  $lines = @(
    'walltouch-qualification-control-response-v2',
    ('traceSessionId={0}' -f (Get-WallTouchPropertyValue -Value $Response -Name 'traceSessionId')),
    ('rootProcessId={0}' -f (Get-WallTouchPropertyValue -Value $Response -Name 'rootProcessId')),
    ('requestNonce={0}' -f (Get-WallTouchPropertyValue -Value $Response -Name 'requestNonce')),
    ('type={0}' -f $type)
  )
  switch ($type) {
    'ready' {
      $hardware = Get-WallTouchPropertyValue -Value $Response -Name 'qualificationHardware'
      $resolution = Get-WallTouchPropertyValue -Value $hardware -Name 'nativeResolution'
      $lines += @(
        ('profile={0}' -f (Get-WallTouchPropertyValue -Value $Response -Name 'profile')),
        ('interfaceVersion={0}' -f (Get-WallTouchPropertyValue -Value $Response -Name 'interfaceVersion')),
        ('route={0}' -f (Get-WallTouchPropertyValue -Value $Response -Name 'route')),
        ('hardware.id={0}' -f (Get-WallTouchPropertyValue -Value $hardware -Name 'id')),
        ('hardware.cpuModel={0}' -f (Get-WallTouchPropertyValue -Value $hardware -Name 'cpuModel')),
        ('hardware.logicalProcessorCount={0}' -f (Get-WallTouchPropertyValue -Value $hardware -Name 'logicalProcessorCount')),
        ('hardware.osBuild={0}' -f (Get-WallTouchPropertyValue -Value $hardware -Name 'osBuild')),
        ('hardware.nativeWidth={0}' -f (Get-WallTouchPropertyValue -Value $resolution -Name 'width')),
        ('hardware.nativeHeight={0}' -f (Get-WallTouchPropertyValue -Value $resolution -Name 'height')),
        ('hardware.windowsScalePercent={0}' -f (Get-WallTouchPropertyValue -Value $hardware -Name 'windowsScalePercent'))
      )
    }
    'scene-applied' { $lines += @(('themeId={0}' -f (Get-WallTouchPropertyValue -Value $Response -Name 'themeId')), ('motionLevel={0}' -f (Get-WallTouchPropertyValue -Value $Response -Name 'motionLevel'))) }
    'performance-sample' {
      $renderer = Get-WallTouchPropertyValue -Value $Response -Name 'renderer'
      $safety = Get-WallTouchPropertyValue -Value $Response -Name 'safetyCounters'
      $lines += @(
        ('qpcTicks={0}' -f (Get-WallTouchPropertyValue -Value $Response -Name 'qpcTicks')),
        ('renderer.themeId={0}' -f (Get-WallTouchPropertyValue -Value $renderer -Name 'themeId')),
        ('renderer.decodedThemeBytes={0}' -f (Get-WallTouchPropertyValue -Value $renderer -Name 'decodedThemeBytes')),
        ('renderer.liveAudioNodeCount={0}' -f (Get-WallTouchPropertyValue -Value $renderer -Name 'liveAudioNodeCount')),
        ('renderer.cacheBytes={0}' -f (Get-WallTouchPropertyValue -Value $renderer -Name 'cacheBytes')),
        ('safety.rendererCrashes={0}' -f (Get-WallTouchPropertyValue -Value $safety -Name 'rendererCrashes')),
        ('safety.unhandledRejections={0}' -f (Get-WallTouchPropertyValue -Value $safety -Name 'unhandledRejections')),
        ('safety.stuckPressedStates={0}' -f (Get-WallTouchPropertyValue -Value $safety -Name 'stuckPressedStates')),
        ('safety.delayedAudioReplays={0}' -f (Get-WallTouchPropertyValue -Value $safety -Name 'delayedAudioReplays'))
      )
    }
    'input-invalidated' {}
    default { throw "Qualification control response type is unsupported." }
  }
  return ($lines -join "`n") + "`n"
}

function Confirm-WallTouchQualificationControlResponse {
  param(
    [Parameter(Mandatory = $true)][object]$Response,
    [Parameter(Mandatory = $true)][string]$ControlSecretHex,
    [Parameter(Mandatory = $true)][string]$TraceSessionId,
    [Parameter(Mandatory = $true)][ValidateRange(1, 2147483647)][int]$RootProcessId,
    [Parameter(Mandatory = $true)][string]$ExpectedRequestNonce
  )
  Assert-WallTouchTraceSessionId -TraceSessionId $TraceSessionId
  if ($ExpectedRequestNonce -cnotmatch $script:wallTouchQualificationControlHashPattern) { throw "Expected qualification request nonce is invalid." }
  $type = [string](Get-WallTouchPropertyValue -Value $Response -Name 'type')
  $common = @('schemaVersion', 'type', 'traceSessionId', 'rootProcessId', 'requestNonce', 'hmacSha256')
  switch ($type) {
    'ready' { $expected = $common + @('profile', 'interfaceVersion', 'route', 'qualificationHardware') }
    'scene-applied' { $expected = $common + @('themeId', 'motionLevel') }
    'performance-sample' { $expected = $common + @('qpcTicks', 'renderer', 'safetyCounters') }
    'input-invalidated' { $expected = $common }
    default { throw "Qualification control response type is unsupported." }
  }
  Assert-WallTouchQualificationControlProperties -Value $Response -Names $expected -Label 'Qualification control response'
  if ([int](Get-WallTouchPropertyValue -Value $Response -Name 'schemaVersion') -ne 2 -or [string](Get-WallTouchPropertyValue -Value $Response -Name 'traceSessionId') -cne $TraceSessionId -or [int](Get-WallTouchPropertyValue -Value $Response -Name 'rootProcessId') -ne $RootProcessId -or [string](Get-WallTouchPropertyValue -Value $Response -Name 'requestNonce') -cne $ExpectedRequestNonce) { throw "Qualification control response binding is invalid." }
  if ([string](Get-WallTouchPropertyValue -Value $Response -Name 'hmacSha256') -cnotmatch $script:wallTouchQualificationControlHashPattern) { throw "Qualification control response HMAC is invalid." }
  if ($type -eq 'ready') {
    if ([string](Get-WallTouchPropertyValue -Value $Response -Name 'profile') -ne 'qualification' -or [int](Get-WallTouchPropertyValue -Value $Response -Name 'interfaceVersion') -ne 2 -or [string](Get-WallTouchPropertyValue -Value $Response -Name 'route') -ne 'qualification-input') { throw "Qualification readiness identity is invalid." }
    Assert-WallTouchHardwareEvidence -Hardware (Get-WallTouchPropertyValue -Value $Response -Name 'qualificationHardware')
  } elseif ($type -eq 'scene-applied') {
    if ([string](Get-WallTouchPropertyValue -Value $Response -Name 'themeId') -notin @('open-house', 'colorful', 'techno', 'deep-space', 'deep-sea', 'fantasy', 'nature', 'signal-lattice', 'bathysphere', 'moonlit-archive', 'living-canopy') -or [string](Get-WallTouchPropertyValue -Value $Response -Name 'motionLevel') -notin @('still', 'cinematic')) { throw "Qualification scene response is invalid." }
  } elseif ($type -eq 'performance-sample') {
    [void](Assert-WallTouchPositiveInteger -Value (Get-WallTouchPropertyValue -Value $Response -Name 'qpcTicks') -Label 'Performance sample QPC timestamp')
    $renderer = Get-WallTouchPropertyValue -Value $Response -Name 'renderer'
    Assert-WallTouchQualificationControlProperties -Value $renderer -Names @('themeId', 'decodedThemeBytes', 'liveAudioNodeCount', 'cacheBytes') -Label 'Renderer performance sample'
    if ([string](Get-WallTouchPropertyValue -Value $renderer -Name 'themeId') -notin @('open-house', 'colorful', 'techno', 'deep-space', 'deep-sea', 'fantasy', 'nature', 'signal-lattice', 'bathysphere', 'moonlit-archive', 'living-canopy')) { throw "Renderer performance theme is invalid." }
    foreach ($name in @('decodedThemeBytes', 'liveAudioNodeCount', 'cacheBytes')) { [void](Assert-WallTouchNonNegativeInteger -Value (Get-WallTouchPropertyValue -Value $renderer -Name $name) -Label "Renderer $name") }
    $safety = Get-WallTouchPropertyValue -Value $Response -Name 'safetyCounters'
    Assert-WallTouchQualificationControlProperties -Value $safety -Names @('rendererCrashes', 'unhandledRejections', 'stuckPressedStates', 'delayedAudioReplays') -Label 'Performance safety counters'
    foreach ($name in @('rendererCrashes', 'unhandledRejections', 'stuckPressedStates', 'delayedAudioReplays')) { [void](Assert-WallTouchNonNegativeInteger -Value (Get-WallTouchPropertyValue -Value $safety -Name $name) -Label "Safety counter $name") }
  }
  $secretBytes = ConvertFrom-WallTouchHex -Hex $ControlSecretHex -Label 'Qualification control secret'
  $suppliedBytes = ConvertFrom-WallTouchHex -Hex ([string](Get-WallTouchPropertyValue -Value $Response -Name 'hmacSha256')) -Label 'Qualification response HMAC'
  $expectedBytes = $null
  try {
    $expectedHex = Get-WallTouchHmacSha256 -Secret $secretBytes -Value (Get-WallTouchQualificationControlResponseAuthenticationInput -Response $Response)
    $expectedBytes = ConvertFrom-WallTouchHex -Hex $expectedHex -Label 'Expected qualification response HMAC'
    if (-not (Test-WallTouchFixedTimeEqual -Left $suppliedBytes -Right $expectedBytes)) { throw "Qualification control response authentication failed." }
    return $Response
  } finally {
    [Array]::Clear($secretBytes, 0, $secretBytes.Length)
    [Array]::Clear($suppliedBytes, 0, $suppliedBytes.Length)
    if ($null -ne $expectedBytes) { [Array]::Clear($expectedBytes, 0, $expectedBytes.Length) }
  }
}

function Read-WallTouchBoundedUtf8Record {
  param(
    [Parameter(Mandatory = $true)][IO.Stream]$Stream,
    [Parameter(Mandatory = $true)][ValidateRange(1, 1048576)][int]$MaximumBytes,
    [Parameter(Mandatory = $true)][Diagnostics.Stopwatch]$Deadline,
    [Parameter(Mandatory = $true)][ValidateRange(100, 30000)][int]$TimeoutMs
  )
  $bytes = [IO.MemoryStream]::new()
  $chunk = [byte[]]::new(4096)
  $foundLf = $false
  try {
    while ($true) {
      $remaining = $TimeoutMs - [int]$Deadline.ElapsedMilliseconds
      if ($remaining -le 0) { throw "Qualification control response deadline expired." }
      if ($Stream.CanTimeout) { $Stream.ReadTimeout = [Math]::Max(1, $remaining) }
      $count = $Stream.Read($chunk, 0, $chunk.Length)
      if ($count -eq 0) {
        if (-not $foundLf) { throw "Qualification control response ended before LF." }
        break
      }
      for ($index = 0; $index -lt $count; $index += 1) {
        $value = $chunk[$index]
        if ($foundLf) { throw "Qualification control response contains an extra record." }
        if ($value -eq 13) { throw "Qualification control response contains forbidden CR." }
        if ($value -eq 10) { $foundLf = $true; continue }
        if ($bytes.Length -ge $MaximumBytes) { throw "Qualification control response exceeds its hard byte bound." }
        $bytes.WriteByte($value)
      }
    }
    if ($bytes.Length -eq 0) { throw "Qualification control response is empty." }
    return [Text.UTF8Encoding]::new($false, $true).GetString($bytes.ToArray())
  } finally {
    [Array]::Clear($chunk, 0, $chunk.Length)
    $bytes.Dispose()
  }
}

function Invoke-WallTouchQualificationControl {
  param(
    [Parameter(Mandatory = $true)][object]$Request,
    [Parameter(Mandatory = $true)][string]$PipeName,
    [Parameter(Mandatory = $true)][string]$ControlSecretHex,
    [Parameter(Mandatory = $true)][string]$InputAuthenticationSecretHex,
    [Parameter(Mandatory = $true)][string]$TraceSessionId,
    [Parameter(Mandatory = $true)][ValidateRange(1, 2147483647)][int]$RootProcessId,
    [ValidateRange(100, 30000)][int]$TimeoutMs = 5000
  )
  $envelope = New-WallTouchQualificationControlRequest -Request $Request -PipeName $PipeName -ControlSecretHex $ControlSecretHex -InputAuthenticationSecretHex $InputAuthenticationSecretHex -TraceSessionId $TraceSessionId -RootProcessId $RootProcessId
  $requestNonce = [string]$envelope.requestNonce
  $requestJson = $envelope | ConvertTo-Json -Compress -Depth 8
  $requestBytes = [Text.UTF8Encoding]::new($false, $true).GetBytes($requestJson + "`n")
  if ($requestBytes.Length - 1 -gt $script:wallTouchQualificationControlMaximumRequestBytes) { [Array]::Clear($requestBytes, 0, $requestBytes.Length); throw "Qualification control request exceeds the bounded protocol size." }
  $pipe = [IO.Pipes.NamedPipeClientStream]::new('.', $PipeName, [IO.Pipes.PipeDirection]::InOut, [IO.Pipes.PipeOptions]::None)
  $deadline = [Diagnostics.Stopwatch]::StartNew()
  try {
    $pipe.Connect($TimeoutMs)
    $remaining = $TimeoutMs - [int]$deadline.ElapsedMilliseconds
    if ($remaining -le 0) { throw "Qualification control request deadline expired before write." }
    if ($pipe.CanTimeout) { $pipe.ReadTimeout = $remaining; $pipe.WriteTimeout = $remaining }
    $pipe.Write($requestBytes, 0, $requestBytes.Length)
    $pipe.Flush()
    $json = Read-WallTouchBoundedUtf8Record -Stream $pipe -MaximumBytes $script:wallTouchQualificationControlMaximumResponseBytes -Deadline $deadline -TimeoutMs $TimeoutMs
    try { $response = $json | ConvertFrom-Json }
    catch { throw "Qualification control response is not JSON." }
    return Confirm-WallTouchQualificationControlResponse -Response $response -ControlSecretHex $ControlSecretHex -TraceSessionId $TraceSessionId -RootProcessId $RootProcessId -ExpectedRequestNonce $requestNonce
  } finally {
    [Array]::Clear($requestBytes, 0, $requestBytes.Length)
    $pipe.Dispose()
  }
}
