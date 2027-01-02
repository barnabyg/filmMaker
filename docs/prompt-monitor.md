# Verify prompts during generation

With the [dedicated generator](dedicated-comfyui.md) running, run this block from the repository root in PowerShell 7. It replaces the clipboard with a six-section sample and launches Studio. **Render final now** below submits real renders.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'
node --input-type=module -e "import {longPrompt} from './tests/long-prompt.ts'; process.stdout.write(longPrompt)" | Set-Clipboard
pwsh -File ./scripts/start-studio.ps1
```

1. Open [Studio](http://127.0.0.1:4173), create a project and choose **Wan 2.2 · Text to video**. Add three shots. Paste the sample into **Render prompt** for the first two and use **Departure** for the third. Save the storyboard, choose **Render**, then **Render final now**.
2. While shot 1 renders, press Enter on **View prompt**. Check that **Prompt for shot 1** is expanded and focused. Select text, including the dialogue and the final music section. Expand shot 3 with Space and leave shot 1 open. In both Firefox and Chromium on each [target Windows setup](../README.md#wide-studio-layout) with the browser maximised, the Xs should wrap and no horizontal scrolling should be needed.
3. When shot 2 starts, both prompts should remain open. Press Escape. Focus should return to **Job details**. Play shot 1 from the queue. The job bar should fit without horizontal scrolling.
4. Edit shot 1 in **Storyboard** without saving. Return to **Render** and check that **Job details** still shows the original sample under shot 1. After shot 2 finishes, choose **Follow latest** to switch from shot 1 to the latest completed take.
