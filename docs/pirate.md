# Qualify a 20-second pirate film

[Delivery criteria](adr/0002-use-demonstrated-capabilities.md#what-counts-as-delivery) separate technical delivery from observations about the story. A single explicit approval authorises rendering the selected cut. Keep every warning.

[Issue #88](https://github.com/barnabyg/filmMaker/issues/88) checks one prompt, automated evidence and one explicit decision to produce the final. It does not enable unattended promotion. The [paired study](h3-pairs-3090.md) did not establish that a successful draft predicts the final.

The [28 December delivery trial](#delivery-trial-28-december-2026) produced an approved final with creative warnings. See the [persistent identity study](persistent-identities.md) for the separate replay of the telescope and courier evidence.

## Prepare the workstation

Use PowerShell 7 from the repository root on Windows 11. Install Node 24.24+, Chrome, FFmpeg, FFprobe and dependencies (`npm.cmd ci`). Reserve the RTX 3090 with 24 GiB VRAM. Select a [dedicated ComfyUI installation](dedicated-comfyui.md) with Wan still and H3 weights in Configuration or set `FILMMAKER_COMFYUI_PORTABLE`. The launcher starts that installation on loopback port 8189 or uses the matching idle service. The library starts empty.

Install KoboldCpp, the Qwen4-35B-A3B-Uncensored-Q4_K_M GGUF and `qwen4-35b-a3b.kcpps` under `C:/ai/kobold`. The preset must select that local model and port 5001. Leave port 5001 free. [Offline evaluators](calibration.md) and port 11435 are only needed for optional review and the separate development checks below. The launcher stops services it started.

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

Run this command once. It creates a private directory under `projects/pirate`, opens the studio in Chrome and starts real generation.

```powershell
pwsh -File ./scripts/start-studio.ps1 -Pirate
```

The driver selects **Draft and review**, keeps the 20-second default and enters only this scenario.

> A pirate captain at the wheel spots a sail, extends a brass telescope and sees another ship.

No references, shot instructions, workflow changes or prompt corrections are supplied. Chrome closes when the job is accepted and reopens to check the same job in **Generate**. The driver checks playback and downloads `draft.mp4` at 512 × 288. Expect **awaiting approval** with no final jobs. Leave the directory untouched if declining or postponing the final.

Watch that file. To approve the expense of a separate 1024 × 576 render of that exact selection, supply the printed study directory to this action.

```powershell
pwsh -File ./scripts/start-studio.ps1 -ApprovePirate (Read-Host 'Approved study directory')
```

The driver checks the project, cut, selection, movie digest and any saved assessment against the studio. It records a single approval and selects **Render final**. A restart can reconnect to an already approved final. A completed export cannot be approved again. The draft stays available alongside `final.mp4`. Both files must play in Chrome and independently decode with video and audio streams, 24 fps, the requested size and 480 frames within one frame. Missing streams block delivery. A silent track is a warning.

## Read the result

- `draft.json` and `final.json` hold the actual saved plan, ordered takes, ComfyUI graphs and reference hashes. Compare each shot's action and framing with the submitted detailed description. This H3 study uses separate shots with no continuation source. Every final take must have a new job linked to its approved draft take, preserving prompt, seed, reference order and timing.
- `study.json` reports each attempt, active time, wall time including the approval wait, interventions, peak sampled memory and generated versus delivered video seconds. Only accepted video jobs count. Generated seconds include trimmed handles. A draft awaiting approval has no delivered final seconds. Failed and paused jobs keep their evidence.
- Creative review is skipped by default. Add `-WithReview` to either action to run the optional local [temporal review](temporal-review.md) on that export. Its timecoded evidence is stored separately in `draft-score.json` or `final-score.json`. Failed, inconclusive or unavailable assessments cannot veto a technically valid cut, approve it or trigger a repair. Record what is visibly or audibly uncertain, including premature disclosure. Never infer story success from **verified**.
- To replay a saved draft with the offline evaluators, use `-ReplayPirate` with its directory. This saves a separate replay. A failed prompt-writing stage with zero video submissions can be resumed with `-RetryPirate` and the same directory. The original attempt is archived. The existing optional `-RepairPirate` action is a separate experiment on eligible scored drafts. Keep first-pass findings and any edits separate. Do not rerender to improve a score for this study.

## Delivery trial, 28 December 2026

**Delivered with creative warnings.** #89 can proceed. Automatic remains unqualified. The revised question was whether one prompt could lead to a playable, explicitly approved final. The earlier trial and its stricter story judgement remain below.

The RTX 3090 run used an empty library, the scenario above and the default 20 seconds. Chrome closed after submission and reopened on the active job. The first attempt generated five Wan stills, then stopped after 333.029 s because shot 1's framing contained tags. No video had been submitted. An attempted restart found the planner still occupying port 5001. The agent stopped the idle study planner and retried once with the same outline and stills. The driver now releases its own idle planner on that failure path. No one supplied shot instructions, changed a prompt or edited a take.

Cut 2 played in Chrome. The library contained only the four draft takes. After inspecting the draft, the agent explicitly approved that selection once under the user's authorisation to run the renders. The receipt identifies cut 2 and its export digest. No one scored individual shots. Both optional automated reviews were skipped. The machine report describes technical checks. The observations below come from sampled frames and listening to the two exports.

### Plan and submitted inputs

| Time    |       Seed | Camera and action in the submitted prompt                                                                                                    | References in order         |
| ------- | ---------: | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| 0–5 s   | 1988749036 | Wide eye-level profile at the wheel. Lift gaze and spot the sail ahead.                                                                      | Captain, deck               |
| 5–10 s  | 3892162700 | Chest-height detail of hands pulling the sections apart below the face from 5.5 to 9.5 s.                                                    | Captain, compact telescope  |
| 10–15 s |  845912083 | Frontal eye-level medium close-up on a neutral backdrop. The framing asks for the eyepiece at the eye while the action asks him to raise it. | Captain, extended telescope |
| 15–20 s | 1649329909 | Telescope point of view. Magnify a centred vessel inside a circular vignette.                                                                | Ship                        |

The same portrait occupied the Character slot three times. The deck, two different telescope stills and ship used Setting slots. All four H3 shots were independent, with no continuation or draft video input. The final used four new job IDs linked to the selected takes. Comparison against the submitted graphs confirmed seeds, full prompts, ordered image hashes, sampler settings and timing. Only the requested dimensions changed between passes.

### What the exports show

| Time    | Draft                                                                                                                                                                                                                     | Final                                                                                                                                                                                                                     |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0–5 s   | The red-coated figure lifts his head to the right while a white sail is already behind him to the left. A dark speck under it could be a hull. The sighting and reveal order are uncertain.                               | The captain faces left and looks up before a small vessel appears at about 3 s. The sail and dark hull are both distinct by 4 s, revealing a ship before the look.                                                        |
| 5–10 s  | The hands move apart a little around 8–9 s. The short tube appears mounted. A full extension before the look is unclear.                                                                                                  | The hands hold a compact tube below the face. The sections visibly slide apart around 7.5–9.5 s, before use.                                                                                                              |
| 10–15 s | The much longer handheld telescope is already extended at the cut and reaches the eye around 11.5 s. The coat and hat recur, but the backdrop changes abruptly and the face cannot be matched confidently to the profile. | He raises the instrument to his eye by 11 s. It jumps in scale and gains a sight. The grey backdrop follows the prompt but breaks the deck setting. The coat, hat and moustache recur. Facial identity remains uncertain. |
| 15–20 s | The vignette opens on a distant ship. Its hull is clear by 17 s as the view tightens.                                                                                                                                     | The circular view includes an extra dark-clad figure, deck and tube in the foreground. A multi-masted ship fills the view by 19.5 s. Its connection to the early vessel is unclear.                                       |

The draft has soft wind-like noise at 0–5 s, distinct clicks at 5–10 s, a whistle near 14 s and a louder rushing sound around 17–19 s. The final swells near 4 s, clicks sharply as the sections move around 8–10 s, becomes very quiet at 10–15 s and ends with a loud low whoosh around 17–19 s. Neither prompt set requested speech or music. Exact sound sources and synchronisation remain uncertain.

### Delivery and cost

The driver played and downloaded both cuts in Chrome. Each independently decoded to 480 H.264 frames at 24 fps with a 20.000 s AAC track. The draft remained available with the same digest after delivery.

| Attempt             | Export           | Active time including checks | Generated video | Audio peak |
| ------------------- | ---------------- | ---------------------------: | --------------: | ---------: |
| Initial preparation | None             |                    333.029 s |             0 s |          — |
| Draft, cut 2        | 512 × 288, 20 s  |                    722.347 s |          40.5 s | −10.5 dBFS |
| Final, cut 3        | 1024 × 576, 20 s |                  5,112.567 s |          40.5 s |  −3.1 dBFS |

From the first job through final verification, 6,411.986 s elapsed (1 h 46 min 52 s), including the restart and approval gap. Active time was 6,167.943 s. These measurements exclude initial launcher startup and subsequent inspection. Peak sampled VRAM was 23.66 GiB. Eight 243-frame sources generated 81 s for 20 delivered seconds, a ratio of 4.05 to 1. The driver counted two interventions, one preparation retry and one approval. The refused launch and manual planner shutdown occurred outside the jobs. There were no video retries, optional edits or scoring runs.

Keep the private exports, library, approval receipt and per-attempt evidence together. No additional renders were spent on creative corrections.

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

This run cannot demonstrate the live approval or final path. Controlled studio tests exercise those steps, including a failed final after a passing draft, interrupted final recovery, separate exception review and a single-shot retake. The mixed failure and uncertainty in this trial made it ineligible for that retake. At the time this kept #89 blocked. The 28 December trial above met the revised delivery criteria.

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
