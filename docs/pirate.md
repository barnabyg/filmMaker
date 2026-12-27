# Review a 20-second pirate film

This is the existing hardware driver for [#88](https://github.com/barnabyg/filmMaker/issues/88). It still uses a manual review sheet between passes. [#93 evaluates the existing drafts](evaluator-reliability.md) separately without submitting jobs or changing approval. Integrating that evidence with a fresh prompt-only draft, one explicit approval and independent final scoring remains part of #88.

## Prepare the workstation

Reserve the RTX 3090 (24 GiB) for this study. Use Windows 11, PowerShell 7, Node 24.24 or later, Chrome, FFmpeg and FFprobe on PATH. Install dependencies once with `npm.cmd ci` at the repository root. Run the dedicated `C:/ai/ComfyUI_windows_portable` installation with embedded Python and ComfyUI 0.48.0 on loopback port 8189. Install the [Wan text and H3 weights](dedicated-comfyui.md#copy-the-weights) for reference stills and video. Leave the queue empty.

Install KoboldCpp, the Qwen4-35B-A3B-Uncensored-Q4_K_M GGUF and `qwen4-35b-a3b.kcpps` under `C:/ai/kobold`. The preset must select that local model and port 5001. Leave that port free. The isolated studio starts and unloads Qwen4 as needed. Keep all footage, reviews and project data local.

## Start the draft

After GPU clearance, run this command from the repository root in PowerShell 7. It creates a fresh library and submits live reference and draft jobs.

```powershell
$env:FILMMAKER_PIRATE_RETRY_DRAFT = $null; $env:FILMMAKER_PIRATE_RUN = $null; $env:COMFYUI_URL = 'http://127.0.0.1:8189'; $env:FILMMAKER_MANAGE_QWEN = '1'; $env:PLAYWRIGHT_CHANNEL = 'chrome'; npm.cmd run qualify:pirate
```

Save the printed study directory under `projects/pirate`. The driver creates an empty project, chooses **Draft and review** and enters only this scenario.

> A 20-second film. A pirate captain at the wheel spots a sail, extends a brass telescope and sees another ship.

It closes Chrome after **Make first cut** starts. When the studio finishes, it reopens Chrome, checks playback and downloads `draft.mp4`. Expect a 512 × 288 draft at 24 fps with sound, within one frame of 480 frames. Both passes require a decoded audio peak above −50 dBFS. The driver checks the project has only the selected draft takes and verifies submitted dimensions, seeds, prompts and ordered reference hashes against ComfyUI history. It exits before any final render.

If **Writing prompts** failed after the stills were saved and no video was submitted, reuse the same study after checking the queue and reserving the GPU. From the same session use the following command. It archives the old report as `draft-attempt-<cut ID>.json` and retries through Brief. Include the earlier attempt when counting elapsed time and interventions.

```powershell
$env:FILMMAKER_PIRATE_RETRY_DRAFT = Read-Host 'Failed draft directory'; if ($env:FILMMAKER_PIRATE_RETRY_DRAFT) { try { npm.cmd run qualify:pirate } finally { $env:FILMMAKER_PIRATE_RETRY_DRAFT = $null } }
```

## Review and approve

Watch the whole draft locally with sound. In `draft-review.json`, record `pass`, `fail` or `inconclusive` for each criterion.

- The captain is recognisable across views and spots a sail at the wheel.
- The brass telescope visibly lengthens before he looks through it. Raising it alone fails.
- The second ship is clearly revealed after that action.
- Sound is audible and coherent across cuts.

Record timecoded observations, positive `reviewSeconds` including replay and scoring, and set `watchedWithSound` to true. Keep the cut ID and file hash unchanged. Stop for any failure or uncertainty. **Only the human reviewer** can set `approveFinal` to true after every criterion passes.

When authorised to use the GPU for the final, run this from the same PowerShell session at the repository root. Enter the exact study directory at the prompt.

```powershell
$env:FILMMAKER_PIRATE_RUN = Read-Host 'Reviewed study directory'; if ($env:FILMMAKER_PIRATE_RUN) { npm.cmd run qualify:pirate }
```

The driver restarts the isolated studio, checks that the reviewed bytes, cut and takes still match, then saves `approval.json` once before choosing **Render final**. If startup or preflight fails, correct the problem and rerun the same final command. With the same approval, it monitors an existing final job or submits once if the library still contains only the reviewed draft. It leaves existing final reviews intact.

The driver verifies the selected seeds, references, prompts, timing and draft links. Expect the draft to remain playable alongside a 1024 × 576 final at the same frame rate and duration. Watch `final.mp4` independently and complete `final-review.json` using the same criteria. A technical pass alone stays **awaiting review**.

## Report the result

Record first-pass outcomes for draft and final separately. Count a pass only with a verified export and passing human scores. Record failures and pauses with their reason. No automated repair is requested. Mark repairs as unattempted unless separately performed, then log their changed inputs, time, extra renders, interventions and scores separately. A fresh launch starts a new study.

Each pass JSON records the environment, storyboard, take IDs, submitted graphs, generated reference metadata, video render count, elapsed milliseconds, samples and peak device VRAM in bytes. Timing includes browser startup, planning where applicable, rendering, transfer, assembly and polling until completion. Add human review time for total active time. Count approval as one intervention. Divide summed decoded source seconds across both passes by the final delivered seconds only when a usable final exists. On interruption the driver records the latest available job and takes. If `costIncomplete` is true, counts and seconds are known minimums. A null total means no snapshot was available. Failed media without a measured duration contributes no known seconds. Peaks use device total less free memory roughly once per second and can miss spikes.

If a pass fails, times out or has an uncertain submission, inspect its JSON, the saved library and generator queue before taking further action. The driver never retries an approved final automatically. Retain the study directory outside Playwright's disposable output. Report aggregate findings without publishing footage.

## RTX 3090 draft study, 26 December 2026

**Hold for review.** The original single prompt produced a playable draft after three preparation failures. No shot prompts were edited and no images were imported. The run used the setup above with ComfyUI 0.48.0, Qwen4 and Node 24.24. The first attempt failed before any video submission. The recovered draft is the first video selection. No footage repair, human approval or final render has taken place.

| Attempt                                      | Measured time | Outcome                                                                                            |
| -------------------------------------------- | ------------: | -------------------------------------------------------------------------------------------------- |
| First launch                                 |    2 min 20 s | The opening location was missing.                                                                  |
| Fresh retry                                  |          41 s | The planner omitted a blank field for a continuity exception.                                      |
| Fresh retry                                  |    7 min 36 s | Six stills were saved. A literal action check rejected a paraphrase.                               |
| Resume from the saved outline and six stills |   12 min 15 s | Four verified H3 takes, 40.5 s of source for 20 s of draft. Peak sampled device use was 23.50 GiB. |

The attempts totalled 22 min 51 s of measured studio time, excluding diagnosis, code changes, service startup and human review. There were three operator retries across the attempts, including one recorded intervention in the recovered study. The studio saved the selection, seeds, ordered image hashes and submitted graphs locally. The 512 × 288 export has 480 frames at 24 fps. All four intervals contain stereo audio, with an overall peak of −18.6 dBFS. Listening review is pending.

| Draft interval |    H3 seed | Observations from sampled frames                                                                                            |
| -------------- | ---------: | --------------------------------------------------------------------------------------------------------------------------- |
| 0–5 s          | 4163532923 | The captain scans the horizon at the wheel.                                                                                 |
| 5–9 s          | 1203149505 | He releases one hand. A sail appears behind him while he looks ahead.                                                       |
| 9–14 s         |  177641562 | He draws the telescope and brings it to his eye. It is hard to distinguish extension from drawing out an already long tube. |
| 14–20 s        | 4242914310 | His coat changes to tan and his hair changes. A wheel spoke partly obscures the distant ship.                               |

The planner requested four different character portraits for the same captain. The studio used all four, which made the character harder to recognise across cuts.

### Fresh draft with portrait reuse

The same prompt in a new empty project produced a 20 s draft on the first attempt with zero operator interventions. The studio generated one captain portrait and one deck image. All four submissions used those same two files, verified against the saved image hashes and ComfyUI history. The planner ran again with new seeds, so other differences between the drafts cannot be attributed to portrait reuse alone.

The run took 14 min 47 s and peaked at 23.57 GiB of sampled device memory. Four H3 takes produced 40.5 s of source footage. The export has 480 frames at 512 × 288 and 24 fps, with stereo audio peaking at −22.9 dBFS. In playback order the seeds were 3378773364, 532138473, 3049682969 and 608053315. The shot lengths remained 5, 4, 5 and 6 seconds.

The captain's hat, dark coat and gloves remain consistent in sampled frames. The telescope lengthens, but the other ship appears behind the captain before he looks through it. The intended reveal still needs work. Human review with sound is pending. No repair or final render was submitted.
