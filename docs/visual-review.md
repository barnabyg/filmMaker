# Inspect a cut locally

From the repository root in PowerShell 7, with the [Windows prerequisites](../README.md#check-the-studio-prerequisites), the dedicated filmMaker generator configured and a project containing a playable draft or finished film, launch with one command.

```powershell
pwsh -File ./scripts/start-studio.ps1 -WithComfyUI
```

Open the project at [the local studio](http://127.0.0.1:4173), then **Review & export → Inspect picture**. With no vision model configured, expect **Needs attention** and a strip of frames for each shot. Click a timecode to pause the current player on that frame. Times are minutes, seconds and frames from the beginning of this cut. Compare the last image of one shot to the first of the next. Change a source offset, wait for the new cut and inspect again. The old report disappears. Inspection never schedules a retake or approves a final.

FFmpeg reads the assembled MP4, including the applied offsets, trims, framing and rate conversion. It takes opening, middle and closing images and up to four around the largest within-shot change in a 16 × 10 brightness grid. Tiny actions can be missed and a lighting change or a camera move can dominate. Review the moving footage too. A failed frame decode is a technical problem. A successful decode says nothing about whether an action happened.

## Optional evaluator

Use a **trusted, offline** Ollama server bound to `127.0.0.1` on this PC. Disable cloud features in the server process with `OLLAMA_NO_CLOUD=1`, restart it and verify the [local-only setting](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features) before use. Keep this instance dedicated to review. Use installed local weights that support multiple images and structured JSON output. Leave them unloaded until review. The studio does not install or pull models. Text-only KoboldCpp is insufficient.

Set `FILMMAKER_VISION_MODEL` to the exact local `name:tag` from the server's inventory in the studio's environment before running the same command. `FILMMAKER_VISION_PORT` defaults to `11434`. Leave the model unset to disable inference. Only numeric loopback connections are used, without proxies or redirects. The studio checks model metadata and refuses cloud names, remote models and missing vision capability. The server itself must be trusted to process requests locally.

The studio reserves its render slot, checks that Ollama is idle, hands off managed Qwen and asks the idle dedicated generator to release memory. It requires reported free GPU memory of at least the model size plus 2 GiB. This is an estimate and does not guarantee that the context will fit. Each call includes the current planned action, state and ordered JPEG samples, plus the previous plan and closing frame when available. The evaluator is asked to respect intentional discontinuities. It must cite a sampled frame for the action and one of the two boundary frames for each join. The studio requests [model unloading](https://docs.ollama.com/faq#how-do-i-keep-a-model-loaded-in-memory-or-make-it-unload-immediately) on success or failure and checks residency. If unavailable, inspect manually.

**Download visual report** saves local JSON with the cut, revision, take IDs, frame rate, sampled frame numbers and any observations, model name and digest. The report omits the images. Observations can contain sensitive story details. Keep the report with the corresponding MP4 and storyboard. Results are advisory and limited to the current cut. This evaluator has no authority to promote or repair footage.

## Human calibration record

**Unqualified.** No representative clips with independent human scores have been evaluated on the target machine. Browser fixtures validate evidence handling only. Dashes below mean unmeasured.

| Case                 | Human check                                                | Scored | Missed critical errors | False alarms | Inconclusive |
| -------------------- | ---------------------------------------------------------- | -----: | ---------------------: | -----------: | -----------: |
| Omitted extension    | Brass telescope visibly lengthens before the captain looks |      0 |                      — |            — |            — |
| Reversed entrance    | Cyclist crosses from outside to inside                     |      0 |                      — |            — |            — |
| Changed character    | Same person across the join with the planned appearance    |      0 |                      — |            — |            — |
| Incorrect prop state | Lamp becomes lit and stays lit on the next view            |      0 |                      — |            — |            — |
| Intentional cut      | Planned change of time or angle is acceptable              |      0 |                      — |            — |            — |

1. In an isolated library, retain representative passing and deliberately wrong cuts for each case. Include valid motivated changes in the continuity intent. Keep draft and final results separate. Record the workflow, dimensions, machine, software versions and model digest.
2. Before revealing the evaluator output, have a person watch each selected interval and both sides of each join. Record cut ID, shot or join, timecode, case, expected event and human verdict (critical error, acceptable or uncertain).
3. Run **Inspect picture** on that same cut. Save its report. Check the cited images and observation against the pre-recorded event. Count a critical error judged consistent or missed by an unrelated finding as a miss. Count an acceptable event incorrectly flagged as a false alarm. Record uncertain, missing or invalid results separately, including any critical events left unresolved.
4. Record raw counts by case and retain the individual disagreements. Repeat after changes to sampling, prompts, model or render profile. Leave automatic decisions disabled pending independent qualification.
