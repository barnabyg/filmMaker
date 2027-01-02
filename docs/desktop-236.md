# Planning repairs

From the repository root, launch the studio in PowerShell 7.

```powershell
.\run.bat
```

Open a saved project with a playable cut that has no previous repair run. In **Review & export**, focus the Export tab and press End to open **Repairs**. Check the cut number, shot list, available takes, spare frames in the selected footage and any continuation links. Picture and audio advisories from the current review are clues for manual inspection. They never authorise a retake.

Enter **0** for **Extra video render limit**. Expect **Reuse only**. Changing this field or reviewing the list starts no work. A positive limit covers the entire run, including dependent continuations. Each shot also has a maximum of two draft retakes or one final retake for the corresponding pass.

**Check and repair** authorises the checks and any eligible repairs within the limit. The actual shots affected and suitability of alternative footage are unknown until checks run. A matching take or a different interval can avoid a render. If changing the interval requires new footage for a continuation, the full change must fit the limit.

To test without new renders, submit with the limit at zero. Inspect the report for reuse or a reason to review manually. Reservations count against the limit before a render starts. For a queued batch, **Render → Cancel remaining shots** stops queued work after the active shot. On failure or cancellation the earlier cut stays playable.
