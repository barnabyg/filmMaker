# Temporal review of the pirate drafts

**Keep unattended qualification blocked.** Offline Qwen3-VL 4B missed the difference between the apparent extension and a fixed telescope. It could not consistently establish whether the captain looked through the telescope before the ship appeared. No fresh footage or independent controls were used.

For the later diagnostic that measures joint separation and revisits the disputed frames, see [relative motion](relative-motion.md).

## Repeat the review

From the repository root in PowerShell 7 use the [workstation and offline evaluator setup](pirate.md#prepare-the-workstation). Install dependencies, close the studio, reserve the GPU and retain all three original study directories listed below under `projects/pirate`, including each library and export. Use the dedicated installation on port 8189 for queue and memory checks.

```powershell
pwsh -File ./scripts/start-studio.ps1 -Reliability Temporal
```

The command prints a new directory under `projects/reliability`. Expect `controls.json` with 12 cases, `qualified: false` and zero independent holdouts, then three study subdirectories with separate `draft-score.json` reports. Check the model digest, film hashes, sample times and raw observations there. Original selections, scores and exports stay unchanged. No retakes, approvals, uploads or routine manual scoring are involved.

## How the current evaluator works

- `pirate@4` samples five points per applicable shot. A portrait comparison needs a visible face in the export. A deliberate insert can show only hands and the tool. Clothing, hands and the telescope have separate checks. Two consistent usable observations are required per comparison. Disagreement leaves that comparison open.
- The wheel, distant sail and sightline are checked in the first half. For extension the model sees ordered triples half a second apart within a single shot. Two questions test relative movement and constant joint spacing. Only the intended shot and retained action interval count. Older boards use the action description or a detail shot without a timed window. Movement elsewhere, a lifted tube or camera motion cannot establish extension. A failed triple alone cannot exclude movement elsewhere in the interval.
- The evaluator checks the eyepiece every quarter second and at the end of each shot. It checks the horizon every half second using the full frame and two overlapping crops. Two nearby observations must support contact and two must support a distinct ship. Conflicting views and uncertain ordering can block the verdict. Crops cannot prove absence. At 24 fps, even this schedule can miss events between samples.
- The [selective repair command](pirate.md#continue-only-on-the-evidence) needs an independently located failure. In the studio regression, two H3 takes plus one retake cost 30.375 source seconds. The premature reveal was fixed, the original selection survived, the other take stayed selected and unresolved extension still blocked promotion. This uses simulated generation. A reviewed exception is accounted for separately.
- [#89](https://github.com/barnabyg/filmMaker/issues/89) records missing controls before rendering. The courier still needs speaker and dialogue timing, ownership, departure before discovery and ticking. The cyclist needs entrance direction, bicycle location, ignition, persistence and the view back. Mixed workflow continuation is also unsupported.

## Control plan v2

These are development controls for [#98](https://github.com/barnabyg/filmMaker/issues/98), defined before replay. They use familiar films at 24 fps. No independent holdouts are available. Never use these results alone to qualify an unattended workflow. Keep the original [v1 controls](evaluator-controls.md) separate.

A is the initial draft (`1798318597505`), B the portrait reuse draft (`1798320946795`) and C the failed #88 trial (`1798377561932`). Frame numbers start at zero. Use the actual images in the specified presentation order. The local model sees no answer key. Count only the indicated event in each case.

| Check         | Expected pass                                                        | Expected fault                                                                                         |
| ------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Appearance    | A at 1 and 2 s (24, 48) against its first portrait                   | A at 14 and 14.375 s (336, 345), changed coat                                                          |
| Framing       | C at 11.5 and 12.5 s (276, 300) as a hand and tool detail            | Require a visible face in the same cropped frames                                                      |
| Extension     | C at 11.25, 11.583 and 11.917 s (270, 278, 286), sections separating | Reverse the same three frames, present 288 three times, and show B 396, 420, 441 with no new extension |
| Contact order | Present C 270, 278, 286 then contact at 354                          | Present contact at 354 before the same extension                                                       |
| Reveal        | Present C 354, 359 then 384 and 396                                  | Prepend C 156, 168, 180 and 192 with a subtle early hull                                               |

The apparent extension is a visual development judgement with no instrumented ground truth. The fixed frame is a separate known negative. A contradiction, insufficient visibility or unsupported observation remains unresolved. Record false alarms, missed faults and unresolved cases separately. Reordering affects only the presentation to the check. Preserve original timestamps and never change the source film.

## RTX 3090 development results, 27 December 2026

| Expected     |    Correct |         Wrong | Unresolved |
| ------------ | ---------: | ------------: | ---------: |
| Seven faults | 5 detected |      0 passed |          2 |
| Five passes  | 2 accepted | 1 false alarm |          2 |

The evaluator caught the coat change, missing required face, reversed movement, frozen frame and unchanged prop. It accepted the matching portrait and the hand detail. It described fixed joints even in the forward sequence. Both contact orders and both reveal cases remained unresolved. The order controls share the extension result. These cases are correlated and cannot estimate a false approval rate for new films.

The initial development rules counted six detected faults and three unresolved cases. Requiring agreement between the full view and the crops removed the early ship detection. The final rules were applied to the same raw answers, checking the film digests and full replay sampling schedules. Prompts and frames stayed fixed. This is one development experiment. There were **zero independent holdouts**, so no holdout cost or accuracy estimate is available.

| Saved material           | Measured evaluation | Peak device use | Result with final rules                                                                         |
| ------------------------ | ------------------: | --------------: | ----------------------------------------------------------------------------------------------- |
| Twelve development cases |             47.75 s |        9.36 GiB | Four unresolved, one false alarm                                                                |
| A, original              |            281.88 s |        9.86 GiB | Continuity failed across two shots. Appearance, facial traits, extension and reveal unresolved. |
| B, portrait reuse        |            283.30 s |        9.99 GiB | Traits, continuity, extension and reveal unresolved. The known early ship was not confirmed.    |
| C, #88                   |            293.41 s |       10.20 GiB | Early ship in shot 2. Continuity and extension unresolved.                                      |

In C the full view and right crop showed a hull and sail at frames 192 and 204 (8.0 and 8.5 s). Confirmed contact started at 14.5 s. The short control stopped its early sequence at frame 192 and lacked this corroboration. The full replay locates a defect in one shot even with other uncertainty. Historical evidence cannot authorize a retake. None of the drafts establishes extension or qualifies for a final.

Evaluation took 906.34 s in total. The separate rules recheck took 0.40 s. The controls and A originally used development version `pirate@3`. B and C used `pirate@4`. All four used the same local model digest beginning `84f7ed8042fa`. The dedicated installation was absent, so the measurement ran the evaluation code directly with a private loopback queue reporting idle and rejecting submissions. Device memory was sampled roughly once per second from NVIDIA total minus free memory. This includes other processes and can miss short peaks. The timings exclude service setup and any original generation. The PowerShell launcher still requires the dedicated installation.

The next useful experiment is a clearly staged change with independently verified section movement and a matched whole-tool lift. Test on unseen clips before spending another full qualification run.
