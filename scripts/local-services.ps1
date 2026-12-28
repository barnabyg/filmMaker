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

function Start-DedicatedGenerator($portable, $GeneratorPort) {
    $ownedGenerator = $null
    $generator = Get-ListenerProcess $GeneratorPort
    if (!$portable -and $generator) {
        throw "Stop the existing service on port $GeneratorPort before configuring ComfyUI."
    }
    if ($portable) {
        $python = (Get-Item -LiteralPath "$portable/python_embeded/python.exe").FullName
        if ($generator) {
            if ($generator.Path -ne $python) { throw "Port $GeneratorPort belongs to another program. Expected $python." }
            Write-Host 'Using the already-running dedicated ComfyUI.'
        } else {
            Write-Host "Starting the dedicated ComfyUI on port $GeneratorPort..."
            $ownedGenerator = Start-ConsoleChild $python $portable @(
                '-s', 'ComfyUI/main.py', '--windows-standalone-build', '--listen', '127.0.0.1',
                '--port', [string]$GeneratorPort, '--disable-auto-launch'
            )
            $generator = $ownedGenerator
        }
        try {
            Wait-ForService $generator "$env:COMFYUI_URL/system_stats"
            if ((Get-ListenerProcess $GeneratorPort).Id -ne $generator.Id) { throw 'The ComfyUI listener changed during startup.' }
        } catch {
            if ($ownedGenerator -and !$ownedGenerator.HasExited) { $ownedGenerator.Kill($true) }
            throw
        }
    }

    return $ownedGenerator
}
