#Requires -Version 7.0
param([switch]$WithComfyUI, [switch]$NoBrowser, [switch]$WithReview, [switch]$CalibrateReview, [string]$ScoreH3Pairs, [ValidateSet('Development','Full')][string]$Reliability)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if (($ScoreH3Pairs -and $CalibrateReview) -or ($Reliability -and ($ScoreH3Pairs -or $CalibrateReview))) { throw 'Choose a single evaluation mode.' }
if ($WithReview -or $CalibrateReview -or $ScoreH3Pairs -or $Reliability) { $WithComfyUI = $true }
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
if ([version](& $nodePath -p 'process.versions.node') -lt [version]'24.24.0') {
    # Resolve the qualified runtime through npm's cache without changing the system Node.
    $nodePath = & npm.cmd exec --yes --package=node@24.24.0 -- node -p 'process.execPath'
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $nodePath = ($nodePath | Select-Object -Last 1).Trim()
}
$env:Path = (Split-Path $nodePath -Parent) + [IO.Path]::PathSeparator + $env:Path
if ($CalibrateReview -or $ScoreH3Pairs -or $Reliability) {
    & "$PSScriptRoot/run-local.ps1" -NodePath $nodePath -StudioPort $studioPort -WithReview -CalibrateReview:$CalibrateReview -ScoreH3Pairs $ScoreH3Pairs -Reliability $Reliability
    exit 0
}
& npm.cmd ci
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if ($WithComfyUI) {
    & "$PSScriptRoot/run-local.ps1" -NodePath $nodePath -StudioPort $studioPort -NoBrowser:$NoBrowser -WithReview:$WithReview
    exit 0
}
& $nodePath server/main.ts
exit $LASTEXITCODE
