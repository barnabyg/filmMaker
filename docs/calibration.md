# Score a cut locally

From the filmMaker repository root in PowerShell 7, with the [studio prerequisites](../README.md#check-the-studio-prerequisites), configured portable ComfyUI and the Windows profile below, run

```powershell
pwsh -File ./scripts/start-studio.ps1 -WithReview
```

Open an existing draft or finished film and choose **Review & export → Score picture and sound**. Expect separate **Pass**, **Fail** or **Inconclusive** scores. Use the cited frames and playback times to investigate specific exceptions. Download the two JSON reports before changing cuts. Each is tied to the selected cut. After an edit, score the new cut again. No score queues a replacement, approves a final or qualifies automatic promotion.

The launcher serves installed weights on loopback port 11435 with cloud features disabled. ComfyUI on port 8189 supplies the GPU availability check. No video generation is needed. Press Enter in the launcher to close the studio and services it started. For custom installations, configure [vision](visual-review.md) and [transcription](audio-review.md) separately and use `-WithComfyUI`.

## Windows profile

Install the following under `$env:LOCALAPPDATA/filmMaker/evaluators`. The launcher does not install models. Keep the DLLs with each executable.

| File or directory                       | Source                                                                                                                                          | SHA-256 of download                                                |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `ollama-0.40.26/ollama.exe`             | Extract the [Windows amd64 archive](https://github.com/ollama/ollama/releases/download/v0.40.26/ollama-windows-amd64.zip) into `ollama-0.40.26` | `29af00634c3e9122d0c48bc4973b96b5a1fd62ce359b0a25043c36c522bfc891` |
| `whisper-b5907/Release/whisper-cli.exe` | Extract the [CPU x64 archive](https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip) into `whisper-b5907`         | `ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b` |
| `ggml-base.bin`                         | [Multilingual Whisper base](https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base.bin)        | `60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe` |

For the one-time vision model download, run this in a new PowerShell window with port 11435 free.

```powershell
$root = Join-Path $env:LOCALAPPDATA 'filmMaker/evaluators'
$env:OLLAMA_HOST = '127.0.0.1:11435'
$env:OLLAMA_NO_CLOUD = '1'
$env:OLLAMA_MODELS = Join-Path $root 'models'
& "$root/ollama-0.40.26/ollama.exe" serve
```

In a second window run the following. Stop the server with Ctrl+C in the first window after the download. Keep the explicit Instruct tag. The default 4B model exhausted the response budget during calibration.

```powershell
$env:OLLAMA_HOST = '127.0.0.1:11435'
& "$env:LOCALAPPDATA/filmMaker/evaluators/ollama-0.40.26/ollama.exe" pull qwen3-vl:4b-instruct
```

## Repeat the controls

With the studio closed, the GPU available and two installed English Windows desktop speech voices, run from the repository root

```powershell
pwsh -File ./scripts/start-studio.ps1 -CalibrateReview
```

This creates a fresh directory in `projects/calibration` containing the exact media, voice names and separate `picture/picture.json` and `audio/audio.json` reports. It uses an isolated library. With one voice the second speaker test is omitted. Without an English voice the launcher stops. For separate runs, use `npm.cmd run qualify:review -- picture` or `npm.cmd run qualify:review -- audio` with your own evaluator environment. An optional new output directory follows the mode. For speech controls pass a directory of [recorded lines](audio-review.md#known-answer-calibration) after the audio output directory.

The fixed controls specify which shot, join or audio event to score before the evaluator sees the media. A correct rejection counts as a hit. A wrong pass counts as a missed critical error. Rejecting a correct example counts as a false alarm. An inconclusive wrong example counts as both unresolved and unresolved critical. Check case coverage and evaluator identifiers before comparing runs. A successful command means the reports were written, even if the model was unavailable.

These are synthetic events scored by the actual evaluators. Scripted browser responses only test the interface. The totals measure the selected events, not whole-film coherence, and do not establish reliability on generated footage.

Use the [saved-footage study](evaluator-reliability.md) to compare the two pirate drafts and ten H3 takes with separate event controls. Keep those results separate from these synthetic counts.

## Windows calibration on 26 December 2026

These measurements used the Windows profile above, an RTX 3090 with 24 GiB, Microsoft Hazel Desktop and Microsoft George. The vision model digest was `84f7ed8042fa7cdbd902f7dcb7d0370e032095047cc3244179f263b77b5bc318`. This is a development set. The examples and answer key stayed fixed while the evaluator changed. Repeat with unseen footage before relying on these scores for automatic decisions.

| Evaluator and evidence                    | Cases | Hits | Correct passes | Missed errors | False alarms | Unresolved | Critical unresolved |
| ----------------------------------------- | ----- | ---- | -------------- | ------------- | ------------ | ---------- | ------------------- |
| Picture `picture@4`, Qwen3-VL 4B Instruct | 10    | 5    | 4              | 0             | 1            | 0          | 0                   |
| Sound `audio@1`, waveform                 | 15    | 8    | 3              | 0             | 0            | 4          | 3                   |
| Sound `audio@1`, CPU Whisper              | 3     | 2    | 1              | 0             | 0            | 0          | 0                   |

The word and language tests used the same recording with different expectations. Only those three events contribute to the transcription row. The late and clipped examples failed on activity in the planned interval. The speaker change, pitch change and ambience change were flagged but unconfirmed. The fourth inconclusive event was a correctly placed sound whose identity could not be established.

The first three picture runs exhausted the 512-token output budget. Switching off reasoning and changing to the Instruct weights alone did not resolve it. Compact output instructions produced all ten verdicts with `picture@3`, which missed the stationary telescope and flagged the planned jump. `picture@4` adds measured brightness changes and clarifies how to score deliberate transitions. It caught the stationary telescope but still flagged the correct day-to-night cut as too abrupt. Its verdict on the unlit lamp matched the label even though the explanation falsely described a glow. Counts compare verdicts only. The wording of observations can be wrong even when the verdict is right.
