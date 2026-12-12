# Windows mixed-film qualification

On 12 December 2026, Chrome drove a text-planned, 20-second cyclist film in the production studio. The server rendered and assembled the saved storyboard while the browser process was closed. All timestamps below are UTC.

| Environment       | Qualified value                                                               |
| ----------------- | ----------------------------------------------------------------------------- |
| GPU and generator | NVIDIA GeForce RTX 4090, 24 GiB, ComfyUI 0.48.0                               |
| Runtime           | Windows 11, Node 24.24.0, Chrome 158.0.8127.109, FFmpeg/FFprobe 7.0.1         |
| Generator runtime | Python 3.13.11, PyTorch 2.13.0+cu130                                          |
| Planner           | OpenAI gpt-4.1-mini, brief and catalog text                                   |
| Film              | 640 × 368, 24 fps, 480 H.264 frames, 48 kHz stereo AAC, both streams 20.000 s |

## Automatic planning and unattended rerender

At 21:21 UTC on the same machine, the production planner returned the exterior image, the continuation from shot 1's last displayed frame, and the independently ordered character and room references. The browser applied and saved this proposal without editing the prompts, profiles, reference assignments, durations or transition. The worker rendered the film with Chrome closed for 201 seconds.

Chrome played the 20.000-second cut. FFprobe measured 480 H.264 frames and stereo AAC. Both exterior sections were silent and the interior peak was 0.484 on a full-scale range of 1. The H3 footage kept the yellow raincoat, white helmet, green door and lit lamp. The cyclist moved towards the exit in that take, reversing the requested entrance.

A fresh approach and dependent dismount brought the total to five generator jobs. The independent H3 take retained SHA-256 `42a42592d46b5f52aa84925145786aa1df4b6923b6ac5220c367355780fb4a9a`. Restoring the original Wan takes used assembly alone. The original and restored exports both had SHA-256 `0cf9fca5a1b0fd09abf5c05c79154f3d690c46269e67629452d3e056ea6484f3`. The revised export had SHA-256 `5605fc92583eac1d3918c18af0fa44d19c4fe8dae64767da7580223693f0eb3b`. The run finished at 21:26 UTC. An overnight-duration endurance test remains open.

## Initial run with an inspector correction

The planner proposed three shots at 5, 5 and 10 seconds. It suggested Wan text with an opening-image input for the dismount. In the inspector the operator selected Wan opening, chose shot 1's last frame as its transition, bound the independent H3 references in portrait/setting order and added explicit picture labels and sound cues to the interior prompt. All three shots passed preflight.

The worker accepted the cut at 21:04:18.058. The browser closed at 21:04:18 and reopened after the cut finished at 21:07:18.145. The initial cut took 180.087 seconds, including transfers, probing and assembly. The complete test, including replacements and both restore assemblies, finished at 21:08:47.

| Take                  |       Seed | Generator execution | Source footage                                |
| --------------------- | ---------: | ------------------: | --------------------------------------------- |
| Approach, first       | 2077586064 |            28.464 s | Wan opening, 81 frames at 16 fps              |
| Dismount, first       | 3654884384 |            28.207 s | Wan opening, frame 79 of first approach       |
| Interior, reused      | 3237508124 |           118.148 s | H3, 243 frames at 24 fps with audio           |
| Approach, replacement |  854966399 |            29.882 s | Wan opening, same exterior image              |
| Dismount, replacement | 3654884384 |            28.106 s | Wan opening, frame 79 of replacement approach |

Both Wan shots decoded at 640 × 368 and 5.0625 s. The H3 source decoded at 640 × 352 and 10.125 s. The browser played the first, revised and restored exports. Sampled frames showed the rider moving alongside the brick signal box, dismounting at the green door, then entering the warm interior in the same mustard coat and white helmet. The camera ended on the lit lamp. In the initial take the rider began dismounting before the first cut. The fresh-seed approach and dismount placed that motion closer to the planned second beat. Both joins retained the position of the bicycle, rider and building across the frame-linked cut.

Chrome decoded zero sample peaks inside each silent Wan section and a 0.935 peak in the H3 section (full scale 1). An offline YAMNet check of the interior audio identified a door around 0.5–1 s and 4.8–5.8 s into the shot. The check did not establish audible rain or exactly two distinct footsteps. The example includes a listening check for these effects; model performance and new seeds can vary.

The affected-shot review listed only shot 2 and frame 79. Replacing shot 1 and regenerating shot 2 produced two additional ComfyUI jobs. The H3 take retained the same ID and exact bytes. Selecting the first approach with **Keep existing continuations**, then restoring the first dismount, restored all three original take IDs. Five distinct generator job IDs existed before and after both restore assemblies. The restored export was byte-identical to the first.

## Checksums

| Input or output         | SHA-256                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| approach.jpg            | `9deab90888e65d7dcaf2609fbb6c2e1e6825604910ecaa361110708be1f098e5` |
| rider.jpg               | `c6db3d41c6ee832b98659f0a44025f2b8bb4a5c30d1c757e23044c8113dd17d9` |
| signal-box.jpg          | `3e569700d06dd1f14821babf6b56bf3fc6b1f67d09823c5abde5d2c876f149bb` |
| wan-opening-v1.json     | `ed6819f5e103606b5fa2b16422ec1601103d5d2dbbbad51934bb180512ac14ae` |
| h3-ref2va-v1.json       | `295743604e8d661aa9bff594c22886783854785abc0488c374dd64aa135449cc` |
| Reused H3 source        | `bc3780f765b6fe5aa050905831b83664bb4af592a4154fa85b555977cda9e79f` |
| First and restored film | `3fb533ac30c6421fee4dbae5f8308237e77a7330f04a4e98c8134928f2a4d8de` |
| Revised film            | `fa0624905489726a2a168c8658a4727fb38d84684857062b43aaec867f685c92` |

Reference and workflow files ship with filmMaker. Repeat the run using the [operator scenario](README.md).
