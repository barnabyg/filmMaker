# Monitoring a film render

Before the first preview arrives, Render shows the active prompt from the submitted revision beside its image and voice references. The generator operation and time since its last response appear above them. Open **View prompt** with Enter to inspect long text. Escape returns to the button, or to **Job details** if the first preview has replaced it.

The job bar shows overall progress. Steps belong to the current generator operation only. Choose a completed shot in the queue to play it, then **Follow latest** to return to new footage. If you leave Render, use the studio status at the bottom of the screen to return to the job.

**Pause after active shot** lets the current shot finish. **Resume film** continues the queue. Confirming **Cancel remaining shots** skips pending work and keeps completed takes and the previous cut. A cancelled job cannot resume. If submission is uncertain after an interruption, restore the generator and use **Recheck shot** to check the existing submission.

## Manual check

From the repository root on a configured Windows PC, launch the studio with

```powershell
.\run.bat
```

Render a saved three-shot project with an opening image and a long first prompt. Check that the queue, job actions and image stay visible while you inspect the prompt. Return from Storyboard using the status bar, pause before the first shot finishes and play its preview. Resume and cancel the remaining queue during the second shot. Reopen the project and check that the third shot never starts and any earlier cut still plays under Review & export.
