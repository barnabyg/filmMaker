# The signal box

A twenty-second acceptance film with a silent exterior, a frame-linked dismount and an independently rendered interior with sound. The three supplied JPEGs are original generated reference images created for this example.

## Start the studio

Use Windows PowerShell 7 from the filmMaker repository root (on the qualification machine, `C:/docs/git/filmMaker`). Have Node.js with npm, FFmpeg and FFprobe on PATH, Chrome installed, and OpenAI's `OPENAI_API_KEY` in the environment for the planner. Start the [dedicated ComfyUI installation](../../docs/dedicated-comfyui.md#run-the-dedicated-generator-and-studio) at `http://127.0.0.1:8189` with the model files listed for [Wan opening](../../README.md#workflows-and-opening-images) and [H3 Ref2VA](../../README.md#render-with-h3-character-and-setting-references). The starter installs the locked dependencies and uses a cached Node 24.24.0 if the installed Node is older. Initial setup requires npm registry access.

```powershell
pwsh -File ./scripts/start-studio.ps1
```

Open [the studio](http://127.0.0.1:4173) in Chrome. Keep the terminal and ComfyUI running when you close the browser. Projects and exported MP4s are stored under `projects` by default. The production worker uses the versioned graphs included with filmMaker.

## Make the first cut

1. Create **The signal box**, choose **References** in **Create**. Import `approach.jpg`, `rider.jpg` and `signal-box.jpg` from this folder using **Import reference**. Give the first and third images the **Location** category and the rider the **Character** category.
2. Choose **Close library**. Enter the scenario below, set the runtime to **20** and select **Automatic planning** under **Planning options → Planning workflow** to allow both Wan and H3. Choose **Plan shots**. Review the three proposed beats in **Storyboard**. The planner receives the brief and reference catalog text. Image bytes stay in the project and pass to the local generator.
3. Compare the pictures on each shot with the table below. Wan starts on the exact opening frame. H3 uses the pictures as guides. If shot 3 shows the approach as its setting, select the **Setting** thumbnail, choose `signal-box.jpg` and select **Use as setting**. The shot now overrides any inherited references. Choose **Use this plan** to save the revision. Use **Open library** to check the approach still opens shot 1. **Replace image everywhere** shows the affected shots and requires unlocking any locked shots before replacement.
4. Expand **Advanced shot inputs**. Select each shot in the storyboard and check its inspector against the table below. Shot 2 should already show **Continue from a frame**, shot 1, **Take selected for this cut** and **Last frame of source cut**.
5. Check the third render prompt identifies the cyclist and workshop with the two picture labels and includes the interior sounds. Choose **Check storyboard**, expect **3 shots ready**.
6. Open **Render**, then **Film format**. Keep Landscape at Draft quality and set **Film frame rate** to 24. Choose **Render final now**, confirm the job started, and close Chrome. Reopen the project after the worker finishes, open **Review & export** and play or download the MP4. Check both cut points and turn the player sound on for the interior.

> Make exactly three shots. First: a five-second silent Wan opening-frame shot from approach.jpg. At dusk the cyclist in a mustard raincoat and white helmet brakes to a stop beside the green workshop door. Second: a five-second silent Wan continuation from the last frame of shot one. The rider dismounts, leaving the bicycle outside. Third: a ten-second MiniMax H3 interior using rider.jpg as Picture 1 (Character) and signal-box.jpg as Picture 2 (Setting). From inside the room we see the cyclist open the door, enter and turn toward the glowing lamp. Hear the hinge creak, rain and two footsteps. No music, captions or dialogue.

| Position in cut | Profile     | Resolved input                                                       | Expected sound                          |
| --------------- | ----------- | -------------------------------------------------------------------- | --------------------------------------- |
| 0–5 s           | Wan opening | approach.jpg, default LightX2V high/low pair                         | Silence                                 |
| 5–10 s          | Wan opening | Frame 79 (zero-based) of the chosen approach take, same LoRA pair    | Silence                                 |
| 10–20 s         | H3 Ref2VA   | Character rider.jpg first, Setting signal-box.jpg second, zero LoRAs | Generated workshop ambience and effects |

## Replace and restore

Select **Retake shot 1**, **Fresh seed**, **Compare first** and **Render 1 marked shot**. In **Review shot** select shot 1 and in **Review take** select take 2. Compare the action, then choose **Use this take**. **Affected continuations** should list only shot 2 and identify frame 79 of the first approach. Choose **Regenerate affected continuations**. The new cut should use two fresh Wan takes with the original H3 take.

To restore the whole original cut, choose the first approach take and **Use this take**, then **Keep existing continuations**. After assembly finishes, select shot 2 under **Review shot**, choose its first take, and select **Use this take**. The new MP4 uses the three original takes. The five generator jobs remain the initial three plus the two replacements.

## Repeat the automated hardware run

With the same prerequisites, Node 24.24 or later on PATH and dependencies installed, `npm.cmd run qualify:mixed` runs the browser scenario against the configured planner and ComfyUI. Set `PLAYWRIGHT_CHANNEL` to `chrome` for installed Chrome, or install the Playwright Chromium browser. The test keeps its project, submitted takes, first/revised/restored movies, probe evidence and screenshot in `qualification-results`. To preserve successive runs, give each a separate `FILMMAKER_QUALIFICATION_DIR`. The normal test suite uses local planner and media fixtures and decodes the three scenes and soundtrack in a browser.

See the [qualified Windows result](qualification.md) for timings, output checksums and observed limits.
