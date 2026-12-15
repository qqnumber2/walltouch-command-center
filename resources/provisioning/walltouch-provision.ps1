[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("Check")]
  [string]$Mode,

  [Parameter(Mandatory = $true)]
  [ValidateScript({ [System.IO.Path]::IsPathRooted($_) })]
  [string]$OutputPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$errorCodes = [System.Collections.Generic.List[string]]::new()
$result = [ordered]@{
  version = 1
  os = [ordered]@{ caption = $null; build = $null; architecture = "unknown"; isWindows11Pro = $null }
  edge = [ordered]@{ installed = $false; pathKind = "none"; publisherVerified = $false }
  wingetAvailable = $false
  sleepDisabledOnAc = $null
  user = [ordered]@{ isAdministrator = $null }
  security = [ordered]@{ defenderRealtime = $null; firewallEnabled = $null; secureBoot = $null; bitLocker = "unknown"; windowsHelloConfigured = $null }
  display = [ordered]@{ width = $null; height = $null; portrait = $null; touchDetected = $null; scalePercent = $null; primary = $null; targetDisplayIsPrimary = $null; displayCount = $null }
  errors = $errorCodes
}

function Add-ErrorCode([string]$Code) {
  if (-not $errorCodes.Contains($Code)) { $errorCodes.Add($Code) }
}

function Test-EdgeInstallation {
  $programFilesX86 = Join-Path ${env:ProgramFiles(x86)} "Microsoft\Edge\Application\msedge.exe"
  $programFiles = Join-Path $env:ProgramFiles "Microsoft\Edge\Application\msedge.exe"
  $edgePath = $null
  if (Test-Path -LiteralPath $programFilesX86 -PathType Leaf) {
    $result.edge.installed = $true
    $result.edge.pathKind = "programFilesX86"
    $edgePath = $programFilesX86
  } elseif (Test-Path -LiteralPath $programFiles -PathType Leaf) {
    $result.edge.installed = $true
    $result.edge.pathKind = "programFiles"
    $edgePath = $programFiles
  }
  if ($null -ne $edgePath) {
    try {
      $signature = Get-AuthenticodeSignature -LiteralPath $edgePath
      $subject = if ($null -ne $signature.SignerCertificate) { [string]$signature.SignerCertificate.Subject } else { "" }
      $result.edge.publisherVerified = $signature.Status -eq "Valid" -and $subject -match "(?:^|,\s*)CN=Microsoft Corporation(?:,|$)"
      if (-not $result.edge.publisherVerified) { Add-ErrorCode "edge-signature-query-failed" }
    } catch { Add-ErrorCode "edge-signature-query-failed" }
  }
}

try {
  try {
    $os = Get-CimInstance -ClassName Win32_OperatingSystem
    $result.os.caption = [string]$os.Caption
    $result.os.build = [string]$os.BuildNumber
    $architecture = [string]$os.OSArchitecture
    if ($architecture -match "ARM") { $result.os.architecture = "arm64" }
    elseif ($architecture -match "64") { $result.os.architecture = "x64" }
    elseif ($architecture -match "32") { $result.os.architecture = "x86" }
    $result.os.isWindows11Pro = ($result.os.caption -match "Windows 11 Pro")
  } catch { Add-ErrorCode "os-query-failed" }

  Test-EdgeInstallation
  try { $result.wingetAvailable = $null -ne (Get-Command winget.exe -ErrorAction SilentlyContinue) } catch { Add-ErrorCode "winget-query-failed" }
  try {
    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
    $administrators = [System.Security.Principal.SecurityIdentifier]::new("S-1-5-32-544")
    $result.user.isAdministrator = @($identity.Groups | Where-Object { $_.Equals($administrators) }).Count -gt 0
  } catch { Add-ErrorCode "user-query-failed" }
  try {
    $acSleep = powercfg.exe /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE 2>$null
    if ($LASTEXITCODE -ne 0) { throw }
    $result.sleepDisabledOnAc = [bool]($acSleep -match "Current AC Power Setting Index:\\s+0x00000000")
  } catch { Add-ErrorCode "ac-sleep-query-failed" }

  try { $result.security.defenderRealtime = [bool](Get-MpComputerStatus).RealTimeProtectionEnabled } catch { Add-ErrorCode "defender-query-failed" }
  try { $result.security.firewallEnabled = @((Get-NetFirewallProfile).Enabled) -notcontains $false } catch { Add-ErrorCode "firewall-query-failed" }
  try { $result.security.secureBoot = [bool](Confirm-SecureBootUEFI) } catch { Add-ErrorCode "secure-boot-query-failed" }
  try {
    $volume = Get-BitLockerVolume -MountPoint "C:"
    $result.security.bitLocker = if ($volume.ProtectionStatus -eq "On") { "on" } else { "off" }
  } catch { Add-ErrorCode "bitlocker-query-failed" }
  try {
    $helloStatus = dsregcmd.exe /status 2>$null
    if ($LASTEXITCODE -ne 0) { throw }
    $helloMatch = [regex]::Match(($helloStatus -join "`n"), "(?im)^\\s*NgcSet\\s*:\\s*(YES|NO)\\s*$")
    if (-not $helloMatch.Success) { throw }
    $result.security.windowsHelloConfigured = $helloMatch.Groups[1].Value -eq "YES"
  } catch { Add-ErrorCode "windows-hello-query-failed" }

  try {
    Add-Type -AssemblyName System.Windows.Forms
    $primaryScreen = [System.Windows.Forms.Screen]::PrimaryScreen
    $screen = $primaryScreen.Bounds
    $result.display.width = [int]$screen.Width
    $result.display.height = [int]$screen.Height
    $result.display.portrait = $screen.Height -gt $screen.Width
    $result.display.primary = [bool]$primaryScreen.Primary
    $result.display.displayCount = [int][System.Windows.Forms.Screen]::AllScreens.Count
    $result.display.targetDisplayIsPrimary = $result.display.primary -and (($screen.Width -eq 1440 -and $screen.Height -eq 2560) -or ($screen.Width -eq 2560 -and $screen.Height -eq 1440))
  } catch { Add-ErrorCode "display-query-failed" }
  try {
    if (-not ("WallTouchProvisioning.NativeDpi" -as [type])) {
      Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
namespace WallTouchProvisioning {
  public static class NativeDpi {
    [DllImport("user32.dll")]
    public static extern uint GetDpiForSystem();
  }
}
"@
    }
    $dpi = [WallTouchProvisioning.NativeDpi]::GetDpiForSystem()
    if ($dpi -lt 96 -or $dpi -gt 480) { throw "DPI out of range" }
    $result.display.scalePercent = [int][Math]::Round(($dpi / 96.0) * 100)
  } catch { Add-ErrorCode "display-scale-query-failed" }
  try {
    $result.display.touchDetected = (Get-PnpDevice -PresentOnly -ErrorAction Stop | Where-Object { $_.Class -eq "HIDClass" -and $_.FriendlyName -match "touch" } | Measure-Object).Count -gt 0
  } catch { Add-ErrorCode "touch-query-failed" }
} finally {
  $directory = Split-Path -Parent $OutputPath
  if (-not (Test-Path -LiteralPath $directory -PathType Container)) { throw "Output directory is unavailable." }
  [System.IO.File]::WriteAllText($OutputPath, ($result | ConvertTo-Json -Depth 6 -Compress), [System.Text.UTF8Encoding]::new($false))
}
