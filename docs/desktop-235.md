# Check sound against the cut

Open **Review & export → Audio**. Under each shot, the waveform shows the highest sample magnitude across both channels in each time interval. The height uses a square-root scale to make quiet sounds easier to see. Each label gives the shot’s peak in dBFS. **Silent** means all samples are zero throughout the decoded interval. **Near silence** means its peak is below −50 dBFS.

Use the **Playhead** arrow keys to step a frame, or activate a shot on the timeline to seek to its start. **Zoom in** and **Fit sequence** change the ruler, shots and waveform together.

Choose **Mix shot** separately to edit a level. Set **Gain (dB)** and expand **Fades and ambience** for eligible shots. **Apply sound** makes a new cut. The waveform reflects that cut when you reopen Audio. **Reset sound** removes the shot’s mix changes. Earlier versions remain under **Export → Earlier cuts**.

The waveform uses the local FFmpeg decoder and supports up to ten minutes. If it is unavailable, you can still play the cut and edit levels. Reopen Audio to retry. **Check audio** runs the separate review and reports findings.

## Manual check

From the repository root on a configured Windows PC, run

```powershell
.\run.bat
```

Open a two-shot draft with an audible first shot and silent second shot. Seek to the second shot and zoom. Check that the quiet section begins at the join. Select the first shot in **Mix shot**, reduce gain by 6 dB and apply. Reopen Audio and check that the first peak has fallen by about 6 dB and the join stays at the same time. Download the draft from Export and listen across the join.
