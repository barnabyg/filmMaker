#Requires -Version 7.0
param([switch]$WithComfyUI, [switch]$NoBrowser, [switch]$WithReview, [switch]$CalibrateReview, [string]$ScoreH3Pairs, [ValidateSet('Development','Full','Temporal','Motion','Isolated','Scoring','RecordedScoring','Identity','IdentityReplay','Intervals')][string]$Reliability, [switch]$Pirate, [string]$ApprovePirate, [string]$RetryPirate, [string]$RepairPirate, [string]$ReplayPirate, [ValidateSet('Both','Cyclist','Courier')][string]$LongFilms, [switch]$HighResolution)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$actions = @($Pirate, $ApprovePirate, $RetryPirate, $RepairPirate, $ReplayPirate) | Where-Object { $_ }
$pirateMode = [bool]$actions
if ($HighResolution -and !$LongFilms) { throw 'Use -HighResolution only with -LongFilms.' }
if ($LongFilms -and ($pirateMode -or $ScoreH3Pairs -or $CalibrateReview -or $Reliability -or $WithReview)) { throw 'Run the long films separately from other studies.' }
if ($LongFilms) { $WithComfyUI = $true }
if ($pirateMode -and ($ScoreH3Pairs -or $CalibrateReview -or $Reliability -or @($actions).Count -gt 1)) { throw 'Choose one pirate action.' }
if (($ScoreH3Pairs -and $CalibrateReview) -or ($Reliability -and ($ScoreH3Pairs -or $CalibrateReview))) { throw 'Choose a single evaluation mode.' }
if ($Reliability -ne 'RecordedScoring' -and ($pirateMode -or $WithReview -or $CalibrateReview -or $ScoreH3Pairs -or $Reliability)) { $WithComfyUI = $true }
if ($WithComfyUI) {
    $studioPort = [int]($env:FILMMAKER_PORT ?? '4173')
    if ($studioPort -lt 1 -or $studioPort -gt 65535 -or $studioPort -eq 8189) {
        throw 'Choose a filmMaker port between 1 and 65535 other than the generator port (8189).'
    }
    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    if ($studioPort -in $listeners.Port) {
        throw "Studio port $studioPort is already in use. Check the existing launcher window."
    }
}
foreach ($tool in 'node', 'npm.cmd', 'ffmpeg', 'ffprobe') {
    Get-Command $tool -ErrorAction Stop | Out-Null
}

$nodePath = (Get-Command node).Source
$npmCommand = 'npm.cmd'
$npmArgs = @()
if ([version](& $nodePath -p 'process.versions.node') -lt [version]'24.24.0') {
    # npm.cmd prefers its adjacent node.exe even after PATH changes. Run the
    # same npm CLI with the cached Node so npm ci checks the correct engine.
    $paths = & npm.cmd exec --yes --package=node@24.24.0 -- node -p 'JSON.stringify([process.execPath,process.env.npm_execpath])'
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $nodePath, $npmCli = ($paths | Select-Object -Last 1 | ConvertFrom-Json)
    $npmCommand = $nodePath
    $npmArgs = @($npmCli)
}
$env:Path = (Split-Path $nodePath -Parent) + [IO.Path]::PathSeparator + $env:Path
if ($LongFilms) {
    $env:FILMMAKER_MANAGE_QWEN = '1'
    $env:PLAYWRIGHT_CHANNEL = 'chrome'
    $env:FILMMAKER_LONG_QUALITY = if ($HighResolution) { 'high' } else { 'low' }
    $env:FILMMAKER_LONG_CASE = (Get-Culture).TextInfo.ToTitleCase($LongFilms.ToLowerInvariant())
    & "$PSScriptRoot/run-local.ps1" -NodePath $nodePath -StudioPort $studioPort -LongFilms
    exit 0
}
if ($ReplayPirate) {
    & "$PSScriptRoot/run-local.ps1" -NodePath $nodePath -StudioPort $studioPort -WithReview -ReplayPirate $ReplayPirate
    exit 0
}
if ($pirateMode) {
    $env:FILMMAKER_MANAGE_QWEN = '1'
    $env:PLAYWRIGHT_CHANNEL = 'chrome'
    $env:FILMMAKER_PIRATE_APPROVE = $ApprovePirate
    $env:FILMMAKER_PIRATE_REPAIR = $RepairPirate
    $env:FILMMAKER_PIRATE_RUN = $null
    $env:FILMMAKER_PIRATE_RETRY_DRAFT = $RetryPirate
    $env:FILMMAKER_PIRATE_REVIEW = if ($WithReview) { '1' } else { '0' }
    & "$PSScriptRoot/run-local.ps1" -NodePath $nodePath -StudioPort $studioPort -WithReview:$WithReview -Pirate
    exit 0
}
if ($CalibrateReview -or $ScoreH3Pairs -or $Reliability) {
    & "$PSScriptRoot/run-local.ps1" -NodePath $nodePath -StudioPort $studioPort -WithReview -CalibrateReview:$CalibrateReview -ScoreH3Pairs $ScoreH3Pairs -Reliability $Reliability
    exit 0
}
& $npmCommand @npmArgs ci
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& $npmCommand @npmArgs run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if ($WithComfyUI) {
    & "$PSScriptRoot/run-local.ps1" -NodePath $nodePath -StudioPort $studioPort -NoBrowser:$NoBrowser -WithReview:$WithReview
    exit 0
}
& $nodePath server/main.ts
exit $LASTEXITCODE
