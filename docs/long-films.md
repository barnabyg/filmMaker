# Unattended 40- and 60-second films

[Issue #89](https://github.com/barnabyg/filmMaker/issues/89) exercises **Direct final** through the studio. The job runs after Chrome closes. A fresh browser plays and downloads the completed film. The [delivery criteria](adr/0002-use-demonstrated-capabilities.md#what-counts-as-delivery) separate technical verification from story observations. There is no draft, scoring step, approval, automatic retake or promotion. Automatic remains unqualified.

## Launch from the repository root

Follow the [workstation setup](pirate.md#prepare-the-workstation) on Windows 11. Use PowerShell 7, Node 24.24+, installed npm dependencies, Chrome, FFmpeg and FFprobe. Reserve the 24 GiB RTX 3090 for several hours. Configure the dedicated portable ComfyUI with Wan still and H3 weights, leave its queue empty and leave port 5001 free for managed Qwen4. The launcher uses the configured installation on loopback port 8189 and stops the services it starts.

```powershell
pwsh -File ./scripts/start-studio.ps1 -LongFilms Both
```

This spends real GPU time. The driver creates an empty private library for each scenario, sets **Target runtime**, enters the text below in **Scenario** and chooses **Direct final**. It leaves the project workflow at its default and supplies no pictures, style, shot list, prompt changes or model directions.

1. **40 s** — At dusk a cyclist parks outside a signal box, enters, lights a lamp and looks back at the bicycle.
2. **60 s** — A courier tells a watchmaker “This is yours,” hands over a red box and leaves. Alone, the watchmaker opens it and finds a ticking watch.

Expect a 1024 × 576 MP4 at 24 fps with video and audio. The driver checks playback, decodes the entire download with FFmpeg and checks duration and frame count within one frame of 960 or 1,440 frames. A low audio peak is a warning. Each accepted H3 graph must match its take's prompt, size, frame count, seed and ordered image hashes. The courier starts only after the cyclist passes these checks.

## Read the private evidence

Each timestamped folder under `projects/long-films` (or `FILMMAKER_QUALIFICATION_DIR`) contains the isolated library. `started.json` records the accepted job. `result.json` records the outcome, saved plan and available takes. Successful trials include `final.mp4`, its hash and the submitted graphs. Compare the plan with the effective prompts at node 136 before attributing a discrepancy to the generator. Keep the media local.

If a trial stops, inspect its records and the generator queue before starting another. An accepted job without a result is incomplete. Record failed, interrupted and assisted attempts separately. Never count a corrected or resumed manual edit as an unattended success. Replace `Both` with `Cyclist` or `Courier` for a fresh isolated attempt at just that scenario after resolving a technical blocker. Repeating the command creates new work.

The driver takes no control actions after submission. It rejects changed job IDs, manual selections and retakes. An intervention count of zero assumes exclusive access during delivery. A pause and resume between polls may leave no trace in the final state. Include any outside actions in the operator record and classify those runs as assisted. For stopped attempts the count is unknown until checked.

Elapsed time covers the isolated studio run through export verification, excluding launcher setup and subsequent observations. Peak VRAM is device-wide, sampled about once a second using ComfyUI. Brief peaks may be missed. Count completed generated reference images separately from accepted video jobs. A stop during reference generation leaves the image count as a lower bound. Source seconds sum decoded take frames divided by native frame rates. Divide by verified output seconds only for a complete delivery. Optional creative evaluation stays off and costs zero during these trials. There is no matched comparison for savings. The legacy `report:long` command reads older Automatic comparisons only.

## Controlled regressions

[Direct final tests](../tests/direct-final.spec.ts) stop and restart the studio during an accepted video job and check the playback, download and submission count after browser closure. The [mixed cyclist test](../tests/first-cut.spec.ts) uses a reviewed draft, a failed final source and a retry to check the actual Wan continuation image at frame 79, H3 audio and the assembled frames. Both use synthetic media. They provide no evidence of live restart, mixed model quality or draft prediction.
