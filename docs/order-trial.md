# H3 screen order trial

[Issue 208](https://github.com/barnabyg/filmMaker/issues/208) measures what happened in generated footage. The [controlled tests](../tests/order-trial.spec.ts) check the experiment itself. Neither set of results qualifies Automatic or establishes general generator reliability.

## Frozen comparison

The [plan](../qualification/order-trial.ts) uses two illustrated adults at a station. [Alice](../examples/cast/alice.png) is always picture 1, [Bob](../examples/cast/bob.png) picture 2. Alice asks “Ready for the train?” in the wide shot. Bob replies “Yes, it is nearly here.” in the medium. No voice recordings, Setting, continuation, musical accompaniment or additional images are requested. Both people must remain visible.

| Seed             | Intended person on viewer’s left |
| ---------------- | -------------------------------- |
| 3418, 3420, 3422 | Alice                            |
| 3419, 3421, 3423 | Bob                              |

For each seed render wide, medium, then repeat wide, medium with the new directions. Each shot uses that seed. This compares two instructions for the same illustrated pair and scene. It cannot separate the effects of position and gaze.

- **Baseline** at `4e901e5` has explicit screen positions for the wide shot only. Running the same input builder against that revision’s archived `shared` and `profiles` reproduced all twelve baseline prompts byte for byte.
- **Candidate** at `9cdeff7` uses the same explicit opening and inherited medium order, plus face-to-face gaze in both. The [Cast compiler](../shared/cast.ts) adds the directions. The experiment submits those compiled prompts through Studio test renders, bypassing the planner.
- Both use [h3-ref2va@1](../profiles/h3-ref2va-v1.json) at 512 × 288, 243 frames at 24 fps (10.125 s), 20 steps. The runner compares each ComfyUI history graph and the uploaded portrait bytes to the expected inputs, checks the native media and stores the MP4 digest. Elapsed cost runs from requesting the take through Studio reporting ready, including staging and collection.

The previous [two-portrait footage](cast-preflight.md) has a different action and seed. No matching takes or existing Alice and Bob singles were found. Eyeline accuracy in singles remains unmeasured.

## Launch and replay

Use PowerShell 7 in the repository root with Node 24.24+, npm, FFmpeg, FFprobe, the checkout’s example portraits and an idle [dedicated generator](dedicated-comfyui.md#start-the-services-separately) serving port 8189. A fresh run spends up to 24 takes on the local GPU. Use existing evidence for repeat reviews.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'; npm.cmd ci && node qualification/order-render.ts && node qualification/order-replay.ts blind
```

The runner creates `projects/order-208` exclusively and refuses to overwrite a previous run. Stop on missing capability, failed validation or persistent unusability. Two successive joins with a black outgoing or incoming frame stop further submissions. FFmpeg’s blackframe filter marks a frame when at least 98% of pixels are below luma 32. A negative detection cannot establish visibility. Interrupted runs retain their manifest, requests and any completed evidence. Do not repeat a submitted job to complete an interrupted set.

Give the scorer **only** `review.html`. This self-contained local page shuffles joins and removes embedded prompt metadata from copies of both clips. Keep `key.json`, the manifest and the numbered originals private until scoring ends. Score the pictures alone. Ignore voices. Watch each clip in full and record identity loss, changes of places within that clip and any unjudgeable frames separately. A change across the cut belongs only in the still-frame answers. Use unknown if unclear. On the stills identify the person on the left at source frames 242 and 0 only when both identities are clear. Choose **Save scores** and retain the resulting JSON.

After generation, keep ComfyUI idle and start the installed [offline vision server](calibration.md#windows-profile) with the exact local model below. Evaluate existing evidence once. The observer receives portrait descriptions and individual sampled images without planned positions. This uses the production screen order checks over the full takes. It omits other picture and sound checks.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'
$env:FILMMAKER_VISION_MODEL = 'qwen3-vl:4b-instruct'
$env:FILMMAKER_VISION_PORT = '11435'
node qualification/order-replay.ts evaluate projects/order-208
node qualification/order-replay.ts report projects/order-208 "$HOME/Downloads/scores.json"
```

Use `blind` on saved numbered evidence only if a review package has not been created. Use `report` without the scores path to count generated takes and machine verdicts before a human has responded. Neither command submits renders. Machine reports are retained and reused. A missing report counts as inconclusive.

## Reading the totals

- A complete join needs both clips. A paired seed needs both joins. Count human classifications against scored joins and clip observations against twice that number. Missing ballots contribute no observations. Unknown or black boundary frames cannot establish a match.
- `planned` counts two correct boundary orders. `bothReversed` counts two consistently wrong orders. `reversals` counts a change across the join. A stable join alone cannot establish both shots matched the plan.
- False alarms are machine reversals among definite human-stable joins with a definite machine verdict (`negatives`). Misses are machine passes among definite human reversals with a definite verdict (`positives`). Keep machine inconclusives separate. A zero denominator means no comparison.
- `boundaries` counts each machine order against the planned side at the cut and records agreement with a definite human identification. `withinShot` treats both orders observed at different samples as a possible swap. It requires at least two clear samples, no unknown samples and no detected black frames to report stable order. Compare its false alarms and misses with clear human responses about changes within a shot. Samples can miss brief changes. Unknown identity cannot establish identity loss.

## Local run on 1 January 2027

The Windows installation at `C:/ai/ComfyUI_windows_portable` ran ComfyUI 0.48.0 and PyTorch 2.14.1+cu130 on a 24 GiB RTX 3090. Node 24.24.0 drove the trial. All 24 submissions matched the frozen prompts, seeds and ordered portraits. Both arms produced 12/12 decodable MP4s, 121.5 seconds each in aggregate. The black-frame scan flagged 0/2916 frames in each arm. Total request-to-ready time was 1,885.276 s for baseline and 1,897.438 s for candidate, or 3,782.714 s combined. This excludes review and measures elapsed time, without an electricity or financial estimate.

The local folder `projects/order-208` contains `manifest.json` with all exact prompts, settings, hashes, environment and revisions. Each numbered JSON holds the actual take, resolved graph, elapsed milliseconds, black frame indices and MP4 digest. The corresponding `*-request.json` records the request time. The numbered media and the answer key stay local. Reproduce the frozen prompt list alone with no rendering from the root.

```powershell
node --input-type=module -e 'import {plan,validate} from "./qualification/order-trial.ts"; const clips=plan(); validate(clips); console.log(JSON.stringify(clips,null,2))'
```

### Machine review

The local Qwen3-VL 4B Instruct digest was `84f7ed8042fa7cdbd902f7dcb7d0370e032095047cc3244179f263b77b5bc318`. Each `evaluation-*.json` contains the sampled JPEGs, raw observations, order findings and join verdict.

Each entry below names the person the evaluator placed on the left, in outgoing / incoming order. A question mark means inconclusive.

| Seed | Baseline      | Candidate     |
| ---- | ------------- | ------------- |
| 3418 | Alice / ?     | Alice / ?     |
| 3419 | ? / ?         | Bob / Bob     |
| 3420 | Alice / Alice | Alice / Alice |
| 3421 | Bob / Bob     | ? / Bob       |
| 3422 | Alice / Alice | Alice / Alice |
| 3423 | Bob / Alice   | Bob / ?       |

| Evaluator result                          | Baseline | Candidate |
| ----------------------------------------- | -------- | --------- |
| Boundary frames matching plan             | 8/12     | 9/12      |
| Boundary frames reversed                  | 1/12     | 0/12      |
| Boundary frames inconclusive              | 3/12     | 3/12      |
| Joins maintaining order                   | 3/6      | 3/6       |
| Joins changing order                      | 1/6      | 0/6       |
| Joins inconclusive                        | 2/6      | 3/6       |
| Clips with a sampled swap                 | 0/12     | 0/12      |
| Clips with inconclusive within-shot order | 6/12     | 7/12      |

### Human review

The reviewer scored all 12 shuffled joins with no unknowns. Both boundary frames matched the intended order in **5/6 baseline joins and 6/6 candidate joins**. Only seed 3423 differed. Bob was on the left at the end of both wide shots. The baseline medium opened with Alice on the left, while the candidate medium opened with Bob on the left.

Across all 24 clips the reviewer saw no swaps within a clip, identity loss or unjudgeable frames. The reviewer found the voices hard to distinguish. The trial used no voice references and excluded speaker attribution, so these results say nothing about who delivered each line.

### Machine comparison with human scores

| Comparison                            | Baseline | Candidate |
| ------------------------------------- | -------- | --------- |
| Agreement on resolved boundary frames | 9/9      | 9/9       |
| Inconclusive boundary frames          | 3/12     | 3/12      |
| False alarms on stable joins          | 0/3      | 0/3       |
| Missed reversals across the cut       | 0/1      | —         |
| Inconclusive joins                    | 2/6      | 3/6       |
| False alarms on stable clips          | 0/6      | 0/5       |
| Missed swaps within a clip            | —        | —         |
| Inconclusive clips                    | 6/12     | 7/12      |

A dash means there were no positive human cases to test. The machine caught the single baseline reversal but could not resolve the candidate join for that seed. With just one differing pair in one illustrated scene, fixed speaker order and three seeds per opening arrangement, this trial cannot establish a reliable improvement or estimate how often the machine misses reversals.
