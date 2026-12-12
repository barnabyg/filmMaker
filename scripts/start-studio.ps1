#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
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
& npm.cmd ci
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& $nodePath server/main.ts
exit $LASTEXITCODE