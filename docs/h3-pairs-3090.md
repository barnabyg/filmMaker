# H3 resolution study on the RTX 3090

On 26 December 2026 all ten studio renders completed without retries. A 512 × 288 draft cost **2 min 45 s** on average. A 1024 × 576 final cost **21 min 56 s**. Both used nearly the whole 24 GiB card. Use drafts when the chance of catching a costly mistake warrants the extra pass. Keep final approval manual and offer direct rendering.

## What the measurements support

| Shot     |  Seed | Draft seconds | Final seconds | Draft peak GiB | Final peak GiB | Samples (draft / final) |
| -------- | ----: | ------------: | ------------: | -------------: | -------------: | ----------------------: |
| Wide     | 71001 |       162.425 |      1314.033 |          23.46 |          23.40 |              161 / 1062 |
| Close    | 71002 |       164.250 |      1315.870 |          23.43 |          23.38 |              163 / 1062 |
| Entrance | 71003 |       166.216 |      1315.836 |          23.41 |          23.38 |              165 / 1067 |
| Prop     | 71004 |       166.301 |      1318.456 |          23.41 |          23.35 |              164 / 1065 |
| Line     | 71005 |       166.230 |      1313.567 |          23.44 |          23.37 |              165 / 1061 |

The [protocol](h3-pairs.md) defines the shots, timing and device-wide VRAM sampling. Each MP4 decoded and played, with 243 frames at 24 fps (10.125 seconds) and an audio stream. ComfyUI history matched the versioned graph, prompts, seeds, ordered reference hashes, sampling and duration for every take. Only dimensions and job-specific paths differed within each pair. The study generated 101.25 seconds of source material across ten independent takes. No assembled film was requested in this experiment.

- **Measured** render time was 7403.184 seconds, including 825.422 seconds for drafts and 6577.762 seconds for finals. Startup, model hashing and human review are outside these timings.
- **Estimated** direct generation of five finals would take 1 h 49 min 38 s using the observed final times. Running all five drafts costs an extra 12.55% before review. Cache effects may change the direct baseline.
- Avoiding one average unusable final would cover all five drafts with about 8 min 10 s left for additional review and repairs. This estimate assumes no useful final was discarded and excludes replacement footage. Avoided failures have yet to be established.

The ten independent human assessments are pending. Identity, action, direction, timing, composition, sound and usability remain unscored. There is no measured creative agreement rate or time to a usable cut yet. Preserve both passes and inspect the actual result. This sample cannot qualify automatic promotion or establish RTX 4090 performance.

## Reproduce after reserving the GPU

Follow the [hardware prerequisites](h3-pairs.md#hardware-run-only-after-approval). From the repository root in PowerShell 7, with the dedicated generator running, this submits **ten new renders**.

```powershell
$env:FILMMAKER_STUDY_GPU = 'RTX 3090'; $env:COMFYUI_URL = 'http://127.0.0.1:8189'; $env:PLAYWRIGHT_CHANNEL = 'chrome'; npm.cmd run qualify:h3-pairs
```

Study `h3-1798303133384` used filmMaker `053ff50`, profile `h3-ref2va@1`, the [supplied cyclist references](../examples/cyclist/) and a local copy of the hardware test targeting the detected RTX 3090. The command above makes that selection explicit. The default remains RTX 4090. Raw graphs, media and the review sheet stay in the local study directory.

The machine ran Windows 11, NVIDIA driver 621.47, ComfyUI 0.48.0, embedded Python 3.12.10, PyTorch 2.14.1+cu130, Node 24.24.0 and Chrome 159.0.8154.113. The four [H3 weights](dedicated-comfyui.md) had the following SHA-256 digests.

| Weight    | SHA-256                                                            |
| --------- | ------------------------------------------------------------------ |
| Ref2VA    | `9255f52b6677845ad238f20dfaafa94727053694127ab7f255c048f0f9365779` |
| Qwen3-VL  | `35a88d51044231fe332301d7a62aa81e3f2cba62febeb446e2c1e3e0ef76f2c6` |
| Video VAE | `52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e` |
| Audio VAE | `8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48` |
