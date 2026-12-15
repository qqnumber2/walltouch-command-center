[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateScript({ if ($_ -ne 100) { throw "Cycles must be exactly 100." }; $true })]
    [int]$Cycles,

    [Parameter(Mandatory = $true)]
    [ValidateSet("walltouch-qualification")]
    [string]$PipeName,

    [Parameter(Mandatory = $true)]
    [string]$OutputPath
)

$ErrorActionPreference = "Stop"
$scriptDirectory = Split-Path -Parent $PSCommandPath
$projectRoot = [IO.Path]::GetFullPath((Join-Path $scriptDirectory "..\.."))
$allowedOutputRoot = [IO.Path]::GetFullPath((Join-Path $projectRoot "artifacts\touch"))
$resolvedOutput = if ([IO.Path]::IsPathRooted($OutputPath)) {
    [IO.Path]::GetFullPath($OutputPath)
} else {
    [IO.Path]::GetFullPath((Join-Path $projectRoot $OutputPath))
}
$rootPrefix = $allowedOutputRoot.TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
if (-not $resolvedOutput.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetExtension($resolvedOutput) -ne ".json") {
    throw "OutputPath must be a JSON file below artifacts\touch."
}

function Assert-WallTouchRealDirectoryPath {
    param(
        [Parameter(Mandatory = $true)][string]$Root,
        [Parameter(Mandatory = $true)][string]$Target,
        [Parameter(Mandatory = $true)][bool]$CreateMissing
    )
    $rootPath = [IO.Path]::GetFullPath($Root).TrimEnd([IO.Path]::DirectorySeparatorChar)
    $targetPath = [IO.Path]::GetFullPath($Target).TrimEnd([IO.Path]::DirectorySeparatorChar)
    if ($targetPath -ne $rootPath -and -not $targetPath.StartsWith($rootPath + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Output directory escaped the real project root."
    }
    $rootInfo = Get-Item -LiteralPath $rootPath -Force
    if (-not $rootInfo.PSIsContainer -or ($rootInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "Project root must be a real directory, not a reparse point."
    }
    $current = $rootPath
    $relative = $targetPath.Substring($rootPath.Length).TrimStart([IO.Path]::DirectorySeparatorChar)
    foreach ($component in @($relative.Split([IO.Path]::DirectorySeparatorChar, [StringSplitOptions]::RemoveEmptyEntries))) {
        $current = Join-Path $current $component
        if (-not (Test-Path -LiteralPath $current)) {
            if (-not $CreateMissing) { throw "Output directory ancestor disappeared during the wake trial." }
            [IO.Directory]::CreateDirectory($current) | Out-Null
        }
        $item = Get-Item -LiteralPath $current -Force
        if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw "Output directory ancestor must be a real directory, not a reparse point."
        }
    }
}

$outputDirectory = Split-Path -Parent $resolvedOutput
Assert-WallTouchRealDirectoryPath -Root $projectRoot -Target $outputDirectory -CreateMissing $true
if (Test-Path -LiteralPath $resolvedOutput) {
    throw "Wake evidence output already exists; refusing to overwrite prior evidence."
}

$exporter = Join-Path $scriptDirectory "export-touch-trials.mjs"
$pipePath = "\\.\pipe\$PipeName"

function Get-WakeTouchEvidence {
    $rawEvidence = (& node $exporter --pipe $pipePath | Out-String).Trim()
    if ($LASTEXITCODE -ne 0) { throw "Touch-trial export failed." }
    try { $parsedEvidence = $rawEvidence | ConvertFrom-Json } catch { throw "Touch-trial exporter returned invalid JSON." }
    if ($null -eq $parsedEvidence.totals) { throw "Touch-trial exporter omitted wake counters." }
    $totalNames = @($parsedEvidence.totals.PSObject.Properties.Name)
    if ($totalNames -notcontains "wakeContacts" -or $totalNames -notcontains "wakeCommandCommits") {
        throw "Touch-trial exporter omitted wake counters."
    }
    try {
        $wakeContacts = [int64]$parsedEvidence.totals.wakeContacts
        $wakeCommandCommits = [int64]$parsedEvidence.totals.wakeCommandCommits
    } catch { throw "Touch-trial exporter returned invalid wake counters." }
    if ($wakeContacts -lt 0 -or $wakeCommandCommits -lt 0) { throw "Touch-trial exporter returned invalid wake counters." }
    return [pscustomobject]@{ Raw = $rawEvidence; Evidence = $parsedEvidence }
}

$snapshot = Get-WakeTouchEvidence
if ([int64]$snapshot.Evidence.totals.wakeContacts -ne 0 -or [int64]$snapshot.Evidence.totals.wakeCommandCommits -ne 0) {
    throw "Wake trial baseline must contain zero wake contacts and zero wake command commits."
}

for ($cycle = 1; $cycle -le 100; $cycle += 1) {
    Read-Host "Cycle $cycle/100: dim or turn off the display, then make one wake contact and press Enter"
    $nextSnapshot = Get-WakeTouchEvidence
    $expectedContacts = [int64]$cycle
    $observedContacts = [int64]$nextSnapshot.Evidence.totals.wakeContacts
    $observedCommits = [int64]$nextSnapshot.Evidence.totals.wakeCommandCommits
    if ($observedContacts -ne $expectedContacts -or $observedCommits -ne 0) {
        throw "Wake cycle $cycle did not prove exactly one distinct new wake contact and zero command commits."
    }
    $snapshot = $nextSnapshot
}
$raw = $snapshot.Raw

$temporary = "$resolvedOutput.$([Guid]::NewGuid().ToString('N')).tmp"
try {
    Assert-WallTouchRealDirectoryPath -Root $projectRoot -Target $outputDirectory -CreateMissing $false
    if (Test-Path -LiteralPath $resolvedOutput) { throw "Wake evidence output appeared during the trial; refusing to overwrite prior evidence." }
    $bytes = [Text.UTF8Encoding]::new($false).GetBytes($raw + [Environment]::NewLine)
    $stream = [IO.FileStream]::new($temporary, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try {
        $stream.Write($bytes, 0, $bytes.Length)
        $stream.Flush($true)
    } finally {
        $stream.Dispose()
    }
    Assert-WallTouchRealDirectoryPath -Root $projectRoot -Target $outputDirectory -CreateMissing $false
    if (Test-Path -LiteralPath $resolvedOutput) { throw "Wake evidence output appeared during the trial; refusing to overwrite prior evidence." }
    [IO.File]::Move($temporary, $resolvedOutput)
    Assert-WallTouchRealDirectoryPath -Root $projectRoot -Target $outputDirectory -CreateMissing $false
    $published = Get-Item -LiteralPath $resolvedOutput -Force
    if ($published.PSIsContainer -or ($published.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "Published wake evidence is not a real regular file."
    }
} finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
}

Write-Output "Wake touch trial PASS: 100 contacts and zero command commits."
