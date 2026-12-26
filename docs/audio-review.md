# Check a soundtrack and adjust the mix

Use PowerShell 7 in the repository root with the [studio prerequisites](../README.md#check-the-studio-prerequisites), the dedicated generator configured and a project with a playable draft or film. Launch with one command.

```powershell
pwsh -File ./scripts/start-studio.ps1 -WithComfyUI
```

Open the project at [the local studio](http://127.0.0.1:4173) and choose **Review & export → Check audio**. Expect **Needs attention**. The studio checks the current exported MP4 on CPU and has no qualified audio evaluator for unattended approval. **Play join** starts a second before the cut where possible. A line's times are seconds in the film after source offsets and trims. Listen through the end of the line. **Download audio report** saves a local JSON record including cut ID, revision, takes, format, mix and findings. It can contain private dialogue.

## Manual mix check

1. Choose **Adjust sound**, then a shot with audible background and no speech. Set gain to −6 dB and **Short fade** to **Both ends**. Select **Apply sound**. Play the new cut and download it. The shot should be quieter with short fades, with the same pictures, timing, duration and take count. Open **Adjust sound** again, select the shot and choose **Reset sound** to restore the original take audio.
2. For a silent gap, use a shot without an audio stream immediately after a longer take with unused sound. Listen to the available interval. If it contains only useful ambience, choose **Continue ambience** and apply. This plays the next part of the preceding take for the length of the gap. Do not use it for stray voices or effects. The option requires enough unused footage, no planned speech on either side, no explicit music cue in the donor's H3 music field, and no scene break or intentional silence. If a later edit makes that interval unavailable, reset the receiving shot's sound before repeating the edit.
3. Choose **Check audio** again after editing, including any final render. Listen for masking, unwanted changes or silence. Every mix edit assembles a fresh cut from the selected original takes. The take comparison player still plays the original audio.

Non-speaking shots allow −12 to +6 dB and fades up to 80 ms per edge. Planned speech restricts gain to ±3 dB and disables fades and ambience carry. Boosts use a latency-compensated peak limiter. A shot marked **Intentional silence** or **Complete silence** without planned speech offers a reversible mute for sound leaking into that shot. Changing project defaults or writing a new plan does not alter old cuts.

## How to interpret the evidence

- The local check decodes up to ten minutes of the assembled audio at 16 kHz stereo. It measures both channels in 20 ms windows. Silence means no window exceeded −50 dBFS RMS. Below 40% activity in a planned line, the report warns about possible truncation. Background noise can hide missing dialogue. Pauses and whispers can produce false alarms.
- The check compares up to 350 ms on either side of each join. A 10 dB change or transition into or out of silence flags a level jump. A change in zero-crossing rate above 0.12 per sample suggests an ambience change. A scene change, explicit silence or a continuity note such as “change of perspective” or “time jump” marks the transition as deliberate. Free-form descriptions can be ambiguous.
- For the same planned voice, a shift greater than 0.65 octaves in the median estimated pitch of strongly periodic windows prompts a speaker check. This coarse cue can be affected by effects, intonation and the recording. Verify speaker identity, off-screen placement, intelligibility and actual sound cues by listening.

## Optional offline transcription

Before launching, set `FILMMAKER_WHISPER_CLI` to the absolute local path of a trusted [whisper.cpp CLI](https://github.com/ggml-org/whisper.cpp/tree/master/examples/cli) and `FILMMAKER_WHISPER_MODEL` to an installed multilingual model file. Use a CPU-only installation. The studio requests `--no-gpu --language auto --output-json`, downloads nothing and sends nothing over the network. Leave both unset for measurements alone.

The CLI receives temporary 16 kHz mono WAV files for the audible planned line windows, up to 100 lines. The studio removes those files and the CLI's JSON output after processing. Check for leftover `listen-` directories inside the project's exports after a crash. The comparison ignores case and punctuation and uses the detected language's code or English name. Missing or invalid output, an unavailable model and unsupported checks leave human review necessary. Short clips can mislead language detection. The speaker remains unverified even when words match.

## Human calibration record

**Unqualified.** No real transcriber or independent human scores were available. The studio tests use timed synthetic tones, silence and a scripted CLI response. They verify the checks, playback and decoded exports only. Dashes indicate unmeasured results.

| Case                                                                  | Human-scored | False alarms | Missed lines or other critical errors | Inconclusive |
| --------------------------------------------------------------------- | -----------: | -----------: | ------------------------------------: | -----------: |
| Correct lines, ambient sound and planned changes                      |            0 |            — |                                     — |            — |
| Missing, late or truncated lines, including speech masked by ambience |            0 |            — |                                     — |            — |
| Wrong words, language or speaker                                      |            0 |            — |                                     — |            — |
| Level jumps, changed ambience, noise in planned silence               |            0 |            — |                                     — |            — |

For each case, retain representative correct and deliberately wrong exports in an isolated project. Keep drafts and finals separate. Record machine, render profile, seed, dimensions, model and CLI versions and elapsed check time. Have a listener score each timecoded line, cue and join against the frozen storyboard before seeing findings. Record acceptable, critical error or uncertain with a reason. Run **Check audio** on the same cut and retain its JSON beside the MP4. Count each correct event flagged as wrong as a false alarm and each actual error without a matching warning as a miss. Record uncertain and unavailable results separately, including unassessed critical cases. Keep per-event disagreements and raw counts with sample sizes. Repeat after changing the evaluator, thresholds, workflow or model.
