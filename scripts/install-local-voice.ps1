# Reproducible per-user Whisper runtime for WallTouch; no Python or API required.
$ErrorActionPreference='Stop'
$target=Join-Path $env:LOCALAPPDATA 'WallTouch/voice-runtime/whisper-1.8.2-base-en-q5'
New-Item -ItemType Directory -Path $target -Force | Out-Null
$zip=Join-Path $target 'runtime.zip'
Invoke-WebRequest 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.2/whisper-bin-x64.zip' -OutFile $zip
if((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne 'b1514ebc099765e39fa37eb780b92a140a94c86bb0b3b3d98226b38825979732'){throw 'Runtime integrity mismatch'}
Expand-Archive -LiteralPath $zip -DestinationPath $target -Force
$model=Join-Path $target 'model.bin'
Invoke-WebRequest 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base.en-q5_1.bin' -OutFile $model
if((Get-FileHash -LiteralPath $model -Algorithm SHA256).Hash -ne '4baf70dd0d7c4247ba2b81fafd9c01005ac77c2f9ef064e00dcf195d0e2fdd2f'){throw 'Model integrity mismatch'}
Write-Output 'Local Whisper voice runtime installed and verified.'
