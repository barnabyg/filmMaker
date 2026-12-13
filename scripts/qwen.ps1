#Requires -Version 7.0

$ErrorActionPreference = 'Stop'
$directory = 'D:/kobold'
$exe = (Get-Item -LiteralPath "$directory/koboldcpp.exe").FullName
$preset = Get-Content -Raw -LiteralPath "$directory/qwen4-35B-A3B.kcpps" | ConvertFrom-Json
$model = 'Qwen4-35B-A3B-Uncensored-Q4_K_M'
if ($preset.port -ne 5001 -or $preset.model_param.Replace('\','/') -ne "$directory/$model.gguf") {
    throw 'Check the Qwen4 preset model and port before switching GPU use.'
}
function Get-LocalListener {
    Get-NetTCPConnection -State Listen -LocalPort 5001 -ErrorAction SilentlyContinue |
        Where-Object LocalAddress -in '127.0.0.1', '0.0.0.0', '::' |
        Select-Object -ExpandProperty OwningProcess -Unique
}
function Get-LocalModel {
    (Invoke-RestMethod 'http://127.0.0.1:5001/v1/models' -NoProxy -TimeoutSec 10 -MaximumRedirection 0).data[0].id
}

$owners = @(Get-LocalListener)
if ($owners.Count -ne 1) { throw 'Expected one Qwen4 listener on port 5001.' }
$process = Get-Process -Id $owners[0]
$command = (Get-CimInstance Win32_Process -Filter "ProcessId=$($process.Id)").CommandLine
if ($process.Path -ne $exe -or $command -notmatch '--config\s+"?(?:[^"]*[\\/])?qwen4-35B-A3B\.kcpps"?(?:\s|$)' -or
    (Get-LocalModel) -ne "koboldcpp/$model") {
    throw 'Port 5001 is not the expected Qwen4 instance. Close it manually before rendering.'
}
$perf = Invoke-RestMethod 'http://127.0.0.1:5001/api/extra/perf' -NoProxy -TimeoutSec 10 -MaximumRedirection 0
if ($perf.idle -ne 1 -or $perf.queue -ne 0) { throw 'Qwen4 is busy. Finish the current request and retry the render.' }
$process.Kill()
if (!$process.WaitForExit(30000) -or (Get-LocalListener)) { throw 'Qwen4 did not release port 5001.' }
