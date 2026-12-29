# Plan with the capabilities of the installed models

## Decision

filmMaker should make the best short film it can from one scenario with the tools available. Explore what each workflow can express, use its strengths when planning, and document the limits. Stop an investigation when further work would amount to compensating for a generator or review model.

This is the design direction for [spec #70](https://github.com/barnabyg/filmMaker/issues/70). The [first-cut modes](../../README.md#make-a-first-cut-from-a-scenario) implement this approach. The separate [Automatic path](../automatic.md) retains stricter review gates. This decision does not qualify any workflow for Automatic.

## Why

- The [H3 pairs](../h3-pairs-3090.md) kept seeds and inputs fixed across resolutions. Framing and timing still changed.
- The [isolated shots](../isolated-shots.md) yielded one complete pass in six. A different framing fraction made little visible difference. Further tuning a detector for a single brass telescope would tell us little about the next film.
- The [scoring replay](../scoring-replay.md) left 14 of 15 picture joins inconclusive. In the [courier recut](../action-intervals.md), the reviewer gave two views equal visibility even though the later view showed the watch more clearly. Repeating that judgement cannot establish which cut is better.

## Where filmMaker has control

| Situation                                                                                                | Decision                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| A requested action, line or camera view disappears between the brief, storyboard and submitted inputs.   | Fix the planning or compilation defect. Keep the user's intent, shot order and locks.                                                                |
| The filmmaker leaves the camera choice open.                                                             | Use a simple view that shows the beat. Follow the [workflow guidance](../camera-directions.md). Give a handover room for both hands and the object.  |
| An explicit view or action is difficult to generate.                                                     | Preserve it and report known limits. Never silently rewrite an extension as a lift, drop a line or change the ending to improve a score.             |
| The intended inputs reached the model, but the output drifted or the reviewer cannot tell what happened. | Keep the take. Report the discrepancy or uncertainty with the available evidence. Leave comparison, trimming and selective retakes to the filmmaker. |
| A workflow cannot accept a required input, a job is unsafe to repeat or the export is broken.            | Stop at the relevant technical boundary, explain what failed and protect previous work.                                                              |

Use the [versioned workflows](0001-own-comfyui-workflows.md). A new profile or model can justify a fresh, bounded observation. Do not add story-specific detectors, compensating generation passes, video-to-video, repeated scoring until agreement or automatic retries driven by creative judgement. A failed transfer of an asset, a duplicate submission or a lost selection is an engineering defect worth fixing.

## What counts as delivery

Aim for an editable 20–60 second cut from a single prompt. Keep a draft for economical review, an explicitly approved final pass and an unattended direct final as separate choices. Direct final is a request to spend the final render cost up front. It has no draft to promote. Only the filmmaker can approve a reviewed selection. A retained seed records an input and carries no guarantee about the result.

For completed work, show the technical result alongside any creative observations.

- **Verified** means the requested cut passed technical checks. State what was checked and whether optional review ran. Artistic fidelity is never certified.
- **Completed with warnings** means the cut passed those same checks and has reported discrepancies, inconclusive findings or an unavailable requested review. Preserve clear negative observations as well as unknowns.
- **Failed** means there is no valid delivery for this request. Keep earlier cuts playable. Pauses, cancellation and waiting for approval remain distinct.

Check the saved plan, references, selected takes and intervals, workflow support and spending limits before submission where applicable. Check the actual MP4 for decode, required streams, frame rate, dimensions and duration within one output frame. A missing required audio stream is a technical failure. Whether the watch ticks or the right person speaks is a creative observation.

Optional local review provides timecoded advice where possible. It cannot choose a take, block delivery, spend the retry budget or authorise the next pass. No routine score sheets. Preserve the existing qualified Automatic path and its safeguards separately. No live combination has qualified.

## Shared Cast shots

The [two-portrait preflight](../cast-preflight.md) found no suitable versioned graph and installed weights. Keep composition unavailable until a bounded trial demonstrates both identities in the still and the moving shot. Accept a supplied Wan opening, or send up to two distinct portraits and one optional setting directly to H3 for video. Describe additional people in text. Never try a prompt-only still to resolve a portrait conflict.

## Evidence to collect next

1. [Record camera capabilities](https://github.com/barnabyg/filmMaker/issues/110) and [preserve camera intent](https://github.com/barnabyg/filmMaker/issues/111) through the actual inputs.
2. [Deliver unattended direct finals](https://github.com/barnabyg/filmMaker/issues/112) with advisory review. Verify recovery and technical failures using controlled studio tests.
3. Demonstrate the [20-second pirate](https://github.com/barnabyg/filmMaker/issues/88) with one explicit approval. Then run the [40-second cyclist and 60-second courier](https://github.com/barnabyg/filmMaker/issues/89) as unattended direct finals. Record elapsed time, peak memory, generated versus delivered seconds, interventions and visible limitations. Report delivery and story outcomes separately.

The earlier trials retain their original verdicts. No past failure becomes a pass under the new criteria.
