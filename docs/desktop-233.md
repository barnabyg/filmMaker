# Compare takes and trim a shot

Open **Review & export** and choose **Compare & trim**. The left monitor plays the saved cut. Choose **Review shot** to move to its first frame, then choose **Review take** to change only the right preview.

Use **Previous frame**, **Next frame** or the shared **Playhead** with the arrow keys. The preview adds the source offset and start trim to the frame within the shot. Outside the shot or the available candidate interval, it shows an unavailable message and leaves the cut playhead in place. **Loop join** plays the boundary with the neighbouring shot. Stop looping to return to the cut playhead.

Adjust the trim handles or type how many frames to remove from each end. When the selected take has extra footage, **Source offset** moves the interval inside that take. **Cancel preview** restores the saved take, offset and trims.

**Apply trims**, **Apply source offset** and **Use this take** each save only that change and assemble a new cut. Apply one change at a time, then reopen the shot for the next edit. Find previous versions under **Export → Earlier cuts**.

## Manual check

From the filmMaker repository root on a configured Windows PC, run

```powershell
.\run.bat
```

Open a film with two shots and an alternative take. Select shot 2 and advance a frame. Switch takes and check that both monitors remain at the same shot-relative frame. Drag the start handle, cancel and check that the saved trim returns. Apply a one-frame start trim, reopen the project and verify the shorter timeline and access to the earlier cut.
