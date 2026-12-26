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
