# Inspect a cut locally

For boards with [persistent identities](persistent-identities.md), inspection also reports planned and observed details for recurring people, settings and props, plus any protected discovery.

From the repository root in PowerShell 7, with the [Windows prerequisites](../README.md#check-the-studio-prerequisites), the dedicated filmMaker generator configured and a project containing a playable draft or finished film, launch with one command.

```powershell
pwsh -File ./scripts/start-studio.ps1 -WithComfyUI
```

Open the project at [the local studio](http://127.0.0.1:4173), then **Review & export → Inspect picture**. With no vision model configured, expect **Needs attention** and a strip of frames for each shot. Click a timecode to pause the current player on that frame. Times are minutes, seconds and frames from the beginning of this cut. Compare the last image of one shot to the first of the next. Change a source offset, wait for the new cut and inspect again. The old report disappears. Inspection never schedules a retake or approves a final.

FFmpeg reads the assembled MP4, including the applied offsets, trims, framing and rate conversion. It samples the opening, quarter, middle, three-quarter and closing frames, then adds up to four frames around the largest within-shot change in a 16 × 10 brightness grid. Tiny actions can be missed and a lighting change or a camera move can dominate. Review the moving footage too. A failed frame decode is a technical problem. A successful decode says nothing about whether an action happened.

The motion check flags a nearly still shot when all 160 grid cells remain within two brightness levels of the opening image throughout the shot, on a scale of 0 to 255. It also compares the two frames at each join. This evidence helps the evaluator check whether a planned movement or transition happened. It cannot establish identity or rule out small or colour-only changes. A planned hold may be correct.

`picture@5` asks a separate question about the last two samples before a cut and the first two after it. It checks appearance, fittings, state and ownership while allowing a new camera angle. Missing evidence, conflicting assessments or a subject obscured across the cut leave the join inconclusive. A change of view alone cannot establish a failed handover. The downloadable assessment keeps the comparison and the original findings when reconciliation changed a verdict. See [saved scoring results](scoring-replay.md).

## Check screen order and gaze

For a stable H3 two-shot with a saved screen order, **Inspect picture** compares each sampled frame with the plan. Read the names from the viewer’s left to right. The local observer gets one frame at a time with the Cast names, appearances and costumes, without the planned order. The report also compares the outgoing and incoming frames of adjacent shots with the same planned pair. A planned camera reversal changes the expected order at the cut. A one-shot reversal changes it back on return. A steady join can still have two failed shots if both show the pair reversed.

For an exchange of places, compare the first frame with the opening order and the last frame with the closing order. Either arrangement can appear between them until the new order is seen. A later swap back is flagged. Unreadable samples stay inconclusive. Sampled positions alone cannot prove how people moved between frames.

For mutual attention, **Gaze** shows each visible person’s expected eyeline and observed direction separately. A single needs only the person in view. Inserts, planned exchanges and explicit glances away have no default gaze check. A clear order can still have an inconclusive eyeline if the eyes are hidden. The visual report includes these findings with their frame numbers.

Choose a finding’s timecode to pause on the evidence. Hidden people, uncertain identities, invalid answers and unavailable evaluation leave the relevant check inconclusive. Review the frames manually, compare takes, trim or mark a shot for a retake. The score is advisory. Inspection cannot mirror a shot, submit a render or approve a selection.

After changing the plan or framing, save the storyboard and inspect again. The shots, timing and profiles must still match the cut. Comparing an existing cut with a newer saved plan leaves the original delivery record intact. The downloaded report includes the reviewed revision, framing, sampled orders and both boundary timecodes as frame numbers.

## Optional evaluator

Use a **trusted, offline** Ollama server bound to `127.0.0.1` on this PC. Disable cloud features in the server process with `OLLAMA_NO_CLOUD=1`, restart it and verify the [local-only setting](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features) before use. Keep this instance dedicated to review. Use installed local weights that support multiple images and structured JSON output. Leave them unloaded until review. The studio does not install or pull models. Text-only KoboldCpp is insufficient.

Set `FILMMAKER_VISION_MODEL` to the exact local `name:tag` from the server's inventory in the studio's environment before running the same command. `FILMMAKER_VISION_PORT` defaults to `11434`. Leave the model unset to disable inference. Only numeric loopback connections are used, without proxies or redirects. The studio checks model metadata and refuses cloud names, remote models and missing vision capability. The server itself must be trusted to process requests locally.

The studio reserves its render slot, checks that Ollama is idle, hands off managed Qwen and asks the idle dedicated generator to release memory. It requires reported free GPU memory of at least the model size plus 2 GiB. This is an estimate and does not guarantee that the context will fit. Each call includes the current planned action, state and ordered JPEG samples, plus the previous plan and closing frame when available. The evaluator is asked to respect intentional discontinuities. The primary assessment must cite a sampled frame for the action and one of the two boundary frames for each join. The follow-up can cite any of its nearby samples. The studio requests [model unloading](https://docs.ollama.com/faq#how-do-i-keep-a-model-loaded-in-memory-or-make-it-unload-immediately) on success or failure and checks residency. If unavailable, inspect manually.

## Read the score

The studio scores each shot and each join. A **Pass** requires a consistent finding for every event. A supported discrepancy gives **Fail** even with other events marked **Inconclusive**. If there are no failures but evidence is uncertain, the overall result is **Inconclusive**. Failures and uncertainty show **Needs attention**. A malformed reply, invalid frame citation or unavailable service leaves the picture inconclusive. The studio still displays any decoded samples. A successful render or decode cannot earn a passing score.

With a local model configured, inspect a cut with a person moving between rooms. Click the timecode where the movement ends and compare it with the next opening frame. A supported direction reversal should show a failure at the relevant shot or join. A planned angle change preserving direction should pass when clearly visible. The studio shows finding counts. If evaluation stops partway through a cut, earlier validated findings survive. An interrupted review or an unload error prevents an overall pass. Review unclear cases if they matter for the next edit.

**Download visual report** saves the plan, continuity intent, cut, revision, take IDs, frame rate, frame numbers, score and observations in local JSON. The versioned evaluator identifier combines the picture check version, model tag and installed digest for validated results. Reports omit the images and may contain private story details. Keep each report with the corresponding MP4. Scores are advisory and never approve or replace a take.

## Known-answer controls

Run the [local calibration procedure](calibration.md) after setting up the evaluator above. From the repository root, use PowerShell 7.

```powershell
npm.cmd run qualify:review -- picture
```

Each case has a fixed pair of original diagrams with identical plans. The model sees only plans and sampled frames. Each shot lasts two seconds at 24 fps, 512 × 288. The last two cases test the join between two shots.

| Event     | Expected pass                                             | Deliberate failure                               |
| --------- | --------------------------------------------------------- | ------------------------------------------------ |
| Telescope | Nested sections slide out, more than doubling the length  | The telescope remains short                      |
| Entrance  | A person crosses from the grass on the left into the room | The person walks outside instead                 |
| Lamp      | A dark lamp lights up and stays bright                    | The lamp stays dark                              |
| Identity  | The red coat, hat and face remain consistent              | A different person in blue replaces the original |
| Time jump | A planned cut changes day to night                        | The next view stays in daylight                  |

Report missed errors, false alarms and unresolved cases separately. A browser test with scripted responses exercises the scoring and review interface only. Real model performance on these simple diagrams can differ from performance on generated footage. Repeat calibration after changing the model, prompts, frame sampling or checks.
