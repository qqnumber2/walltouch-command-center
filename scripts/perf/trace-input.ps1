[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("Start", "Stop")]
  [string]$Action,

  [Parameter(Mandatory = $true)]
  [ValidateNotNullOrEmpty()]
  [string]$WprPath,

  [Parameter(Mandatory = $true)]
  [ValidateNotNullOrEmpty()]
  [string]$ProfilePath,

  [Parameter(Mandatory = $true)]
  [ValidateNotNullOrEmpty()]
  [string]$TracePath
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$resolvedWpr = [IO.Path]::GetFullPath($WprPath)
$resolvedProfile = [IO.Path]::GetFullPath($ProfilePath)
$resolvedTrace = [IO.Path]::GetFullPath($TracePath)
if (-not (Test-Path -LiteralPath $resolvedWpr -PathType Leaf)) {
  throw "WPR executable not found."
}
if (-not (Test-Path -LiteralPath $resolvedProfile -PathType Leaf)) {
  throw "WPR profile not found."
}

$arguments = if ($Action -eq "Start") {
  @("-start", "$resolvedProfile!WallTouchInput", "-filemode")
} else {
  $traceDirectory = [IO.Path]::GetDirectoryName($resolvedTrace)
  [IO.Directory]::CreateDirectory($traceDirectory) | Out-Null
  @("-stop", $resolvedTrace)
}

& $resolvedWpr @arguments
$toolExitCode = $LASTEXITCODE
if ($toolExitCode -ne 0) {
  [Console]::Error.WriteLine("wpr.exe $Action failed with exit code $toolExitCode.")
  exit $toolExitCode
}

$result = [ordered]@{
  schemaVersion = 1
  action = $Action.ToLowerInvariant()
  tracePath = $resolvedTrace
  profilePath = $resolvedProfile
}
[Console]::Out.WriteLine(($result | ConvertTo-Json -Compress))
