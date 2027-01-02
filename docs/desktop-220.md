# Storyboard shot list

Select a shot by clicking its card or pressing Enter on it. Each card shows the available take or reference thumbnail, or a placeholder when neither is available. Read the duration, lock and take state beneath the title. The active title uses up to two lines. Its full text is available to screen readers.

Use the checkboxes to mark shots for batch locking or unlocking without changing the active shot. The list and timeline bring the active shot back into view after you select or reorder it or resize the workspace. You can scroll away to browse other shots while editing.

## Manual check

On a configured Windows PC, run this from the repository root in PowerShell 7.

```powershell
.\run.bat
```

Open a 20-shot project in Storyboard at 2560 × 1440. Select shot 20 from the timeline, edit its render prompt and resize the browser to 1920 × 900 and back. Check that both active indicators remain visible and continue typing without refocusing the prompt. Scroll up to mark shot 1 with Space. Shot 20 should stay active while you browse. Choose **Move up** and confirm it becomes shot 19 in both places.
