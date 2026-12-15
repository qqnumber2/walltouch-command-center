# Fixed local speech worker. Requests arrive as JSON through stdin, never as code.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
function Emit($value) { [Console]::WriteLine(($value | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush() }
$engine = $null
$speaker = $null
$audioPath = $null
$outputPath = $null
$runtime = Join-Path $env:LOCALAPPDATA "WallTouch/voice-runtime/whisper-1.8.2-base-en-q5"
$whisper = Join-Path $runtime "Release/whisper-cli.exe"
$model = Join-Path $runtime "model.bin"
try {
  Add-Type -AssemblyName System.Speech
  $request = [Console]::ReadLine() | ConvertFrom-Json
  $recognizer = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.Name -eq 'en-US' } | Select-Object -First 1
  if ($request.action -eq 'detect') {
    $inputReady = $false
    $inputName = ''
    try {
      $category = New-Object -ComObject SAPI.SpObjectTokenCategory
      $category.SetId('HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Speech\AudioInput', $false)
      $token = New-Object -ComObject SAPI.SpObjectToken
      $token.SetId($category.Default, '', $false)
      $inputName = $token.GetDescription()
      if ($recognizer) {
        $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($recognizer)
        $engine.SetInputToDefaultAudioDevice()
        $inputReady = (Test-Path -LiteralPath $whisper) -and (Test-Path -LiteralPath $model)
      }
    } catch { $inputReady = $false }
    Emit @{ available = ($null -ne $recognizer); recognizer = $(if (Test-Path -LiteralPath $model) { 'Whisper base.en (local)' } else { 'Local model missing' }); inputReady = $inputReady; inputName = $inputName }
    exit 0
  }
  if ($request.action -eq 'speak') {
    $speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $speaker.Rate = 0
    $speaker.Speak([string]$request.text)
    exit 0
  }
  if (-not $recognizer) { throw 'Install English (United States) speech recognition in Windows language settings.' }
  if ($request.action -ne 'listen' -and $request.action -ne 'wake') { throw 'Unsupported speech action.' }
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($recognizer)
  $engine.InitialSilenceTimeout = [TimeSpan]::FromSeconds(10)
  $engine.BabbleTimeout = [TimeSpan]::FromSeconds(10)
  $engine.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(800)
  $engine.SetInputToDefaultAudioDevice()
  if ($request.action -eq 'wake') {
    $choices = New-Object System.Speech.Recognition.Choices
    $choices.Add([string[]]@('Hey Jarvis', 'Jarvis'))
    $builder = New-Object System.Speech.Recognition.GrammarBuilder($choices)
    $builder.Culture = $recognizer.Culture
    $engine.LoadGrammar((New-Object System.Speech.Recognition.Grammar($builder)))
    Emit @{ phase = 'wake' }
    do { $wake = $engine.Recognize([TimeSpan]::FromSeconds(10)) } while ($null -eq $wake -or $wake.Confidence -lt 0.80)
    $engine.UnloadAllGrammars()
  }
  # SAPI only detects the short wake phrase; Whisper transcribes the request.
  $engine.Dispose(); $engine = $null
  if (-not (Test-Path -LiteralPath $whisper) -or -not (Test-Path -LiteralPath $model)) { throw 'Local voice model is missing. Run the WallTouch voice runtime installer.' }
  Add-Type -Path (Join-Path $PSScriptRoot 'capture.cs')
  $audioPath = [string]$request.audioPath
  if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($audioPath)).TrimEnd('\') -ne [IO.Path]::GetTempPath().TrimEnd('\') -or [IO.Path]::GetFileName($audioPath) -notmatch '^walltouch-voice-[a-f0-9-]+\.wav$') { throw 'Invalid capture file.' }
  $outputPath = $audioPath + '.result'
  Emit @{ phase = 'listening'; recognizer = 'Whisper base.en (local)' }
  if (-not [JarvisRecorder]::Record($audioPath, ($request.action -eq 'wake'))) { Emit @{ transcript = ''; confidence = 0 }; exit 0 }
  Emit @{ phase = 'transcribing' }
  $worker = New-Object System.Diagnostics.Process
  $worker.StartInfo = New-Object System.Diagnostics.ProcessStartInfo
  $worker.StartInfo.FileName = $whisper
  $worker.StartInfo.Arguments = '-m "' + $model + '" -f "' + $audioPath + '" -l en -t 4 -nt -ojf -of "' + $outputPath + '" -ng'
  $worker.StartInfo.UseShellExecute = $false
  $worker.StartInfo.CreateNoWindow = $true
  $worker.StartInfo.RedirectStandardError = $true
  $worker.StartInfo.RedirectStandardOutput = $true
  [void]$worker.Start();$worker.BeginErrorReadLine();[void]$worker.StandardOutput.ReadToEnd();$worker.WaitForExit()
  if ($worker.ExitCode -ne 0) { throw 'Local transcription failed.' }
  $result = Get-Content -LiteralPath ($outputPath + '.json') -Raw | ConvertFrom-Json
  $text = (($result.transcription | ForEach-Object { $_.text }) -join ' ').Trim()
  $probabilities = @($result.transcription | ForEach-Object { $_.tokens } | Where-Object { $_.text -notmatch '^\[' -and $_.text.Trim() -ne '' } | ForEach-Object { [double]$_.p })
  $confidence = if ($probabilities.Count -gt 0) { ($probabilities | Measure-Object -Average).Average } else { 0 }
  if ($text -match '^\[.*\]$' -or $text -match '^\(.*\)$') { $text = ''; $confidence = 0 }
  Emit @{ transcript = $text; confidence = [Math]::Max(0.0,[Math]::Min(1.0,[double]$confidence)) }

} catch {
  # Device errors can include system identifiers. Return a bounded user-facing message.
  Emit @{ error = ('Voice failed: ' + $_.Exception.Message).Substring(0,[Math]::Min(450,('Voice failed: ' + $_.Exception.Message).Length)) }
  exit 1
} finally {
  if ($engine) { $engine.Dispose() }
  if ($speaker) { $speaker.Dispose() }
  if ($audioPath -and [IO.File]::Exists($audioPath)) { [IO.File]::Delete($audioPath) }
  if ($outputPath -and [IO.File]::Exists($outputPath + ".json")) { [IO.File]::Delete($outputPath + ".json") }
}
