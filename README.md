# filmMaker

filmMaker saves projects and renders takes through a local ComfyUI instance. A take keeps the submitted prompt, seed, workflow version, resolved graph, and the retrieved MP4.

For a short film from one scenario, see [how to choose a camera view for Wan and H3](docs/camera-directions.md). The [design decision](docs/adr/0002-use-demonstrated-capabilities.md) explains which outcomes filmMaker can verify and where the models can vary. The instructions below describe the current studio.

To permanently remove a project, return to **Projects**, open the film’s **Menu**, select **Delete project** and confirm. This removes the storyboard, imported copies, takes and exports from the studio library and clears drafts in this browser. Original files outside the library and ComfyUI files are untouched. Finish saves and renders first, including paused films. Copy any exports you want to keep before deleting.

For the complete 20-second mixed-model example, follow [The signal box](examples/cyclist/README.md). The example includes the three reference images, a Windows launcher, and the selective retake and restore procedure.

### Wide studio layout

filmMaker requires a **desktop display of 1920 × 1080 pixels or higher**. Lower resolutions and mobile devices are unsupported. Maximise the browser and use 100% browser zoom. The display requirement is independent of the resolution you choose for generated images and films.

The studio targets these Windows setups in Firefox and Chromium at 100% browser zoom. Viewport sizes are in CSS pixels.

| Display     | Windows scaling | Maximised browser target | Full screen |
| ----------- | --------------- | ------------------------ | ----------- |
| 1920 × 1080 | 100%            | 1920 × 900               | 1920 × 1080 |
| 3840 × 2160 | 150%            | 2560 × 1260              | 2560 × 1440 |

The maximised targets allow 180 CSS pixels for browser controls and the Windows taskbar. Actual space varies with toolbars and browser settings. A 900-pixel workspace on a Full HD display is supported.

- **Create** shows the cast and settings beside the scenario and planning images. Film format and planning options start expanded when opening a project.
- **Storyboard** keeps the shot list on the left and the inspector on the right. Select a shot on the timeline to edit it. Use the inspector shortcuts to reach its prompt, cast, references or continuity controls.
- **Render** shows the shot order and reference images alongside the output settings and workflow check. Draft and final render buttons sit above the previous run’s monitor. During a job, pause and recovery actions appear above the monitor.
- **Review & export** keeps the player and download beside a tabbed panel. **Export** contains draft approval, delivery checks, film format and earlier cuts. Use **Retakes** to mark shots, then **Compare & trim** to compare takes and adjust timing. **Picture**, **Audio** and **Repairs** each have their own tab. Use the arrow keys to switch tabs or the timeline to seek the player.

#### Desktop walkthroughs

- **Studio** · [Stage navigation and save status](docs/desktop-218.md) · [Resize and reset panes](docs/desktop-219.md) · [Projects](docs/desktop-237.md) · [Characters and Settings](docs/desktop-238.md) · [Configuration](docs/desktop-239.md)
- **Create** · [Write the brief](docs/desktop-225.md) · [Film images](docs/desktop-224.md) · [Draft missing references](docs/desktop-226.md) · [Compare plans](docs/desktop-227.md)
- **Storyboard** · [Shot list](docs/desktop-220.md) · [Preview a shot](docs/desktop-221.md) · [Edit a shot](docs/desktop-222.md) · [Navigate the timeline](docs/desktop-223.md)
- **Render** · [Test render](docs/desktop-228.md) · [Prepare a render](docs/desktop-229.md) · [Monitor a job](docs/desktop-230.md)
- **Review & export** · [Export and approval](docs/desktop-231.md) · [Retakes](docs/desktop-232.md) · [Compare and trim](docs/desktop-233.md) · [Picture](docs/desktop-234.md) · [Audio](docs/desktop-235.md) · [Repairs](docs/desktop-236.md)

On the configured Windows PC, double-click **run.bat** in the project folder. It starts the dedicated ComfyUI, starts filmMaker and opens the studio in your browser. Leave the launcher window open during renders. When finished, press **Enter** in that window to stop both apps. If the dedicated ComfyUI was already running, the launcher leaves it running. [Windows setup](docs/dedicated-comfyui.md#run-the-dedicated-generator-and-studio)

Open [Characters and Settings](docs/studio-library.md) before creating a film to build a reusable collection. The guide covers [selective updates](docs/studio-library.md#adopt-an-update-in-one-film) and [testing a backup](docs/studio-library.md#import-a-library).

## Build a Cast

To undo a mistaken import, choose **Choose images** on the brief or **Manage images** on the storyboard, select the image and choose **Remove film image**. Unlink or replace any assignments first. For audio, open **Cast**, choose **Remove voice reference** beside the member and select **Apply changes**. Choose **Save storyboard** to keep either change. Removal leaves the original files and stored media for earlier takes intact.

If two images share a name, use the short hash beside each name to match a portrait across Film images, Cast and the storyboard. Linking an existing line to a person keeps the planned voice number and prompt. See the [Studio Cast walkthrough](docs/cast-review.md) for the keyboard path and controlled input checks.

Try [The key](examples/cast/README.md) with two portraits and a shared opening image. In a new guided plan, changing a Cast portrait updates the matching H3 Character input automatically.

In **Create → In this film**, use **Choose characters** and **Choose settings** to add multiple library entries. Open **Characters** or **Settings** from any film to manage the studio library and return to the brief. For film-only roles, open **Cast** beside **Film images**. Choose **Create film-only character**, enter a name and choose **Add member**. Record lasting features in **Fixed appearance** and clothing in **Default costume**. A voice number is an optional dialogue cue and cannot guarantee the same voice across takes. Each person needs a distinct name even after case and spacing differences are removed.

In **Cast**, choose **Upload voice reference** before planning or edit an existing member. Choose a PCM WAV or MP3 up to 30 seconds and 16 MiB. Play it beside the person's name to check the recording. **Replace voice reference** and **Remove voice reference** leave the voice number, portraits and dialogue intact. Apply the changes and save the storyboard. The project keeps a copy of each successful upload, including earlier versions, until you delete the project.

In **Cast**, select an existing Character or choose **New Character** to create and select one. For a film-only role, use **Create film-only character** and link a portrait there. Choose **None** for text-only guidance. Select portraits in **Visible cast** to change a shot’s Character input.

Close Cast and choose **Save storyboard**. Reopening the project restores the roster without a planner. Unlinking a portrait keeps the library image and previous takes. If an image is missing, restore the file or unlink it before saving. Remove shot assignments before removing a person.

In **Storyboard**, select a shot and tick each person in **Visible cast**. Leave everyone unchecked for a cutaway. Set a position and action for each person and optionally choose one **Principal person**. A blank costume uses the person's default. Choose a linked portrait to override the displayed default for this shot. Link an existing off-screen line to its speaker without putting them in frame or changing the line's voice or timing.

For H3 dialogue, use **Speaker** or **Off-screen speaker** to link a timed line to a Cast member. Check the speaker cue, audio number and filename beside the shot references. Unlinked lines, silent people and Wan shots use no recording. A linked recording guides vocal timbre while H3 performs the scripted words. The exported film uses the generated soundtrack. Review the original assignment in **Test render → Submitted take**. The versioned H3 audio workflow requires ComfyUI’s LoadAudio and standalone H3 reference audio inputs with the audio VAE.

You can leave every voice blank or assign just one side of a conversation. An off-screen speaker needs no portrait. For each H3 shot, up to three recorded speakers get audio numbers in order of first dialogue. Repeated lines reuse a slot. Reversing portraits leaves audio order alone. With only S2 recorded, expect S2 beside `<Audio 1>`. Check [The missing ticket](docs/voice-references.md) for a two-voice example and troubleshooting.

Replacements affect new renders of linked shots. Jobs already queued, retries, saved takes and exported films keep their original inputs or sound. To hear a change, render a new take, compare it with the previous one in **Review & export**, select the take you want and export the cut.

For an **H3** two-shot, tick both people in **Visible cast** and give each a different portrait. Both appear as **Character** inputs. **Principal person** is optional. Keep **Text only** clear for both and tick it for any additional people with portraits. You can also add one **Setting** for a prop or location. H3 needs at least one image. Review the picture numbers beside References. **Reverse input order** swaps picture and subject numbers together.

For **Wan**, tick **Text only** to omit separate portraits. Wan text starts from the prompt. For a group, select **Wan 2.2 · Opening image** and use **Choose opening image** to supply a still showing everyone. A continuation starts at the indicated frame of an earlier take. Text guidance preserves staging instructions but cannot guarantee likeness.

For conversations, use the same names as in **Cast**. Put each speaker on a new line, for example `[Professor]: "Then you will have to work harder."` You can describe both people in the scenario. Studio numbers reference images separately for each shot, so the second speaker can use the first and only portrait in a close-up. Leave picture numbers out of your brief.

For a face-to-face H3 two-shot, describe who is on the viewer’s left if it matters. Otherwise Studio starts from Cast order. It carries that screen order across cuts until a new scene, even if you reuse the same Setting. Check **Continuity facts** on a timed plan for the established or inherited order. Reversing picture inputs changes the Subject numbers while keeping the positions. Review the footage to see whether H3 followed the directions.

In **Continuity facts**, choose **Screen left** to set the opening order. Select **Start a new scene** for an independent arrangement or clear it to resume the previous scene. **Exchange places in view** swaps the closing positions. To cross the camera axis, enter a reason and apply the reversal for one shot or the rest of the scene. **Use previous screen order** restores the preceding arrangement. Check any conflicting **Cast** positions, including after moving shots. Locked shots stay fixed.

For a manual H3 prompt, **Update screen directions in prompt** replaces the intact Cast guidance and preserves your other text. If you edited that guidance directly, compare it with the displayed directions and correct it before rendering. The wording reminder flags common side references. Check free prose yourself, including glances and temporary changes.

**Can filmMaker combine two portraits into a Wan opening still?** No. H3 uses the portraits directly in video. The [local workflow check](docs/cast-preflight.md) found no supported two-portrait still generator. Leaving the opening blank spends a render on a still from text alone. To skip that render, check that both names show the same opening filename before starting. Review the moving shot for changes in appearance.

Use **Check storyboard** to catch missing context before rendering. For example, replace “From Maya’s perspective” with “Eye-level view from behind the ticket counter looking across the lobby.” Follow the shot link, edit **Render prompt** and check again. The same check runs before a test render. It flags common English phrases using the submitted text, reference roles and presence of a starting frame. It cannot inspect the pictures or catch every ambiguous reference.

Use **Render → Preview corrections** on a saved edit to check which shots and continuations would change. **Test render → Submitted take** shows the historical Cast, prompt, workflow and image details.

For a matching person identity in **Continuity facts**, keep the fixed appearance consistent with Cast. Put a new outfit in **Costume for this shot**. Open **Cast** to see the shots using each person. Unlock affected shots before changing their appearance or effective defaults. Renaming a member leaves the name in locked render prompts unchanged until you unlock those shots.

## Set up a new Windows PC

### Check the studio prerequisites

The Windows launcher needs all five commands below on your Windows `Path`, even if you only want to open **Configuration**.

- [PowerShell 7](https://learn.microsoft.com/powershell/scripting/install/installing-powershell-on-windows) provides `pwsh.exe`. Windows PowerShell 5.1 alone won't work.
- [Node.js](https://nodejs.org/en/download) provides `node` and `npm.cmd`. Direct installation, startup and verification require Node.js 24.24.0 or later. CI tests this minimum. If your installed version is older, the Windows launcher uses npm to retrieve Node.js 24.24.0 from its cache or download it for the launcher session. Your system installation stays unchanged.
- [FFmpeg for Windows](https://ffmpeg.org/download.html#build-windows) must include both `ffmpeg.exe` and `ffprobe.exe`. Choose a build with the `libx264` and `aac` encoders for film export.

Open PowerShell 7 and check what Windows can already find.

```powershell
Get-Command pwsh, node, npm.cmd, ffmpeg, ffprobe -CommandType Application | Select-Object Name, Source
```

If all five appear, skip to [Configure rendering](#configure-rendering). If Windows says `ffmpeg` or `ffprobe` is not recognised, check for an existing installation first.

1. Search for `ffmpeg.exe` in File Explorer. Check for `ffprobe.exe` in the same folder. Common locations include `C:\ffmpeg\bin` and `%LOCALAPPDATA%\ffmpegio\ffmpeg-downloader\ffmpeg\bin`.
2. If you find both, search Start for **Edit environment variables for your account**. Under **User variables**, select **Path → Edit → New** and add the full folder path containing the executables. Keep the existing entries.
3. If the tools are missing, install a Windows build using the link above or run `winget install --id Gyan.FFmpeg --exact` in PowerShell.
4. Open a new PowerShell window and run `ffmpeg -version` and `ffprobe -version`. Both should print version information. Repeat the five-command check before launching.

### Configure rendering

For local rendering, use a dedicated [ComfyUI Portable for Windows](https://docs.comfy.org/installation/comfyui_portable_windows) installation with a compatible GPU and driver. The portable package includes its own Python. You can leave system Python 3.12 unchanged. The current workstation uses an RTX 3090 (24 GiB) with ComfyUI 0.48.0. The launcher and hardware qualifications use the portable folder saved on this PC. Set `FILMMAKER_COMFYUI_PORTABLE` to override it for a session. An unconfigured PC opens Configuration. Allow about 108 GB for the [complete set of model files](docs/dedicated-comfyui.md#copy-the-weights), plus space for ComfyUI, projects and exports.

From the repository root, run the following in PowerShell 7. The launcher runs `npm.cmd ci` and builds the studio on each launch, so it needs access to the npm registry for any uncached packages.

```powershell
./run.bat
```

The studio opens in your browser on port 4173 by default. If filmMaker cannot find its dedicated ComfyUI installation, it opens **Configuration** automatically. You can also open it from the studio header.

Paste the full path to a trusted Windows portable installation containing `ComfyUI/main.py` and `python_embeded/python.exe`. Choose **Save and check models**. Copy any [missing weights](docs/dedicated-comfyui.md#copy-the-weights) into the listed folders under `ComfyUI/models` and choose **Check again**. This checks for non-empty files on disk, without checking their contents or external model paths.

The folder is saved for your Windows account in `%LOCALAPPDATA%/filmMaker/portable.txt`, separately from your projects. If the launcher opened without a valid folder, saving starts ComfyUI on port 8189. Wait for **ComfyUI is connected**. If startup fails, check the launcher window, correct the problem and save again. To switch an already running installation, let renders finish, stop the launcher with Enter and run it again. Stop any separately started copy on that port before switching. Starting the studio alone still uses `COMFYUI_URL` or the default address.

## Render a standalone test take

If you started the studio and generator with `run.bat`, go straight to the local studio below. To launch the studio separately, start the [dedicated ComfyUI installation](docs/dedicated-comfyui.md#run-the-dedicated-generator-and-studio) on port 8189 with the model files described below. From the repository root, run this command in PowerShell 7.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'
pwsh -File ./scripts/start-studio.ps1
```

Open [the local studio](http://127.0.0.1:4173), create a project named **Signal box**, open **Test render**, and select **Wan 2.2 · Text to video**. Enter “A yellow bicycle stands beside a red brick signal box at dusk. A leaf drifts past the camera.” Set the seed to 3417 and click **Render test take**. The monitor shows the retrieved take after FFmpeg verifies the video. Reopen **Test render** on a later visit to play the saved MP4. The service keeps working if you close the browser.

To try this on a completed film, open one storyboard shot and mark another for a retake. Render a distinct prompt in **Test render** and play it in **Take monitor**. Choose **Back to Storyboard** and check the active shot, batch marks and saved revision. Open **Review & export** to play the original cut.

The studio listens on the loopback interface. Set `FILMMAKER_PORT` to change the default port, `FILMMAKER_LIBRARY` to choose the project library (default `projects` in the project root), and `COMFYUI_URL` to change the default generator address of `http://127.0.0.1:8189`. The library contains the SQLite catalogue and project folders with original take media. Stop the service before copying an entire library for backup.

## Make a first cut from a scenario

On the [configured Windows PC](docs/dedicated-comfyui.md), with a working storyboard planner, Wan still and H3 workflows, FFmpeg and FFprobe, run this command in PowerShell 7 from the repository root. The example spends GPU time. Local creative review is optional.

```powershell
./run.bat
```

1. Create an empty project, open **Create** and enter “A 20-second film. A pirate captain at the wheel spots a sail, extends a brass telescope and sees another ship.”
2. Check **Target runtime** and **Allow automatic image generation**. Choose **Plan timed beats**. The planner can generate missing stills during this step. Review the proposed shots and prompts for the telescope extension and reveal.
3. Choose **Unsaved proposal · Review** to return to the proposed shots at any time before saving. Choose **Use this plan** to save. Edit the saved shots in **Storyboard** and save any changes. Neither planning nor saving starts video rendering.
4. Open **Render**. Check the final dimensions and frame rate under **Film format**. Choose **Render final now** to commit to a full-cost pass. Once the job starts you can close the browser and leave the studio running.
5. Reopen the project. In **Review & export**, play the film and choose **Download film**. Check the footage to see how closely the performance follows the plan.

For a preview choose **Render draft** or **Render draft for approval** in **Render**. Check the displayed draft dimensions for possible savings. Both stop after the draft. The latter marks it ready for review. Only **Render final** authorises the selected draft and applied edits.

### Reading the delivery result

**Verified** covers MP4 decode, video and audio streams, dimensions, frame rate and duration within one output frame. It says nothing about artistic fidelity. **Completed with warnings** means the same technical checks passed with a reported problem or uncertainty. **Failed** means the job produced no valid delivery. Check the specific error in **Render**. Previous playable cuts remain available.

For local advice, install the [review models](docs/calibration.md), launch with `./run.bat -WithReview` and inspect the finished cut in **Review & export**. Existing jobs with advisory checks keep their warnings. [Automatic first-cut qualification](docs/automatic.md) runs separately through the API.

For a first plan with an empty library, the studio reuses the first H3 portrait of each named character across poses, expressions and scene cuts. A planned change to appearance or costume allows a new portrait. Check the character thumbnails in **Storyboard**. Existing libraries and saved reference batches keep their assignments.

### Recovering existing first-cut jobs

Jobs started by older studios or through the first-cut API still appear in **Render**. During preparation, **Pause after active task** keeps the current image and waits for **Resume film**. **Cancel preparation** keeps completed images and stops the run permanently. If a reference submission is uncertain, check the displayed job ID or output prefix in ComfyUI and choose **Recheck reference** to retrieve it without submitting it again. A cancelled job stays cancelled.

If preparation fails, check ComfyUI for unfinished work, especially if the older studio saved no job ID. Fix the reported problem and return to **Create** to review the saved brief and references before choosing **Plan timed beats**. A concurrent save stops preparation. After a render failure, use **Retry film** for a direct final or **Retry draft** for a draft.

The [20-second pirate qualification](docs/pirate.md#run-the-study) tests draft review in an isolated library. Watch the draft and explicitly approve the selected cut before spending GPU time on the final. Both exports get independent technical checks. Optional creative review can add warnings to either cut.

The [saved-footage evaluation](docs/evaluator-reliability.md) checks the two existing pirate drafts and ten H3 takes offline, including changes of costume, the order of the telescope action and ship reveal, and timed dialogue. It leaves the original studies and approval state untouched.

The [long-film qualification](docs/long-films.md) runs the 40-second cyclist and 60-second courier scenarios as unattended Direct finals and verifies each download. It defaults to 512 × 288 to test how filmMaker plans, submits, assembles and delivers a film. Use 1024 × 576 when the output size itself matters. The studio's normal export settings are unchanged.

## Plan and edit a storyboard

Use **Review & export → Score picture and sound** to check the selected cut in one step with the [offline evaluators](docs/calibration.md). Scores are advisory. Inspection never queues a render or approves a final.

Use [local visual review](docs/visual-review.md) to compare an exported cut against the saved action and continuity plan. **Inspect picture** also works without a vision model.

[Check and repair](docs/cut-repairs.md) reports problems and limits extra renders. The local evaluators remain unqualified, so a live check stops for manual review.

In **Review & export**, [check audio and adjust the mix](docs/audio-review.md) to hear suspect dialogue and joins, correct levels, fade edges or carry scene ambience without generating new footage. The optional whisper.cpp transcriber runs on the CPU.

The project list shows the latest job or saved work. Active, paused and interrupted jobs reopen in **Render**. A newer saved storyboard opens in **Storyboard**, a playable cut for the saved revision opens in **Review & export**, and unfinished setup opens in **Create**. Reopening never submits a new job. Choose **Restore draft** to recover unsaved browser edits or **Discard draft** to keep working from the saved revision. Switching stages preserves your edits, selection, batch marks and proposal.

In **Review & export**, check the selected cut number, pass and storyboard revision beside the download. A failed job or later edits leave that MP4 intact. Open **Earlier cuts** and choose a version to play or download it. The comparison leaves the selected cut and its editing controls unchanged.

To delete an earlier version, choose it under **Earlier cuts**, select **Remove cut** and confirm the cut number and storyboard revision. This permanently removes that cut and its project MP4. The editable storyboard, takes, images and copies you downloaded stay intact. The selected cut, the retained draft or final film and cuts required by other versions or jobs are protected. If the MP4 is in use, close its player and restart the studio to retry file deletion.

Choose **Save & continue to render** to check edits and save a revision, or **Continue to render** for an unchanged storyboard. Opening **Render** directly keeps the current shot, reference and edits and offers the same save there. If a check fails, correct the highlighted field and continue again. Choose **Render draft** to stop after a preview, **Render draft for approval** to review it before a final, or **Render final now** to spend the full render cost immediately. All three start a fresh pass. Check the opening still count and output sizes before submitting. The queue opens here automatically. On any project tab, select the film progress in the footer to return to the job. Each segment represents one shot in the submitted revision. The percentage counts completed shots, including reused takes. The time estimate averages the completed renders from this run and excludes final assembly. Different workflows or shot lengths can make it inaccurate. Select a completed shot to play it, or choose **Follow latest** to preview new results as they arrive. Drafts and approved finals show elapsed time and peak device VRAM sampled during rendering. Missing readings show **Unavailable**. Open **Job details** on the final to compare its measurements with the approved draft.

When ComfyUI sends live updates, the step count and percentage refer to the current operation. They can restart for another sampling pass. If the stream is unavailable, the studio continues checking the queue and history. The monitor warns after one minute without a generator response or five minutes without a change in operation or step. A warning does not cancel or resubmit the job.

From the repository root in PowerShell 7, launch the studio with the dedicated generator selected.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'
pwsh -File ./scripts/start-studio.ps1
```

Open [the local studio](http://127.0.0.1:4173) and create a project. **Create** opens with **Scenario**, **Target runtime** and **Film format**. For longer scenarios, choose **Expand editor**. **Close editor** and Escape both keep your edits in the brief. Write dialogue in quotation marks in **Scenario**, placing each line in its scene. Expand **Planning options** for visual style and workflow. For a new MiniMax H3 storyboard with an empty library and no inherited references, **Plan shots** proposes Wan text shots. Accepting the plan switches the project workflow to Wan text. For a 20–60 s film, use **Plan timed beats** with automatic image generation enabled to prepare missing references. Check the editable total runtime before planning. Choose **Save storyboard** to save a partial brief with no shots. Reopen the project to continue writing. A browser draft is a local recovery copy. Restoring it leaves the saved revision unchanged until you save.

Choose either **Plan shots** or **Plan timed beats** directly from the scenario. You only need one. **Plan shots** proposes shots for any positive runtime up to 3,600 seconds without creating images. **Plan timed beats** fits actions to a 20–60 second target and can generate missing stills when enabled. Both return an editable proposal for review and send the current Cast and portrait choices to the planner. In **Shot changes**, review proposed additions, positions, actions and costume changes. Use **Match** to reuse a person or enter a distinct name before accepting a duplicate. **Edit shot** lets you correct the visible cast and link a timed line independently. Check the prompt after a correction. A voice number is a cue, with no guarantee of the same voice across takes. **Discard proposal** leaves the roster and shots unchanged.

While **Plan shots** or **Propose changes** runs, the status beside the button shows the current step and elapsed time. With streaming replies from KoboldCpp or OpenAI, the character count grows as text arrives and starts over for a correction or retry. After five seconds without an update, the status shows how long it has been quiet. Loading a model, processing the brief or waiting for a custom planner that returns the whole reply at once can all cause a pause.

For a photo-led proposal, open **Choose images** on Create and import PNG or JPEG files. Give each image a name, category and visual details. Clear a thumbnail’s checkbox to exclude it from new assignments across both planning options. Save the storyboard to retain your choices, including an empty selection. Locked shots and protected edits keep their existing images. **Plan shots** uses names and descriptions and queues no image or video generation.

**Allow automatic image generation** starts off with imported photographs. A scenario-only H3 project starts with it on. Timed beats can then generate missing portraits, settings or opening frames with Wan. Turn it off to use only selected images. If a required input is unavailable, import it, request an individual image or switch to a compatible workflow such as Wan text. The same choice controls automatic opening frames at render time. An explicit image request works independently. Retrying preparation with unchanged inputs keeps the same selected images and reuses stills already produced for that request.

New studio projects default to **Full H3 takes and 5-second Wan shots**. The target runtime guides planning. filmMaker keeps the whole H3 picture and soundtrack, including dialogue after the target, and uses five seconds of each silent Wan take. The storyboard shows the estimated length. You can still trim a shot in **Review & export**. To use fixed cut durations, clear the checkbox when creating the project. Existing projects keep their previous timing. API clients can request the new timing with `fullTakes: true` when creating a project and retain that field when saving the storyboard.

To direct shots yourself, choose **Build storyboard manually**. Press Enter on **Add first shot** and type directly into **Render prompt**. Set the H3 target duration, then use **Add shot** to describe another shot or **Save storyboard** to keep the revision. No scenario or planner is required. Use **Create** to return to the same brief.

Shot labels use a short excerpt of the action or prompt. During generation, **View prompt** opens the active shot in **Job details**. Expand any shot there to read the submitted text even after editing the storyboard. In **Review & export**, open **Compare & trim**, select a **Review shot** and expand **Prompt for shot** to read the prompt from the playable cut.

For manual checks, see [shot labels](docs/prompt-labels.md), [the expanded editor](docs/prompt-editor.md), [proposal review](docs/prompt-brief.md) and [the rendering monitor](docs/prompt-monitor.md).

Press Enter on a shot card to focus its **Render prompt**, then Tab to **Expand editor**. Enter opens a larger field with the same draft and 12,000-character limit. Escape or **Close editor** returns to the button and keeps your changes. Tab again to **Cut duration (seconds)**. Choose **Save storyboard** to save the draft. Open **Advanced shot inputs** to edit references, workflow, scene settings or action. Close the section, then press Shift+Tab through the reference, lock and move controls to **Back to shot**. Press Enter to return to the same card. The inspector shows the shot title, save status and **Save storyboard** together. Edit the scenario in **Create**. Open **Film format** in **Create**, **Storyboard**, **Render** or **Review & export**. The stages share the same settings. Save a change to aspect ratio or generation quality as a storyboard revision. Frame rate applies to the next film without a save. Neither change alters a completed cut.

Add enough shots to fill the storyboard. Each new card scrolls into view beside the total cut length. Use **Move up** or **Move down** to change the order, or mark several cards to lock or unlock them together. For an unlocked shot, open **Shot options** to remove it. Escape closes the dialog without changes. **No take yet** means the shot is waiting for its first render. If you see **Media unavailable**, select that card again to retry playback.

New projects use **MiniMax H3 · Ref2VA**. New H3 shots start at 4 seconds and use one to three images (up to two Characters and one Setting). For text-only shots, choose **Wan 2.2 · Text to video** under **Project workflow**. **Test render** follows the project workflow until you select another workflow there.

Manual storyboards start in Landscape at Draft quality. Choose Landscape, Portrait or Square, then Draft or High. Save the storyboard to keep the format and quality. The selected dimensions apply to every shot, generated opening still and the final MP4. Frame rate applies to the next generation. The model defaults below are available in **Test render**.

| Workflow    | Model default | Landscape (16:9)        | Portrait (9:16)         | Square (1:1)  |
| ----------- | ------------- | ----------------------- | ----------------------- | ------------- |
| Wan text    | 480 × 320     | 512 × 288 or 1280 × 720 | 288 × 512 or 720 × 1280 | 384 or 640 px |
| Wan opening | 640 × 368     | 768 × 432 or 1280 × 720 | 432 × 768 or 720 × 1280 | 480 or 640 px |
| MiniMax H3  | 640 × 352     | 512 × 288 or 1024 × 576 | 288 × 512 or 576 × 1024 | 480 or 640 px |

For an H3-only film, open **Film format → Generation quality**. Choose **Target megapixels** to enter a pixel budget (1 MP = 1,000,000 pixels) for the selected aspect ratio, or **Custom resolution** to enter a width and height from 32 to 4096 pixels. H3 rounds each side to the nearest multiple of 32, so the actual aspect ratio and pixel count can vary slightly. Check the displayed size before saving. For example, 1 MP in Landscape gives 1344 × 736, while entering 1344 × 768 directly gives 1.032 MP.

When workflows differ, the smallest size in the selected preset column and quality applies to the entire film. For example, Wan opening and MiniMax H3 together use 512 × 288 for Landscape at Draft quality. The H3 override becomes inactive until all shots use H3 again. Choosing a new preset clears the override. Older projects keep their original sizes until you choose an aspect ratio. Existing cuts keep their recorded dimensions.

High renders more pixels. Memory requirements depend on clip length, model weights, references and ComfyUI memory management. The dedicated installation supports dynamic weight loading, offloading and tiled VAE retries. These can reduce peak VRAM use at a cost in speed. Only the model defaults have been hardware-qualified.

### Render a draft cut

Save the desired final format in the storyboard. Open **Render** to compare the actual draft and final dimensions and aspect ratios. Both use the displayed running time and frame rate. New H3-only films start at 24 fps. A previous export rate or an explicit change takes precedence. For older projects with individual shot sizes, choose and save a film aspect ratio before using **Draft**.

After rendering, the monitor shows the full cut unless you selected a shot. For a finished draft, choose **Render final** beside the target dimensions to approve it directly. Choosing **Render final** from **Review & export** also opens the render monitor once the job is accepted. Choose **Show full cut** to return from a selected take or **Review cut** to download the film.

**Render draft** checks both sizes and submits just the draft shots. Presets use the smaller size in the table. Custom H3 drafts keep the target ratio where the 32-pixel grid permits it and never enlarge a small target. Matching sizes need just one pass. **Render final now** still starts a fresh single pass at the selected final size.

Choose **Review cut** to play or download the verified MP4. The draft records the saved revision, takes, trims and final target. Unsaved storyboard edits stay separate. Retakes and trims apply to the current cut. The last finished film stays playable alongside a new draft. **Retry draft** reuses compatible completed shots and stays at draft resolution.

### Approve a draft

With a saved storyboard, open **Render** and select **Render draft for approval**. Wait for **Ready for review**. **Render draft** also lets you return later for the final pass. Neither starts final rendering on its own.

In **Review & export**, play the draft. Choose **Use this take** to change a selection and apply any trims, source offsets or sound adjustments. **Render final** approves the displayed cut and saved revision. A newer edit requires a fresh review. Each independent shot uses its selected seed, submitted prompt, ordered images, workflow, sampler and timing at the recorded target size. Shots already at that size need no new render. If a final fails, both the draft and last finished film stay playable. **Render → Retry final** reuses completed final shots.

In a mixed Wan and H3 film, check the shared dimensions in **Render** after planning. The film frame rate applies to both cuts. Wan keeps its approved independent opening image, including a generated still. A continuation waits for its final source, then uses the last displayed frame after frame-rate conversion, source offset and trims. An explicit frame number stays fixed. H3 uses its ordered references and starts with a cut.

If a pinned source is smaller than the target, choose a full-size take or clear the pin in **Storyboard**. Unlock a continuation before changing its source. If you kept a continuation after changing its source, confirm the desired binding in **Storyboard**. Save changes and use **Render → Preview corrections** to update the draft before approval.

For a synthetic mixed-film check from the repository root with dependencies installed, Chrome, FFmpeg and FFprobe available, run the following in PowerShell 7. Watch the cyclist workflow recover from a rejected source without repeating H3. The exported 20-second film should show matching bars across the first join and audible sound in the last ten seconds.

```powershell
$env:PLAYWRIGHT_CHANNEL = "chrome"; $env:FILMMAKER_MANAGE_QWEN = "0"; $env:COMFYUI_URL = "http://127.0.0.1:1"; npm.cmd test -- first-cut.spec.ts -g "mixed cyclist" --headed --output=dist/t
```

The [RTX 3090 study](docs/h3-pairs-3090.md) scored all ten videos independently. No draft passed every check, so the chance of a usable final after a successful draft remains unknown. A shared seed can still produce different framing, motion, timing and sound. Compare the result in **Review shot**. Pause the take, then switch between **Show approved draft** and **Show final** at the same time. Use **Preview corrections** to replace one shot independently.

For a guided check with synthetic media, run this command in PowerShell 7 from the repository root with dependencies installed, Chrome, FFmpeg and FFprobe available. Watch a fresh-seed retake start one second into the footage, then compare blue draft and red final at 2.75 seconds after restart. The failure scenario should keep both earlier players and retry only the rejected or wrong-size shot.

```powershell
$env:PLAYWRIGHT_CHANNEL = "chrome"; $env:FILMMAKER_MANAGE_QWEN = "0"; $env:COMFYUI_URL = "http://127.0.0.1:1"; npm.cmd test -- draft-cut.spec.ts -g "H3 promotion|failed final" --headed --workers=1 --output=dist/t
```

To watch a fixture-only walkthrough, run this from the repository root with the project dependencies installed, Chrome, FFmpeg and FFprobe available.

```powershell
$env:PLAYWRIGHT_CHANNEL = "chrome"; npm.cmd test -- draft-cut.spec.ts --headed --workers=1
```

The landscape example reopens an eight-second 512 × 288 draft at 24 fps with sound in its second shot. The final target remains 1024 × 576. No live generator is needed.

Each running studio owns one library exclusively. To start a second studio, choose a different `FILMMAKER_LIBRARY` and port. After a crash, the operating system releases ownership so the studio can recover its jobs.

Choose **Configuration → Storyboard planner → LLM provider**, then **Save planner**. The selection applies to **Plan shots**, **Plan timed beats** and **Draft image prompts** in every project and persists in `%LOCALAPPDATA%/filmMaker/planner.txt`. Planning sends the brief, storyboard and reference metadata, including descriptions. The first-cut API and **Plan timed beats** make multiple requests, including a check of the compiled prompts against the scenario. **Draft image prompts** sends the scenario and visual style with instructions for the requested roles. Images stay in the library.

- **Local LLM (KoboldCpp)** — On the Windows setup below, **Plan shots** starts Qwen4 automatically. Elsewhere, start KoboldCpp with a model loaded. Choose **Check planner** to see the active model. filmMaker reads the model ID from `http://127.0.0.1:5001/v1/models` before planning and calls the same server’s `/v1/chat/completions` without credentials. Change the port under **Configuration → KoboldCpp**. Before each request, filmMaker asks KoboldCpp for its context size and token count, then reserves 32 tokens for formatting and limits the reply to the remaining space. **Plan shots** allows up to 8,192 reply tokens and retries a truncated reply once with more concise descriptions. For **Propose changes**, the retry also leaves out existing H3 render prompts while retaining shot actions, dialogue and references. Review details you added only in the render prompts before accepting a proposal. **Draft image prompts** allows up to 4,096 reply tokens. If planning still reaches the limit, increase the model’s context size or shorten the brief or storyboard. If the local request fails, filmMaker keeps your data local.
- **OpenAI API** — Set the server-side `OPENAI_API_KEY` before launching the studio. The default model is `gpt-4.1-mini`. The configuration page checks for a key locally. Both **Plan shots** and **Draft image prompts** make API requests when OpenAI is selected.
- **Custom server** — Existing OpenAI-compatible deployments can still set `FILMMAKER_PLANNER_BASE_URL` (including the API prefix), `FILMMAKER_PLANNER_MODEL` and optionally `FILMMAKER_PLANNER_API_KEY`. With no saved choice the studio uses that configuration or defaults to OpenAI. A custom server’s key and model stay separate from the OpenAI option.

**KoboldCpp setup.** Under **Configuration → KoboldCpp**, enter the local port and choose how to start the server. Choose **Start KoboldCpp myself** for any manually loaded model. For automatic Qwen4 startup, choose **Let filmMaker manage Qwen4**, enter the trusted folder containing `koboldcpp.exe` and the preset filename, and ensure the preset points to `Qwen4-35B-A3B-Uncensored-Q4_K_M.gguf` in that folder with the same port. Choose **Save KoboldCpp settings** and restart the studio. **Check planner** shows the running model after startup. Saving checks the automatic setup without launching it. Saved settings in `%LOCALAPPDATA%/filmMaker/kobold.json` take precedence over `KOBOLDCPP_PORT`.

**Sharing the GPU on Windows.** Automatic management requires the dedicated ComfyUI at `http://127.0.0.1:8189`. With no saved settings, filmMaker looks for `koboldcpp.exe` and `qwen4-35b-a3b.kcpps` in `C:/ai/kobold` first, then `D:/kobold` on port 5001. When management is enabled, filmMaker closes the idle Qwen4 process just before submitting a new render. This also applies to a manually started copy using that preset, even if OpenAI is selected. Closing KoboldCpp clears its in-memory session. A render waits for an active filmMaker plan. If another client is using Qwen4, finish that request and retry the render. Other models are left alone.

The **Studio status** footer stays visible as you scroll or switch stages. It shows live work across the studio, including the model handling a plan or prompt draft, Wan 2.2 image or video generation, MiniMax H3 video generation, GPU handoffs and film assembly. Select the current project’s film progress to return to **Render**. On wider screens the right side shows the configured planner and Qwen4 load state separately. These refresh every five seconds while the tab is visible. Checking the status never starts Qwen4.

After rendering, **Check planner** leaves Qwen4 unloaded. The next local request to draft image prompts or plan shots checks the ComfyUI queue, releases cached models and starts KoboldCpp in the background with your saved model, GPU layers and context size. It uses a temporary loopback-only preset without opening a browser, leaving the saved file unchanged. OpenAI requests skip this step. Set `FILMMAKER_MANAGE_QWEN=0` before launching to manage the processes yourself.

The shot inspector checks edited inputs against the available generator workflows. Standalone renders check the graph, files and model inventory before entering the queue. Viewing, manually editing and saving a storyboard work offline.

**Plan shots** uses the **Project workflow** selected in Storyboard for unlocked shots, unless their scene specifies another workflow. New projects use MiniMax H3. H3 shots use separate cuts. Plan shots keeps the continuity notes and image references but ignores any frame link proposed for an H3 shot. For an exact opening frame from an earlier shot, use Wan opening for the receiving shot. For a mix of Wan and H3 shots, select **Automatic planning** under **Project workflow**. In this mode, manually added shots default to Wan text.

**Create** shows reference prompts and generated images beside the film brief. Planning opens a **Proposed** storyboard for review before any video render.

**Plan shots** selects references for the visible content of each H3 shot. Give imported images descriptive names, categories and details. Generated stills retain their generation details. The planner sees this metadata, so correct any differences from the actual image. A ship at sea can use just the ocean Setting as `<Picture 1>` even when the project also has a captain portrait. If no image fits, import one or choose **Automatic planning** to allow Wan text.

filmMaker builds the six [MiniMax Ref2VA sections](https://raw.githubusercontent.com/MiniMax-AI/MiniMax-H3/main/skills/h3-prompt-writing/references/ref-en.txt) from each proposed shot. Check the subject definitions, summary, retention instructions, shot description, soundscape and music in **Render prompt** after applying the proposal. The [Wan prompt guide](https://www.alibabacloud.com/help/en/model-studio/text-to-video-prompt) informs separate instructions for text and opening-frame shots. Saved prompts stay editable. Replan unlocked shots to use the new format.

In **Create**, use **Choose settings** or **New setting**. Add labelled views and choose a preferred view for the film. Save the storyboard to keep your selection.

When planning new H3 shots, filmMaker carries the previous H3 shot’s selected Setting into the same scene if the Setting input is free. Consecutive shots without a scene name count as one scene. A different scene, a different Setting or a prop in that input stops automatic reuse. Check **Shot Setting** and **Shot view** before rendering, especially when the location changes.

One portrait or one view is enough for H3. Upload or generate portraits in **Characters** and views in **Settings**. Open **Film images** for opening frames, props, costumes and style guidance.

Import up to three distinct H3 images or, with fewer than two images in the library, open **Create** and choose **Create missing references**. A linked portrait or a prop supplies its role automatically. Choose **Draft image prompts** to ask the configured planner for a portrait and an empty location in one request. With one existing image, the planner drafts only the missing role. Review and edit the prompts or type your own without using the planner. To regenerate the text, choose **Replace prompts with planner drafts**. Set **Reference image quality** for the missing images. Choose **Low** (640 × 368) for tests, **Medium** (960 × 544, the default) for exploring ideas or **High** (1280 × 720) for more detail. This changes only the new stills, leaving existing images and video resolution unchanged. When ready, choose **Generate 1 image** or **Generate 2 images**. Keep the page open. Review the stills and choose **Plan shots**. The PNGs are saved immediately in the project library. The portrait joins Cast and the Setting becomes a draft default for an empty storyboard. Save the storyboard to keep those assignments.

This step requires the Wan text weights and the versioned Wan opening still graph. filmMaker waits for local planning, unloads managed Qwen4, checks that ComfyUI is idle and releases cached models. It renders the missing stills in sequence with 10 high-noise and 10 low-noise steps each, then requests and checks GPU memory release. The project stays on MiniMax H3. If the second still fails, retry with the first image already in the library. With the dedicated ComfyUI and managed Qwen4 configured, `npm.cmd run qualify:references` tests generation, GPU release and local H3 shot planning in an isolated project.

Try a 20-second scenario in which a cyclist rides toward a station for five seconds, continues from the last frame to brake at its door for five seconds, then enters the waiting room for ten seconds. Import the exterior, cyclist portrait and interior before requesting the two Wan opening shots and H3 shot. With an empty library, Wan text can start the film and later shots can continue from an earlier frame. The planner binds structured transitions to shot identities, checks resolved workflows, durations and references, and requests one corrected proposal when those checks fail. Enter a visual style and quote any dialogue in the scenario. Select **Plan shots**, inspect the proposed workflow, action, duration and continuity for each beat, then choose **Use this plan** to save the revision. For H3 dialogue, **Plan shots** asks the planner to assign each quoted line to a shot, speaker and language. filmMaker inserts the original words and speaker IDs into the render prompt. Check speaker assignments in the proposal. Dialogue warnings identify unassigned lines and estimate speech time at 150 words/min. The planning ranges cover Wan text, Wan opening-frame and H3 Ref2VA. The installed generator workflows determine which shots can render.

With an existing storyboard choose **Propose changes** on **Create**. In **Storyboard**, compare the proposed shots with the current revision, including unsaved edits. Select **Edit shot** to adjust a prompt or duration. Choose a role thumbnail to change just that shot. For an unused photograph, choose the shot and role in **Assign to**, then select **Assign** and confirm the image in the library. Check **Previous references** and **Proposed references** for the image order, role and thumbnail. Review scene changes, inherited settings, opening and closing states, visible changes and reasons for discontinuities. A continuation identifies its source shot, pinned or selected take and zero-based frame. Last displayed frames include the current cut’s offsets and trims. Before footage exists, the studio uses the workflow frame rate. A changed source can revise later continuations even when their prompts match.

To try this with a simulated planner and generator, run the following from the repository root in PowerShell 7 with dependencies, Chrome, FFmpeg and FFprobe installed.

```powershell
$env:PLAYWRIGHT_CHANNEL = "chrome"; $env:FILMMAKER_MANAGE_QWEN = "0"; $env:COMFYUI_URL = "http://127.0.0.1:1"; npm.cmd test -- plan-review.spec.ts --headed --workers=1 --output=dist/t
```

Watch the cyclist replan. A portrait swap should show both images and mark the shot **Revised**. The rain shot should stay **Retained**. Shortening the cyclist’s approach from five to four seconds should move the last displayed frame from 79 to 63.

Open a shot card to see its number and action or prompt in the inspector. Use the checkboxes beside the cards to mark shots for batch locking, unlocking or retakes while keeping the same shot open. Lock a shot and request another plan. The review identifies changes and keeps the locked shot. Use Home and End in **Shot changes** to review a long proposal. Use Tab to reach the image and prompt controls. Press Enter or Space to expand a prompt. Revised prompts show the previous text first. **Use this plan** saves the revision and opens the shot editor. A failed save leaves the proposal editable. **Edit brief** returns to Create. If you change the brief, plan again before accepting. **Discard proposal** keeps your original storyboard. If planning fails, the scenario stays in **Create**. Retry with **Plan shots** or continue editing in **Storyboard**. To check duration validation manually, select an unlocked Wan opening-frame shot and enter 9 seconds. The shot inspector identifies the five-second limit, and saving requires a valid duration.

When **Cut ready** appears, open **Review & export** to play the current cut or choose **Download film** for its MP4. Change **Film format**, save the storyboard and open **Render** to render a new size. Mark shots for a retake, choose **Compare first** and render the marked shots. Choose a **Review shot** and **Review take** to preview a candidate. **Use this take** replaces the selection and can also restore an earlier take. Set start and end trims in frames and choose **Apply trims**. When the shots match the cut, choose **Review shot** and use **Move up** or **Move down** to change its storyboard position. **Save storyboard** applies the new order along with any other edits.

Saving a reorder during a render queues the editorial revision for assembly from the same takes after the active film finishes, including after restart. If a replacement fails, an independent reorder uses the previous playable takes. A submission marked **Needs review** can still be rechecked from its take. Earlier exports remain available. When saving a source duration changes the frame used by a continuation, choose **Review affected continuations** in Storyboard to compare the old and proposed frames. Choose **Keep existing continuations** or **Regenerate affected continuations**. The decision remains available after reopening the project.

### Correct selected scenes

Edit one or more shots and **Save storyboard**. In **Render**, choose **Preview corrections**. Check the current draft or film, resolution, revision and render count. The preview compares the saved inputs with each take in the playable cut. It shows which shots will reuse footage, which will render and which continuations follow a changed source. A pinned take keeps its source. A reference name change alone costs no renders.

Unlock any affected locked shot and save again before proceeding. Choose **Same seed** to keep the selected seeds or **Fresh seed** for new performances. **Apply corrections** keeps the cut’s frame rate, source offsets and trims. A failed replacement leaves the previous cut playable. After success, open **Review & export** to **Play previous cut** in another tab or compare and restore individual takes. Marked retakes keep the selected prompt, pictures, timing and speaker cues. H3 refreshes those speakers’ recordings from the saved Cast, including additions and removals. Use **Preview corrections** to apply other storyboard changes. **Render final now** starts a fresh full render.

For a walkthrough with an isolated library and a simulated generator, run this from the repository root in PowerShell 7 with the project dependencies, Chrome, FFmpeg and FFprobe installed.

```powershell
$env:PLAYWRIGHT_CHANNEL = "chrome"; $env:FILMMAKER_MANAGE_QWEN = "0"; npm.cmd test -- retake.spec.ts -g "preview corrections" --headed --output=dist/t
```

Watch the four-shot train example. Changing the third prompt should submit just one replacement. Restoring its original take should leave all four original takes selected without another render.

### Plan timed beats

In **Create**, check **Guided target**. An edit to **Target runtime** takes priority over a clear duration in the scenario, such as “a 40-second film”. Otherwise the guided target defaults to 20 seconds. Resolve conflicting times by entering the intended value. Use **Plan timed beats** for 20–60 seconds. **Plan shots** keeps the manual range of more than zero and up to 3,600 seconds.

The guided planner outlines the actions and ending, fits the visible intervals to the film frame rate and expands up to three shots at a time. It keeps locked shots in place and creates independent cuts for unlocked beats. It checks each action against the prompt and asks the selected planner to review the sequence. It can correct affected unlocked shots once. Review the prompts yourself, as the planner can miss a detail and cannot predict what the footage will show.

When you edit the scenario and choose **Plan timed beats**, the local planner saves context space by leaving out old generated H3 render prompts and repeated Cast and Setting descriptions for editable shots. It still receives the film’s character and location details, shot actions, continuity, reference assignments and shot overrides. Locked shots, preserved edits and manual H3 prompts stay in place. To let the planner rewrite a manual prompt, switch that shot back to automatic first. A long storyboard with many protected shots can still reach the local model’s context limit.

To try this with a configured planner and the [studio prerequisites](#check-the-studio-prerequisites), run from the repository root in PowerShell 7.

```powershell
pwsh -File ./scripts/start-studio.ps1
```

Open [the studio](http://127.0.0.1:4173), create a project and choose **Wan 2.2 · Text to video** under **Planning options** → **Planning workflow**. Enter “A pirate captain at the wheel spots a sail, extends a brass telescope and sees another ship.” Choose **Plan timed beats**. Expect 20 seconds within one film frame, with the extension visible before the reveal. Expand the prompts to check the actions. Choose **Use this plan**, then reload. The shots and timing should remain editable. Planning and saving do not submit video renders.

### Prepare references while planning

With a configured planner, the [dedicated generator](docs/dedicated-comfyui.md) and the [studio prerequisites](#check-the-studio-prerequisites), launch from the repository root in PowerShell 7.

```powershell
pwsh -File ./scripts/start-studio.ps1
```

In [the studio](http://127.0.0.1:4173), create a MiniMax H3 project. In **Create**, enter “A cyclist in a yellow coat walks into a stone station, then waits at a wooden jetty.” Check **Allow automatic image generation** and choose **Plan timed beats**. This option can run several local still renders before you review the proposal. Clear it to plan without generating images.

Expect matching references for the visible subjects, with up to two Characters and one Setting per H3 shot. The same cyclist can appear at multiple locations. Wan opening shots can use an Opening image or continue from the last displayed frame of the previous shot. Choose **Use this plan**. Inspect each shot’s **Visible cast** and **Shot Setting**. In Cast and Settings choose **Save to library** on a generated candidate to reuse it in a sequel. Save and reload to confirm the assignments.

For imported images, set **Reference name**, **Reference category** (Opening image, Prop, Costume or Style) and **Persistent details**. The planner sees this metadata and scene changes. Matching uses the name, role and description including changes for the scene, ignoring case and repeated whitespace. A different description can produce another still. Check the pictures yourself since the studio cannot confirm their visual content.

Each completed image stays in the project, even if you discard the proposal. If generation fails, reopen the same project, restore the brief draft if prompted and retry **Plan timed beats** with the option checked. If ComfyUI might already have accepted an image, the studio checks the original submission before generating another. Until it can resolve that submission, check the generator queue and history and retry from the same project. An unchanged storyboard and frame rate reuse the pending outline and completed images. Editing the plan requests a new outline.

### Check continuity across cuts

**Plan timed beats** tracks recurring people, costumes, places and props by name. The planner chooses which subjects and attributes matter. When a subject returns, the studio carries its last known facts into the render prompt, even after a cutaway. Check the prompts and footage for details the planner missed or named inconsistently. The check matches recorded values and cannot tell whether a generated performance follows them. Existing storyboards without tracked facts remain editable as before.

In **Storyboard**, open **Continuity facts** on a guided shot. **Starts as** inherits the previous value when blank. Record a **Visible change** and **Ends as** for an event within the shot. For a time jump, change of location or reverse angle, enter the new opening value and give a **Reason for discontinuity** for that attribute. This leaves other checks in force. The advanced opening and closing notes remain descriptive.

Use **Update continuity in prompt** on each affected shot. This changes the generated facts while keeping other prompt text. If you have edited the generated passage directly, the button inserts the revised facts alongside your edits. Remove any duplicates. You can save pending changes, but rendering waits for contradictory or stale shots to be resolved. Editing a guided prompt or fact selects **Keep this shot when replanning**. Clear it to allow a rewrite. Locked shots must also be unlocked.

To check this from the repository root in PowerShell 7 with the [studio prerequisites](#check-the-studio-prerequisites) and a configured planner, run

```powershell
pwsh -File ./scripts/start-studio.ps1
```

In [the studio](http://127.0.0.1:4173), create a Wan text project. In **Create**, enter “A courier carries a red box into a shop, hands it to the watchmaker and leaves. Cut to a clock. The watchmaker opens the box.” Open **Planning options** and choose **Plan timed beats**, then **Use this plan**. Check the handover and the owner in the closing shot. Change that shot's opening owner to the courier. Expect a conflict with the previous owner. Enter a reason such as “One year later the courier has bought it back”, update the prompt, save and reload. Confirm the reason and new owner remain. Discard or correct this deliberate test change before rendering.

### Review timed dialogue

Older projects and browser drafts open with any separately entered dialogue appended to **Scenario** in its original order. Move those lines into their scenes before replanning. Saving the storyboard keeps the combined brief.

In the same studio, create a project with **MiniMax H3** and import `examples/cyclist/signal-box.jpg` as a Location. Try this scenario in **Plan timed beats**.

> Inside the signal box, rain taps the glass. A courier says “This is yours,” repeats “This is yours,” hands over a box and leaves. A watchmaker replies in French from off screen, “Merci beaucoup !” The last shot is completely silent.

The planner reads quoted lines in scenario order. Quote each repetition where it occurs. For both **Plan shots** and **Plan timed beats**, filmMaker inserts each H3 line where the planner places a `[Speech]` marker in the action. If the planner supplies no markers, the lines come before the action. Check the proposed speakers, languages and off-screen cues. Times are relative to each shot. The estimate allows 150 words per minute plus 0.25 seconds before each line.

Expect two separate courier lines followed by the French reply. Expand the H3 prompts to check the words, rain and final silence. Apply, save and reload. Change one spoken word in **Render prompt** and choose **Check storyboard**. The studio should identify the affected shot and block generation. Restore the line or replan in **Create**. Try the same brief with **Wan 2.2 · Text to video** alone and expect a warning that Wan is silent.

Guided planning can move dialogue to a nearby unlocked H3 shot. It checks the planned performance against the visible cut, including trims and source offsets. These checks cover the prompt and available time. Listen to the result to judge the actual words, timing, voice continuity, ambience and silence.

### Recover a storyboard draft

With the dedicated generator running on port 8189, launch the studio from the repository root in PowerShell 7.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'; pwsh -File ./scripts/start-studio.ps1
```

Open [the studio](http://127.0.0.1:4173), create a project, add two shots with prompts, and save. Change a prompt, move the shot and reload. The saved order appears first. **Restore draft** brings back your edits, including the brief and inherited settings. Choose **Save storyboard** to create the next revision. To try discarding, change a prompt again, reopen the project in the same browser and choose **Discard draft**. The saved revision stays open.

To try independent drafts, leave a prompt unsaved, open the same project in a second tab, and edit the prompt there. Reload both tabs. Each tab offers its own draft. Closing a tab leaves its draft available when the project reopens.

To try a revision conflict, leave an edited prompt unsaved. Open the same project in a private window, change the saved prompt and save. Reload the original window. The recovery panel names the draft’s base revision and the newer saved revision. Choose **Discard draft** to keep the newer version, or **Restore draft** to edit the older one. Check the private window to see the newer prompt is still saved. When you choose **Save storyboard** in the original window, confirm the replacement to create a revision from the restored draft. If another save arrives while you decide, review the updated choice.

## Production workspace

### Replace a reference across a film

In **Storyboard → Manage images**, select the original picture and choose **Replace image everywhere**. Check the affected shot count, then upload a replacement or choose one from the library. Unlock any listed shots first. **Cancel** leaves the storyboard unchanged. Uploaded images stay in the library.

Compare the pictures and choose **Apply replacement**. This updates matching project, scene and shot assignments while keeping picture order and overrides that use other images. Guided shots using the image are marked **Keep this shot when replanning**. Review any prompt text that describes the old picture.

Choose **Close images → Save storyboard**, then **Render → Render final now**. This renders every shot again without replanning. **Review & export** shows the previous cut during rendering. Once the new film is ready, choose **Play previous cut** to compare.

### Edit individual references and shots

From the repository root, run `npm.cmd ci && npm.cmd start` and open [the studio](http://127.0.0.1:4173). Choose **Film images** from any stage. Select or drop several PNG or JPEG files into **Import reference**. Retry a failed file individually. Select each thumbnail to edit its name, category and persistent details. Under **Scene for changes**, choose or type a scene name to add details specific to that scene. Close the library and choose **Save storyboard** in **Storyboard**. Reopen the project to check the details, even before writing a scenario or adding shots.

The planner uses names and descriptions. A category organises the library. A shot role tells the renderer how to use an assigned image. In **Storyboard**, choose **Manage images** next to the selected shot. The selected image’s card links to every shot using that image.

Choose **Close images** or press Escape to return to **Manage images**. Add a five-second shot, select the Wan opening workflow under **Advanced shot inputs**, then open the library, choose the exterior and select **Use as opening image**. This overrides inherited references on this shot. After rendering, switch between **View reference** and **Play selected shot** above the preview. Add a second shot in a new scene, select H3, tick the person in **Visible cast** and choose the interior in **Shot Setting**. Use **Edit settings for** to set project defaults, scene overrides or shot overrides. References and LoRAs inherit independently. Choose custom inputs and remove their entries to omit them. The inspector shows the exact editable prompt and resolved order. Save, reopen and select the opening image’s **Edit shot** link to continue editing.

**Register installed LoRA** lists adapter files reported by ComfyUI. Declare the compatible Wan workflow and noise stage from the adapter’s documentation, choose a strength, and enter its trigger words. **Insert trigger words** puts them in the editable model prompt. Compatibility for custom adapters is user-declared. The qualified opening acceleration uses the LightX2V high/low pair. H3 accepts one to three image inputs and zero LoRAs.

To try a correction in a new project, clear **Full H3 takes and 5-second Wan shots** when creating it, add a Wan text shot, enter a render prompt and set **Cut duration** to 99 seconds. Add a second shot, enter a render prompt, then choose **Check storyboard**. Activate the shot 1 error with Enter. Focus returns to its duration beside the valid range and frame increment. Enter 1 second and check again. The studio reports both shots ready. A LoRA correction opens the relevant field in the affected shot, scene, or project settings. A reference card correction opens the affected card. If a scene is no longer assigned to a shot, its settings remain editable through the correction link, including when saving an empty storyboard.

Film export checks all shots after an edit or reload. **Save storyboard** can save edits while the generator is offline. **Check storyboard** reruns validation on the current draft without submitting jobs. If another editor saved a revision before generation, the studio opens that revision for review. Choose **Render final now** again to render it. **Render final now** checks the saved version again against the current ComfyUI nodes and installed model and LoRA files. It verifies project image versions and resolves each shot’s workflow, duration and continuation before submitting the first job. The preview can show the selected shot’s rendered take or a library reference. The film player, comparison and export controls use the saved cut.

## Workflows and opening images

For two people in a shared shot, supply a single opening image showing both. The [two-portrait preflight](docs/cast-preflight.md) found no matching still workflow on the dedicated installation.

All production ComfyUI workflows ship as versioned API graphs in filmMaker's `profiles` directory. The studio freezes a copy at queue time, then binds uploaded inputs and saves the submitted graph with each take. Edits in ComfyUI's saved-workflow folder cannot affect queued jobs. The configured generator supplies its installed nodes, models and LoRAs.

With the [dedicated ComfyUI instance](docs/dedicated-comfyui.md#run-the-dedicated-generator-and-studio) running on port 8189, launch the studio from the filmMaker repository root in PowerShell 7.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'
pwsh -File ./scripts/start-studio.ps1
```

Create a project and open **Test render**, then select **Wan 2.2 · Opening image**. Leave **Opening frame** set to **Generate from motion prompt**. Enter “A yellow bicycle leans against a red brick station at dusk. Leaves blow across the platform.” Set the seed to 3417 and select **Render test take**. ComfyUI uses the Wan text weights to generate a single still at the default 640 × 368 from that prompt and seed, then animates it with the Wan opening workflow. The finished take plays in the monitor. Its PNG appears in Film images and the opening-frame picker for reuse.

In a storyboard, an independent Wan opening shot generates its still when it has no assigned or inherited reference. To override a project or scene reference, choose custom references on the shot and clear the opening image input. Frame-linked shots use their selected source frame.

To supply your own opening, open **Test render** in a project, select **Wan 2.2 · Opening image**, and import a PNG or JPEG (up to 32 MiB). The image appears in the inspector. Enter a motion prompt, set the seed, and render. Choose **Lightx2v · high + low noise** with strength 1 to use the qualified settings. Select **None** to render without LoRAs using the base model's 20-step path. The monitor records the image name, SHA-256, applied files and strengths. Move the source file, reopen the project, select the saved opening frame and render again. The project owns the original bytes. The generator receives multipart uploads over HTTP, and the worker verifies the cached input by content before reuse.

The [Wan opening graph](profiles/wan-opening-v1.json) was qualified through Chrome with ComfyUI 0.48.0 on an RTX 4090. Install these files alongside the text encoder and VAE listed below.

| Directory        | File                                                      |
| ---------------- | --------------------------------------------------------- |
| diffusion_models | wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors          |
| diffusion_models | wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors           |
| loras            | wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors |
| loras            | wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors  |

The qualified five-second shot uses 81 generated frames at 640 × 368 and 16 fps (5.0625 s of source footage), four Euler steps split between high- and low-noise stages, CFG 1, shift 5, and LoRA strength 1 on each stage. Run `npm.cmd run qualify:opening` from the repository root to qualify a generated opening. Set `FILMMAKER_OPENING_IMAGE` to a local PNG or JPEG to qualify an imported opening. Chrome plays the retrieved video and verifies its dimensions and duration. The library and MP4 are retained under `qualification-results`.

## Render with H3 character and setting references

The [five-shot H3 study](docs/h3-pairs.md) compares 512 × 288 drafts with 1024 × 576 finals using the same seeds and references. You can [score saved takes offline](docs/h3-pairs.md#score-existing-renders-without-generating-video) without rendering again or filling in a score sheet. Keep direct rendering available and check the final before accepting it.

Start ComfyUI with the four model files below. From the filmMaker repository root in PowerShell 7, run `npm.cmd ci && npm.cmd start`. Open [the local studio](http://127.0.0.1:4173), add the cyclist in **Cast** with a default portrait and save the storyboard. In **Test render** select **MiniMax H3 · Ref2VA**. Choose the cyclist under **Cast member** and import the green-door workshop interior under **Setting**.

For a two-shot in **Test render**, use **Cast member** and **Second cast member**. Add **Setting** if needed. Follow the displayed picture numbers and check the whole take for drift or early fades. See the [two-portrait trial](docs/cast-preflight.md#direct-h3-video).

Enter “The cyclist in <Picture 1> opens the door and steps into the workshop in <Picture 2>. A hinge creaks and rain falls outside.” Choose **Swap picture order**. The room becomes picture 1 and the cyclist picture 2, including in the prompt. Render the shot and play the take with sound. The monitor shows the saved prompt, ordered roles and hashes after reopening the project.

The [H3 workflow](profiles/h3-ref2va-v1.json) uses one to three image references, native audio synthesis, 20 `res_multistep` steps with simple scheduling and no LoRA. The first reference binds to LoadImage node 137. A second reference adds node 139. A third adds [loader 140](profiles/h3-ref2va-v2.json). Node 136 receives the references in that order, the prompt, dimensions and frame count. Node 129 receives the seed. Node 130 combines the decoded video and audio at 24 fps and node 92 saves the MP4. Plan cuts of 4–15 s on 24 fps boundaries. Full takes round the target up to the next supported frame count (17k + 5), bounded to 124–362 frames at 24 fps. A 7 s target gives 175 frames (7.292 s). Fixed cuts up to 10 s use 243 source frames, and longer cuts use 362. The 15 s hardware run decoded 362 H.264 frames at 24 fps (15.083333 s of video) and 15.075 s of AAC audio.

| ComfyUI directory | File                                              |
| ----------------- | ------------------------------------------------- |
| diffusion_models  | minimax_h3_ref2va_pruned_int8_convrot.safetensors |
| text_encoders     | qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors      |
| vae               | minimax_h3_video_vae_int8_convrot.safetensors     |
| vae               | minimax_h3_audio_vae_fp32.safetensors             |

On 12 December 2026, Chrome drove the complete import, render and playback path against ComfyUI 0.48.0 on an NVIDIA GeForce RTX 4090 (24 GiB). Seed 20261212 produced a cyclist in a mustard jacket and white helmet who entered the green-door workshop and turned toward its lit lamp. filmMaker retrieved a 2,175,149-byte MP4 with SHA-256 `59b54cececfd293668dbf18b277f5f3f0d789e02311babe737db9b1971744fa7` from prompt `00c01d90-bf9c-49b1-80d3-543dcaef414c`. FFprobe counted 243 H.264 frames and a 32 kHz stereo AAC track, both 10.125 s. FFmpeg decoded both streams and measured a −6.9 dBFS audio peak and −38.0 dB mean. Chrome decoded stereo audio and advanced playback. To repeat, set `FILMMAKER_CHARACTER_IMAGE` and `FILMMAKER_SETTING_IMAGE` to the two local PNGs, then run `npm.cmd run qualify:h3`. The qualification saves a cyclist in Cast and keeps the MP4 and project under `qualification-results`.

## Qualified text-only workflow

[wan-text@1](profiles/wan-text-v1.json) uses Wan 2.2 A14B T2V. Its original qualification used ComfyUI 0.48.0 and an NVIDIA GeForce RTX 4090. Install these filenames in the corresponding ComfyUI model directories.

| Directory        | File                                                  |
| ---------------- | ----------------------------------------------------- |
| diffusion_models | Wan2_2-T2V-A14B_HIGH_fp8_e4m3fn_scaled_KJ.safetensors |
| diffusion_models | Wan2_2-T2V-A14B-LOW_fp8_e4m3fn_scaled_KJ.safetensors  |
| text_encoders    | umt5_xxl_fp8_e4m3fn_scaled.safetensors                |
| vae              | wan_2.1_vae.safetensors                               |

The qualified text graph generates 17 frames for cuts up to 1.0625 s, or 81 frames for longer storyboard cuts up to 5 s. Both lengths were rendered and decoded at 480 × 320 and 16 fps on the RTX 4090, with eight Euler steps split evenly between the high- and low-noise models, CFG 3.5 and shift 8. It accepts a prompt and seed with zero reference images and zero LoRAs. The graph uses stock loader, conditioning, sampling, VAE decode, CreateVideo and SaveVideo nodes. The declared output is node 14. The service downloads its MP4 through ComfyUI's file endpoint and probes and decodes it before enabling playback.

## Recover an interrupted render or export

To watch recovery without a GPU, run this command in PowerShell 7 from the repository root with Node.js 24.24+, npm dependencies, Chrome, FFmpeg and FFprobe installed. It launches isolated studios with synthetic footage and local test generators.

```powershell
$env:PLAYWRIGHT_CHANNEL = "chrome"; $env:FILMMAKER_MANAGE_QWEN = "0"; $env:COMFYUI_URL = "http://127.0.0.1:1"; npm.cmd test -- first-cut.spec.ts recovery.spec.ts draft-cut.spec.ts -g "pause finishes|cancel during|lost reference|malformed and incomplete|interrupting assembly|H3 promotion freezes" --headed --workers=1 --output=dist/t
```

Watch **Render** after each restart. A paused job should show one completed reference and wait for **Resume film**. Cancellation should leave that image in the library. Rechecking an uncertain job should retrieve its original result. In **Review & export**, the selected draft and its final should both play, and a trimmed replacement should be available even while a temporary file is locked.

From the repository root in PowerShell 7, with Node.js, FFmpeg, FFprobe and the [dedicated ComfyUI installation](docs/dedicated-comfyui.md) running on port 8189, launch the studio with the following command.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'; pwsh -File ./scripts/start-studio.ps1
```

Generate a two-shot film, stop the studio after ComfyUI accepts the first shot, then run the same command and reopen the project. The worker collects the accepted shot and continues the saved cut. Check the ComfyUI queue and history for one submission per shot.

The studio records the target generator and submission intent before sending the graph, the returned prompt ID, and the output location reported by that job. If the response is lost, it looks up the take's unique output prefix in the queue and history. Image transfers, history reads and media downloads retry temporary outages up to three times. A submission whose identity or output is still uncertain appears as **Needs review**. Check the job ID or output prefix in **Job details** and restore the original generator if necessary. Open **Render** when it shows **Needs attention**, then select **Recheck shot** for the indicated shot. For a standalone take, use **Recheck generator** in the take monitor. Rechecking reconciles the existing submission. Dependent shots wait for recovery while independent shots can finish.

If ComfyUI accepts a shot but loses the connection, restore the connection and use **Recheck shot**. Check the queue and history for one submission. New film renders and retakes stay blocked until the generator confirms the result. Rechecking a cancelled run recovers the submitted take only.

For a confirmed failure, fix the reported problem and save any storyboard changes. **Retry film** uses the latest saved storyboard and current output settings. It reuses compatible completed takes from the failed job and renders missing shots, changed inputs and continuations whose source take or frame changed. Trims carry over when the revision and frame rate stay the same. **Render final now** starts a fresh render of every shot.

To test retry, use two Wan text shots and cancel the second prompt in ComfyUI after it starts. Wait for **Film failed** on Render, reopen the project, then choose **Retry film**. Check that only shot 2 gets another submission and that the previous cut remains playable until **Review cut** opens the completed film.

To check assembly recovery, trim a shot in a completed film, select **Apply trims**, and stop the studio while the replacement assembles. Reopen the project with the same startup command. The old cut remains playable. The studio finishes the trimmed export from its saved takes and publishes it after FFmpeg verifies the film.

## Verification

From the repository root, check that `node --version` reports 24.24.0 or later. The launcher's runtime fallback does not apply to these commands. Install dependencies and the Playwright builds of Chromium and Firefox, then run the canonical checks. FFmpeg and FFprobe must be on PATH. On Windows, the launcher tests also use PowerShell 7 and Python 3 (`pwsh.exe` and `python` on PATH) to run a temporary generator on an isolated port.

```powershell
npm.cmd ci && npx.cmd playwright install chromium firefox && npm.cmd run verify
```

Verification checks formatting, Biome static and lint rules, strict TypeScript, browser workflows with an isolated SQLite library and a repeatable HTTP generator, dependency vulnerabilities and package integrity, secrets, and the production UI build. The browser tests generate real MP4 fixtures through FFmpeg. The **Wide studio** tests cover planning, storyboard editing and render setup in both browsers at all four [viewport sizes](#wide-studio-layout). Playwright emulates screen dimensions and device scale factors. Other tests use Chromium by default. Set `PLAYWRIGHT_CHANNEL=chrome` to use an installed Google Chrome for the Chromium project. To run a hardware qualification against the actual generator, run `npm.cmd run qualify:text`. It renders the Signal box prompt, plays the take in a browser, checks its dimensions and duration, and stores the recovered MP4 and SQLite catalogue under `qualification-results`.

GitHub Actions verifies pull requests and pushes to `main`. Eight Ubuntu runners split the Playwright tests. Each runs the canonical checks and logs individual test durations under **npm run verify**. A failed test stops its runner and cancels the other shards. A separate Windows runner tests the launcher with missing and invalid portable folders and checks assembly recovery while a file is locked. The **verify** check requires all eight shards and the Windows job to pass. Local verification runs the entire suite and reports all failures.

To rebalance the suite, sum the logged durations by file and adjust the five groups in `playwright.config.ts`. The sixth runner covers remaining workflow files. The seventh and eighth runners check the desktop layouts in Chromium and Firefox respectively. Add a desktop journey as a `desktop-*.spec.ts` test to run it in both engines at all four sizes. Keep each file in at most one group.

## Generate a film

With Node.js 24.24 or later, FFmpeg and FFprobe on PATH and the dedicated ComfyUI server running on port 8189, launch the studio from the repository root in PowerShell 7.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'; pwsh -File ./scripts/start-studio.ps1
```

Open [filmMaker](http://127.0.0.1:4173), create a project with **Full H3 takes and 5-second Wan shots** cleared, choose **Build storyboard manually** and add two Wan text shots with distinct prompts. Set each cut duration to 1 second. In the bottom bar, choose **Save storyboard**. The saved revision advances and the generator queue stays empty. Edit the second prompt and press Enter on **Render**. The summary shows the project name, **Unsaved draft**, saved revision 1 and **2 shots · 2 s**. Open **Film format** with Enter. Tab through the controls to choose Portrait, Draft and 24 fps. Switch to **Review & export** and back to **Render**. Confirm the summary still shows **288 × 512 · 24 fps**. **Render final now** stays disabled and the queue stays empty. Choose **Save & continue to render**. Check that revision 2 appears and the queue stays empty. Choose **Render final now** once the workflow check finishes. When the job completes, choose **Review cut** and confirm the player shows storyboard revision 2, 288 × 512 and 24 fps. The active job names the saved revision. You can close the browser and reopen the project to play or download the two-second MP4.

### Correct a missing reference on Render

Use the same launch command above with the [H3 workflow installed](docs/dedicated-comfyui.md). Create a new project, choose **Build storyboard manually** and add a shot. Set **Target duration** to 4 seconds and enter “The rider opens the workshop door.” Under **Advanced shot inputs**, choose **MiniMax H3 · Ref2VA** for **Planned workflow** and **Choose or omit references** for **Reference overrides**. Save the storyboard without selecting images.

Open **Render**, set **Film frame rate** to 25 under **Film format** and choose **Check storyboard**. **Render final now** stays disabled. Return to Storyboard. Open **Cast → Create film-only character**, name the rider and import `examples/cyclist/rider.jpg`. Link the portrait, add the member, close Cast and tick the rider in **Visible cast**. Choose **Save & continue to render**. The summary should still show 25 fps.

Set the frame rate to 121. Choose **Check storyboard** and follow the frame-rate error. Focus should return to the frame rate on Render. Enter 25 and wait for **Workflow ready**. Double-click **Render final now** and verify a single film job starts.

If a connection fails or the generator reports a missing workflow, restore the connection or installation and choose **Check storyboard** to retry. The studio checks again before starting a job.

Each submission freezes the storyboard revision and the ordered take selections. The service renders one GPU job at a time, fits each picture inside the export frame, preserves available audio and inserts silence for silent takes. The project keeps its previous playable film during a replacement render and after any failure. Versioned exports are stored under `<library>/<project ID>/exports/`.

### Monitor and pause a film

Use the launch command and prerequisites above. Start a two-shot film with fresh prompts as described above. Switch to **Storyboard** while the first shot renders. Expect **Rendering 1 of 2** beside **Render**. Reload, then select the status. Check that the same job continues with its original revision, even if you edit and save the storyboard. Choose **Pause after active shot** before the second shot starts. Close the browser and leave the studio service running. Once the first shot finishes, reopen the project and select **Render** beside **Paused**. Open **Job details** to verify the first shot is complete and the second is queued.

Other projects can render while this film is paused. Select **Resume film** and play the export. Both shots appear in storyboard order and the completed shot keeps its original take.

For a preview check, start a fresh film with three distinct Wan text shots. Setup collapses to the submitted revision, size and frame rate. During shot 2, select shot 1 in the queue, play it and choose **Pause after active shot**. Resume after shot 2 completes. Shot 1 stays selected through assembly, including if you visit **Storyboard** and return. Choose **Follow latest** to see shot 3, then **Review cut** to play all three shots. Return to **Render** and choose **Prepare another run** to focus the settings without starting a job.

### Cancel remaining shots

Use the launch command and prerequisites above. Add a third one-second Wan text shot, save the storyboard and start a new film in **Render**. During the first shot choose **Cancel remaining shots**. Dismiss the confirmation and verify that the run continues. Choose it again and confirm. While **Cancelling** shows beside **Render**, reopen the studio and return to the project. Only the active shot should finish. **Film cancelled** shows one completed shot and two cancelled shots. Preview the completed take and check that **Review & export** still plays the previous cut.

Start another run, choose **Pause after active shot** and wait for **Paused**. Confirm **Cancel remaining shots**. No further shot should start and **Resume film** should disappear. Cancellation affects only this run. To render again, choose **Render final now**.

## Continue from an earlier shot

From the repository root in PowerShell 7, start the studio with the qualified Wan opening workflow.

```powershell
npm.cmd ci && npm.cmd start
```

In the storyboard, add a five-second Wan opening-frame shot, import an exterior image, and describe the cyclist braking at the station door. Add a second five-second Wan opening-frame shot and describe the dismount. In **Transition**, choose **Continue from a frame**, select the first shot, and keep **Last frame of source cut**. Save and generate the film. Open **Test render** and select the second take. With the 16 fps source, the monitor identifies frame 79 of the first take as the second shot's opening image. The ten-second export plays both actions in order.

**Exact source frame** accepts a zero-based frame number. **Source take** lets you pin a previously completed take of the earlier shot. Its default follows the take selected for the new cut. Each dependent take stores the exact source take ID, frame index and extracted PNG. The worker uploads those pixels to ComfyUI after the source succeeds. A failed source blocks its continuations while independent work can proceed.

For the two-shot hardware qualification, set `FILMMAKER_OPENING_IMAGE` to the cyclist exterior PNG or JPEG and run `npm.cmd run qualify:continuation`. The browser drives both renders and plays the ten-second export under `qualification-results`.

## Review affected continuations

From the repository root with FFmpeg, FFprobe and the configured ComfyUI workflows available, start the studio in PowerShell 7.

```powershell
npm.cmd ci && npm.cmd start
```

Open [filmMaker](http://127.0.0.1:4173) and generate a cyclist film with three shots. Have the cyclist approach the station, dismount using the approach shot’s last frame, and enter using a separate project image or character reference. Render a fresh take for shot 1 with **Compare first**, select the candidate under **Review take**, and choose **Use this take**. The review lists shot 2 and the exact take and frame it consumed. **Keep existing continuations** assembles the new approach with the original dismount. Switch back to the first approach take, select the candidate again and choose **Regenerate affected continuations**. Play the replacement MP4. The dismount uses the chosen approach and shot 3 keeps its original take.

Trim one frame from the end of the approach and apply it. The review identifies each continuation whose source frame would change, including later shots that use a rebuilt continuation. An exact frame follows the selected take through a tail trim, and a pinned take stays attached to its original footage when switching source takes. The previous complete export remains available during regeneration and after a failed replacement.

## Compare takes and revise a cut

From the repository root, start the studio in PowerShell 7 with the same FFmpeg and ComfyUI setup used for the first film.

```powershell
$env:COMFYUI_URL = 'http://127.0.0.1:8189'; pwsh -File ./scripts/start-studio.ps1
```

Open [the studio](http://127.0.0.1:4173) and generate a film with three shots. Open shot 1 and mark shots 2 and 3 using their storyboard checkboxes. The inspector still identifies shot 1. Choose **Compare first** and **Render 2 marked shots**. Each marked shot gains a candidate under **Review take** while the previous film stays playable. Clear both marks to see **Render 0 marked shots** disabled. A shot added to the storyboard after the current cut was generated does not count towards that cut’s retakes.

For the trimming example, open a 16 fps film of two one-second shots. Pause in the second shot and choose **Select shot at playhead**. Rendering repeats the marked shots using their submitted inputs and settings. Choose **Same seed** to reproduce the request, or **Fresh seed** for another variation. **Compare first** leaves the current cut available until you choose a take. **Use all new takes** assembles the replacement only after the whole batch succeeds.

Open **Compare & trim**, choose a shot and switch **Review take** at a paused position to compare the same moment. **Loop join** plays the last half-second of the preceding shot and the first half-second of the selected candidate. For the first shot it loops the outgoing join. Choose **Use this take**, then select the earlier take and use it again. Each choice produces a new MP4 from the saved footage.

With a five-second shot from a ten-second take, choose the take marked **in cut** under **Review take**. At 16 fps, enter 32 in **Source offset (frames)** to preview seconds 2–7. At 24 fps, enter 48. **Loop join** previews the new timing. Choose **Apply source offset** to move picture and sound together. The offset is measured before the start trim. Existing trims and the length of the cut stay fixed. Switching candidates discards a pending offset. A saved offset stays with the shot when restoring a take or reordering shots. If the take and film rates differ, the studio caches a smaller preview beside the take for frame-accurate comparison.

An independent shot needs no new render. If the last displayed frame changes, review any affected continuations and choose whether to keep or regenerate them. Exact frame choices stay fixed. Reload the project and check the selected interval in **Review & export** and the downloaded film.

In the second shot, set **Trim start (frames)** to 1 and choose **Apply trims**. A 32-frame cut now contains 31 frames. Open **Compare & trim** and select shot 2 again under **Review shot**. Switch to **Retakes** and use **Move up** and **Save storyboard** to change its order. Both changes assemble automatically. The previous MP4 remains playable until the new version is ready.
