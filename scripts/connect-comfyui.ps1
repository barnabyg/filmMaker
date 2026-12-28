#Requires -Version 7.0
param([string]$Portable)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/local-services.ps1"
$owned = Start-DedicatedGenerator $Portable ([uri]$env:COMFYUI_URL).Port
# Keep Python in the studio process tree for the launcher's Kill($true).
[Console]::WriteLine('filmMaker: ComfyUI ready')
if ($owned) { $owned.WaitForExit() }
