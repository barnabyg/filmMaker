# filmMaker

filmMaker saves projects and renders takes through a local ComfyUI instance. A take keeps the submitted prompt, seed, workflow version, resolved graph, and the retrieved MP4.

## Render your first shot

Install Node.js 24.24 or later and make FFmpeg and FFprobe available on PATH. Start ComfyUI with the model files described below. From the repository root, run this command in PowerShell 7.

```powershell
npm.cmd ci && npm.cmd start
```

Open [the local studio](http://127.0.0.1:4173), create a project named **Signal box**, and select **Wan 2.2 · Text to video**. Enter “A yellow bicycle stands beside a red brick signal box at dusk. A leaf drifts past the camera.” Set the seed to 3417 and click **Render shot**. The monitor shows the retrieved take after FFmpeg verifies the video. Return to Projects and reopen Signal box to play the same MP4. The service keeps working if you close the browser.

The studio listens on the loopback interface. Set `FILMMAKER_PORT` to change the default port, `FILMMAKER_LIBRARY` to choose the project library (default `projects` in the project root), and `COMFYUI_URL` to change the default generator address of `http://127.0.0.1:8188`. The library contains the SQLite catalogue and project folders with original take media. Stop the service before copying an entire library for backup.

## Plan and edit a storyboard

From the repository root in PowerShell 7, run `npm.cmd ci && npm.cmd start`. Open [the local studio](http://127.0.0.1:4173), create a project and scroll to **Storyboard**. Choose **Add shot**, enter a render prompt and cut duration, then **Save storyboard**. Reopen the project to continue editing the saved revision.

For scenario planning, set a server-side `OPENAI_API_KEY` before starting the studio. **Plan shots** sends the current film brief and storyboard text to the configured planner. The default is OpenAI Chat Completions at `https://api.openai.com/v1` using `gpt-4.1-mini`. For another OpenAI-compatible planner, configure `FILMMAKER_PLANNER_BASE_URL` (including its API prefix), `FILMMAKER_PLANNER_MODEL`, and, when required, `FILMMAKER_PLANNER_API_KEY`. Only the OpenAI origin uses the `OPENAI_API_KEY` fallback. Viewing, manually editing and saving a storyboard work offline.

Try a 20-second scenario in which a cyclist rides toward a station for five seconds, continues from the last frame to brake at its door for five seconds, then enters the waiting room for ten seconds. Specify two Wan opening-frame shots and an H3 shot using the cyclist portrait and interior as references. Enter a visual style and dialogue. Select **Plan shots**, inspect the proposed workflow, action, duration and continuity for each beat, then choose **Apply proposal** and **Save storyboard**. Dialogue warnings identify unassigned lines and estimate speech time at 150 words/min. The planning ranges cover Wan text, Wan opening-frame and H3 Ref2VA. The installed generator workflows determine which shots can render.

Lock a shot and request another plan. The review identifies changes and keeps the locked shot. Discarding a proposal keeps the current edit. To check duration validation manually, select an unlocked Wan opening-frame shot and enter 9 seconds. The shot inspector identifies the five-second limit, and saving requires a valid duration.

## Workflows and opening images

All production ComfyUI workflows ship as versioned API graphs in filmMaker's `profiles` directory. The studio freezes a copy at queue time, then binds uploaded inputs and saves the submitted graph with each take. Edits in ComfyUI's saved-workflow folder cannot affect queued jobs. The configured generator supplies its installed nodes, models and LoRAs.

Use the startup command above, create a project, select **Wan 2.2 · Opening image**, and import a PNG or JPEG (up to 32 MiB). The image appears in the inspector. Enter a motion prompt, set the seed, and render. Choose **Lightx2v · high + low noise** with strength 1 to use the qualified settings. Select **None** to render without LoRAs using the base model's 20-step path. The monitor records the image name, SHA-256, applied files and strengths. Move the source file, reopen the project, select the saved opening frame and render again. The project owns the original bytes. The generator receives multipart uploads over HTTP, and the worker verifies the cached input by content before reuse.

The [Wan opening graph](profiles/wan-opening-v1.json) was qualified through Chrome with ComfyUI 0.48.0 on an RTX 4090. Install these files alongside the text encoder and VAE listed below.

| Directory        | File                                                      |
| ---------------- | --------------------------------------------------------- |
| diffusion_models | wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors          |
| diffusion_models | wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors           |
| loras            | wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors |
| loras            | wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors  |

The qualified five-second shot uses 81 generated frames at 640 × 368 and 16 fps (5.0625 s of source footage), four Euler steps split between high- and low-noise stages, CFG 1, shift 5, and LoRA strength 1 on each stage. To run the hardware qualification, set `FILMMAKER_OPENING_IMAGE` to your local test image, then run `npm.cmd run qualify:opening` from the repository root. Chrome plays the retrieved video and verifies its dimensions and duration. The library and MP4 are retained under `qualification-results`.

## Qualified text-only workflow

[wan-text@1](profiles/wan-text-v1.json) uses Wan 2.2 A14B T2V on ComfyUI 0.48.0 and an NVIDIA GeForce RTX 4090. Install these filenames in the corresponding ComfyUI model directories.

| Directory        | File                                                  |
| ---------------- | ----------------------------------------------------- |
| diffusion_models | Wan2_2-T2V-A14B_HIGH_fp8_e4m3fn_scaled_KJ.safetensors |
| diffusion_models | Wan2_2-T2V-A14B-LOW_fp8_e4m3fn_scaled_KJ.safetensors  |
| text_encoders    | umt5_xxl_fp8_e4m3fn_scaled.safetensors                |
| vae              | wan_2.1_vae.safetensors                               |

The graph generates 17 frames at 480 × 320 and 16 fps, with eight Euler steps split evenly between the high- and low-noise models, CFG 3.5 and shift 8. It accepts a prompt and seed with zero reference images and zero LoRAs. The graph uses stock loader, conditioning, sampling, VAE decode, CreateVideo and SaveVideo nodes. The declared output is node 14. The service downloads its MP4 through ComfyUI's file endpoint and probes and decodes it before enabling playback.

## Verification

From the repository root, install dependencies and Playwright Chromium, then run the canonical checks. FFmpeg and FFprobe must be on PATH.

```powershell
npm.cmd ci && npx.cmd playwright install chromium && npm.cmd run verify
```

Verification checks formatting, Biome static and lint rules, strict TypeScript, browser workflows with an isolated SQLite library and a repeatable HTTP generator, dependency vulnerabilities and package integrity, secrets, and the production UI build. The browser tests generate real MP4 fixtures through FFmpeg. Set `PLAYWRIGHT_CHANNEL=chrome` in the environment to use an installed Google Chrome. To run a hardware qualification against the actual generator, run `npm.cmd run qualify:text`. It renders the Signal box prompt, plays the take in a browser, checks its dimensions and duration, and stores the recovered MP4 and SQLite catalogue under `qualification-results`.

## Generate a film

From the repository root in PowerShell 7, with FFmpeg, FFprobe and the configured ComfyUI server available, run:

```powershell
npm.cmd ci && npm.cmd start
```

Open [filmMaker](http://127.0.0.1:4173), create a project and add two storyboard shots using Wan text to video. Enter a distinct render prompt for each shot and set each cut duration to 1 second. Select **Save storyboard**, set the export dimensions and frame rate, then select **Generate film**. Close the browser while the service runs. When you reopen the project, play or download the two-second MP4. The film follows the saved shot order and uses the export settings submitted with that revision.

Each submission freezes the storyboard revision and the ordered take selections. The service renders one GPU job at a time, fits each picture inside the export frame, preserves available audio and inserts silence for silent takes. The project keeps its previous playable film during a replacement render and after any failure. Versioned exports are stored under `<library>/<project ID>/exports/`.

## Continue from an earlier shot

From the repository root in PowerShell 7, start the studio with the qualified Wan opening workflow.

```powershell
npm.cmd ci && npm.cmd start
```

In the storyboard, add a five-second Wan opening-frame shot, import an exterior image, and describe the cyclist braking at the station door. Add a second five-second Wan opening-frame shot and describe the dismount. In **Transition**, choose **Continue from a frame**, select the first shot, and keep **Last frame of source cut**. Save and generate the film. With the 16 fps source, the take monitor identifies frame 79 of the first take as the second shot's opening image. The ten-second export plays both actions in order.

**Exact source frame** accepts a zero-based frame number. **Source take** lets you pin a previously completed take of the earlier shot. Its default follows the take selected for the new cut. Each dependent take stores the exact source take ID, frame index and extracted PNG. The worker uploads those pixels to ComfyUI after the source succeeds. A failed source blocks its continuations while independent work can proceed.

For the two-shot hardware qualification, set `FILMMAKER_OPENING_IMAGE` to the cyclist exterior PNG or JPEG and run `npm.cmd run qualify:continuation`. The browser drives both renders and plays the ten-second export under `qualification-results`.
