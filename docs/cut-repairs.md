# Check and repair a cut

With the [Windows studio prerequisites](../README.md#check-the-studio-prerequisites), a configured dedicated generator and an existing project with a playable cut matching the saved storyboard, run this from the repository root in PowerShell 7.

```powershell
pwsh -File ./scripts/start-studio.ps1 -WithComfyUI
```

Open the project at [the studio](http://127.0.0.1:4173). In **Review & export**, set **Extra video render limit** to 0 and choose **Check and repair**. Expect **Needs attention**, the same playable cut and no new takes. Reload the project and check that the reason and remaining allowance persist. Inspect the picture and audio reports separately to review evidence. A local model configuration alone cannot enable automatic repair. The [picture](visual-review.md) and [sound](audio-review.md) checks are both unqualified.

## How repairs work

The studio checks the exact cut and both sides of its joins. A qualified evaluator can identify a better interval or compatible take. The studio tries these before generating new footage. It keeps the cut duration fixed. For a missing action it can add the storyboard action to the draft prompt without changing the seed. It saves a new storyboard revision only if the corrected draft passes. A missing action in a final prompt requires returning to draft review. A failed performance uses a fresh seed and unchanged prompt.

The default budget is six extra video renders across the run. Each shot can have up to two extra draft renders and one extra final render. Changing a source can require new continuations. The studio reserves the entire affected chain when it queues the jobs. Even a failed or interrupted submission keeps its reservation. A shift or take change with no affected continuations costs zero video renders.

The studio checks picture, sound and joins again before replacing the playable cut. Uncertainty, exhausted limits, a changed storyboard, locks, pinned sources and deliberate edits can stop the repair. Under **Compare takes**, choose an earlier take and **Use this take** to restore it. Review any affected continuations.

## Service

`POST /api/projects/{id}/films` accepts `{"action":"repair","cutId":42,"ceiling":6}` for the current cut. The ceiling is an optional nonnegative whole number. A request cannot supply a verdict. Read the latest film job's `repair` record to see decisions, render reservations, the passing assessment or the reason review is required. Only studio tests load scripted assessments. Their synthetic outcomes do not qualify live footage.
