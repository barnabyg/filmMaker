# Qualify a 20-second pirate film

This page records the original trial and its existing driver. The [revised delivery criteria](adr/0002-use-demonstrated-capabilities.md#what-counts-as-delivery) keep the explicit approval and treat creative observations as advice. The driver still enforces the original checks.

[Issue #88](https://github.com/barnabyg/filmMaker/issues/88) checks one prompt, automated evidence and one explicit decision to produce the final. It does not enable unattended promotion. The [paired study](h3-pairs-3090.md) did not establish that a successful draft predicts the final.

See the [persistent identity study](persistent-identities.md) for the separate replay of the telescope and courier evidence.

## Prepare the workstation

Use PowerShell 7 from the repository root on Windows 11. Install Node 24.24 or later, Chrome, FFmpeg and FFprobe. Install project dependencies once with `npm.cmd ci`. Reserve the RTX 3090 with 24 GiB of VRAM. Use the configured dedicated installation with ComfyUI 0.48.0 and the [Wan text and H3 weights](dedicated-comfyui.md#copy-the-weights). Leave the queue idle on loopback port 8189. This trial used the operator-selected `C:/ai/ComfyUI_windows_portable` because the D drive installation was absent.

Install KoboldCpp, the Qwen4-35B-A3B-Uncensored-Q4_K_M GGUF and `qwen4-35b-a3b.kcpps` under `C:/ai/kobold`. The preset must select that local model and port 5001. Install the [offline evaluators](calibration.md). Leave ports 5001 and 11435 free. The launcher starts the local services and shuts down the ones it owns.

## Check a reveal without making video

Use the workstation prerequisites above. From the repository root in PowerShell 7, launch the studio with local review.

```powershell
./run.bat -WithReview
```

In a new project choose **Plan from a brief**, enter the 20-second scenario below, check **Create missing references with Wan** and choose **Plan timed beats**. This makes stills only. Expect a proposal with the clue before the reveal, or a specific blocking reason. Check the proposed pictures and the direction the captain is facing. A second example is “A courier hands a watchmaker a red box and leaves. The watchmaker opens it and finds a pocket watch.” The watch should stay out of earlier backgrounds.

[Issue #96](https://github.com/barnabyg/filmMaker/issues/96) covers **Make first cut** and timed proposals with automatic references. The planner recognises common English discovery verbs such as “spots”, “sees” and “finds”. It names one protected discovery and its first permitted shot, then specifies the required action, optional details and viewpoint per shot. The prompt check covers camera direction, subject descriptions, action, background and appended continuity. It allows one correction of affected prompts. Implicit discoveries, multiple independent reveals, other languages and manually edited shots can escape these checks.

The local vision model checks the actual setting and opening images against their descriptions. Before the reveal it also checks for the protected subject in each assigned still, including portraits and reused images. Two differently worded questions must agree and cite concrete evidence. The library records the image ID, hash, model digest, observations and verdict in `reference_checks` under `visibility@2`. A matching trailing “no objects” or “no people” in a positively identified setting can confirm an explicit exclusion. Concealment still requires independent negative observations. Earlier reports retain their original version. Images keep their original seeds and prompts. These are correlated checks from one model. They can miss small details or repeated model mistakes. They cannot establish what the generated video will show.

For **Plan timed beats** and qualified **Automatic**, a clear violation can cost one replacement seed per affected generated reference. The studio keeps the other assignments, screens the replacement and stops if that fails. It never silently replaces imported, manually catalogued or assigned storyboard images. An unavailable local vision service cannot grant clearance for these strict checks. In [Draft only, Draft and review and Direct final](../README.md#reading-the-delivery-result), reference review is optional and advisory. The same evidence can flag a problem without pausing preparation or spending a retry.

### Development evidence for #96

Offline Qwen3-VL 4B reviewed the saved 960 × 544 deck stills from #88 against the same protected feature, “a distinct hull beneath a distant sail”. It accepted the clear deck and identified the sail in the problematic still. It could not establish hull absence there. The gate therefore withheld clearance without spending a replacement. Earlier experiments with negated questions, bare answers and enlarged quadrants were unreliable. This replay used familiar images and an isolated test queue. It demonstrates a pause, not a confirmed detection or an independent qualification. Controlled studio tests exercise the clear failure, fresh-seed replacement, restart and exhaustion paths. The original #88 result below remains unchanged.

In a separate text-only probe, local Qwen4 planned four five-second shots from the original scenario with simulated image services. Earlier attempts exposed invalid H3 assignments, a conflicting start state, an extra adjacent shot and false alarms about H3 shot numbering. The last plan staged the captain turning toward the sail, extending the telescope below his face and looking before the ship appeared. The continuity text also began extension during the sighting and the last shot still combined looking and revealing. Use these cases when testing [#97](https://github.com/barnabyg/filmMaker/issues/97). No video was submitted.

### Check physical changes before generation

Use the same **Plan timed beats** command and automatic reference option above. [#97](https://github.com/barnabyg/filmMaker/issues/97) also runs in **Make first cut**. Expect the captain to spot the clue, a steady view of the compact telescope lengthening below the face, a separate look through it, then a view of the ship. In the courier example check that the handover precedes departure, opening and discovery. In “A 40-second film. At dusk a cyclist parks outside a signal box, enters, lights a lamp and looks back at the bicycle.” check that the lamp stays lit and the bicycle stays outside.

The planner first proposes an ordered sequence. Each moment needs one feasible shot. A visible change gets at least two seconds, with half a second on either side for the initial and final states. Other actions need at least one second. Profile minima can be longer. The studio checks the state change, preserves locks and verifies the actual prompts against the original sequence, camera, sightline, dialogue and visible intervals. It allows one correction per structured stage and one round of prompt repairs. An unresolved plan stops before video. Later trims or offsets that cut into a planned change require replanning. Existing boards without planned intervals remain editable. Manually assigned reference workflows keep their earlier planning path.

The proposal shows the estimated source duration for one complete pass using each workflow’s generated frame count. Four five-second H3 shots estimate 40.5 s of footage, the same as the four measured takes in #88. Five four-second shots estimate 50.625 s. Neither estimate includes retries, reuse, stills or evaluation. Extra cuts can improve readability at a real cost. The planner and verifier use the same model and can share a mistake. A proposed motion still needs checking on the exported frames.

Four local Qwen4 planning probes with simulated still generation and image review stopped before video. Earlier attempts replaced the discovery with a reaction, omitted a required reference or brought the telescope to the eye too early. The last proposed five four-second H3 shots in the intended order, an estimated 50.625 s of source. The prompt verifier still questioned the use shot after the single repair, so the studio withheld the proposal. No actual generation cost or success rate can be inferred from these probes.

For changes to the verifier and the repeatable 12-trial text-only test, see [timed planning reliability](planning-reliability.md). A planning pass alone cannot qualify motion.

## Run the study

Use this command in the repository root. It creates an isolated library, starts real generation and scores the draft. Allow the command to finish.

```powershell
pwsh -File ./scripts/start-studio.ps1 -Pirate
```

The studio receives only the following scenario with **Draft and review** selected.

> A 20-second film. A pirate captain at the wheel spots a sail, extends a brass telescope and sees another ship.

Chrome closes after **Make first cut** starts. The studio continues working. A new browser opens the saved cut, plays it and downloads the export. Expect a 512 × 288 draft at 24 fps with sound, within one frame of 480 frames. The driver checks all project takes before approval. No final job is allowed during this phase.

The command prints a private study directory under `projects/pirate`. Keep the evidence and footage there. Use that directory for any subsequent action.

## Read the result

- `draft.json` and `final.json` record the saved selection, generator submissions, seeds, ordered image hashes, times, sampled peak VRAM, media and failures. A successful export awaits an independent score. Both exports must play in Chrome and have a decoded audio peak above −50 dBFS.
- `draft-score.json` and `final-score.json` contain separate evaluations of the actual exports. Check the overall verdict and the lists of failed and unresolved checks. The shot plan and join assessments use [picture review](evaluator-reliability.md). A positive plan assessment cannot overrule a failing event. Critical audio includes track and join problems. Background ambience is incidental. Levels alone cannot verify the identity of a sound.
- The [temporal review](temporal-review.md) checks multiple views of the captain, clothing, hands and tool when applicable. It distinguishes a deliberate detail shot from a required face. It checks the sighting, relative motion of sections within the planned interval, contact at the eye and the first appearance of a distinct ship. Samples can miss brief events. Missing or conflicting evidence can block approval.
- `study.json` separates attempts and records measured time including evaluation, interventions, peak sampled device memory and unique generated video seconds. Reused takes count once. The draft has its own export length. Only an exported final contributes delivered seconds. Time to a usable film remains unknown until the final passes with complete costs. Active time excludes waiting for approval, service setup, debugging and idle time. Keep separate failed study directories when totalling a campaign.

To recheck a saved draft without generating footage, use the same setup and supply the original study directory.

```powershell
pwsh -File ./scripts/start-studio.ps1 -ReplayPirate (Read-Host 'Saved study directory')
```

This writes a separate `replay-<id>/draft-score.json`. It cannot overwrite the original score, change the selection or authorize a final. The current `pirate@4` checks face visibility before accepting identity evidence. Historical results remain readable. Only studies scored with the current rules can be repaired or approved.

## Continue only on the evidence

**Pass.** Once the filmmaker explicitly approves this selection, use the following command. Supplying the study directory here is the approval action. It can start expensive final renders.

```powershell
pwsh -File ./scripts/start-studio.ps1 -ApprovePirate (Read-Host 'Approved study directory')
```

The driver checks the score and film digests, the cut and the selected takes against the isolated studio. It records the approval and submits through **Render final**. It verifies the final retains the selected seeds, prompts, references and draft links, and scores the 1024 × 576 export independently at the same frame rate and duration. If interrupted during rendering, the same command can rejoin an existing approved final without sending the jobs twice. Stop if the final fails or remains unresolved.

**Inconclusive.** Pause. For genuine ambiguities only, a local `draft-exceptions.json` can record optional review of the listed events. Watch the relevant intervals with sound. For each supported event set `seconds` to its timestamp, add a concrete `observation` and set `confirmed` to true. Record total `reviewSeconds`. Leave the file unchanged if uncertain. This counts as an intervention and preserves the original automated verdict. A subsequent successful final is reported as **reviewed exception** with no unattended time to a usable film. Explicit approval is still required. Missing evaluator services, failed checks and changed evidence cannot be cleared this way. An inconclusive final remains unqualified.

**Failure.** A failed draft cannot be approved. With complete evaluator coverage, all confirmed failures must independently identify the same editable shot. Unrelated uncertainty can remain. Failed joins, ambiguous locations, locks, pinned inputs and dependent unpinned continuations block the retake. The following command spends the single repair attempt in a copy of the stopped library, even if interrupted. It changes the seed, checks that other selections stay fixed and scores the entire new export. Any remaining uncertainty still blocks unattended success. Use the printed `repair` subdirectory for any subsequent approval. No automatic retry loop runs.

```powershell
pwsh -File ./scripts/start-studio.ps1 -RepairPirate (Read-Host 'Failed study directory')
```

If prompt writing failed before any video submission, reuse the saved outline and stills with `-RetryPirate` and the failed study directory. The driver archives the previous attempt. Earlier manual review sheets are retained for historical studies and cannot authorize a new final.

## Development replay for #88

Before the fresh run, `-Reliability Development` replayed all twelve saved clips in 151.15 s. The original pirate draft failed appearance and continuity at 14 s. The portrait-reuse draft failed reveal order at 14 s, before the first sampled look at 16 s. Extension remained inconclusive in both. This replay submitted no renders and is excluded from the fresh qualification cost.

The earlier plan combined physical extension, looking and discovering the vessel in a single ending. Guided planning now asks for distinct stages, early completion within the visible interval and a separate reveal with no premature background disclosure.

## Fresh RTX 3090 trial, 27 December 2026

**Draft failed. No approval, repair or final.** The studio generated four reference images and four H3 takes from the single prompt in a new empty library. Chrome closed during production and reopened for playback and download. The four submitted jobs matched the saved draft settings, prompts, seeds and ordered reference hashes. The same captain portrait was used in the three shots showing him. The final view used only a setting reference.

| Cut interval |       Seed | Observations                                                                                                                                                                                        |
| ------------ | ---------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0–5 s        | 1747859332 | Captain at the wheel.                                                                                                                                                                               |
| 5–9 s        | 3067471052 | A distant sail appears behind him at 6.5 s. The event check identified a hull as well at 7 s. It could not establish that he spotted the sail in the required sequence.                             |
| 9–15 s       | 4073141090 | The telescope appears to lengthen, but the comparisons did not establish relative movement of the sections. The model reported a look at 14.5 s. Contact is clearer in the last frames of the shot. |
| 15–20 s      | 1504718787 | The ship is clear in a separate point-of-view shot. The double circular mask resembles binoculars.                                                                                                  |

The original `pirate@1` report recorded 155 observations. Appearance, the independent shot and join review and critical audio passed. The reveal failed. Extension and the initial sighting remained unresolved. The event results blocked promotion despite a positive general review. The early hull is small, and the model contradicted itself at 7.5 s by answering yes while describing an indistinct hull. Do not use that sample as proof. The original appearance result was also overconfident. At 12 s it described a face despite the crop showing the torso and hands.

The 512 × 288 draft played for 20 s at 24 fps with 480 frames and an audio peak of −14.6 dBFS. The studio took 991.984 s through assembly. Scoring took 108.143 s. Together these measured phases took 1,100.127 s (18 min 20 s), excluding launch, export checks and shutdown. Peak sampled device use was 23.78 GiB. Four renders generated 40.5 s of video, or 2.025 s per draft second. There were zero operator interventions. No final seconds were delivered. The cost to reach a usable film remains unknown.

### Follow-up evaluation on the same MP4

Two diagnostic replays took 101.200 s and 109.576 s. These were development checks after inspecting the film, separate from the qualification cost. The final `pirate@2` replay independently confirmed the visible face at 2.5 and 7 s and rejected visibility at 12 s. It therefore withheld the overall appearance, traits and continuity judgements. The `hull@2` rule excluded the contradictory 7.5 s answer. The early ship at 7 s still failed. The system preserved the original study and its score.

This run cannot demonstrate the live approval or final path. Controlled studio tests exercise those steps, including a failed final after a passing draft, interrupted final recovery, separate exception review and a single-shot retake. The mixed failure and uncertainty in this trial made it ineligible for that retake. Keep #89 blocked.

## RTX 3090 draft study, 26 December 2026

**Hold for review.** The original single prompt produced a playable draft after three preparation failures. No shot prompts were edited and no images were imported. The run used the setup above with ComfyUI 0.48.0, Qwen4 and Node 24.24. The first attempt failed before any video submission. The recovered draft is the first video selection. No footage repair, human approval or final render has taken place.

| Attempt                                      | Measured time | Outcome                                                                                            |
| -------------------------------------------- | ------------: | -------------------------------------------------------------------------------------------------- |
| First launch                                 |    2 min 20 s | The opening location was missing.                                                                  |
| Fresh retry                                  |          41 s | The planner omitted a blank field for a continuity exception.                                      |
| Fresh retry                                  |    7 min 36 s | Six stills were saved. A literal action check rejected a paraphrase.                               |
| Resume from the saved outline and six stills |   12 min 15 s | Four verified H3 takes, 40.5 s of source for 20 s of draft. Peak sampled device use was 23.50 GiB. |

The attempts totalled 22 min 51 s of measured studio time, excluding diagnosis, code changes, service startup and human review. There were three operator retries across the attempts, including one recorded intervention in the recovered study. The studio saved the selection, seeds, ordered image hashes and submitted graphs locally. The 512 × 288 export has 480 frames at 24 fps. All four intervals contain stereo audio, with an overall peak of −18.6 dBFS. Listening review is pending.

| Draft interval |    H3 seed | Observations from sampled frames                                                                                            |
| -------------- | ---------: | --------------------------------------------------------------------------------------------------------------------------- |
| 0–5 s          | 4163532923 | The captain scans the horizon at the wheel.                                                                                 |
| 5–9 s          | 1203149505 | He releases one hand. A sail appears behind him while he looks ahead.                                                       |
| 9–14 s         |  177641562 | He draws the telescope and brings it to his eye. It is hard to distinguish extension from drawing out an already long tube. |
| 14–20 s        | 4242914310 | His coat changes to tan and his hair changes. A wheel spoke partly obscures the distant ship.                               |

The planner requested four different character portraits for the same captain. The studio used all four, which made the character harder to recognise across cuts.

### Fresh draft with portrait reuse

The same prompt in a new empty project produced a 20 s draft on the first attempt with zero operator interventions. The studio generated one captain portrait and one deck image. All four submissions used those same two files, verified against the saved image hashes and ComfyUI history. The planner ran again with new seeds, so other differences between the drafts cannot be attributed to portrait reuse alone.

The run took 14 min 47 s and peaked at 23.57 GiB of sampled device memory. Four H3 takes produced 40.5 s of source footage. The export has 480 frames at 512 × 288 and 24 fps, with stereo audio peaking at −22.9 dBFS. In playback order the seeds were 3378773364, 532138473, 3049682969 and 608053315. The shot lengths remained 5, 4, 5 and 6 seconds.

The captain's hat, dark coat and gloves remain consistent in sampled frames. The telescope lengthens, but the other ship appears behind the captain before he looks through it. The intended reveal still needs work. Human review with sound is pending. No repair or final render was submitted.
