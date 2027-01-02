# Inspect a draft or finished cut

On Windows with a configured studio, open PowerShell 7 at the repository root and run

```powershell
pwsh -File ./scripts/start-studio.ps1 -WithComfyUI
```

Open a saved project with a playable cut at [the local studio](http://127.0.0.1:4173) and choose **Review & export → Picture**.

**Inspect picture** samples the cut and compares shots and joins with the saved plan using the configured [local vision model](visual-review.md). **Score picture and sound** adds a scan of the soundtrack. Both are advisory. Neither changes technical checks, replaces a take, approves the draft or spends a retry.

Choose a finding’s timecode with Tab and Enter, then click its timeline marker. Both pause on the same frame. Timecodes count minutes, seconds and frames from the start of the cut. Markers combine observations at the same frame and show failure (!), uncertainty (?) or a pass (✓), in that priority order. Zoom in or use the list when markers are close together.

An inconclusive finding can still identify a frame. Untimed observations describe a whole shot or join. An unavailable evaluator leaves sample images for manual review if the cut decoded successfully. Switch to Export and verify the same cut remains selected.
