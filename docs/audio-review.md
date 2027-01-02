# Check a soundtrack and adjust the mix

Use PowerShell 7 in the repository root with the [studio prerequisites](../README.md#check-the-studio-prerequisites), the dedicated generator configured and a project with a playable draft or film. Launch with one command.

```powershell
pwsh -File ./scripts/start-studio.ps1 -WithComfyUI
```

Open the project at [the local studio](http://127.0.0.1:4173) and choose **Review & export → Check audio**. The studio decodes the current export on the CPU. It scores each event and join automatically and shows the overall verdict and evaluator version. An inspection never approves a final or requests a render. **Play join** starts a second before the cut where possible. A line's times are seconds in the film after source offsets and trims. Listen through the end of the line. **Download audio report** saves a local JSON record including cut ID, revision, takes, format, mix and findings. The JSON includes the overall score, event verdicts, evidence and the SHA-256 digests of the CLI and model if transcription ran. Keep it local because it may contain private dialogue.

## Check speech before trimming

H3 can speak earlier or later than planned. Run **Check audio** on the current cut with [local transcription](#optional-offline-transcription) enabled. Select a speaking shot under **Review shot** and change **Trim start** or **Trim end**. If the proposed range excludes part of a detected line, the editor warns you before **Apply trims**. Times refer to the current film. Reduce the trim to keep the line and listen to both ends.

This warning uses the current cut only. It cannot find speech already missing from that cut. Missing or ambiguous transcript evidence calls for listening by ear. The planned intervals still protect the script when applying trims and offsets. Check audio again after an edit.

## Manual mix check

1. Choose **Audio**, then a shot with audible background and no speech. Set gain to −6 dB. Expand **Fades and ambience** and set **Short fade** to **Both ends**. Select **Apply sound**. Play the new cut and download it. The shot should be quieter with short fades, with the same pictures, timing, duration and take count. Open **Audio** again, select the shot and choose **Reset sound** to restore the original take audio.
2. For a silent gap, use a shot without an audio stream immediately after a longer take with unused sound. Listen to the available interval. If it contains only useful ambience, choose **Continue ambience** and apply. This plays the next part of the preceding take for the length of the gap. Do not use it for stray voices or effects. The option requires enough unused footage, no planned speech on either side, no explicit music cue in the donor's H3 music field, and no scene break or intentional silence. If a later edit makes that interval unavailable, reset the receiving shot's sound before repeating the edit.
3. Choose **Check audio** again after editing, including any final render. Listen for masking, unwanted changes or silence. Every mix edit assembles a fresh cut from the selected original takes. The comparison monitor starts muted so the cut audio remains clear.

Non-speaking shots allow −12 to +6 dB and fades up to 80 ms per edge. Planned speech restricts gain to ±3 dB and disables fades and ambience carry. Boosts use a latency-compensated peak limiter. A shot marked **Intentional silence** or **Complete silence** without planned speech offers a reversible mute for sound leaking into that shot. Changing project defaults or writing a new plan does not alter old cuts.

## How to interpret the evidence

- The local check decodes up to ten minutes of the assembled audio at 16 kHz stereo. It measures both channels in 20 ms windows. Silence means no window exceeded −50 dBFS RMS. Below 40% activity in a planned line, the report warns about possible truncation. Background noise can hide missing dialogue. Pauses and whispers can produce false alarms.
- The check compares up to 350 ms on either side of each join. A 10 dB change or transition into or out of silence flags a level jump. A change in zero-crossing rate above 0.12 per sample suggests an ambience change. A scene change, explicit silence or a continuity note such as “change of perspective” or “time jump” marks the transition as deliberate. Free-form descriptions can be ambiguous.
- For the same planned voice, a shift greater than 0.65 octaves in the median estimated pitch of strongly periodic windows prompts a speaker check. This coarse cue can be affected by effects, intonation and the recording. Verify speaker identity, off-screen placement, intelligibility and actual sound cues by listening.

## Optional offline transcription

Before launching, set `FILMMAKER_WHISPER_CLI` to the absolute local path of a trusted [whisper.cpp CLI](https://github.com/ggml-org/whisper.cpp/tree/master/examples/cli) and `FILMMAKER_WHISPER_MODEL` to an installed multilingual model file. Use a CPU-only installation. The studio requests `--no-gpu --language auto --output-json`, downloads nothing and sends nothing over the network. Leave both unset for measurements alone.

The CLI receives one temporary 16 kHz mono WAV for each complete selected shot containing planned dialogue, up to 100 lines. Each line keeps its own activity check. A single line may match the words of a late segment while failing timing. With multiple lines, only a uniquely overlapping segment can identify the words. Segment boundaries have a 50 ms tolerance. Ambiguous alignment, missing timestamps or coarse partial overlaps cannot certify timing. The studio removes those files and the CLI's JSON output after processing. Check for leftover `listen-` directories inside the project's exports after a crash. The comparison ignores case and punctuation and uses the detected language's code or English name. Missing or invalid output, an unavailable model and unsupported checks leave human review necessary. Short clips can mislead language detection. The speaker remains unverified even when words match.

## Automatic scoring

For a requested ticking cue, the studio also checks short transients in each stereo channel. The report lists their times in the cut. At least four regularly spaced events can establish a rhythm. Evenly spaced clicks cannot identify the source. Faint or irregular clicks need review even if the average level falls below the ordinary silence threshold. See the [saved scoring study](scoring-replay.md).

The `audio@2` report marks each event **Pass**, **Fail** or **Inconclusive**. Any failure takes precedence. Otherwise, the overall score passes only if every event passes. **Needs attention** flags failures or unresolved checks. Correct the known problems first and use optional listening for uncertain results. A new cut gets a new report.

- The report fails unexpected sound in intentional silence, missing required sound, unplanned level jumps, speech outside the selected interval and lines with very little activity. A planned change passes the join check. A large spectral change alone is inconclusive.
- The activity check uses the planned interval. A late line can still be identified in the full shot while failing its planned window. Word or language mismatches fail. A matching transcript can pass the line check only if timing and activity also pass.
- A separate speaker finding remains inconclusive even if the words match. Pitch shifts are clues only. Audible named cues, unspecified ambience, untimed dialogue and missing transcription cannot be certified from levels. A missing or undecodable track leaves the score inconclusive.
- The API retains the `kind` field. A planned join or a verified line can now return `pass`. Each finding includes `check` and `verdict`. Timed lines report `activity` and `timing` separately from recognised `words`, `language` and the `located` segment when available. Use `score.verdict` for the overall result. A passing audio report alone cannot qualify automatic promotion.

## Known-answer calibration

From the repository root, with Node 24.24 or later, installed dependencies and FFmpeg on PATH, run this CPU-only command. The [calibration guide](calibration.md) covers output paths, the two-voice speech test and local model setup.

```powershell
npm.cmd run qualify:review -- audio
```

The waveform controls encode diagnostic tones and silence to AAC, decode the result, then score the pre-labelled intervals and joins. Expect the stable join and deliberate perspective change to pass. The unexpected level jump, noise in silence, missing cue and missed or clipped speech windows should fail. The spectral change, specific cue and changed pitch should remain inconclusive. These are signal tests. The tone labelled as a speaker change is a pitch proxy.

For the optional speech controls, supply a directory with `line.wav` and preferably `other.wav`. Use two different voices reading “The last train has gone.” in English, 1–4 seconds each. The same speech is compared with correct words, wrong words, a French language requirement, a different voice, a five-second delay and a version keeping only the first quarter. The second voice control is omitted when `other.wav` is absent. Keep unresolved speaker checks in the results.

Each row identifies the check under test and its expected result before inspection. A positive control that fails is a false alarm. A negative control that passes is a miss. Inconclusive negative controls are unresolved critical cases. A scripted CLI used by browser tests is labelled separately from real transcription. Repeat after changing the evaluator, thresholds or model.
