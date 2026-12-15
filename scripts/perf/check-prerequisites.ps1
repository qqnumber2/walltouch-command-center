[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateNotNullOrEmpty()]
  [string]$QualificationAppPath,

  [string]$WprPath,
  [string]$WpaExporterPath,
  [string]$PresentMonPath,
  [string]$WprProfilePath,
  [string]$WpaProfilePath
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "../.."))
if ([string]::IsNullOrWhiteSpace($WprProfilePath)) {
  $WprProfilePath = Join-Path $PSScriptRoot "input-latency.wprp"
}
if ([string]::IsNullOrWhiteSpace($WpaProfilePath)) {
  $WpaProfilePath = Join-Path $PSScriptRoot "input-latency.wpaProfile"
}

function Resolve-WallTouchTool {
  param(
    [string]$ExplicitPath,
    [string]$CommandName,
    [string[]]$FallbackPaths
  )

  if (-not [string]::IsNullOrWhiteSpace($ExplicitPath)) {
    $candidate = [IO.Path]::GetFullPath($ExplicitPath)
    if (Test-Path -LiteralPath $candidate -PathType Leaf) {
      return $candidate
    }
    throw "$CommandName was not found. Install the Windows ADK Performance Toolkit or provide an explicit tool path."
  }

  $command = Get-Command $CommandName -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($null -ne $command) {
    return [IO.Path]::GetFullPath($command.Source)
  }

  foreach ($fallback in $FallbackPaths) {
    if (-not [string]::IsNullOrWhiteSpace($fallback) -and (Test-Path -LiteralPath $fallback -PathType Leaf)) {
      return [IO.Path]::GetFullPath($fallback)
    }
  }
  throw "$CommandName was not found. Install the Windows ADK Performance Toolkit or provide an explicit tool path."
}

function Read-BoundedText {
  param([string]$Path, [long]$MaximumBytes)
  $absolutePath = [IO.Path]::GetFullPath($Path)
  $item = Get-Item -LiteralPath $absolutePath -Force
  if ($item.PSIsContainer -or $item.Length -gt $MaximumBytes) {
    throw "Invalid or oversized file: $absolutePath"
  }
  return [IO.File]::ReadAllText($absolutePath, [Text.Encoding]::UTF8)
}

$programFilesX86 = [Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFilesX86)
$resolvedWpr = Resolve-WallTouchTool -ExplicitPath $WprPath -CommandName "wpr.exe" -FallbackPaths @(
  (Join-Path $programFilesX86 "Windows Kits/10/Windows Performance Toolkit/wpr.exe")
)
$resolvedExporter = Resolve-WallTouchTool -ExplicitPath $WpaExporterPath -CommandName "wpaexporter.exe" -FallbackPaths @(
  (Join-Path $programFilesX86 "Windows Kits/10/Windows Performance Toolkit/wpaexporter.exe")
)
$resolvedPresentMon = Resolve-WallTouchTool -ExplicitPath $PresentMonPath -CommandName "PresentMon.exe" -FallbackPaths @()
$presentMonVersionOutput = @(& $resolvedPresentMon --version 2>&1)
if ($LASTEXITCODE -ne 0 -or ($presentMonVersionOutput -join "`n") -notmatch '(?<![0-9.])2\.4\.1(?![0-9.])') {
  throw "Qualification requires the pinned Intel PresentMon 2.4.1 parser."
}

function Assert-WallTouchProviderSchema {
  param([string]$Name, [string]$Guid, [int]$EventId, [int]$Task, [int]$Opcode)
  $providerXmlText = (& wevtutil.exe gp $Name /ge:true /gm:true /f:xml 2>&1) -join [Environment]::NewLine
  if ($LASTEXITCODE -ne 0) { throw "Unable to query authoritative provider metadata for $Name." }
  try { [xml]$providerXml = $providerXmlText } catch { throw "Provider metadata for $Name is not valid XML." }
  $namespace = [Xml.XmlNamespaceManager]::new($providerXml.NameTable)
  $namespace.AddNamespace("e", "http://schemas.microsoft.com/win/2004/08/events")
  $event = $providerXml.SelectSingleNode("//e:event[@value='$EventId' and @task='$Task' and @opcode='$Opcode']", $namespace)
  if ($providerXml.provider.guid -ne $Guid -or $null -eq $event) { throw "Unsupported local $Name provider schema; qualification is fail-closed." }
}

Assert-WallTouchProviderSchema -Name "Microsoft-Windows-Win32k" -Guid "8c416c79-d49b-4f01-a467-e56d3aa8234c" -EventId 142 -Task 101 -Opcode 2
Assert-WallTouchProviderSchema -Name "Microsoft-Windows-DXGI" -Guid "ca11c036-0102-4a2d-a6ad-f03cfed5d3c9" -EventId 43 -Task 9 -Opcode 2
Assert-WallTouchProviderSchema -Name "Microsoft-Windows-Dwm-Core" -Guid "9e9bba3c-2e38-40cb-99f4-9e8281425164" -EventId 304 -Task 220 -Opcode 0

$wprProfileText = Read-BoundedText -Path $WprProfilePath -MaximumBytes 262144
$wpaProfileText = Read-BoundedText -Path $WpaProfilePath -MaximumBytes 262144
try {
  [xml]$null = $wprProfileText
  [xml]$null = $wpaProfileText
} catch {
  throw "A checked-in performance profile is not valid XML."
}
foreach ($providerGuid in @("8c416c79-d49b-4f01-a467-e56d3aa8234c", "9e9bba3c-2e38-40cb-99f4-9e8281425164", "ca11c036-0102-4a2d-a6ad-f03cfed5d3c9", "802ec45a-1e99-4b83-9920-87c98277ba9d", "783aca0a-790e-4d7f-8451-aa850511c6b9")) {
  if ($wprProfileText -notmatch $providerGuid) { throw "The WPR profile does not declare the full pointer and display-lineage provider set." }
}
foreach ($descriptor in @("PointerMessageRetrieve", "ETWGUID_PRESENT", "ca11c036-0102-4a2d-a6ad-f03cfed5d3c9", "Provider Id", "Task Name", "Opcode Name", "Process Id")) {
  if ($wpaProfileText -notmatch $descriptor) { throw "The WPA export profile does not declare the exact diagnostic descriptor tables." }
}

$qualificationRoot = [IO.Path]::GetFullPath($QualificationAppPath)
$manifestPath = Join-Path $qualificationRoot "build-manifest.json"
$mainPath = Join-Path $qualificationRoot "main/index.js"
if (-not (Test-Path -LiteralPath $qualificationRoot -PathType Container) -or
    -not (Test-Path -LiteralPath $manifestPath -PathType Leaf) -or
    -not (Test-Path -LiteralPath $mainPath -PathType Leaf)) {
  throw "QualificationAppPath must be a compiled qualification package containing build-manifest.json and main/index.js."
}
$nodeCommand = Get-Command "node.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($null -eq $nodeCommand) {
  throw "node.exe is required to verify the qualification package against its build manifest and current source identity."
}
$bundleVerifierPath = Join-Path $PSScriptRoot "verify-qualification-bundle.mjs"
$bundleVerificationOutput = @(& $nodeCommand.Source $bundleVerifierPath --app $qualificationRoot --project-root $projectRoot)
if ($LASTEXITCODE -ne 0) {
  throw "Qualification bundle verification failed."
}
try {
  $bundleVerification = ($bundleVerificationOutput -join [Environment]::NewLine) | ConvertFrom-Json
} catch {
  throw "The qualification bundle verifier returned invalid JSON."
}
if ($bundleVerification.schemaVersion -ne 1 -or $bundleVerification.profile -ne "qualification" -or
    [string]$bundleVerification.bundleSha256 -cnotmatch '^[a-f0-9]{64}$' -or [int]$bundleVerification.fileCount -lt 1 -or
    [string]$bundleVerification.manifestSha256 -cnotmatch '^[a-f0-9]{64}$' -or $bundleVerification.sourceIdentityVerified -ne $true) {
  throw "The qualification bundle verifier returned an invalid result."
}

$report = [ordered]@{
  schemaVersion = 2
  ready = $true
  projectRoot = $projectRoot
  qualificationAppPath = $qualificationRoot
  qualificationProfile = "qualification"
  wprPath = $resolvedWpr
  wpaExporterPath = $resolvedExporter
  presentMonPath = $resolvedPresentMon
  presentMonVersion = "2.4.1"
  wprProfilePath = [IO.Path]::GetFullPath($WprProfilePath)
  wpaProfilePath = [IO.Path]::GetFullPath($WpaProfilePath)
}
[Console]::Out.WriteLine(($report | ConvertTo-Json -Depth 5 -Compress))
