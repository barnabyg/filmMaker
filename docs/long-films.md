# Unattended 40- and 60-second films

[Issue #89](https://github.com/barnabyg/filmMaker/issues/89) exercises **Direct final** through the studio. The job runs after Chrome closes. A fresh browser plays and downloads the completed film. The [delivery criteria](adr/0002-use-demonstrated-capabilities.md#what-counts-as-delivery) separate technical verification from story observations. There is no draft, scoring step, approval, automatic retake or promotion. Automatic remains unqualified.

## Choosing a test resolution

Start with the question the test needs to answer.

- **Did filmMaker preserve the brief, send the intended inputs, recover an accepted job or assemble the right frames?** Use controlled studio tests or existing footage wherever possible.
- **Does the workflow complete with a real generator?** Use 512 × 288 by default. This exercises the same Direct final path, including the full shot lengths, audio, browser closure, download and decode. There is no draft or promotion. Check the requested size in the submitted graphs as well as the export.
- **Can this workstation deliver at a particular size, how long will that take, or what does the finished film look like at that size?** Run at that resolution. A larger screenshot alone does not justify the cost. Changing resolution can change framing and action timing even with identical seeds.

In the [paired RTX 3090 study](h3-pairs-3090.md), 243-frame H3 renders averaged 2m 45s at 512 × 288 and 21m 56s at 1024 × 576. Both used nearly all 24 GiB. The smaller size saved time. It did not establish that the larger job would behave identically. Record creative limitations separately from software defects.

## Launch from the repository root

Follow the [workstation setup](pirate.md#prepare-the-workstation) on Windows 11. Use PowerShell 7, Node 24.24+, installed npm dependencies, Chrome, FFmpeg and FFprobe. Reserve the 24 GiB RTX 3090 for several hours. Configure the dedicated portable ComfyUI with Wan still and H3 weights, leave its queue empty and leave port 5001 free for managed Qwen4. The launcher uses the configured installation on loopback port 8189 and stops the services it starts.

```powershell
pwsh -File ./scripts/start-studio.ps1 -LongFilms Both
```

This spends real GPU time. It selects **Direct final** and the **Draft · 512 × 288** generation quality in **Film format**. The quality label sets the pixel dimensions independently of the delivery mode. Append `-HighResolution` to request **High · 1024 × 576** for the selected trials. This choice only affects the study.

The driver creates an empty private library for each scenario, sets **Target runtime** and enters the text below in **Scenario**. It leaves the project workflow at its default and supplies no pictures, style, shot list, prompt changes or model directions.

1. **40 s** — At dusk a cyclist parks outside a signal box, enters, lights a lamp and looks back at the bicycle.
2. **60 s** — A courier tells a watchmaker “This is yours,” hands over a red box and leaves. Alone, the watchmaker opens it and finds a ticking watch.

Expect an MP4 at the selected size and 24 fps with video and audio. The driver checks playback, decodes the entire download with FFmpeg and checks duration and frame count within one frame of 960 or 1,440 frames. A low or unavailable audio peak is a warning. Each accepted H3 graph must match its take's prompt, size, frame count, seed and ordered image hashes. The courier starts only after the cyclist passes these checks.

## Read the private evidence

Each timestamped folder under `projects/long-films` (or `FILMMAKER_QUALIFICATION_DIR`) contains the isolated library. `started.json` records the accepted job. `result.json` records the outcome, saved plan and available takes. Successful trials include `final.mp4`, its hash and the submitted graphs. Compare the plan with the effective prompts at node 136 before attributing a discrepancy to the generator. Keep the media local.

If a trial stops, inspect its records and the generator queue before starting another. An accepted job without a result is incomplete. Record failed, interrupted and assisted attempts separately. Never count a corrected or resumed manual edit as an unattended success. Replace `Both` with `Cyclist` or `Courier` for a fresh isolated attempt at just that scenario after resolving a technical blocker. Repeating the command creates new work.

The driver takes no control actions after submission. It rejects changed job IDs, manual selections and retakes. An intervention count of zero assumes exclusive access during delivery. A pause and resume between polls may leave no trace in the final state. Include any outside actions in the operator record and classify those runs as assisted. For stopped attempts the count is unknown until checked.

Elapsed time covers the isolated studio run through export verification, excluding launcher setup and subsequent observations. Peak VRAM is device-wide, sampled about once a second using ComfyUI. Brief peaks may be missed. Count completed generated reference images separately from accepted video jobs. A stop during reference generation leaves the image count as a lower bound. Source seconds sum decoded take frames divided by native frame rates. Divide by verified output seconds only for a complete delivery. Optional creative evaluation stays off and costs zero during these trials. There is no matched comparison for savings. The legacy `report:long` command reads older Automatic comparisons only.

## Controlled regressions

[Direct final tests](../tests/direct-final.spec.ts) stop and restart the studio during an accepted video job and check the playback, download and submission count after browser closure. The [mixed cyclist test](../tests/first-cut.spec.ts) uses a reviewed draft, a failed final source and a retry to check the actual Wan continuation image at frame 79, H3 audio and the assembled frames. Both use synthetic media. They provide no evidence of live restart, mixed model quality or draft prediction.

## RTX 3090 trials, 28 December 2026

These trials ran at **1024 × 576** before the qualification default changed. Reproduce the size with `-HighResolution`. The machine used Windows 11, Node 24.24.0, ComfyUI 0.48.0 on port 8189, managed Qwen4, Wan stills and the default H3 profile. Each attempt started from an empty library. No operator changes, creative evaluator, draft, retake or video-to-video step. The observations come from the saved inputs, sampled frames and local audio excerpts after delivery.

| Attempt            |    Elapsed | Peak GiB | Stills | H3 jobs | Source s | Delivered s | Source / delivered | Evaluation s | Interventions |
| ------------------ | ---------: | -------: | -----: | ------: | -------: | ----------: | -----------------: | -----------: | ------------: |
| Cyclist, failed    |     5m 48s |    23.02 |      5 |       0 |        0 |           0 |                  — |            0 |             0 |
| Cyclist, delivered | 1h 52m 18s |    23.63 |      5 |       5 |   50.625 |          40 |              1.266 |            0 |             0 |

The first cyclist attempt stopped at prompt writing. Framing contained prohibited markup. A regression reproduced the error with a visible subject label. The [compiler now resolves those labels](camera-directions.md) and rejects unbound labels and speech markup. The failed attempt also left an idle child listener holding GPU memory. It was released after checking ownership. Subsequent cleanup handles that process layout. The new attempt used fresh planning and images, so the outcome alone cannot establish which change mattered.

### Cyclist

Trial `1798464537162-cyclist` delivered 960 H.264 frames with AAC audio, exactly 40 s. Peak audio was −3.8 dBFS. Five accepted inputs matched the saved take settings, seeds, prompts and ordered reference hashes. Total measured time including the failed start was 1h 58m 07s. Both attempts had zero video retries.

| Cut time | Plan and submitted direction                                            | Evidence and limitations                                                                                                                                                                                                              |
| -------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0–8 s    | Park beside the wall and step away.                                     | A helmeted cyclist moves the bicycle along a wooden wall. Release is unclear before the cut.                                                                                                                                          |
| 8–16 s   | Start seated, dismount, leave the bicycle outside and walk to the door. | The requested dismount repeats part of parking. The façade changes to pale plaster at 8 s. The bicycle stays beside the wall as the cyclist walks to the door.                                                                        |
| 16–24 s  | Inside view of the cyclist entering, closing the door and turning.      | The cyclist approaches from outside and crosses inward at about 22–23 s. The door now has multiple panes and opens directly onto tracks. Closure is unclear.                                                                          |
| 24–32 s  | Close view of gloved hands lighting an unlit lamp with a match.         | A flame appears around 26 s. The wick glows as the match moves away, through the last sampled frame before 32 s. The match appears to pass through the glass.                                                                         |
| 32–40 s  | Look through the window at the parked bicycle in warm lamplight.        | The rider turns to the window. A bicycle is visible outside at 38–39 s, now facing the other way. Its exact position relative to the wall is uncertain. The lit wall fitting does not establish persistence of the previous oil lamp. |

The helmet and dark clothing persist. Facial identity is uncertain. Excerpts around 8, 16, 24 and 32 s contain footsteps or changes in ambience. The hiss cuts out at 32 s. The first and last views support the broad action despite the inconsistent building and track layout.
