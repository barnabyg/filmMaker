# Prepare a film render

From the repository root on a configured Windows PC, start the studio.

```powershell
.\run.bat
```

Open a film with two shots. Clear the second prompt and open Render. Select a shot title with Enter to inspect its effective prompt and reference images. Use **Fix shot 2** to return to the missing prompt, enter a replacement and choose **Save & continue to render**. Check that the warning clears and the workflow is ready. An invalid frame rate offers **Fix setting** in Workflow check.

At 1920 × 900, compare the three actions above the render order. Each shows the output size, shot count and pass count. Time remains unknown because the studio cannot predict generator speed. Draft stops at a preview. Draft for approval waits for your decision in Review & export and only needs another pass if the final size differs. Final now goes directly to the final size. Inspecting inputs and checking readiness submit no renders.
