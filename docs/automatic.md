# Automatic first cuts

This page describes the existing draft promotion safeguards. [Direct final](../README.md#make-a-first-cut-from-a-scenario) skips the draft and has a separate delivery test. Its results cannot qualify draft promotion.

**No live combination is qualified.** The [paired study](h3-pairs-3090.md) could not establish whether a successful draft predicts a usable final. The [saved-footage checks](evaluator-reliability.md) measure individual events. They cannot qualify a complete unattended film. The separate direct-final qualification proposed in [#89](https://github.com/barnabyg/filmMaker/issues/89) remains pending.

## Check the available modes

With the [Windows studio prerequisites](../README.md#check-the-studio-prerequisites) and a configured dedicated generator, launch from the repository root in PowerShell 7.

```powershell
pwsh -File ./scripts/start-studio.ps1 -WithComfyUI
```

Open [the studio](http://127.0.0.1:4173), create an empty project, choose **Create** and enter “A cyclist enters the station and sits on the bench.” Choose **Make a first cut** and check **First cut mode**. Expect **Automatic review and repair** to be disabled with the missing evidence explained. **Draft** and **Draft for approval** remain available. Change the frame rate or aspect ratio and check again. No render is needed for this check. For a single pass, save a storyboard and use **Render final now**.

## Qualification

Read `GET /api/projects/{id}/films` before starting work. The `automatic` field lists `qualified` entries with an ID, versioned profile and exact draft and final sizes and rates. An empty list has a `reason`. Use `automaticOption(availability, board, draft, final)` in `shared/automatic.ts` for the selected combination. Mixed workflows and open-ended workflow selection are ineligible.

After human review, add a versioned result to `server/automatic.ts` together with the report it cites. Include at least five paired shots and a favourable recommendation, elapsed costs for direct and two-pass production including review and retries, an independently reviewed successful prompt-only run without intervention, and counts of deliberately wrong picture and sound cases with zero missed or unresolved critical errors. Document sample sizes, limitations and hardware. Only an explicitly qualified record for the installed evaluator version applies. Change the evaluator ID and repeat qualification after changing the checks or models.

The studio accepts `automatic: true` and an optional whole-number `ceiling` on the existing `first-cut` request. The server checks qualification independently. Browser tests load a synthetic result and scripted decisions in the test process only. These do not establish real eligibility.

To qualify, the measured time to a usable cut must improve on direct generation. **Job details** shows elapsed time by pass, including review and repairs. Peak VRAM is the highest observed usage on the first ComfyUI device while the studio renders video. Samples include other processes, can miss spikes and may be unavailable. Do not treat a missing peak as zero.

## When a combination qualifies

Select **Automatic review and repair**, check the extra render limit (six by default) and choose **Start automatic review and repair**. The [repair limits](cut-repairs.md) span both passes. A passing draft goes through final preflight once, including after restart. **Cancel automatic final** at this point keeps the draft. Open **Review & export** for the interventions and any remaining allowance.

If a verified MP4 needs a creative decision, watch the preview and listen through the joins. **Accept reviewed draft** leaves the final for manual approval. **Accept reviewed final** replaces the finished film. To keep the earlier cut, leave the candidate unaccepted. The request `{ "action": "accept-review", "cutId": 42, "revision": 3 }` on the films endpoint only applies to the latest reviewed candidate and matching saved storyboard. An unaccepted preview uses `/api/films/{id}/preview`. The normal download remains unavailable until approval.
