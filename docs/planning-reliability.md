# Timed planning reliability

[Issue #101](https://github.com/barnabyg/filmMaker/issues/101) measures whether the studio can make a reviewable proposal from one scenario. It does not measure the quality of generated pictures or qualify a film.

## Repeat the text-only trial

Use PowerShell 7 from the repository root. Install Node 24.24 or later, project dependencies (`npm.cmd ci`), FFmpeg, FFprobe and Playwright Chromium. Alternatively select installed Chrome with `$env:PLAYWRIGHT_CHANNEL = 'chrome'`. Start the [local Qwen4 model](pirate.md#prepare-the-workstation) in KoboldCpp on 127.0.0.1 port 5001. Reserve the GPU for text inference. The test uses an isolated library, simulated reference generation and scripted still checks. It never needs a live ComfyUI server.

```powershell
npm.cmd run qualify:planning
```

The browser creates a new project for each brief and chooses **Plan timed beats** with automatic references. The command prints a private directory under `projects/planning`. It writes the input order before starting, then one file per trial containing the planner replies and outcome. Read `report.json` for the overall result. The process exits unsuccessfully below the threshold.

The fixed sequence runs three times, serially on one local model.

| Duration | Scenario                                                                                  |
| -------- | ----------------------------------------------------------------------------------------- |
| 20 s     | Pirate captain spots a sail, extends a brass telescope and sees another ship              |
| 40 s     | Cyclist parks outside a signal box, enters, lights a lamp and looks back at the bicycle   |
| 60 s     | Courier speaks, hands a red box to a watchmaker and leaves before the watch is discovered |
| 20 s     | Traveller walks along a platform and sits down                                            |

A completion requires a proposal displayed in the studio after verification. Automatic corrections count towards the measured cost. An unresolved plan is a pause and stays in the denominator. The 90% target requires at least 11 of 12 completions. These are repeated requests to the same model with four familiar inputs. No independent motion or image checks enter this rate.

## Local development results

The earlier [four planning probes](pirate.md#check-physical-changes-before-generation) all paused. These new trials use the same four briefs in each series and a single Qwen4-35B-A3B-Uncensored-Q4_K_M model with an 8192-token context. Each scenario column below counts completions out of three. Times sum the 12 requests including corrections and simulated services. They exclude model startup and are indicative only.

| Series | Pirate | Cyclist | Courier | Traveller | Completed | Pauses | Correction requests |  Time |
| ------ | -----: | ------: | ------: | --------: | --------: | -----: | ------------------: | ----: |
| A      |      1 |       0 |       0 |         1 |      2/12 |     10 |                  17 | 554 s |
| B      |      0 |       2 |       0 |         2 |      4/12 |      8 |                  17 | 562 s |
| C      |      3 |       3 |       3 |         3 |     12/12 |      0 |                   9 | 648 s |
| D      |      3 |       3 |       2 |         3 |     11/12 |      1 |                   7 | 542 s |
| E      |      3 |       2 |       1 |         3 |      9/12 |      3 |                   6 | 402 s |
| F      |      3 |       1 |       3 |         3 |     10/12 |      2 |                  10 | 510 s |
| G      |      1 |       3 |       2 |         3 |      9/12 |      3 |                   8 | 463 s |
| H      |      2 |       3 |       3 |         3 |     11/12 |      1 |                   8 | 513 s |

A required explicit evidence for reported faults and preserved the original action on repair. This exposed failures much earlier in planning, including excess shots, duplicate portrait assignments and a writer returning the wrong number of prompts.

B bounded the shot count, used separate picture slots and wrote one local shot per request. The remaining pauses included conflicting continuity facts and a verifier that suggested changes even while passing all its checks. For example it expected a distant clue in front of an observer to appear behind them too.

C asked for evidence before judgements, requested clarification for unsupported citations and limited persistent facts to avoid stale gestures. All 12 proposals appeared. The first pirate proposal still placed a sail ahead of the observer and over his shoulder in a frontal shot. The model passed both checks. The first courier prompt also treated a setting reference as a person. These are examples of why completion alone cannot certify coherence.

D added a check for the explicit frontal sightline conflict in the outline and again in the written prompt. It asks for a side profile or a view from behind the observer, and clarifies the distinction between people and settings. This check covers a narrow set of English phrases. Other angles, omitted cues, reflections or ambiguous wording can still fool it. The reference assignment check verifies identities and order, not the meaning of each mention.

One D courier trial paused because the outline designated shot four for a discovery staged in shot five. In a different completed proposal the watch was already visible when lifted from the box before its designated reveal. That proposal remains in the raw completion count. This is a false pass for the staging check.

E supplies the actual reveal position in the outline instructions. For a brief that ends with a named discovery, it checks whether the same distinctive phrase appears in both an earlier moment and the intended reveal. A match requests a corrected sequence before any stills. The check is deliberately narrow. It can miss synonyms or disclosures introduced later by the prompt writer. It can also flag an ambiguous reference. It does not establish the safety of an actual picture.

Series E missed the target with 9/12 completions (75%). The three pirate plans each separated the sighting, full extension, use and final discovery. All three pauses happened before any simulated stills. The cyclist outline changed the position from “at signal box door” to “outside signal box” without explaining the discrepancy. Both courier failures assigned ownership to the recipient before the transfer shot. A failed outline got one correction attempt. Across the run there were 70 model calls and 31 simulated stills.

### Follow-up with explicit continuity tracks

The local planner now supplies an initial value, appearances and numbered changes for each enduring property in a new staged plan. The studio inserts the designated action and carries its result through subsequent appearances, including returns after a cutaway. The saved shot format stays the same. Locked plans and unstaged or remote requests retain their per-shot state contract. A conflicting initial value, mixed formats, missing change, static end or missing tool on the following use shot stops the outline before reference generation.

Replaying the original E2, E3 and E11 replies reproduced all three failures. Substituting controlled tracks on the same moments and beats gave the expected entrance, transfer and opening. These three checks do not count as live completions.

F used tracks and removed the transfer from the first example shot. Both courier transfers that had failed in E now completed. Two cyclist outlines paused. One tried to park in an ordinary action beat. The other omitted a beat on correction. F3 also introduced the discovery in the closing state of the preceding shot, despite a passing semantic review. The raw completion count includes this false pass.

G explicitly listed required changes and included parking and entry in the staging instructions. For a brief ending in a named multi-word discovery, the studio now checks the phrase in visual conditions, picture descriptions and written prompts before the reveal. This guard also catches a prompt that names the object only to say it is hidden, as in F7. That is a request to remove the name from the generator input, not evidence that a viewer saw the object. Synonyms and isolated nouns can still escape detection. The G2 prompt described entry correctly but tracked the bicycle remaining outside instead of the cyclist's position. Checking a changed string at the right time cannot establish that the right subject changed.

G5 and G9 mistook “eyepatch over right eye” in a costume for premature telescope use. G11 tried to change location on a departure staged as ordinary movement. H excludes an explicit eyepatch phrase when checking for contact, still rejects a tool at the eye in the same sentence and checks picture names and inherited conditions even on a resumed batch. Both archived pirate outlines now pass the corrected check. Neither replay counts towards H.

**H met the planning target with 11/12 completions (91.7%).** There were 94 text calls and 53 simulated stills. In H5 the verifier corrected a bad shot-one quote, then added a word to its previously valid shot-four quotation. The studio paused on the inaccurate citation. A future change could retain valid citations for unchanged shots across clarification, provided a new contradiction still blocks them. Every fresh rewrite needs a new review.

A passing series alone cannot establish a 90% population success rate. Some F and G trials ran alongside isolated studio regression tests, so use those elapsed times only as rough development costs.

The automation counts correction calls with a reported problem, a repair, a requested rewrite or a retry after a truncated response. The early A and B counts used explicit corrections only. The full verification after a rewrite is a new review. Its cost is included in elapsed time. Inference varies between runs. These are development measurements on the same inputs used for debugging.

## What to check in the studio

The planner receives shot-count limits derived from the selected workflows, runtime and locked shots. For H3, the planner can assign two portrait slots and one setting. Each portrait uses the corresponding Cast name. The studio still validates assignments and rejects changed IDs. When the portraits and final setting are correctly assigned and only the setting label is missing, it adds the label to the visible description before review.

The verifier checks the original action, framing, order and visibility against the compiled prompts. For an omission it must quote the missing requirement. For a contradiction it must quote the offending prompt or framing. A proposed correction that disagrees with the verifier's own passing checks triggers a clarification. A later use of an already extended tool needs no second extension. If a paraphrase lacks a valid citation the verifier gets one chance to clarify. Confirmed defects can lead to one rewrite per affected shot. The entire plan is checked again against the original moments. Unresolved evidence pauses planning. For plans without automatic references the supplied scenario can correct a flawed outline when the action is quoted verbatim. A bare replacement cannot change the requirement.

Separately, 124 focused tests passed with controlled services. The studio regressions exercise invalid actions, missing coverage, fabricated quotations, an incompatible eyeline, premature disclosure, invalid references, continuity conflicts and impossible locks. No positive semantic judgement can override invalid workflow inputs or timing. A quotation can still be interpreted incorrectly by the model. The proposal remains subject to review and actual footage needs independent evaluation.
