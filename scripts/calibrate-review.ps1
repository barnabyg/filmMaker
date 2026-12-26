#Requires -Version 7.0
param([Parameter(Mandatory)][string]$NodePath)

$ErrorActionPreference = 'Stop'
$run = Join-Path 'projects/calibration' ([guid]::NewGuid().ToString())
$speech = (New-Item -ItemType Directory -Path "$run/speech" -Force).FullName
Add-Type -AssemblyName System.Speech
$synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
    $voices = @($synth.GetInstalledVoices() | Where-Object {
        $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq 'en'
    } | ForEach-Object { $_.VoiceInfo })
    if (!$voices.Count) { throw 'Install an offline English Windows speech voice.' }
    $first = $voices[0]
    $second = $voices | Where-Object Gender -ne $first.Gender | Select-Object -First 1
    if (!$second) { $second = $voices[1] }
    $names = @()
    foreach ($voice in $first, $second) {
        if (!$voice) { Write-Warning 'No second voice. The real speaker-change control will be omitted.'; continue }
        $name = if ($names.Count) { 'other.wav' } else { 'line.wav' }
        $names += $voice.Name
        $synth.SelectVoice($voice.Name)
        $synth.SetOutputToWaveFile((Join-Path $speech $name))
        $synth.Speak('The last train has gone.')
        $synth.SetOutputToNull()
    }
    $names | Set-Content (Join-Path $speech 'voices.txt')
} finally {
    $synth.Dispose()
}
& $NodePath qualification/calibrate.ts audio "$run/audio" $speech
if ($LASTEXITCODE) { throw 'Audio calibration could not complete.' }
& $NodePath qualification/calibrate.ts picture "$run/picture"
if ($LASTEXITCODE) { throw 'Picture calibration could not complete.' }
