# Measuring extension in the saved pirate drafts

[Issue #102](https://github.com/barnabyg/filmMaker/issues/102) tests a candidate for the [temporal review](temporal-review.md). The study cannot submit a render, select a take, approve a draft or qualify a film.

## Repeat on the workstation

Use PowerShell 7 in the repository root with Node 24.24+, dependencies installed, FFmpeg and FFprobe on PATH, the [offline evaluator](pirate.md#prepare-the-workstation) and the [locally configured ComfyUI installation](dedicated-comfyui.md). Keep NVIDIA GPU 0 free. Close the studio and keep ports 4173, 8189 and 11435 available. Retain the original libraries and exports in `projects/pirate` for studies 1798318597505 (A), 1798320946795 (B) and 1798377561932 (C).

```powershell
pwsh -File ./scripts/start-studio.ps1 -Reliability Motion
```

The launcher runs private Qwen3-VL 4B and checks the loopback generator. It uses NVIDIA device readings for overall VRAM on this workstation. Completion means the measurements were recorded. Read `motion.json` in the printed directory under `projects/reliability`. A failed control or an unresolved critical event keeps qualification blocked. Source media, response logs, thresholds and reports stay local.

Each numbered JSON contains the fresh observations, exact source hash, sample times, model digest and timings. Its companion `-review.json` includes the geometry, evidence adjustments, event decisions and ordering. Check B at frames 327, 330, 333 and 335 (13.625–13.958 s) and C at 209, 211, 213 and 215 (8.708–8.958 s). Multiple comparisons at one frame still count as one time point. A visible gap requires both eye and eyepiece. A cropped face cannot rule out contact. Compare cuffs in the same shot as well as against the portrait. Do not use an in-shot match to claim a portrait match. Retain unresolved comparisons when the original views are not comparable. Supplemental full views and overlapping crops check C's horizon near the early hull and the contact cut. Crops alone cannot establish absence.

## Predefined checks at 24 fps

The decision rules for `relative-motion@1` are frozen before validation. Only a single connected warm-metal region with two supported transverse bands can supply geometry. Measure the principal axis, transverse diameter and ordered band centres in each view. Divide separation by diameter to allow camera scale. Reject unstable orientation, diameter or end margins, interrupted tracks and competing candidates. An extension requires growth of at least one diameter overall and 0.23 diameters in each interval. A range of at most 0.18 diameters means stable spacing. Substantial contraction is negative. Small or irregular motion is unresolved.

Vision must identify the same visible sections. A contradictory slide or rigidity answer overrides neither the geometry nor another view. A failed triple cannot disprove extension elsewhere in the shot. Require the clue before the measured interval, the entire change before eye contact, and a distinct hull afterwards. The historical decision rules remain separate.

Each group has eight independently specified pixel sequences and four event-order checks. See `protocol.json`, `development.json` and `holdout.json`. The eight trials cover extension, extension with camera movement, drawing a rigid tool across the frame, lifting, rotating, zooming, unchanged spacing and closing. Development uses frames 0, 8 and 16 of successive one-second intervals. Holdout uses 2, 13 and 23, different initial angles, size, joint spacing, surface colour, background and motion. These are synthetic stills with known joint locations. The scorer receives images without labels or coordinates. The four timestamp tests exercise correct order, late clue, premature contact and early reveal. They test ordering logic only. They cannot demonstrate recognition of a real sail, eye or hull. The two groups share the image generator and are too small to estimate performance on new films.

Require all positives accepted, all faults detected and zero unresolved controls. Keep motion and ordering counts separate from real footage. No automatic promotion follows a successful control run. Real footage needs independent validation including occlusion, perspective changes, rotation out of plane and natural brass reflections.

## Workstation outcome

All three 20 s drafts were checked again. After collection a stale module import interrupted scoring. The saved hashes, timeline coverage, shot records and model digest were checked before resuming with the same replies in a fresh process. The replay used 1,348 vision questions. No source footage or selection changed.

| Draft | Vision and measurement | Tracking alone | Usable landmarks | Main finding                                                                                                    |
| ----- | ---------------------: | -------------: | ---------------: | --------------------------------------------------------------------------------------------------------------- |
| A     |                300.3 s |         142 ms |             0/40 | Continuity failed.                                                                                              |
| B     |                338.5 s |         136 ms |             1/41 | At 13.75 s there is no reliable visible eye-to-lens gap. The hull at 14 and 14.5 s cannot settle first contact. |
| C     |                310.6 s |         123 ms |             0/33 | Early hull at 6.75 s. Cuffs not comparable at frames 213 and 215.                                               |

None supports a three-frame measurement. All three extension results stay inconclusive. The generator reported 1.21 GiB for each replay, missing the separate inference process. Device sampling started part way through B (10.31 GiB observed) and covered C (10.32 GiB). A has no reliable device peak. Some studio tests ran concurrently. Costs are approximate. The workstation command now samples NVIDIA directly.

In the first experiment geometry alone correctly classified 8/8 in each group. The local model repeatedly reported constant spacing during visible extension. Conflicting and unsupported answers stayed inconclusive. The four timing tests passed in both groups.

For the second experiment (`relative-motion@2`), the vision model identifies a whole tube and two transverse bands separately in each frame. It never estimates displacement. An independent check fits a minimum-area rectangle to bright brass pixels in the full frame. Its aspect ratio must confirm the direction of changing joint spacing, increasing or decreasing by at least 0.64 overall and 0.12 per step. A stable span has range at most 0.3. A missing end, ambiguous band, unstable geometry or disagreement blocks the decision. Use only for full views against an uncluttered background. No previously conflicted sample is reversed.

The second protocol uses new inputs with different proportions, placement, rotation, lighting, backgrounds and sampling times (3, 11, 20 and 1, 9, 22). Locked thresholds and answers precede validation. Development must pass before the untouched group runs. Inspect `paired-development.json` and `paired-holdout.json`. The older `motion.json` describes the first experiment.

| Rule and group | Detected faults | Accepted positives | Misses | False alarms | Unresolved faults | Unresolved positives |   Time | Peak device |
| -------------- | --------------: | -----------------: | -----: | -----------: | ----------------: | -------------------: | -----: | ----------: |
| 1 development  |             4/9 |                1/3 |      0 |            0 |                 5 |                    2 | 24.0 s |    9.51 GiB |
| 1 holdout      |             7/9 |                1/3 |      0 |            0 |                 2 |                    2 | 24.0 s |    9.51 GiB |
| 2 development  |             9/9 |                3/3 |      0 |            0 |                 0 |                    0 | 19.7 s |    9.51 GiB |
| 2 holdout      |             9/9 |                3/3 |      0 |            0 |                 0 |                    0 | 20.7 s |    9.52 GiB |

The second result supports trying [isolated development shots for #103](isolated-shots.md). Both sets of artificial controls use simple cylinders. They leave skin, similarly coloured scenery, reflections, changed perspective and obscured joints unqualified. A successful timestamp comparison is no evidence that an eye, sail or early hull will be found in genuine footage.
