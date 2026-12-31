# Dedicated ComfyUI for filmMaker

Choose a dedicated ComfyUI portable folder per Windows account in **Configuration**. The studio, launcher and hardware qualifications use `%LOCALAPPDATA%/filmMaker/portable.txt`. The launcher opens Configuration when no folder is set. It never searches other drives. The RTX 3090 trials used ComfyUI 0.48.0 and 24 GiB of VRAM.

For a temporary override, run this from the project root in PowerShell 7 with Node 24.24+, npm, FFmpeg and FFprobe installed. Choose a trusted folder containing `ComfyUI/main.py` and `python_embeded/python.exe`. The launcher runs this Python executable.

```powershell
$env:FILMMAKER_COMFYUI_PORTABLE = Read-Host 'Full path to the portable folder'
./run.bat
```

In **Configuration**, expect a read-only folder and the model inventory for that installation. An invalid override shows a problem. Clear the variable with `Remove-Item Env:FILMMAKER_COMFYUI_PORTABLE` and restart to use the saved folder again. Each isolated qualification library records the resolved folder. `COMFYUI_URL` selects the service endpoint separately.

For guided planning select **Local LLM (KoboldCpp)** in **Configuration**. Install `koboldcpp.exe`, `qwen4-35b-a3b.kcpps` and `Qwen4-35B-A3B-Uncensored-Q4_K_M.gguf` in `C:/ai/kobold`. The preset must point to the model in that folder and use port 5001. An existing `D:/kobold` installation is also recognised. Check your saved settings before switching installations.

## Copy the weights

If any weights are missing, copy them from your model library to `ComfyUI/models` under your selected folder, keeping the folder names below. The 12 source files total 108.11 GB (100.69 GiB). The two Wan profiles share the UMT5 encoder and VAE. The two LightX2V LoRAs are part of the default four-step Wan opening and continuation workflow.

| Workflow                   | Folder           | File                                                        |
| -------------------------- | ---------------- | ----------------------------------------------------------- |
| Wan text                   | diffusion_models | `Wan2_2-T2V-A14B_HIGH_fp8_e4m3fn_scaled_KJ.safetensors`     |
| Wan text                   | diffusion_models | `Wan2_2-T2V-A14B-LOW_fp8_e4m3fn_scaled_KJ.safetensors`      |
| Wan opening / continuation | diffusion_models | `wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors`          |
| Wan opening / continuation | diffusion_models | `wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors`           |
| Both Wan profiles          | text_encoders    | `umt5_xxl_fp8_e4m3fn_scaled.safetensors`                    |
| Both Wan profiles          | vae              | `wan_2.1_vae.safetensors`                                   |
| Wan opening / continuation | loras            | `wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors` |
| Wan opening / continuation | loras            | `wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors`  |
| H3 Ref2VA                  | diffusion_models | `minimax_h3_ref2va_pruned_int8_convrot.safetensors`         |
| H3 Ref2VA                  | text_encoders    | `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors`              |
| H3 Ref2VA                  | vae              | `minimax_h3_video_vae_int8_convrot.safetensors`             |
| H3 Ref2VA                  | vae              | `minimax_h3_audio_vae_fp32.safetensors`                     |

To copy the list in PowerShell 7, run this block from the filmMaker implementation checkout containing `profiles`. It reads the filenames from the shipped graphs. Robocopy skips matching files and can resume an interrupted copy.

```powershell
$source = Read-Host 'Full path to the source models folder'
$portable = node server/configuration.ts
if (!$portable) { throw 'Select a valid portable folder in Configuration first.' }
$destination = Join-Path $portable 'ComfyUI/models'
$folders = @{ unet_name = 'diffusion_models'; clip_name = 'text_encoders'; vae_name = 'vae'; lora_name = 'loras' }
$weights = foreach ($profile in (Get-ChildItem ./profiles/*.json -ErrorAction Stop)) {
    $graph = Get-Content -LiteralPath $profile.FullName -Raw | ConvertFrom-Json -AsHashtable
    foreach ($node in $graph.Values) {
        foreach ($key in $folders.Keys) {
            if ($file = $node.inputs[$key]) {
                [pscustomobject]@{ Folder = $folders[$key]; File = $file }
            }
        }
    }
}
foreach ($group in ($weights | Group-Object Folder)) {
    $names = @($group.Group.File | Sort-Object -Unique)
    $from = Join-Path $source $group.Name
    $to = Join-Path $destination $group.Name
    foreach ($name in $names) {
        Get-Item -LiteralPath (Join-Path $from $name) -ErrorAction Stop | Out-Null
    }
    robocopy $from $to @names /Z /J /R:2 /W:3
    if ($LASTEXITCODE -ge 8) { throw "Copy failed for $to (Robocopy $LASTEXITCODE)." }
}
```

## Run the dedicated generator and studio

Double-click **run.bat** in the filmMaker project folder, or run `.\run.bat` from that folder in PowerShell 7. With Node.js, npm, FFmpeg and FFprobe on PATH, the launcher prepares the studio, starts the dedicated generator on port 8189 and opens filmMaker in your default browser. Use `.\run.bat -NoBrowser` to print the URL without opening a tab. Closing the browser leaves rendering active. After renders finish, press **Enter** in the launcher's window. It stops filmMaker and any ComfyUI process it started. An already-running dedicated generator stays available.

### Worktrees and older revisions

Run `node server/configuration.ts` from each checkout in the same Windows account. The resolved folder should match across worktrees. A blank result can mean the shell has a different `LOCALAPPDATA`. Check in the operator's PowerShell session before saving a new folder. Early versions read the saved file but ignore `FILMMAKER_COMFYUI_PORTABLE`. If the paths differ, resolve that difference before running a qualification.

For a checkout with the shared setting, use `.\run.bat` there. If the old launcher hardcodes an installation or predates `server/configuration.ts`, use the two terminals below instead. Run the generator step from a current checkout and the studio step from the **older** checkout. Skip the generator step only if the configured embedded Python is already serving ComfyUI on loopback port 8189. Stop if a different program owns the port.

The studio command omits `-WithComfyUI` so the old launcher leaves the generator alone. For a hardware qualification, set the same process variable in the second terminal and run the older revision's qualification command using its versioned API graphs. Check that the command honours `COMFYUI_URL` and does not start a hardcoded installation. From an older branch you can read these instructions with `git show main:docs/dedicated-comfyui.md` when local main contains this guide.

### Start the services separately

Start the generator in one PowerShell 7 terminal. The stock double-click launcher defaults to port 8188. This command gives the dedicated copy its own address.

```powershell
$portable = node server/configuration.ts
if (!$portable) { throw 'Select a valid portable folder in Configuration first.' }
Set-Location -LiteralPath $portable
.\python_embeded\python.exe -s ComfyUI/main.py --windows-standalone-build --listen 127.0.0.1 --port 8189 --disable-auto-launch
```

From the filmMaker implementation checkout in a second PowerShell 7 terminal, use the same endpoint for the studio and any hardware qualification started in that terminal.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'
pwsh -File ./scripts/start-studio.ps1
```

Open [filmMaker](http://127.0.0.1:4173). With the weights in place, **Check storyboard** on the cyclist example should report all three shots ready, including the H3 shot with its two references.
