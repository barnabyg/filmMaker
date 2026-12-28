#Requires -Version 7.0

param(
    [Parameter(Mandatory)][string]$Directory,
    [Parameter(Mandatory)][string]$PresetName,
    [Parameter(Mandatory)][ValidateRange(1,65535)][int]$Port,
    [ValidateRange(1,2147483647)][int]$StudioPid
)

$ErrorActionPreference = 'Stop'
$directory = (Get-Item -LiteralPath $Directory).FullName.Replace('\','/').TrimEnd('/')
$exe = (Get-Item -LiteralPath "$directory/koboldcpp.exe").FullName
$preset = Get-Content -Raw -LiteralPath "$directory/$PresetName" | ConvertFrom-Json
$model = 'Qwen4-35B-A3B-Uncensored-Q4_K_M'
if ($preset.port -ne $Port -or $preset.model_param.Replace('\','/') -ne "$directory/$model.gguf") {
    throw 'Check the Qwen4 preset model and port before switching GPU use.'
}
function Get-LocalListener {
    Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue |
        Where-Object LocalAddress -in '127.0.0.1', '0.0.0.0', '::' |
        Select-Object -ExpandProperty OwningProcess -Unique
}
function Get-LocalModel {
    (Invoke-RestMethod "http://127.0.0.1:$Port/v1/models" -NoProxy -TimeoutSec 10 -MaximumRedirection 0).data[0].id
}

$owners = @(Get-LocalListener)
if ($StudioPid -and $owners.Count -eq 0) { return }
if ($owners.Count -ne 1) { throw "Expected one Qwen4 listener on port $Port." }
$process = Get-Process -Id $owners[0]
$listener = Get-CimInstance Win32_Process -Filter "ProcessId=$($process.Id)"
if ($StudioPid -and $listener.ParentProcessId -ne $StudioPid) {
    # Packaged KoboldCpp can launch a second copy to serve the model.
    # Only follow that one hop with the same executable and temporary preset.
    $launcher = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.ParentProcessId)"
    if (!$launcher -or $launcher.ParentProcessId -ne $StudioPid -or
        $launcher.ExecutablePath -ne $exe -or $launcher.CommandLine -cne $listener.CommandLine -or
        $launcher.CreationDate -gt $listener.CreationDate) { return }
}
$command = $listener.CommandLine
if ($process.Path -ne $exe -or $command -notmatch ('--config\s+"?(?:[^"]*[\\/])?' + [regex]::Escape($PresetName) + '"?(?:\s|$)') -or
    (Get-LocalModel) -ne "koboldcpp/$model") {
    throw "Port $Port is not the expected Qwen4 instance. Close it manually before rendering."
}
$perf = Invoke-RestMethod "http://127.0.0.1:$Port/api/extra/perf" -NoProxy -TimeoutSec 10 -MaximumRedirection 0
if ($perf.idle -ne 1 -or $perf.queue -ne 0) { throw 'Qwen4 is busy. Finish the current request and retry the render.' }
$process.Kill()
if (!$process.WaitForExit(30000) -or (Get-LocalListener)) { throw "Qwen4 did not release port $Port." }
