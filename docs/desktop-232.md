# Review retakes

In **Review & export → Retakes**, seek in the player or timeline. **Select shot at playhead** marks that shot and brings its row into view. Seeking alone leaves marks unchanged. Tab through the checkboxes and press Space to mark or clear each shot. Locked shots cannot be marked.

Check the frame and title in each row. When available, the first failed picture observation and first audio problem appear under the title. These are advisory. The timeline shows a tick for each marked shot, even when you switch review tabs.

Check the marked count on **Render** before submitting. Choose **Same seed** or **Fresh seed**. **Compare first** leaves the current cut in place for review. **Use all new takes** applies the batch after it succeeds. Earlier takes remain available in **Compare & trim**.

## Manual check

From the repository root on a configured Windows PC, run

```powershell
.\run.bat
```

Open an existing long cut with no marks and seek to its final unlocked shot. Confirm submission stays disabled until you mark it. Select it at the playhead and check that its row and timeline tick are visible. Switch tabs and return, then clear its checkbox with Space. The tick should disappear and the count should return to zero.
