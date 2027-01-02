# Standalone test render

Open **Test render** from a project. Choose a workflow and enter a prompt. Scroll **Advanced settings** to choose references, output size, seed and any workflow-specific options. The prompt and **Render test take** stay in view.

Before footage is available, the monitor previews the images selected for your prompt. For H3, choose at least one Cast portrait or setting image. If submission fails, correct the problem shown beside the render button and try again. Each successful submission creates a separate project take. Editing the next prompt keeps the selected video in place. Use **Takes** below the monitor to revisit earlier results.

## Manual check

From the repository root on a configured Windows PC with H3 available, run

```powershell
.\run.bat
```

Create a project and open Test render. Import `examples/cyclist/approach.jpg` as a setting and enter “Pan across <Picture 1>.” Tab from Seed to Generated length and then to Render test take. The image, prompt and submit button should remain visible. Press Enter to spend one test render. Edit the prompt after the take finishes and check that the video remains playable and the storyboard revision stays unchanged.
