# Verify prompt review in Storyboard

Use a [configured Windows PC](dedicated-comfyui.md) with a planner available and the dedicated generator running. Run this block from the repository root in PowerShell 7. It replaces the clipboard with the six-section sample and launches Studio.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'
node --input-type=module -e "import {longPrompt} from './tests/long-prompt.ts'; process.stdout.write(longPrompt)" | Set-Clipboard
pwsh -File ./scripts/start-studio.ps1
```

1. Open [Studio](http://127.0.0.1:4173), create a project and choose **Wan 2.2 · Text to video**. Add two five-second shots. Set the first **Render prompt** to `A cyclist approaches the lights` and lock it. Paste the sample into the second and save the storyboard.
2. Open **Create**, set the target to 10 seconds and enter `Keep both shot IDs and durations. Revise only the second render prompt to show the cyclist setting off when the light turns green. Use plain prose.` Choose **Propose changes**. This sends the brief and storyboard to your configured planner. The exact revision may vary.
3. In both Firefox and Chromium on each [target Windows setup](../README.md#wide-studio-layout) with the browser maximised, check that the lock, durations, prompt change and word count are visible with prompts closed. Tab into the shot list and press Enter on the second shot’s prompt. The previous sample should appear above the proposed text. Select the dialogue marker and check that the long run of Xs wraps without horizontal scrolling.
4. Try **Collapse all prompts** and **Expand all prompts**. Both proposal decisions should remain available as the list scrolls. **Discard proposal** should leave the saved sample intact. Plan again and choose **Use this plan**. Reload and check that the second shot contains the revised text.

The planner can move or remove unlocked shots and clear optional fields such as **Action**. A blank render prompt fails validation before proposal review.
