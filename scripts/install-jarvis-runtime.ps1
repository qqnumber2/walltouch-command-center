# Install the standalone local voice runtime without an API key or Codex runtime.
$ErrorActionPreference = 'Stop'
$manifestPath = Join-Path $PSScriptRoot '../resources/voice/runtime-manifest.json'
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$runtime = Join-Path $env:LOCALAPPDATA 'WallTouch/voice-runtime/assistant-v1'
$pythonDir = Join-Path $runtime 'python'
$downloadDir = Join-Path $runtime 'downloads'
New-Item -ItemType Directory -Path $pythonDir,$downloadDir -Force | Out-Null
function Download-Verified($url,$hash,$path) {
  if (-not (Test-Path -LiteralPath $path) -or (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $hash) {
    $temporary = "$path.$PID.part"
    try {
      Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $temporary
      if ((Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash -ne $hash) { throw "Integrity check failed: $path" }
      Move-Item -LiteralPath $temporary -Destination $path -Force
    } finally { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary } }
  }
  if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $hash) { throw "Integrity check failed: $path" }
}
$enhanced = Join-Path $PSScriptRoot '../resources/voice/install_enhanced.py'
$enhancedRoot = Join-Path $runtime 'enhanced-v1'
$portablePython = Join-Path $PSScriptRoot '../voice-runtime/python/python.exe'
if (Test-Path -LiteralPath $portablePython -PathType Leaf) {
  & $portablePython -B -u $enhanced $enhancedRoot
  exit $LASTEXITCODE
}
$pythonZip = Join-Path $downloadDir 'python.zip'
Download-Verified $manifest.python.url $manifest.python.sha256 $pythonZip
Expand-Archive -LiteralPath $pythonZip -DestinationPath $pythonDir -Force
[IO.File]::WriteAllText((Join-Path $pythonDir 'python312._pth'), "python312.zip`n.`nLib/site-packages`nimport site`n")
$requirements = @()
foreach ($wheel in $manifest.wheels) {
  $destination = Join-Path $downloadDir ([Uri]::UnescapeDataString(([Uri]$wheel.url).Segments[-1]))
  Download-Verified $wheel.url $wheel.sha256 $destination
  $requirements += ($wheel.name + '==' + $wheel.version + ' --hash=sha256:' + $wheel.sha256)
  if ($wheel.name -eq 'pip') { $pipWheel = $destination }
}
$python = Join-Path $pythonDir 'python.exe'
# The verified pip wheel is importable directly; pip performs wheel installation.
$site = Join-Path $pythonDir 'Lib/site-packages'
New-Item -ItemType Directory -Path $site -Force | Out-Null
& $python -B -c 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' $pipWheel $site
if ($LASTEXITCODE -ne 0) { throw 'pip bootstrap failed' }
$requirementsPath = Join-Path $downloadDir 'requirements.txt'
[IO.File]::WriteAllLines($requirementsPath,$requirements)
# Dependencies are fully enumerated and hashed. openWakeWord's obsolete Linux-only
# tflite dependency is intentionally not installed; Windows uses ONNX Runtime.
& $python -B -m pip install --no-index --find-links $downloadDir --require-hashes --no-deps --upgrade --target $site -r $requirementsPath
if ($LASTEXITCODE -ne 0) { throw 'Voice package installation failed' }
foreach ($model in $manifest.models) {
  if ($model.path -eq 'tts/en_US-ryan-high.onnx') { continue }
  $destination = [IO.Path]::GetFullPath((Join-Path $runtime $model.path))
  if (-not $destination.StartsWith([IO.Path]::GetFullPath($runtime) + [IO.Path]::DirectorySeparatorChar)) { throw 'Unsafe model path' }
  New-Item -ItemType Directory -Path (Split-Path -Parent $destination) -Force | Out-Null
  Download-Verified $model.url $model.sha256 $destination
}
& $python -B -c 'import numpy,sounddevice,openwakeword,faster_whisper,piper; print("Local JARVIS runtime ready")'
if ($LASTEXITCODE -ne 0) { throw 'Voice runtime could not load' }
& $python -B -u $enhanced $enhancedRoot
exit $LASTEXITCODE
