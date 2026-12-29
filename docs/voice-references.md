# The missing ticket

## Using voices in Cast

1. In **Cast**, edit each speaker and upload a recording you have permission to use. Choose a PCM WAV or MP3 up to 30 seconds and 16 MiB. Listen beside the name, apply changes and save the storyboard. A failed upload leaves the last good recording in place.
2. In **Storyboard**, link each line from **Plan shots** or **Plan timed beats** with **Speaker** or **Off-screen speaker**. A name in free text alone has no effect. An off-screen voice needs no portrait. H3 still needs a picture, such as a setting. Leave any speaker without a recording for H3 to perform freely.
3. Check the filename beside each speaker cue before rendering. Up to three distinct recorded speakers can share one shot. Repeated lines reuse the first slot assigned to that person. Split the shot or remove a recording if you exceed three. If two people share a cue, check the links and replan the dialogue with distinct numbers.
4. If a file is missing, replace it in Cast or clear the assignment. If the backend lacks voice support, check the [dedicated installation](dedicated-comfyui.md) for LoadAudio, the H3 standalone audio inputs and audio VAE. You can still render without recordings.
5. Render and inspect the selected take in **Review & export**. Play the cut and download the film. Listen for the scripted lines. The samples guide the generated voices. Replacing a sample affects future renders and leaves existing takes, queued work and retries intact.

## Repeat the hardware check

Use Windows with PowerShell 7, Node.js 24.24+, npm, FFmpeg, FFprobe, Edge and the Microsoft Hazel Desktop and Microsoft Zira Desktop speech voices. Configure [ComfyUI](dedicated-comfyui.md) with the H3 weights and leave port 8189 free or running that dedicated installation. From the repository root run

```powershell
npm.cmd ci && pwsh -File ./scripts/qualify-voices.ps1
```

This spends one H3 render. It creates both WAVs locally with the same unrelated passage about a breeze and golden trees. It uses the supplied signal box image, a fixed storyboard and an isolated Studio library. No planner or personal media is required. The launcher prints the private run folder under `projects/voices`. Keep recordings and generated files out of published evidence.

Expect one passing browser test. Open Hazel.wav and Zira.wav in the run folder, then play ticket.mp4 under its result folder. Compare the first and last lines with each other and with the first sample, then compare the answer with the second sample.

| Time  | Off-screen assignment | Script                              |
| ----- | --------------------- | ----------------------------------- |
| 0–3 s | Hazel · S2 · Audio 1  | Did you find the missing ticket?    |
| 3–6 s | Zira · S1 · Audio 2   | Yes, it was inside my coat.         |
| 6–9 s | Hazel · S2 · Audio 1  | Good. We can still catch the train. |

The [browser scenario](../qualification/voices.ts) checks the reopened storyboard, ready take and completed ComfyUI history. It follows each accepted H3 audio connection to the staged bytes and compares them with the uploads. It checks the saved hashes, cue bindings, timed script, video playback, downloaded dimensions, frame count and audible soundtrack. [Routine CI](../tests/voice-qualification.spec.ts) exercises those same checks with two tones, a controlled service and fixture footage.

## Live result

**Technical pass, 29 December 2026.** The dedicated ComfyUI 0.48.0 installation on an RTX 3090 executed the [v3 audio workflow](../profiles/h3-ref2va-v3.json) for `h3-ref2va@1` in 177.05 seconds. The accepted graph included the audio VAE, both recordings byte for byte in the order above, the original dialogue and all three timing cues. The saved take matched. Edge played the cut and the downloaded MP4 decoded with 240 frames at 24 fps, 512 × 288, 10 seconds and an audio peak of −2.09 dBFS.

**Listening observations.** I heard all three lines clearly and none of the sample text. The first and last lines shared Hazel’s British vowel sounds. The answer sounded closer to Zira’s American pronunciation. Both retained the synthetic cadence of the recordings. The answer began around 2.65 seconds and the last line around 5.45 seconds, both early. Speech ended around 7.62 seconds, leaving a quiet tail. This single off-screen exchange gives no measure of likeness across scenes, lip sync or repeatability. Likeness and precise delivery are outside the technical pass criteria.
