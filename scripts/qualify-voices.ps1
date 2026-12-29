#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
. "$PSScriptRoot/local-services.ps1"
$portable = node server/configuration.ts
if (!$portable) { throw 'Configure the dedicated ComfyUI installation first.' }
$env:COMFYUI_URL = 'http://127.0.0.1:8189'
$env:PLAYWRIGHT_CHANNEL = 'msedge'
$run = (New-Item -ItemType Directory -Path "projects/voices/$([guid]::NewGuid())" -Force).FullName
Write-Host "Private qualification in $run"
$env:FILMMAKER_VOICE_RUN = $run
Add-Type -AssemblyName System.Speech
$synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
    foreach ($name in 'Hazel','Zira') {
        $synth.SelectVoice("Microsoft $name Desktop")
        $synth.SetOutputToWaveFile("$run/$name.wav")
        $synth.Speak('A little breeze came through the window. Outside, the trees were turning gold.')
        $synth.SetOutputToNull()
    }
} finally { $synth.Dispose() }

$generator = Start-DedicatedGenerator $portable 8189
try {
    $runner = Start-ConsoleChild (Get-Command pwsh.exe).Source $PWD.Path @(
        '-NoProfile','-NonInteractive','-Command',
        'npm.cmd run build && .\node_modules\.bin\playwright.cmd test --config qualification.config.ts voices.spec.ts --output "$env:FILMMAKER_VOICE_RUN/result"; exit $LASTEXITCODE'
    )
    try {
        if (!$runner.WaitForExit(7200000)) { throw 'Qualification exceeded two hours.' }
        if ($runner.ExitCode) { throw "Qualification failed. Inspect $run before resubmitting." }
    } finally {
        if (!$runner.HasExited) { $runner.Kill($true) }
        $runner.Dispose()
    }
} finally {
    if ($generator) {
        if (!$generator.HasExited) { $generator.Kill($true) }
        $generator.Dispose()
    }
}
