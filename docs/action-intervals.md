# Finding a complete action in existing footage

[Issue #106](https://github.com/barnabyg/filmMaker/issues/106) adds interval selection to **Review & export → Cut repairs**. A five-second shot can use a later five seconds of the same take or a compatible alternative. The film keeps its running time.

## Studio check

From the repository root in PowerShell 7, with Node 24.24+, FFmpeg, FFprobe, the [local review models](calibration.md) and configured ComfyUI available, run

```powershell
pwsh -File ./scripts/start-studio.ps1 -WithReview
```

Open a saved draft with unused source footage and a visible state change. Set **Extra video render limit** to **0** and choose **Check and repair**. Expand **Interval evidence**. Check planned seconds against observed source frames. Play the current cut and check the remaining budget. An unresolved change leaves the old film playing. After a verified edit, restart the studio with the same library and choose **Undo interval repair**. The original takes, offsets and sound settings should return without a video job.

### What can change

- Scan the full duration of each ready take with matching project, pass, shot, prompt, settings, references, continuation and draft provenance. A different seed is allowed. Prefer a complete current interval, then another interval of that take, then compatible footage. The only automatic sound edit is muting a shot explicitly planned as silent with no speech.
- Sample at half-second intervals and both ends in export frames. Check each possible whole-frame offset. Require a change to show the starting state, motion and result in order. A hold needs two nearby sightings. Missing, ambiguous, contradictory or premature evidence can prevent selection. This sampling can miss short events. Legacy compound action text is split heuristically. Guided plans should give independent changes separate shots.
- Preserve locks, pinned sources, manual selections, trims, protected performances, mixes and dependent continuations. Keep the original storyboard. Measured motion is bound to the take, frame rate, action and planned window. Run the motion and dialogue guards again. A different take, including a new final render, has to satisfy its own guard.
- Check the encoded film again, including neighbouring picture and sound joins, all action intervals, identity, speech and cues. Source and assembled action evidence must overlap and agree within one sample. Only a verified assembly can become current. The original and revised evidence are recorded separately. No confirmation of a requested speaker or sound cue means the edit stays unresolved.
- This evaluator has no authority to schedule retakes or promote a draft. Existing qualified retakes and dependent jobs still count against the repair budget. No video-to-video pass or human score sheet is involved.

## Reproduce the courier comparison

With the same workstation prerequisites, installed dependencies and the private archive under `projects/courier/1798398475266`, run from the repository root

```powershell
pwsh -File ./scripts/start-studio.ps1 -Reliability Intervals
```

The launcher checks the four full sources and both existing assemblies. It writes the input hashes, questions, observations, sound checks, timings and report under a new `projects/interval/<run>`. No renders are submitted. The historical storyboard combines transfer and departure. The replay asks about each separately, checks concealment through shot 3 and uses the [proposed box design](persistent-identities.md) as a separate comparison. These questions describe desired states. They supply no observed times or frame labels.

### What fits into 20 seconds

Each source has 243 frames. Each assembly has 480 frames at 24 fps, with four 120-frame shots. Ranges below include both endpoints. The original uses frames 0–119 throughout.

| Shot              | Edited source frames | What changes                                                                                                                                                                                                               |
| ----------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Offer             | 0–119                | Same picture. The words “This is yours” are recognised in both mixes. Delivery timing and speaker remain unresolved.                                                                                                       |
| Transfer and exit | 24–143               | The edit includes the apron wearer alone by frame 132. It drops the first second of the reach. The evaluator cannot verify a completed transfer before departure. This offset also cuts into the planned 0.5–4.5 s window. |
| Opening           | 0–119                | The lid lifts, but the watch can appear before the intended reveal. Sliding later to include the fully raised lid also exposes the contents.                                                                               |
| Discovery         | 120–239              | A longer clear view of the watch. The cream interior in the opening shot and red lining here remain visibly inconsistent. Changing timing cannot establish a matching box.                                                 |

The frame comparisons explain the edit. They are not inputs to the automated score. The original and recut have different mixes, so the sound difference cannot be attributed to timing alone. The studio does not reproduce the recut's custom filters or gain boosts.

### Recorded result

The `interval-study@3` replay (`f5de1d40-6058-4743-87b4-da2363ef77b9`, Qwen3-VL 4B Instruct) used 319.67 s and peaked at 10.21 GiB sampled device memory. It submitted zero image or video jobs. The four source checks used 28.86, 35.59, 21.97 and 16.17 s. The first assembly took 106.09 s to check and the edited version took 110.99 s.

- Both cuts had three inconclusive picture joins, three passing sound joins and an overall audio failure. Whisper located the expected words at 0–3.00 s and 0–1.90 s respectively. Low activity in the planned interval triggered a possible truncation warning. The two endings produced 5 and 19 transients respectively. Neither established regular ticking.
- Only shot 4 had an accepted action interval in both cuts. The evaluator repeated the question for the offer. Its transfer and exit labels conflicted. The opening scan reported the watch at source frame 96 and never verified the fully open result. An unknown frame does not establish a missing event.
- Both watch intervals received full sampled visibility. The model missed the difference in obstruction, so its tie cannot justify preferring the earlier view. The box comparison left appearance, ownership and lining unresolved. The study compares both assemblies but adopts neither.
- After review, the saved observations were checked again using the shared studio comparison. A separate test deliberately changed the last evaluator identifier and confirmed that the study reports an incomplete run.

Neither assembly establishes the complete ordered sequence. The result leaves [#88](https://github.com/barnabyg/filmMaker/issues/88) and [#89](https://github.com/barnabyg/filmMaker/issues/89) blocked. This development replay cannot qualify Automatic or same-seed promotion. The next useful footage would separate the handover and departure and keep the watch hidden until the reveal, with the same exterior and lining throughout.
