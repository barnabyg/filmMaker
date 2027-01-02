# Verify the expanded prompt editor

On a [configured Windows PC](dedicated-comfyui.md) with the dedicated generator running, run this block from the repository root in PowerShell 7. It replaces the clipboard with the six-section sample and launches Studio. No planning or rendering is required.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'
node --input-type=module -e "import {longPrompt} from './tests/long-prompt.ts'; process.stdout.write(longPrompt)" | Set-Clipboard
pwsh -File ./scripts/start-studio.ps1
```

1. Open [Studio](http://127.0.0.1:4173), create a project and choose **Wan 2.2 · Text to video**. Add a shot, enter `Night train` in **Render prompt** and save the storyboard. Press Tab from the prompt, then Enter on **Expand editor**. Expect 11 of 12000 characters. Escape returns focus to **Expand editor** and leaves revision 1 saved.
2. Paste the sample inline. Expand it and replace `Rain falls.` with `Rain drums on the roof.` The count should increase by 12. Close and reopen. The same shot should still have unsaved changes. In both Firefox and Chromium on each [target Windows setup](../README.md#wide-studio-layout) with the browser maximised, the long sequence of Xs should wrap and the editor controls should fit without horizontal scrolling.
3. Close the editor, save the storyboard and reload. Check revision 2, all six sections, the blank lines, `<Subject 1>`, `<d>[English] Ready now?</d>` and the updated soundscape. Clear the prompt and confirm that both views report **Enter a render prompt**.
