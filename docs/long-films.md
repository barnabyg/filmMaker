# Unattended 40- and 60-second films

The command below tests the existing Automatic path. The [revised plan](adr/0002-use-demonstrated-capabilities.md#evidence-to-collect-next) calls for [Direct final](../README.md#make-a-first-cut-from-a-scenario). The studio offers that mode. The long-film driver and live trials remain pending.

[Issue #89](https://github.com/barnabyg/filmMaker/issues/89) remains **unsupported** on this build. No production Automatic combination is qualified. There are no real 40- or 60-second results, human scores, recovery measurements or demonstrated savings. The [five-pair study](h3-pairs-3090.md) alone cannot qualify unattended work. The regression tests use synthetic media and scripted judgements.

## Launch from the repository root

Use Windows 11, PowerShell 7, Node 24.24 or later and the dependencies installed with `npm.cmd ci`. The offline availability check needs no GPU. **Once a combination is qualified the same command can submit live jobs.** Reserve the RTX 3090 and follow the [pirate workstation setup](pirate.md#prepare-the-workstation) first. Use the dedicated ComfyUI on loopback port 8189, an empty queue, local managed Qwen4, Chrome, FFmpeg and FFprobe. Keep the generator and model files exclusive to the study.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'; $env:FILMMAKER_MANAGE_QWEN = '1'; $env:PLAYWRIGHT_CHANNEL = 'chrome'; npm.cmd run qualify:long
```

Expect a private directory per case under `projects/long-films` or the parent chosen by `FILMMAKER_QUALIFICATION_DIR`. Read each `result.json`. An unavailable combination records **unsupported** before contacting the planner or generator. A skipped case supplies no qualification evidence. Never substitute manual approval or enable a fixture to bypass this check.

## Review criteria

For supported cases the driver uses a fresh library, opens Brief and supplies just one scenario. It selects **Automatic**, clicks **Make first cut** and closes the browser. It reopens the project to play and download both cuts. Expect an H3 draft at 512 × 288 and a final at 1024 × 576, both with audible sound at 24 fps, within one frame of 960 or 1,440 frames respectively.

- **Cyclist** — “A 40-second film. At dusk a cyclist parks outside a signal box, enters, lights a lamp and looks back at the bicycle.” Verify that the rider crosses the threshold from outside to inside, the bicycle stays outside, the lamp visibly changes from off to on and stays lit, and the look back toward the bicycle makes spatial sense.
- **Courier** — “A 60-second film. A courier tells a watchmaker ‘This is yours,’ hands over a red box and leaves. Alone, the watchmaker opens it and finds a ticking watch.” Verify the courier audibly delivers the exact line, the same red box changes hands and remains with the watchmaker, the courier leaves before the reveal, and a ticking watch is seen and heard.

Watch the draft and final independently with sound before reading the automatic findings. Record `pass`, `fail` or `inconclusive` for every criterion in `review.json`. Check all actions in order, identity, direction, prop and setting continuity, and audio across every join. Set `watchedWithSound` to true and add timecoded observations and positive `reviewSeconds` including replay and scoring for each cut. Keep cut IDs and hashes unchanged. Retain all media locally.

From the repository root, enter the printed case directory to compare your scores offline.

```powershell
npm.cmd run report:long -- (Read-Host 'Reviewed case directory')
```

Read `report.json` alongside the original `result.json`. A pass requires both verified MP4s, the automatic checks on both cuts, no manual intervention, and passing human scores throughout. The report identifies human disagreements and inconclusive criteria by pass. It checks that cut IDs and file hashes match. A synthetic success is labelled `synthetic` and never changes [Automatic availability](automatic.md).

## Measure the cost

Record each case by outcome and attempt. A first-pass result has no repair decisions. For a repaired result, report the original failure and subsequent changes from the decisions for each pass. Include every accepted video job, including retakes, and note submissions with missing output. `generatedSeconds` sums decoded source frames divided by their native rates. The ratio uses the verified final duration only. Exclude unusable cuts when reporting cost per usable second, but retain their costs in the total.

Elapsed time includes browser startup, planning, references, rendering, repairs, assembly, restart where applicable and polling until completion. `totalSeconds` adds both reviews. Device-wide peak VRAM in bytes is sampled from ComfyUI roughly once a second. Missing readings are unknown and short spikes may be missed. Successful exports include submitted H3 graphs, checked against take prompts, dimensions, frame counts, seeds and ordered reference hashes.

`directEstimate` sums the measured render times of the selected final takes only. This estimates one direct video pass, excluding planning, references, failed attempts, assembly and human review. Cache effects and new performance choices can change the outcome. Compare that estimate with the actual two-pass cost and `finalRetakes`. Keep `avoidedFinalRetakes` unknown (`null`) without a matched direct run. A rejected draft does not establish that the final would have failed.

## Controls and limitations

The separate **recovery** run repeats the cyclist brief in another empty library. After a draft video job is accepted it stops only the isolated studio, writes `interrupted.json` and restarts against the same library. Check the matching prompt and take IDs in the recovered result. The driver checks for distinct recorded submission IDs and the expected count including repairs. Check backend history for any unrecorded jobs before claiming exactly-once recovery.

The two prompt-only cases use the new project's H3 default. H3 cannot carry an exact final frame into the next shot. The separate **mixed** case records the [controlled cyclist example](../tests/cyclist.ts) as unsupported while Automatic only accepts a single workflow. Keep that result separate from the [deterministic mixed final regression](../tests/first-cut.spec.ts). That test retries the failed source, checks frame 79 in the Wan continuation and verifies the assembled Wan/H3 export. It uses explicit draft approval and synthetic clips. A live mixed final qualification remains outstanding.

Keep all attempts, including failures and pauses. Inspect the saved library, the last submission and the generator queue before retrying. Starting again creates new studies and can duplicate work. Do not send any media for external evaluation.
