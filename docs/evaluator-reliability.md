# Checking events in saved footage

[Issue #93](https://github.com/barnabyg/filmMaker/issues/93) tests whether the local evaluators can detect particular errors. It does not qualify a film, change the studio's approval rules or submit a video job.

**The scorer caught the captain's coat change and the premature ship reveal at 14 s in their respective drafts.** Telescope extension remains unresolved in both. After evidence review, all four deliberately faulty controls failed as expected and two of the four positive controls remained inconclusive. Keep automatic approval blocked.

For the current pirate evaluator and its separate three-draft replay, see [temporal review](temporal-review.md). The results and commands below describe the earlier study.

## Repeat the measurement

Use Windows 11, PowerShell 7, Node 24.24 or later, installed project dependencies, FFmpeg and FFprobe, the [offline evaluators](calibration.md) and configured dedicated ComfyUI. Close the studio and reserve the GPU. The launcher uses loopback port 8189 for the queue and GPU memory checks and 11435 for private, offline Ollama. It stops services it started.

Keep the following original studies under the repository root. They are local, outside Git.

- `projects/h3-studies/h3-1798303133384` with the original run, library and ten MP4s.
- `projects/pirate/1798318597505` and `projects/pirate/1798320946795` with each draft JSON, MP4, exported library copy and reference images.

Run from the repository root in PowerShell 7.

```powershell
pwsh -File ./scripts/start-studio.ps1 -Reliability Full
```

Expect a new `projects/reliability/<run-id>/report.json` and a muted audio control. The command checks the original media, references and library copies before inference. It ignores earlier scores. The report separates twelve development items from eight [predefined control cases](evaluator-controls.md). Use the Development option instead of Full when changing the evaluator so the controls stay separate. Repeating a known control set is a regression check.

## Interpreting the report

- **Evidence.** Each request contains one target frame, its number and a question, with one reference or earlier frame where needed. It contains no scenario outcome, pass label, other scores or answer key. The scorer binds each answer to its source frame at 24 fps. A yes indicates presence of the feature. It can be a failure, for example a visible ship too early.
- **Events.** The report keeps raw observations, answers and flags. Missing responses, explicit contradictions and citations to frames outside the comparison can leave a fact unknown. The rules compare the observations in order. The checks sample specific times, so an event between samples can escape detection. They do not prove continuous identity, cause or action.
- **Pirate.** Compare visible clothing and headwear with the first character portrait and separately with the opening at 1 s. Check paired views for sliding telescope sections and look for an eyepiece at the eye. A separate ship must have a discernible hull and sail. A sail alone is allowed. An ambiguous order pauses the judgement. These probes target the saved drafts and are not a general shot planner.
- **H3.** Compare character and setting at each frozen deadline. Check full-body framing and proximity to the desk, gaze, outside-to-inside movement, lamp state and lip visibility. Proximity cannot prove arrival. A cropped reference or a different camera angle can confuse the model.
- **Sound.** The raw `audio@1` findings are preserved. Wind and waves in the pirate brief and background rain under dialogue are incidental. The other H3 shots request specific cues and keep their cue checks critical. Audible energy cannot identify an effect, prove who spoke or confirm lip sync. Silence where audio is expected, dialogue problems and join problems still count. Missing speech recognition never supplies positive evidence.
- **Controls.** Count a hit only for a rejected deliberately wrong event. A wrong event passing is a miss. An inconclusive wrong event is both unresolved and unresolved critical. An incorrect rejection of a good example is a false alarm. `controls.blocked` flags tested categories with a miss, false alarm, uncertainty or incomplete coverage. `qualified` stays false even if all these small controls succeed.

## RTX 3090 results on 27 December 2026

All twelve MP4 digests matched the previous studies. No new footage was generated. The full run took **180.86 seconds**, including input validation and controls, excluding launcher startup. It used `events@3`, the `picture@4` local service with an independent yes/no/unknown question format, and `audio@1`. The Windows installation matches the [calibration profile](calibration.md). The Qwen3-VL 4B Instruct digest was `84f7ed8042fa7cdbd902f7dcb7d0370e032095047cc3244179f263b77b5bc318`. CPU Whisper used multilingual base `60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe`.

### Development footage

| Source                  | What the scorer found                                                                                                                              | Limits                                                                                                                                           |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pirate, original        | At 14 s the coat changes from dark to tan against both the portrait and the opening frame. The model reported a look at 14 s and a ship at 19.5 s. | Reveal order is inconclusive. Bare answers cannot rule out an earlier ship. The distant ship is partly obscured.                                 |
| Pirate, reused portrait | Sampled appearance matches. A separate ship appears at 14 s, before the first sampled look at 16 s.                                                | Both drafts leave visible telescope extension unconfirmed. The second draft appears to lengthen the tube, so this is a real limitation.          |
| Wide, both sizes        | The model rejected head-to-toe framing and reported cropped feet at 4 s.                                                                           | Arrival remains inconclusive. Only the draft supports proximity at 8 s. Neither proves the rider stopped.                                        |
| Close, both sizes       | Gaze checks passed. The draft background failed at 6 s. The final background was inconclusive.                                                     | The evaluator missed the cropped helmet in the final. Framing is marked untested.                                                                |
| Entrance, both sizes    | Crossing by 7 s remains inconclusive.                                                                                                              | Neither view at 7 s establishes a completed crossing. An empty opening in the draft cannot establish direction.                                  |
| Prop, both sizes        | The draft lamp was dark at 0 s and lit at 6 s through the last sample. The final's burner was obscured at 0 s.                                     | The draft's cropped head led the model to report missing headwear. A crop can produce a false alarm. The final switch timing remains unresolved. |
| Line, both sizes        | Both failed the spoken line in the 2–7 s interval.                                                                                                 | The face being visible cannot establish speech.                                                                                                  |

Both pirate cuts passed the critical track and join checks. The identity of the background sounds remains unknown. Eight non-dialogue H3 takes still have unverified named effects. No overall film pass follows from these results.

### Control results

The [predefined controls](evaluator-controls.md) used new samples and presentations from existing footage. Each category had one positive and one deliberately faulty case. The order checks reused observations in different sequences. Eight outcomes share the same source films.

| Measurement                             | Faults caught | Correct passes | Missed faults | False alarms | Unresolved positives | Unresolved faults |
| --------------------------------------- | ------------: | -------------: | ------------: | -----------: | -------------------: | ----------------: |
| First held-out run                      |             4 |              4 |             0 |            0 |                    0 |                 0 |
| Same observations after evidence review |             4 |              2 |             0 |            0 |                    2 |                 0 |

**Use the reviewed results for decisions.** The first run overstated confidence. Replaying the saved answers with stricter rules after seeing the results is a regression check. Independent validation on unseen footage is still needed.

- **Appearance** passed for the rider at frame 33 (1.375 s) and failed for a substituted captain reference. This is a large difference. Subtle changes remain untested.
- **Lamp** at frame 201 (8.375 s) had conflicting evidence about burner visibility. That leaves the positive transition unconfirmed. The reversed sequence still ends with a clearly dark lamp at frame 9 (0.375 s).
- **Reveal** had only a bare “no” for ship presence during the original look at frame 345 (14.375 s). It cannot establish absence before frame 441 (18.375 s). The inserted early ship from the other film at frame 345 remains a clear failure.
- **Audibility** passed for the first 4 s of the original audio in the portrait-reuse draft and failed for a muted copy. This cannot identify sounds or speakers.

### Measurement history

Earlier development runs took 152.76 s and 153.04 s. Mapping yes and no onto the studio's consistency labels produced contradictory answers and one incomplete batch. Direct questions and isolated error handling recovered the two pirate faults. The full run added tests for visible lamp hardware and the rider's location.

Local run `2587f630-cba6-477e-a654-6d31b7acfdb6` preserves the original measurement in `report.json`. The first replay in `checked.json` applied `threshold@2` for unobserved starting positions. Only the entrance draft changed from fail to inconclusive. The second replay in `audit.json` also applies `evidence@2` to the original answers. It rejects unsupported answers, accounts for burner visibility, separates proximity from arrival and marks untested helmet framing. Both replays preserve the original inference time. New reports use both corrections. Neither replay changed the answer key, sampled frames or model questions.

**Recommendation.** Use these checks to flag the known pirate problems in [#88](https://github.com/barnabyg/filmMaker/issues/88). Require explicit approval and pause on ambiguous extension or reveal order. Test unseen examples with subtle changes, partly hidden subjects and a clearly extending telescope before trusting automatic decisions. The unresolved speaker and sound controls in [#85](calibration.md) still apply. Neither the direct nor the two-pass path is qualified for unattended use in [#89](https://github.com/barnabyg/filmMaker/issues/89).
