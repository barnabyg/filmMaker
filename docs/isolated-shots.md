# Isolated pirate shots

[Issue #103](https://github.com/barnabyg/filmMaker/issues/103) is a development study. It uses the two independent measurements from [relative motion](relative-motion.md) and the original generated captain portrait and ship setting from the failed #88 trial. It uses neither the earlier hull-bearing deck reference nor any earlier video as a generation input.

## Repeat on the workstation

Use PowerShell 7 from the repository root with the [offline evaluator and generator](pirate.md#prepare-the-workstation), Node 24.24+, installed dependencies, FFmpeg, FFprobe and NVIDIA device 0 free. Close the studio. Check the [locally configured ComfyUI installation](dedicated-comfyui.md). Keep ports 4173, 8189 and 11435 free. Retain the library and export in `projects/pirate/1798377561932` and a successful paired control run with the same local model. The command uses the latest paired holdout file. If there are several studies, replace the parenthesised lookup and `.DirectoryName` with the intended directory in quotes.

```powershell
$env:FILMMAKER_MOTION_CONTROLS = (Get-ChildItem ./projects/reliability -Recurse -Filter paired-holdout.json | Sort-Object LastWriteTime -Descending | Select-Object -First 1).DirectoryName; pwsh -File ./scripts/start-studio.ps1 -Reliability Isolated
```

This spends GPU time. Inspect the printed directory under `projects/isolated`. Check `plan.json` for the pinned graph, prompt, seeds, reference hashes and evaluator. Each stage gets its own empty studio library. The studio submits one standalone H3 test take at a time. It checks history against the versioned graph, hashes the actual uploaded image and verifies the seed, dimensions, length and output before scoring. The original project and selection remain unchanged. An interrupted submission needs inspection in the private study before starting another run. There is no automatic resubmission of a failed or ambiguous job.

## Budget and checks

The first six shots use seeds 103001–103006 in the order below. Each H3 take produces 243 frames at 24 fps, or 10.125 s. Score the first 144 frames at 512 × 288. Use the same 6 s interval at 1024 × 576 only after validation. Sampling does not prove that nothing occurred between frames.

| Shot    | Evidence required                                                                                             |
| ------- | ------------------------------------------------------------------------------------------------------------- |
| Extend  | Hands pull the sections apart below the face. Both joint separation and silhouette growth must agree.         |
| Lift    | A long, rigid tube rises. Check its spacing, the direction of displacement and absence of a second extension. |
| Draw    | A compact tool translates across the frame without lengthening.                                               |
| Contact | Two nearby views support eye contact from 3 s onward. No earlier contact or hull.                             |
| Clue    | Two nearby observations show a distant sail along the observer's gaze. No visible hull.                       |
| Ship    | Two nearby views show a distinct hull and sail. This shot belongs after contact.                              |

Motion samples span frames 12–132 in steps of 12. Compare ordered triples at spacings of 12, 24 and 36 frames. A rigid control needs at least 48 frames between first and last observations. The horizon and contact checks run every half-second plus frame 143. Check the intended edit in clue, extension, contact and ship order. Lift and draw are separate negatives. Never infer a visible event merely because it was requested.

If extension cannot be established, repeat its seed once with only the proposed framing changed from two thirds to four fifths of the image. This variation is diagnostic and cannot replace the original result. Stop on persistent ambiguity. All six original checks must pass to spend the six held-out draft seeds 103101–103106. Require that independent set to pass, including the reserved sail-only, subtle 26 px hull and distinct 78 px hull checks. These synthetic controls never establish an actual film event. Only then run and independently score the six final seeds 103201–103206. The two paths are mutually exclusive. Maximum spend is 7 development takes or 18 takes through final validation. No seed transfer assumption, video-to-video, promotion or filmmaker approval is involved.

Inspect each `*-score.json` for timecoded observations and measured intervals. `scores.json` gives the result and costs by stage. `report.json` summarises the study. An absent stage was never attempted. A successful command only indicates a completed study. No result counts towards a fresh #88 film.

The [#104 scoring replay](scoring-replay.md) uses `isolated@2` on these same development shots. It compares dark-band spacing and overall span against the original observations. The historical measurements below use `isolated@1`. Neither version clears the gate for a fresh film.

## Additional diagnostic for the original run

A black joint can split an otherwise continuous brass surface. After the first extension render, a separate diagnostic was added for a nearly horizontal insert. It seeks three aligned metal sections, two narrow dark gaps, similar end widths and growth of the overall span. It rejects missing tips, unstable tracks, clutter and many occlusions. Its thresholds were developed using this footage. Inspect `*-diagnostic.json` alongside the frozen results. This experiment has no authority to change them, select a take or release more renders.

## Workstation result, 27 December 2026

**Stopped at development. One of the six original shots passed.** The ship was recognisable, but the evaluator could not certify the action sequence or either rigid control. No shot was selected. The local study is `projects/isolated/ba648004-3757-4488-95c4-a485ab9316b5`. It used `isolated@1`, `relative-motion@2`, the H3 ref2va v1 graph, `qwen3-vl:4b-instruct` (digest prefix `84f7ed8042fa`) and the RTX 3090. Private receipts record the exact graph, submitted references and output hashes. The first pass made 408 vision observations.

The diagnoses below use sampled frames to distinguish visible generation problems from scoring errors. They do not override any verdict.

| Shot      | Frozen result | What the footage and logs show                                                                                                                                                                                                                                                              |
| --------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Extension | Inconclusive  | The hands separate and the centre section lengthens. Dark bands split the brass surface. The original detector found landmarks in 0/11 frames. The separate diagnostic found separation increasing from 1.77 to 5.54 barrel diameters between 0.5 and 5 s. Its 12 positive triples overlap. |
| Lift      | Inconclusive  | The long tool moves upward, with tips disappearing at the edges. Neither detector establishes constant spacing.                                                                                                                                                                             |
| Draw      | Inconclusive  | Two parallel tubes appear during the draw. A single compact telescope cannot be tracked reliably.                                                                                                                                                                                           |
| Contact   | Inconclusive  | The model reports contact from frame 24 (1 s), where there is still a visible gap. By frame 60 (2.5 s) the eyepiece covers the eye, earlier than the 3 s target. Timing and measurement both need work.                                                                                     |
| Clue      | Inconclusive  | The observer turns towards a white tip in fog. The first supported sightline is at 1 s. Several descriptions call the hull indistinct. The screening rule leaves those uncertain.                                                                                                           |
| Ship      | Pass          | A two-masted vessel with a clear hull appears at frames 0 and 12. The sails look furled. This establishes a distinct ship, without proving a match to the clue.                                                                                                                             |

The full-frame horizon check also blocked all three inserts and the contact shot. The model returned `unknown` as the observation even with some negative answers. A tight shot without a visible horizon needs separate testing against subtle intrusions. Counting every unknown as a clear horizon would hide real errors.

Changing only the framing instruction at seed 103001 produced a similar composition. The separate diagnostic measured 1.68 to 6.00 barrel diameters from 0.5 to 5.5 s and found 15 overlapping triples. The frozen evaluator still could not establish extension or exclude an early hull. The study stopped at its retry limit.

| Stage         | Resolution | Takes | Generated |  Render | Evaluation | Peak render | Peak evaluation |
| ------------- | ---------- | ----: | --------: | ------: | ---------: | ----------: | --------------: |
| Development   | 512 × 288  |     6 |  60.750 s | 954.0 s |    223.6 s |   23.37 GiB |       22.29 GiB |
| Framing retry | 512 × 288  |     1 |  10.125 s | 160.0 s |     37.3 s |   23.25 GiB |       22.29 GiB |
| Holdout       | 512 × 288  |     0 |       0 s |       — |          — |           — |               — |
| Final         | 1024 × 576 |     0 |       0 s |       — |          — |           — |               — |

Total generation was 70.875 s. Render time includes submission and retrieval. The NVIDIA readings are sampled device totals, including other resident allocations. They do not measure the cost of the vision model alone. Neither the reserved early-hull controls nor the higher resolution have been tried. The control test places the sail-only or subtle hull view before a fixed contact time and the distinct ship after it. This tests order logic with fixed timestamps, leaving contact detection to the actual footage.

## Limits of the original qualification

The following prerequisites applied to the original attempt to certify story events. The [new delivery decision](adr/0002-use-demonstrated-capabilities.md) retires that requirement for #88 and #89. The study stopped as planned. No further telescope detector or independent validation run is scheduled.

For #88, the dark-band detector lacked independent validation on real extensions, rigid movement, double tubes, occlusion and clipped ends. Near-eye gaps, subtle early hulls, the generated draw, lift framing and contact timing also remained unresolved. These seven takes are development evidence only. A different camera angle, reflective surface or background can defeat the narrow brass detector.

For #89, the timing checks and evidence logs can be reused. No result here validates a different prop, a new setting, continuity across cuts, draft-to-final transfer or a longer film.
