# Does an H3 draft predict the final take?

This is the protocol for [#71](https://github.com/barnabyg/filmMaker/issues/71). The [RTX 3090 results](h3-pairs-3090.md) cover the five saved pairs. RTX 4090 qualification is separate and pending.

## Score existing renders without generating video

From the repository root in PowerShell 7, with the [offline Windows evaluators](calibration.md), the configured generator, FFmpeg and FFprobe on PATH, close the studio and reserve the GPU. Use the saved study directory containing `run.json`, `review.json`, the isolated `library` and the ten MP4s. These files are local and excluded from Git.

```powershell
pwsh -File ./scripts/start-studio.ps1 -ScoreH3Pairs projects/h3-studies/h3-1798303133384
```

The launcher starts the offline evaluators and uses ComfyUI on port 8189 for queue, memory and VRAM checks. It submits no jobs. After ten verdicts, open the printed `report.json` path under `scoring/<run-id>`. Repeating the command creates a new directory. It leaves the original MP4s, project library, human review sheet and any previous assessments untouched.

With a separately configured [vision service](visual-review.md), [transcriber](audio-review.md), Node 24.24 or later and the idle dedicated generator already running, use the following equivalent command. A missing evaluator leaves its checks inconclusive.

```powershell
npm.cmd run report:h3-pairs -- 'projects/h3-studies/h3-1798303133384' --auto
```

### How to read the evidence

1. Before inference the scorer checks the frozen plan, seeds, submitted graphs and ordered reference digests. Each playable MP4 must match the corresponding isolated library take byte for byte and decode at the expected native size, duration, frame count and rate. A recorded render failure costs time and stays inconclusive. A mismatched study stops before scoring.
2. The scorer shuffles the playable clips. Each fresh vision request gets the original rider and workshop references, the action and chronological samples at a common display size. The model sees no pass label, pair, seed, filename or previous score. It sees whole-second checkpoints through 9 s, the last visible frame and samples around the largest brightness change. A frame number divided by 24 gives seconds. The first 240 frames count. Audio uses the same ten seconds and the line window from 2 to 7 s.
3. The study rubric (`h3-study@2`) uses the local picture evaluator with five independent fields. Timing checks the image at the planned deadline (8, 6, 7, 6 or 7 seconds in table order) against earlier images. Motion checks the closing state at frame 239. These timestamps identify the checkpoints, not the exact onset of an event. The sound evaluator checks levels and, where applicable, transcribes the line. A waveform cannot identify an effect, confirm a speaker, establish lip sync or rule out unintended words or music. Any failed criterion fails usability. Otherwise an unresolved criterion keeps usability inconclusive. No optional listening or manual score is required to produce the report.
4. `blind.json` records independent scores, sampled frame numbers, observations, audio evidence, evaluator versions and costs before pairing. The scorer flags passes citing unsampled frames, descriptions of an exit through the door in the entrance shot, and speech timing without matching words and activity. Those checks become inconclusive. The flags are limited heuristics and can miss other contradictions.
5. `report.json` compares each pair and lists changed criteria, pass-to-fail regressions and unresolved checks. Read `scores` for the comparison, `flags` for doubts and `visual.checks` for raw picture judgements. The first score is always the draft. A prediction requires a passing draft and a resolved final. Zero qualifying drafts means the predictive rate is unknown.

Per-clip `reviewSeconds` in an automated report measures evaluator time. The measured total adds render time, end-to-end scoring time including validation, retry costs and any optional exception review once. Launcher and model installation time are excluded. Record optional exception reviews in the `exceptionReviews` array in `review.json` with `shot`, `pass` and `seconds`. Use `retries` for additional renders as described below. A retry without review has zero review seconds. Count each cost once. The optional aggregate `exceptionSeconds` is for draft-only overhead. Automated scoring ignores prior human verdicts and their routine review times.

Render peaks come from the original generator log. For evaluation the scorer samples `nvidia-smi` roughly once per second because Ollama allocates memory outside ComfyUI. These are whole-device measurements. A missing reading or multiple GPUs leave the peak unknown. The direct estimate includes final renders, individual checks, final retries and final exception reviews, excluding shared study setup. Both strategies incur these costs when they retain the same final. The skip estimate omits final work for rejected drafts. Check lost usable finals and unresolved skipped finals separately. Skipping a required shot does not produce a finished film.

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

Use Windows 11, Node 24.24 or later, the locked dependencies, Chrome, FFmpeg and FFprobe on PATH, and a 24 GiB RTX 4090 (default) or RTX 3090 (separate study). Start the configured dedicated ComfyUI installation with its embedded Python on loopback port 8189. Install its [four H3 weights](dedicated-comfyui.md) under `ComfyUI/models`. Leave the queue empty and keep the GPU, model files and backend exclusive to the experiment. No planner or external evaluation service is needed.

From the repository root in PowerShell 7, the following command submits **ten live renders**.

```powershell
$env:FILMMAKER_STUDY_GPU = 'RTX 4090'; $env:COMFYUI_URL = 'http://127.0.0.1:8189'; $env:PLAYWRIGHT_CHANNEL = 'chrome'; npm.cmd run qualify:h3-pairs
```

The command prints a fresh directory under `projects/h3-studies` or the parent specified by `FILMMAKER_QUALIFICATION_DIR`. It launches an isolated studio and uses **Standalone test render**. Every shot gets a 512 × 288 draft followed by a 1024 × 576 final, including after a confirmed failed draft. Both use `h3-ref2va@1`, the same seed, prompt, two ordered references, sampling, 243 source frames and 24 fps. A render has a 90-minute limit. A timeout or uncertain submission stops the study. Check the generator and the last recorded take before considering another run. Starting again creates a new study and may duplicate work.

The local `library` retains studio data. `run.json` records the planned shots before submission, backend and runtime versions, GPU, model SHA-256 hashes, workflow template, submitted graphs from history, input hashes, take metadata, timing and failures. The studio decodes retrieved media with FFmpeg. Chrome checks playback, and each recovered MP4 has an opaque filename. Elapsed time runs from clicking render until the studio reports the outcome, including transfer, decoding and polling. Peak VRAM is the highest sampled device usage from ComfyUI total minus free memory, at roughly one-second intervals. Short spikes can be missed. Inspect sample counts. Missing readings are unknown.

## Optional human comparison

1. Give a human reviewer the two supplied references, this rubric, `review.json` and the listed MP4s. Keep `run.json` aside. Watch each clip separately with sound in the randomised sheet order. Picture quality may reveal the size.
2. Enter `pass`, `fail` or `inconclusive` for identity, framing, motion including completed action, direction, timing, sound and usability. A usable take must pass every criterion. Use inconclusive for insufficient evidence. Add timecoded `observations` and positive `reviewSeconds` for each clip. Include replay and scoring time.
3. The study makes no automatic retakes. Leave `retries` empty unless additional attempts incurred costs. Record each extra attempt with `shot` (the sheet identifier), `pass` (`draft` or `final`), measured `renderSeconds` and `reviewSeconds`. Do not replace original scores.
4. From the repository root run the offline report with the printed directory.

```powershell
npm.cmd run report:h3-pairs -- 'projects/h3-studies/h3-<run-number>'
```

Read `report.json` for each pair's scores, changed criteria and evidence. Check critical regressions such as reversed movement, missing action or lost speech. Counts are draft/final. Technical failures stay inconclusive and incur their actual cost. The report rejects missing scores and inconsistent submitted inputs.

Measured study cost totals all ten attempts, review and extra retries. The direct estimate sums observed final renders and reviews. Actual direct costs can differ because of cache warm-up. The skip estimate omits finals for rejected drafts. Check `lostUsableFinals` before interpreting savings. `netSavingWithoutLostFinalsSeconds` credits only pairs in which both versions failed. Positive savings require avoided final work to outweigh drafts, review and extra retries. Neither estimate includes replacing omitted shots or assembling a cut. Five pairs cannot qualify automatic promotion.
