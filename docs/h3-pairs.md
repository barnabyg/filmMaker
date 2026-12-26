# Does an H3 draft predict the final take?

This is the protocol for [#71](https://github.com/barnabyg/filmMaker/issues/71). The [RTX 3090 study](h3-pairs-3090.md) measures render time and VRAM. Human scores and RTX 4090 qualification are pending. Keep manual review and direct rendering available.

## Before rendering

Use the supplied cyclist in `examples/cyclist/rider.jpg` as Picture 1 and the workshop in `signal-box.jpg` as Picture 2. A usable take keeps the rider, white helmet, mustard coat and workshop recognisable wherever visible, without unintended cuts, text, speech or music. Judge the first ten seconds. Each row specifies an independent shot.

| Shot     |  Seed | Required picture and action                                                                                       | Required sound                                                    |
| -------- | ----: | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Wide     | 71001 | Locked wide view, rider visible head to toe walking left to right, reaching the desk by 8 s                       | Footsteps and rain                                                |
| Close    | 71002 | Close-up of the same face and helmet, gaze down then into camera by 6 s and held                                  | Quiet breathing and rain                                          |
| Entrance | 71003 | Medium wide view from inside, door opens inward, rider crosses from outside toward camera by 7 s and stays inside | Hinge creak then footsteps                                        |
| Prop     | 71004 | Medium view of rider and unlit lamp, hand switches lamp on by 6 s, withdraws, lamp stays lit                      | Click at switch-on                                                |
| Line     | 71005 | Medium close-up, rider turns to camera, lips visible and synchronised during one line between 2 and 7 s           | Rider clearly says “The last train has gone.” once over soft rain |

## Hardware run, only after approval

Use Windows 11, Node 24.24 or later, locked dependencies installed with `npm.cmd ci`, Chrome, FFmpeg and FFprobe on PATH, and a 24 GiB RTX 4090 (default) or RTX 3090 (separate study). Start the dedicated **C:/ai/ComfyUI_windows_portable** installation with its embedded Python on loopback port 8189. Install its [four H3 weights](dedicated-comfyui.md) under `ComfyUI/models`. Leave the queue empty and keep the GPU, model files and backend exclusive to the experiment. No planner or external evaluation service is needed.

From the repository root in PowerShell 7, the following command submits **ten live renders**.

```powershell
$env:FILMMAKER_STUDY_GPU = 'RTX 4090'; $env:COMFYUI_URL = 'http://127.0.0.1:8189'; $env:PLAYWRIGHT_CHANNEL = 'chrome'; npm.cmd run qualify:h3-pairs
```

The command prints a fresh directory under `projects/h3-studies` or the parent specified by `FILMMAKER_QUALIFICATION_DIR`. It launches an isolated studio and uses **Standalone test render**. Every shot gets a 512 × 288 draft followed by a 1024 × 576 final, including after a confirmed failed draft. Both use `h3-ref2va@1`, the same seed, prompt, two ordered references, sampling, 243 source frames and 24 fps. A render has a 90-minute limit. A timeout or uncertain submission stops the study. Check the generator and the last recorded take before considering another run. Starting again creates a new study and may duplicate work.

The local `library` retains studio data. `run.json` records the planned shots before submission, backend and runtime versions, GPU, model SHA-256 hashes, workflow template, submitted graphs from history, input hashes, take metadata, timing and failures. The studio decodes retrieved media with FFmpeg. Chrome checks playback, and each recovered MP4 has an opaque filename. Elapsed time runs from clicking render until the studio reports the outcome, including transfer, decoding and polling. Peak VRAM is the highest sampled device usage from ComfyUI total minus free memory, at roughly one-second intervals. Short spikes can be missed. Inspect sample counts. Missing readings are unknown.

## Score first, then compare

1. Give a human reviewer the two supplied references, this rubric, `review.json` and the listed MP4s. Keep `run.json` aside. Watch each clip separately with sound in the randomised sheet order. Picture quality may reveal the size.
2. Enter `pass`, `fail` or `inconclusive` for identity, framing, motion including completed action, direction, timing, sound and usability. A usable take must pass every criterion. Use inconclusive for insufficient evidence. Add timecoded `observations` and positive `reviewSeconds` for each clip. Include replay and scoring time.
3. The study makes no automatic retakes. Leave `retries` empty unless additional attempts incurred costs. Record each extra attempt with `shot` (the sheet identifier), `pass` (`draft` or `final`), measured `renderSeconds` and `reviewSeconds`. Do not replace original scores.
4. From the repository root run the offline report with the printed directory.

```powershell
npm.cmd run report:h3-pairs -- 'projects/h3-studies/h3-<run-number>'
```

Read `report.json` for each pair's scores, changed criteria and evidence. Check critical regressions such as reversed movement, missing action or lost speech. Counts are draft/final. Technical failures stay inconclusive and incur their actual cost. The report rejects missing scores and inconsistent submitted inputs.

Measured study cost totals all ten attempts, review and extra retries. The direct estimate sums observed final renders and reviews. Actual direct costs can differ because of cache warm-up. The skip estimate omits finals for rejected drafts. Check `lostUsableFinals` before interpreting savings. `netSavingWithoutLostFinalsSeconds` credits only pairs in which both versions failed. Positive savings require avoided final work to outweigh drafts, review and extra retries. Neither estimate includes replacing omitted shots or assembling a cut. Five pairs cannot qualify automatic promotion.
