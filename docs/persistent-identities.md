# Keep a subject recognisable across cuts

[Issue #105](https://github.com/barnabyg/filmMaker/issues/105) extends the studio's continuity facts. The subject name identifies one person, place or object within the storyboard. Use the same spelling throughout. Case and leading or trailing spaces are ignored. Keep internal spacing consistent. Give distinct props distinct names and distinguishing details.

| Subject    | Fixed attribute  | Example                                           | Track separately                |
| ---------- | ---------------- | ------------------------------------------------- | ------------------------------- |
| Red box    | prop identity    | rectangular red lacquer with a single brass clasp | owner, lid, lining once visible |
| Watchmaker | person identity  | white beard, angular face                         | costume, position               |
| Counter    | setting identity | oak worktop against a cream wall                  | objects on the worktop          |

The planner can inherit earlier facts when a subject returns. Leave all its facts out of an unrelated cutaway. An edit to the identity must agree across all appearances. A new angle never changes the identifying details. A handover changes the owner on the object. An unexplained new owner, duplicate count or conflicting identity blocks the plan. Only marked facts in new plans use identity rules. Legacy boards keep free-form facts, even if their names happen to match. Replan to generate new references.

## Try it in the studio

Use the [Windows setup](dedicated-comfyui.md), the configured local planner, a free GPU and the [local review models](visual-review.md). From the repository root run

```powershell
pwsh -File ./scripts/start-studio.ps1 -WithReview
```

1. Create an empty project. In **Create**, keep H3 and set the target to 20 seconds. Try “A courier offers a closed rectangular red lacquer box with a brass clasp. A watchmaker takes the box, opens it and finds a pocket watch on dark blue velvet.”
2. Open **Planning options**, enable **Create missing references with Wan** and choose **Plan timed beats**. This generates stills. Check the reference library. The handover should use the closed exterior. Neither the lining nor watch belongs in an earlier picture. The discovery needs a separate image. A rejected generated image can get one replacement. An uncertain comparison pauses planning. Keep the evidence and clarify the brief before retrying.
3. If the proposal passes, apply it, save and reopen. Inspect continuity and the assigned pictures. Change the owner in a later shot without a transfer or explanation. Expect a continuity warning. Undo the change. For an existing playable cut use **Review & export → Inspect picture** to compare the planned values with observations and their timecodes.

H3 accepts at most one Character and one Setting. The studio uses the principal portrait and combines visible props with the setting in a still life. Opening state determines the picture. A change of hands alone can reuse it. A compact telescope and its extended form need separate images. A second person can be described in the prompt. Each generated variant is checked against the first image of its prop. Different images can still drift in their proportions and fittings. No previous video is sent to a generator.

Inspection uses the first, middle and last sampled views of a shot. For comparisons it adds the middle sample from the first appearance, including across cuts. It asks two questions of the same local model per check. This is corroboration from one model. Hidden details, disagreement and incomplete answers can leave the result inconclusive. A confirmed contradiction fails review. A pass only covers sampled views. It cannot certify the whole interval, the mechanism of a movement or the identity of an unseen owner.

## Replay without rendering

The development study needs the original private courier, pirate and H3 pair archives and the two saved box images from the initial trial. Use the same workstation prerequisites. From the repository root run

```powershell
pwsh -File ./scripts/start-studio.ps1 -Reliability IdentityReplay
```

The launcher starts local services. Replay verifies archived image and video hashes, evaluates the same frames and compares the saved stills without submitting generation jobs. It prints a new private directory under `projects/identity`. Read `plan.json` for the input versions, file hashes and frame numbers, individual reports for the raw answers, and `report.json` for timings, sampled device memory and the always-false qualification flag. Keep these directories local. Missing archives stop the replay.

The separate **Identity** mode rechecks the existing footage before submitting at most two new 960 × 544 Wan stills and zero videos. It records the prompts, graphs, seeds and image hashes. It does not replace the pinned replay inputs. The overlays on historical footage are proposed designs, including the clasp, blue lining and telescope bands. They are not ground truth about the earlier brief.

## Development evidence

The first recorded scoring replay left 14 of 15 joins inconclusive. With the original footage and two new stills the initial identity study took 166.60 s, including 103.36 s for generation and 9.71 s for still checks. Peak sampled device use was 23.21 GiB. The initial screen accepted the pair despite differences in clasp geometry. Another replay took 61.54 s with no generation. It highlighted truncated answers and the risk of treating an unseen clasp as a substitution.

A separate local Qwen4 planning run on the original 20-second courier brief took 51.79 s with simulated images. It planned five shots in eight calls without retries. The initial plan requested six stills because two inserts described the hand positions and lid movement. Replaying the same saved response after the fix requested four unique pictures, two portraits, one closed exterior across four shots and one open box for the discovery. This measures reference selection only.

The development replay with `identity@3` and Qwen3-VL 4B took 78.03 s, with 10.21 GiB peak sampled device use. It used the saved footage and both existing stills. No new videos were made.

| Evidence                 | Pass | Fail | Inconclusive |
| ------------------------ | ---: | ---: | -----------: |
| Courier                  |    7 |    1 |           16 |
| Pirate telescope         |    3 |    0 |            0 |
| Lamp draft               |    3 |    0 |            0 |
| Lamp final               |    2 |    0 |            1 |
| Box reference comparison |    0 |    0 |            1 |

Both questions identified a watch in shot 3 before the planned reveal in shot 4. The model could not establish the handover or lining colour. The clasp comparison also remained unresolved. The telescope samples supported the planned appearance, quantity and length change. The final lamp switch remained uncertain. Rechecking all 34 saved answer pairs offline with `identity@4` preserved the results after tightening count checks and the interpretation of negative sightings. The final `identity-study@4` replay reproduced all 34 verdicts in 62.75 s with 9.51 GiB peak sampled device use and no new renders. The parked bicycle, alternate viewpoints, substitutions, duplicate props, restart, selective repair and final reference reuse have controlled studio coverage. These tests do not establish live film continuity. The [revised delivery decision](adr/0002-use-demonstrated-capabilities.md) keeps these uncertainties as creative observations for #88 and #89.
