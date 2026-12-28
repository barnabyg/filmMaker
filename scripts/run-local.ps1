#Requires -Version 7.0
param([string]$NodePath, [int]$StudioPort, [switch]$NoBrowser, [switch]$WithReview, [switch]$CalibrateReview, [string]$ScoreH3Pairs, [string]$Reliability, [switch]$Pirate, [string]$ReplayPirate, [switch]$LongFilms)

$ErrorActionPreference = 'Stop'
$portable = & $NodePath "$PSScriptRoot/../server/configuration.ts"
if ($LASTEXITCODE -ne 0) { throw 'Could not read the ComfyUI configuration.' }
$env:COMFYUI_URL = 'http://127.0.0.1:8189'
$studioUrl = "http://127.0.0.1:$StudioPort"

function Start-ConsoleChild($executable, $directory, [string[]]$arguments) {
    # Inherit the launcher's console so closing its window also closes both apps.
    $info = [Diagnostics.ProcessStartInfo]::new($executable)
    $info.UseShellExecute = $false
    $info.WorkingDirectory = $directory
    foreach ($argument in $arguments) { $info.ArgumentList.Add($argument) }
    [Diagnostics.Process]::Start($info)
}

function Wait-ForService($process, $url) {
    $deadline = [DateTime]::UtcNow.AddMinutes(5)
    while ([DateTime]::UtcNow -lt $deadline) {
        if ($process.HasExited) { throw "$($url) exited during startup (code $($process.ExitCode))." }
        try {
            Invoke-RestMethod -Uri $url -TimeoutSec 3 -NoProxy -ErrorAction Stop | Out-Null
            return
        } catch [Microsoft.PowerShell.Commands.HttpResponseException], [System.Net.Http.HttpRequestException], [System.Threading.Tasks.TaskCanceledException] {
            Start-Sleep -Milliseconds 500
        }
    }
    throw "Timed out waiting for $url."
}

function Get-ListenerProcess($port) {
    $connection = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
        Where-Object LocalAddress -in '127.0.0.1', '0.0.0.0', '::' | Select-Object -First 1
    if ($connection) { Get-Process -Id $connection.OwningProcess -ErrorAction Stop }
}

$ownedGenerator = $null
$studio = $null
$vision = $null
try {
    if ($Pirate -or $LongFilms) {
        $env:FILMMAKER_PIRATE_REVIEW_ERROR = $null
        if (!$portable) { throw 'Configure the dedicated ComfyUI installation first.' }
    }
    if ($WithReview) {
        try {
            $root = Join-Path $env:LOCALAPPDATA 'filmMaker/evaluators'
            $env:FILMMAKER_WHISPER_CLI = (Get-Item -LiteralPath "$root/whisper-b5907/Release/whisper-cli.exe").FullName
            $env:FILMMAKER_WHISPER_MODEL = (Get-Item -LiteralPath "$root/ggml-base.bin").FullName
            if ($Reliability -eq 'RecordedScoring') {
                & $NodePath qualification/scoring-replay.ts --recorded
                if ($LASTEXITCODE) { throw 'Recorded scoring replay stopped. Check the private report.' }
                return
            }
            if (!$portable) { throw 'Configure the dedicated ComfyUI installation first.' }
            if (Get-ListenerProcess 11435) { throw 'The private review port 11435 is already in use.' }
            $env:FILMMAKER_VISION_MODEL = 'qwen3-vl:4b-instruct'
            $env:FILMMAKER_VISION_PORT = '11435'
            $env:OLLAMA_HOST = '127.0.0.1:11435'
            $env:OLLAMA_NO_CLOUD = '1'
            $env:OLLAMA_MODELS = Join-Path $root 'models'
            $vision = Start-ConsoleChild "$root/ollama-0.40.26/ollama.exe" $root @('serve')
            Wait-ForService $vision "http://$env:OLLAMA_HOST/api/version"
            if ((Get-ListenerProcess 11435).Id -ne $vision.Id) { throw 'Review listener changed during startup.' }
            $inventory = Invoke-RestMethod "http://$env:OLLAMA_HOST/api/tags" -TimeoutSec 30 -NoProxy
            if ($env:FILMMAKER_VISION_MODEL -notin $inventory.models.name) { throw "Install $env:FILMMAKER_VISION_MODEL locally first." }
        } catch {
            if (!$Pirate) { throw }
            $env:FILMMAKER_PIRATE_REVIEW_ERROR = $_.Exception.Message
            Write-Warning "Optional review unavailable. $env:FILMMAKER_PIRATE_REVIEW_ERROR"
        }
    }
    $generator = Get-ListenerProcess 8189
    if (!$portable -and $generator) {
        throw 'Stop the existing service on port 8189 before configuring ComfyUI.'
    }
    if ($portable) {
        $python = (Get-Item -LiteralPath "$portable/python_embeded/python.exe").FullName
        if ($generator) {
            if ($generator.Path -ne $python) { throw "Port 8189 belongs to another program. Expected $python." }
            Write-Host 'Using the already-running dedicated ComfyUI.'
        } else {
            Write-Host 'Starting the dedicated ComfyUI on port 8189...'
            $ownedGenerator = Start-ConsoleChild $python $portable @(
                '-s', 'ComfyUI/main.py', '--windows-standalone-build', '--listen', '127.0.0.1',
                '--port', '8189', '--disable-auto-launch'
            )
            $generator = $ownedGenerator
        }
        Wait-ForService $generator "$env:COMFYUI_URL/system_stats"
        if ((Get-ListenerProcess 8189).Id -ne $generator.Id) { throw 'The ComfyUI listener changed during startup.' }
    }

    if ($LongFilms) {
        # Bound the build and runner together, including child studio processes.
        $runner = Start-ConsoleChild (Get-Command pwsh.exe).Source $PWD.Path @(
            '-NoProfile', '-NonInteractive', '-Command', 'npm.cmd run qualify:long; exit $LASTEXITCODE'
        )
        try {
            $hours = if ($env:FILMMAKER_LONG_CASE -in 'Cyclist', 'Courier') { 25 } else { 49 }
            if (!$runner.WaitForExit($hours * 3600000)) {
                throw 'Long film timed out. Inspect the private study before starting another job.'
            }
            if ($runner.ExitCode) { throw 'Long film stopped. Inspect the private study before starting another job.' }
        } finally {
            if (!$runner.HasExited) {
                $runner.Kill($true)
                $null = $runner.WaitForExit(60000)
            }
            $runner.Dispose()
        }
        return
    }
    if ($ReplayPirate) {
        $output = Join-Path (Resolve-Path -LiteralPath $ReplayPirate).Path ("replay-" + [guid]::NewGuid())
        $env:FILMMAKER_LIBRARY = Join-Path $output 'evaluation'
        $env:FILMMAKER_MANAGE_QWEN = '0'
        & $NodePath qualification/score-pirate.ts $ReplayPirate draft $output
        if ($LASTEXITCODE) { throw 'Could not replay the pirate draft.' }
        Write-Host "Independent replay saved in $output"
        return
    }
    if ($Pirate) {
        & npm.cmd run qualify:pirate
        if ($LASTEXITCODE) { throw 'Pirate study stopped. Check the private study directory.' }
        return
    }
    if ($Reliability -in 'Identity','IdentityReplay','Intervals') {
        $studyName = if ($Reliability -eq 'Intervals') { 'interval' } else { 'identity' }
        $env:FILMMAKER_LIBRARY = Join-Path $PWD "projects/$studyName/$([guid]::NewGuid())/library"
        $env:FILMMAKER_MOTION_DEVICE = 'nvidia:0'
        $study = Start-ConsoleChild $NodePath $PWD.Path @("qualification/$studyName-study.ts", $Reliability)
        try {
            if (!$study.WaitForExit(14400000)) {
                throw 'Local study exceeded four hours. Inspect saved jobs before starting another study.'
            }
            if ($study.ExitCode) { throw 'Local study stopped. Inspect saved jobs before starting a new run.' }
        } finally {
            if (!$study.HasExited) {
                $study.Kill($true)
                $null = $study.WaitForExit(60000)
            }
            $study.Dispose()
        }
        return
    }
    if ($Reliability -eq 'Scoring') {
        $env:FILMMAKER_MOTION_DEVICE = 'nvidia:0'
        & $NodePath qualification/scoring-replay.ts
        if ($LASTEXITCODE) { throw 'Scoring replay stopped. Check the private report.' }
        return
    }
    if ($Reliability -eq 'Isolated') {
        $env:FILMMAKER_MOTION_DEVICE = 'nvidia:0'
        & $NodePath qualification/isolated.ts
        if ($LASTEXITCODE) { throw 'Isolated shot study stopped. Check the private report before resubmitting.' }
        return
    }
    if ($Reliability -eq 'Motion') {
        $env:FILMMAKER_MOTION_DEVICE = 'nvidia:0'
        & $NodePath qualification/motion-replay.ts
        if ($LASTEXITCODE) { throw 'Could not replay motion evidence.' }
        return
    }
    if ($Reliability -eq 'Temporal') {
        & $NodePath qualification/temporal-controls.ts
        if ($LASTEXITCODE) { throw 'Could not evaluate the temporal controls.' }
        return
    }
    if ($Reliability) {
        & $NodePath qualification/reliability.ts "--$($Reliability.ToLowerInvariant())"
        if ($LASTEXITCODE) { throw 'Could not evaluate the saved footage.' }
        return
    }
    if ($ScoreH3Pairs) {
        & $NodePath qualification/report-h3-pairs.ts $ScoreH3Pairs --auto
        if ($LASTEXITCODE) { throw 'Could not score the saved H3 study.' }
        return
    }
    if ($CalibrateReview) {
        & "$PSScriptRoot/calibrate-review.ps1" -NodePath $NodePath
        return
    }
    $studio = Start-ConsoleChild $NodePath (Split-Path $PSScriptRoot -Parent) @('server/main.ts')
    Wait-ForService $studio "$studioUrl/api/projects"
    if ((Get-ListenerProcess $StudioPort).Id -ne $studio.Id) { throw "Another process is using $studioUrl." }
    if (!$portable) { $studioUrl += '/configuration' }
    Write-Host "Studio ready at $studioUrl"
    if (!$NoBrowser) {
        try { Start-Process $studioUrl -ErrorAction Stop }
        catch { Write-Host "Open $studioUrl in your browser." }
    }
    $null = Read-Host 'Press Enter here to stop filmMaker and the services this launcher started'
} finally {
    foreach ($child in $studio, $ownedGenerator, $vision) {
        if ($child) {
            try {
                if (!$child.HasExited) {
                    $child.Kill($true)
                    $child.WaitForExit()
                }
            } finally { $child.Dispose() }
        }
    }
}
