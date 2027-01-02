# Verify long shot labels

On a [configured Windows PC](dedicated-comfyui.md), start the dedicated generator on port 8189. From the repository root, run this in PowerShell 7 to copy the six-section sample prompt and launch the studio. This replaces the clipboard contents.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'
node --input-type=module -e "import {longPrompt} from './tests/long-prompt.ts'; process.stdout.write(longPrompt)" | Set-Clipboard
pwsh -File ./scripts/start-studio.ps1
```

1. Open [the studio](http://127.0.0.1:4173), create a project and choose **Wan 2.2 · Text to video**. The sample uses H3 formatting to test presentation. Wan can submit it as plain text without reference images.
2. Add three shots. Paste the sample into the first two **Render prompt** fields. Leave shot 1 without an action. In **Advanced shot inputs** for shot 2, use **Station courtyard beneath the old railway bridge** for the scene and **The cyclist waits for the signal before pedalling past the station and turning into the narrow lane** for the action. Use **Blue bell rings** for shot 3.
3. Select each shot. Check the number, short excerpt or scene and action, and duration. The full prompt should still include the dialogue, the long string of Xs and the final music section. Save, reload and check again.
4. Choose **Render** then **Render final now**. This submits real renders. In both Firefox and Chromium on each [target Windows setup](../README.md#wide-studio-layout) with the browser maximised, check that the job bar fits while shots 1 and 2 render. Verify that you can reach **Job details**, **Pause after active shot** and **Cancel remaining shots**. Open and close **Job details** without interrupting rendering. Play shot 1 from the queue while shot 2 renders.
5. After completion, open **Review & export → Compare & trim** and switch between shots using **Review shot**. The numbered labels should match the storyboard. Expand **Prompt for shot 1**. Check that the sample wraps within the panel and includes its final music section. Select shot 3 and check that the open panel now shows **Blue bell rings**.
