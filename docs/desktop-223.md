# Navigating a sequence

In Storyboard, the planned timeline uses the current shot order, durations and film frame rate. In Review & export, the cut timeline follows the selected film, including measured lengths and applied trims. A source offset changes where a take starts without moving the shot boundary.

Choose a thumbnail to jump to the shot start. Tab to any shot, even a narrow one, and press Enter to select it. Click or drag on the ruler to seek. With the playhead focused, use Left and Right to step one frame, Home for the beginning and End for the final frame. Frame numbers start at zero.

Use Zoom in and Zoom out to inspect timing around the playhead. The playhead stays in place until the timeline reaches a scroll limit. You can scroll within a shot during playback. Selecting a different shot or resizing the window brings the active shot back into view. Fit sequence brings all shots into view. Seeking and zooming leave the takes in the cut unchanged.

## Manual check

From the repository root on a configured Windows PC, launch the studio with

```powershell
.\run.bat
```

Open a 20-shot film. Choose shot 20, zoom in and resize the browser while editing the prompt. The current shot should stay visible and focus should remain in the prompt. In Review & export, open a trimmed cut, jump to shot 2 and step back one frame. The playhead should move to the last frame of shot 1. Check that the same takes remain in the cut.
