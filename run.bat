@echo off
setlocal
pwsh.exe -NoLogo -File "%~dp0scripts\start-studio.ps1" -WithComfyUI %*
if errorlevel 1 (
    echo filmMaker could not run. See the message above.
    pause
    exit /b 1
)
