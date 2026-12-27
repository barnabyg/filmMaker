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

## Independent scoring on 27 December

We reused the ten MP4s. All matched their isolated library copies byte for byte. We checked the saved plan, graphs, prompts, sampling, reference hashes and seeds before scoring. Each local model request saw one take at a time in random order. The scorer saved all ten decisions before joining pairs. No new renders, human scores or earlier assessments entered the comparison.

**A good draft's predictive value is unknown.** No draft passed all seven checks. All five shots call for named sound cues that the sound evaluator cannot positively identify. Even a flawless picture with a healthy audio level stays inconclusive when the only remaining question is whether the soundtrack contains the right effect. This limits the experiment itself. It does not mean every draft was bad.

| Shot     | Draft / final usability     | Scoring seconds, draft / final | Peak GiB, draft / final | Unresolved sound evidence   |
| -------- | --------------------------- | -----------------------------: | ----------------------: | --------------------------- |
| Wide     | Inconclusive / inconclusive |                  14.57 / 14.73 |             9.33 / 9.34 | Footsteps and rain          |
| Close    | Inconclusive / inconclusive |                  14.57 / 14.08 |             9.34 / 9.34 | Breathing and rain          |
| Entrance | Inconclusive / inconclusive |                  14.65 / 14.71 |             9.34 / 9.34 | Creak followed by footsteps |
| Prop     | Inconclusive / inconclusive |                  14.48 / 14.73 |             9.33 / 9.33 | Click at switch-on          |
| Line     | Fail / fail                 |                  15.64 / 16.19 |             9.34 / 9.33 | Speaker and rain            |

The line was “The last train has gone.” Neither Whisper transcript matched it in the 2–7 s window. The draft measured −53 dBFS in that interval and the final −52 dBFS. A separate one-second level check found much louder audio at 8–10 s in both. Levels alone cannot establish what was said or by whom.

### Why the visual passes are unreliable

The raw evaluator passed all 50 picture checks. It reported no harmful changes. The sound and usability checks each had one fail/fail and four unresolved pairs.

After spotting contradictions, we applied the new evidence checks to the same ten independent records, keeping the original model output. Three timing passes became inconclusive. The entrance final describes an exit at 7 s. Neither line take has matching speech in the 2–7 s window, and the final cites unsampled frames 2 and 7. Timing therefore has three pass/pass pairs and two unresolved pairs. Identity, framing, motion and direction still have five pass/pass pairs each. These checks were developed on this sample and require independent validation. No usability verdict changed.

We also checked selected source frames after pairing. These observations are separate from the automated scores.

- **Wide** at 8 s shows different positions and framing. The rider is still approaching the desk and the feet are cropped. The model claimed a full-body view and timely arrival.
- **Close** at 6 s has a plain background in the draft and the workshop in the final. The tighter final crops the helmet. A retained seed did not preserve composition.
- **Prop** at 6 s has a bright lamp in the draft. The final already has a small flame at 4 s and brightens between 7 and 7.5 s. It does not show a clear dark-to-lit switch by the deadline. The model accepted both.

The model can echo the plan and miss an actual change. Fixed checkpoints improve traceability but cannot make a visual judgement reliable. Use drafts to catch expensive mistakes when useful, keep direct final rendering available and inspect the actual final. Do not promote or discard takes automatically. Five pairs with one rider and location cannot establish reliability across films. A future prediction study needs a way to resolve the named sounds and independent checks on unseen footage.

## When drafts pay for themselves

- **Measured** render time was 7403.184 s (825.422 s drafts, 6577.762 s finals). Automated scoring added 149.541 s, including 73.906 s for drafts, 74.433 s for finals and 1.202 s shared overhead. Total study cost was 7552.725 s, about 2 h 6 min. There were no render failures, retries or optional exception reviews. Evaluation memory is device-wide across 143 samples from `nvidia-smi`.
- **Estimated** direct rendering and checking of all five finals would cost 6652.195 s using the recorded final times. The extra pass therefore needs to prevent **more than 900.530 s** of final work, about 15 min, plus any additional repairs. Cache effects could change this baseline.
- **What if the line had been skipped?** Omitting its failed final and evaluation would avoid 1329.757 s and save a net 429.227 s (7 min 9 s). All ten takes were actually rendered. This estimate leaves a shot missing and excludes its replacement. There is no demonstrated saving for a completed film.

Two development runs are separate from the comparison. The first had a transcription path error and incomplete GPU readings (149.429 s). The second allowed irrelevant frame citations for timed events (147.660 s). We retained both, then scored every take again with explicit checkpoints. Including these diagnostics brings total recorded render and evaluation time to 7849.815 s. These figures exclude startup, installation, development and post-study spot-checks.

## Repeat the scoring

With the [saved study and offline tools](h3-pairs.md#score-existing-renders-without-generating-video), close the studio and reserve the GPU. From the repository root in PowerShell 7 run

```powershell
pwsh -File ./scripts/start-studio.ps1 -ScoreH3Pairs projects/h3-studies/h3-1798303133384
```

Expect ten scores and a new path under `scoring`. Compare `blind.json` with `report.json` there. The original scores and media stay in place. Repeated model judgements can vary. In recorded run `a2d5fb01-9307-48c5-84e2-f48d281bb9cd`, the later evidence checks are in a separate `evidence.json` to preserve the original report. New reports include them directly.

## Environment

The local evaluators were `picture@4/h3-study@2` with Ollama 0.40.26 and `qwen3-vl:4b-instruct` (digest `84f7ed8042fa7cdbd902f7dcb7d0370e032095047cc3244179f263b77b5bc318`), and `audio@1` with whisper.cpp b5907 on CPU and multilingual ggml-base (SHA-256 `60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe`).

Study `h3-1798303133384` used filmMaker `053ff50`, profile `h3-ref2va@1`, the [supplied cyclist references](../examples/cyclist/) and the dedicated local ComfyUI on port 8189. See the [separate render protocol](h3-pairs.md#hardware-run-only-after-approval) for new studies. The RTX 4090 remains untested here.

The machine ran Windows 11, NVIDIA driver 621.47, ComfyUI 0.48.0, embedded Python 3.12.10, PyTorch 2.14.1+cu130, Node 24.24.0 and Chrome 159.0.8154.113. The four [H3 weights](dedicated-comfyui.md) had the following SHA-256 digests.

| Weight    | SHA-256                                                            |
| --------- | ------------------------------------------------------------------ |
| Ref2VA    | `9255f52b6677845ad238f20dfaafa94727053694127ab7f255c048f0f9365779` |
| Qwen3-VL  | `35a88d51044231fe332301d7a62aa81e3f2cba62febeb446e2c1e3e0ef76f2c6` |
| Video VAE | `52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e` |
| Audio VAE | `8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48` |
