# Can two portraits guide a shared Wan opening?

**Leave composition unavailable.** On 29 December 2026 the dedicated generator had no versioned still workflow with matching weights for two independent portraits and scene direction. Both the conversation and the reversed handover remain unqualified. A filmmaker can supply a single image already showing both people for [Wan opening](../README.md#workflows-and-opening-images). Review the moving result for drift. This check gives no assurance that either person will remain recognisable.

## Direct H3 video

H3 can take two distinct portraits directly. The original Wan preflight below predates this change. A local trial used the repository’s [Alice](../examples/cast/alice.png) and [Bob](../examples/cast/bob.png) in that order, with and without the [signal box](../examples/cyclist/signal-box.jpg) as picture 3. Both runs used seed 3417, 512 × 288, 20 steps and 243 frames at 24 fps. The requested static two-shot had Alice on the left waving to Bob on the right, with Bob smiling and nodding.

Both MP4s decoded with H.264 picture and AAC sound. At 0.5, 1.5 and 2.5 seconds the two illustrated characters kept their distinct faces, colours, headwear or hair and positions. Alice raised her hand. Bob’s nod was unclear. The railway interior was absent. FFmpeg detected black from 3.833 s without the setting and 3.875 s with it through the end of each 10.125 s take. These examples demonstrate separate inputs and brief likeness only. Review the entire take before using it. Realistic faces, dialogue and sustained likeness remain unverified.

See the [wide-to-medium screen order trial](order-trial.md) for a separate comparison with paired seeds and a blind review protocol.

## Live evidence

[Trial #138](https://github.com/barnabyg/filmMaker/issues/138) ran on the configured Windows portable installation, loopback port 8189, ComfyUI 0.48.0, PyTorch 2.14.1+cu130, RTX 3090 (24 GiB), Node 24.24.0. The live node catalogue and loader menus were reachable. The standard Wan node and weight checks passed. The missing capability is specific to this installation and the [versioned workflows](adr/0001-own-comfyui-workflows.md).

| Path inspected                                        | Observation                                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Wan still v1](../profiles/wan-opening-still-v1.json) | The resolved reference graph uses text conditioning and an empty one-frame latent at 640 × 368. Zero image loaders. Neither portrait hash can reach the sampler.                                                                                                                                                           |
| Qwen Image Edit Plus                                  | `TextEncodeQwenImageEditPlus` exposes prompt and image1 through image3. No Qwen Image Edit diffusion weights. The Qwen3-VL encoder belongs to H3.                                                                                                                                                                          |
| Z-Image Omni                                          | `TextEncodeZImageOmni` also exposes those inputs. Only `z_image_turbo_bf16.safetensors` was listed for Z-Image. Its header lacked the SigLIP embedder weights checked by the installed ComfyUI model detector. No vision encoder was listed. Optional image sockets alone do not establish a supported two-portrait model. |
| [H3 Ref2VA v1](../profiles/h3-ref2va-v1.json)         | Video with audio. The underlying node accepts multiple references, but the filmMaker profile assigns one Character and one Setting. A second portrait cannot take the Setting role.                                                                                                                                        |
| [Wan opening v1](../profiles/wan-opening-v1.json)     | Node 15 loads one composed image into node 7's `start_image`. The backend's additional `ref_pad_image` pads temporal conditioning. The profile does not bind it as a second person.                                                                                                                                        |

The other six diffusion files were the Wan T2V and I2V high/low pairs and MiniMax H3 FL2VA and Ref2VA. The checkpoint loader listed no files. The only LoRAs were the two LightX2V opening accelerators. No model was downloaded or personal workflow used.

**Stopped before rendering.** No valid candidate, no supplied two-person control image and no portrait uploads. Zero of four stills and zero clips submitted. The example prompt, seed 3417 and dimensions in the inventory are preflight inputs only. No source hashes, output IDs, render timings, peak render memory or decoded frames exist. Likeness, count, swaps, merging, costume, blocking, drift and action are all unobserved. This is an installation and workflow gap. It tells us nothing about model performance on the two scenes.

## Repeat the check

Use PowerShell 7 at the repository root with Node 24.24+, dependencies installed and the [configured dedicated generator](dedicated-comfyui.md#run-the-dedicated-generator-and-studio) running. The command only reads generator metadata. Each run replaces the previous cast preflight output, so retain any earlier inventory you need.

```powershell
$env:COMFYUI_URL='http://127.0.0.1:8189'; .\node_modules\.bin\playwright.cmd test --config qualification.config.ts --output=qualification-results/cast cast-preflight.spec.ts
```

Open the printed `inventory.json` under `qualification-results/cast`. Compare the conditioning fields and loader filenames with the table. Expect the Wan checks to pass, no LoadImage in the resolved still, one opening image and neither matching edit model on this installation. A passing check confirms preflight only. If the inventory changes, review the matching weights and graph before spending a render.

## Conditions for a fresh trial

A new versioned still graph must first demonstrate, with controlled inputs, that two different project-owned portrait hashes reach separate ordered inputs alongside scene direction. Freeze those portraits, a station café setting, exact prompts, dimensions and seeds 3417 and 3418 before submission. Keep input order A then B. For the conversation place A on the left speaking and B on the right listening. For the handover place B on the left receiving a red envelope from A on the right. Use the smallest useful supported size and report it exactly.

Allow one still per case and seed and one short Wan opening per valid still. Verify the opening bytes against the still, decode each clip and compare early, middle and late frames beside both portraits and the still. Compare a supplied two-person opening if available. Retain resolved graphs, versions, hashes, output IDs, timing, peak memory, failures and timecoded observations. Require both people independently recognisable and correctly placed in the still and all samples on both seeds for each case. Report action separately. Uncertainty leaves the case unqualified. [No creative retries or Automatic changes](adr/0002-use-demonstrated-capabilities.md).
