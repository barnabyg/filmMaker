# Scoring the saved courier and pirate films

[Issue #104](https://github.com/barnabyg/filmMaker/issues/104) checks what the studio can establish from existing footage. The study cannot approve a draft, change a selection, submit a render or enable Automatic. No human score sheet is required.

See [action intervals](action-intervals.md) for the full courier takes and the two 20-second edits.

## Repeat on the Windows workstation

From the repository root, use PowerShell 7, Node 24.24+, installed dependencies, FFmpeg, FFprobe and [local Whisper](calibration.md). The recorded replay uses CPU only. It verifies the saved films, samples the same frames and checks the motion readings before rescoring the original vision responses. It runs Whisper and the waveform and instrument checks again. No generated footage is bundled with a clone.

Keep the private inputs under `projects` on this workstation.

- `reliability/6f4bbd90-d583-4bca-87a4-ea10f0a92103` holds the five original picture assessments, including the observations before reconciliation.
- `courier/1798398475266` includes the original draft, manual recut, library and pre-resume snapshot. The manual recut starts shots two and four at frames 24 and 120 of the respective sources and changes the mix. It is development evidence.
- `pirate/1798318597505`, `pirate/1798320946795` and `pirate/1798377561932` contain the three drafts A, B and C.
- `h3-studies/h3-1798303133384` contains the optional matched train dialogue takes. Missing or unverified H3 inputs skip that comparison. `isolated/ba648004-3757-4488-95c4-a485ab9316b5` contains six development takes and one framing retry from [#103](isolated-shots.md).

```powershell
pwsh -File ./scripts/start-studio.ps1 -Reliability RecordedScoring
```

The launcher prints a new directory in `projects/reliability`. Check `plan.json` for the scoring code hashes. The replay rechecks stored reference answers against image hashes, decodes each movie, rechecks picture and sound evidence and compares the original isolated observations with new pixel measurements. It preserves the original plans, observations and reports. Inspect the timecodes and conflicting observations in each JSON file alongside the locally stored movies. A successful command means the replay completed and the rule controls passed. The films can still fail. For new vision responses, use the `Scoring` mode instead of `RecordedScoring`. That mode also requires the configured dedicated ComfyUI, local Ollama and vision model, an idle NVIDIA GPU on device 0 and available ports 4173, 8189 and 11435. It checks the generator queue and releases model memory for local vision.

## What the controls establish

Before comparing results, require every positive and fault to be classified correctly and every ambiguity guard to hold. Freeze the rules before running the second set. A missed or unresolved critical fault, a rejected positive or an unresolved required positive blocks that capability. Report separate counts using `development.json` and `holdout.json`. The reserved cases change scenery, identities, objects, phrases, timestamps, channel, impulse spacing and tube geometry. After the first measurement these are regression cases.

Each set has 15 cases covering an explicitly empty setting, early disclosure, a reverse angle, substitution, ownership, words and timing, four sound patterns and two motion cases. The original six additional guards check duplicated speech, a neighbour's line, conflicting views, occlusion, missing observations and contradictory reference evidence. The revised rules add two guards for incompatible owners and unsupported failures with matching verdicts. The labels come from predefined descriptions, transcript segments, PCM impulses and pixel positions. These test decision rules. They cannot measure how often a model recognises an unfamiliar person, word or prop. The actual recordings are familiar development material. Keep #103’s reserved video seeds and subtle hull controls unused until its prerequisites pass.

## What changed

- `visibility@2` treats a matching trailing exclusion in a positive description of a required setting separately from a denial. Both observations must still be supported. The original courier run needed a temporary adjustment for this case.
- `audio@2` checks each complete selected dialogue shot once. Each line keeps separate word, language, timing and activity results. A shared segment cannot confirm two speakers. Segment timestamps are coarse. A short burst of energy cannot identify a speaker.
- The ticking check measures first differences on each channel in 5 ms blocks. Candidates must exceed a noise-relative threshold, last under 40 ms and be separated by at least 80 ms. Four or more candidates with intervals of 0.1–1.25 s within 8% or 15 ms of the median, whichever is greater, support rhythmic activity. Rhythm alone does not prove a watch is audible.
- `picture@5` compares nearby views on each side of the cut as well as the original shot assessment. The two questions share one model. Keep missing evidence and disagreement unresolved. Preserve the original observation in the report.
- `isolated@2` uses three aligned brass sections when the connected-metal detector finds no landmarks across a triple. Require matching evidence for two bands, stable geometry and consistent changes in both spacing and span. Keep conflicts with the original silhouette check. If both trackers return complete trajectories, disagreement blocks the decision. The detector is specific to a nearly horizontal, clearly framed instrument.

## Workstation observations

Run `6f4bbd90-d583-4bca-87a4-ea10f0a92103` on 27 December 2026 took 147.2 s after setup and development controls. Peak sampled device memory was 9.61 GiB. The machine used the previously selected `C:/ai/ComfyUI_windows_portable` for idle queue and memory checks. No render jobs were submitted. Vision used Qwen3-VL 4B Instruct (digest prefix `84f7ed8042fa`). Whisper ran locally on CPU. An earlier run stopped on a relative audio path after the courier assessment. That incomplete run never reached validation.

| Set         | Detected faults | Accepted positives | Misses | False alarms | Unresolved faults | Unresolved positives |
| ----------- | --------------: | -----------------: | -----: | -----------: | ----------------: | -------------------: |
| Development |             9/9 |                6/6 |      0 |            0 |                 0 |                    0 |
| Held out    |             9/9 |                6/6 |      0 |            0 |                 0 |                    0 |

All six original ambiguity guards held in each set. These counts cover controlled rules only. They exclude the real results below.

After review, `scoring@2` tightened setting descriptions, speech attribution, frame citations and conflicts between observations and trackers. It compares simple explicit holder, colour and state descriptions. Paraphrases and complex changes can escape these checks. The revised tests use distinct descriptions and include cases where both labels agree for incompatible reasons.

Recorded replay `7dbc05ee-b7d8-49bb-8e60-ced5a1e95851` took 7.74 s after setup. Both sets retained the counts above and all eight guards held in each. The five picture and audio assessments, reference decisions and movement summaries matched the original run. This is a regression check on known evidence. It does not give a second independent estimate of accuracy. The table below gives the original evaluation times.

| Export               | Picture      | Audio        | Unresolved joins | Evaluation |
| -------------------- | ------------ | ------------ | ---------------: | ---------: |
| Courier              | Inconclusive | Fail         |              3/3 |     29.2 s |
| Courier, manual edit | Inconclusive | Fail         |              3/3 |     28.8 s |
| Pirate A             | Fail         | Inconclusive |              3/3 |     28.8 s |
| Pirate B             | Fail         | Inconclusive |              2/3 |     27.0 s |
| Pirate C             | Inconclusive | Inconclusive |              3/3 |     28.8 s |

The original recording and the separately edited courier film both contain “This is yours.” The narrow check had reported “Thank you.” Whole-shot Whisper returned matching words and English on both versions. Its segments were 0–3 s and 0–1.90 s respectively. Neither establishes delivery within 0.25–1.45 s. Activity inside that window remained insufficient and the speaker unverified. The first join moved from an asserted failure to an unresolved comparison. A camera reversal and a hidden arm do not settle box continuity. The replay did not reliably catch the changed box.

The original watch shot has five detected transients at 16.140, 17.245, 17.395, 18.400 and 19.365 s despite an average of −64 dBFS. The edited shot has 19 candidates. Neither supports a stable rhythm. A detected transient may also be an edit or background sound.

All ten original reference decisions now pass. Three settings previously paused on the same “no objects” exclusion. The other seven decisions were unchanged.

The H3 train draft and final yielded the requested line “The last train has gone.” Their segments span 0–9.56 s and 0–9.96 s. Activity still failed in the requested 2–7 s window. This revises the evidence for the words only. It does not change the original paired study.

In the isolated extension, 12 overlapping triples supported the change, starting with frames 36, 48 and 60 (1.5–2.5 s). The horizon remained unresolved. The framing retry had 15 supporting triples but conflicting movement evidence. Lift and draw produced no supported extension and neither proved constant spacing. Only the distinct ship passed its complete shot check. The original horizon and eye-contact limitations remain.

## Decision

**Keep automatic qualification blocked.** Fourteen of 15 real joins were inconclusive, including all six courier joins. The model sometimes described a new angle as a contradiction or used picture ordinals as frame numbers. The two courier exports share footage. These are not 15 independent trials. The general picture results cannot replace the [temporal checks](temporal-review.md) for an early ship or the dedicated identity checks. A failed shot is not necessarily a correct detection of the intended defect.

Use [#105](https://github.com/barnabyg/filmMaker/issues/105) to provide persistent points of comparison for owner, shape, fittings and lining. For [#106](https://github.com/barnabyg/filmMaker/issues/106), remeasure actual actions before moving a source interval. Never use this recut as proof of automatic repair. Validate on fresh, separately labelled material before trusting any capability for #103, #88 or #89.
