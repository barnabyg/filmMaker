# filmMaker application plan

Follow the [decision on model capabilities and delivery](adr/0002-use-demonstrated-capabilities.md) for new work. Use [the camera guide](camera-directions.md) when translating a storyboard into workflow inputs.

filmMaker turns a scenario into an editable sequence of shots, renders them through a local video generator, and assembles a playable film. The unit of editing is a **shot**. Each render of that shot is a **take**. A cut of the film records which take to play for each shot, in what order, and where to trim it. This lets you spend an evening fixing five seconds of footage while keeping everything you liked.

## From scenario to first cut

1. **Describe the film.** Write the scenario with dialogue in quotation marks. Enter the approximate running time and visual style. Choose a default model workflow and drop in any references you already have. A reference can depict a character, costume, location or prop, or specify an exact opening frame.
2. **Plan the shots.** A configurable language model turns the scenario into story beats, then proposes shots that fit the chosen workflows. For each shot it records the action, framing, duration, subjects, opening and closing state, sound, and how it connects to its neighbour. The application checks timings, asset IDs and workflow limits before accepting the plan. If a beat needs more time than a workflow allows, split it at a visible action or a motivated cut. Preserve user-written dialogue and flag lines that cannot fit.
3. **Review or run.** The storyboard shows the proposed sequence, total time and missing inputs. Edit a prompt, lock a shot, reorder shots or change a workflow. Replanning preserves locked shots and shows proposed changes to the others. Choose **Save storyboard** to keep a revision. Choose **Save & continue to render** to check and save edits before opening **Render**, or **Continue to render** for a clean revision. Direct entry to **Render** offers the same save. If a check fails, correct the focused field and continue again. Saving never starts a job. On Render, choose **Check storyboard** and follow any error link to the affected brief, shot or reference field. Correct the frame rate directly on Render. The studio retains output settings when you return, checks edits automatically and lets you retry a failed connection with **Check storyboard**. Once ready, **Render final now** starts the saved sequence without requiring approval between shots.
4. **Monitor generation.** Setup collapses while the submitted cut renders and assembles. The job shows its original revision and output settings alongside any later storyboard changes. Select a completed shot to keep its preview while work continues, or choose **Follow latest**. When the film is ready, choose **Review cut** or **Prepare another run**.
5. **Review the cut.** Play the assembled film and select a shot directly from the playhead. Regenerate one shot or a selection, compare the takes in context, and switch back to an earlier take at any time.

### Example storyboard

Scenario: “At dusk a cyclist reaches a disused signal box, unlocks the door and sees a lamp already burning inside.” A 20-second first cut could use these shots. The prompts below show the editable creative intent before conversion to model-specific prompts.

| Shot | Workflow and time | Prompt intent                                                                                                        | Continuity input                                                |
| ---- | ----------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 1    | Wan 2.2, 5 s      | Wide, static view. A cyclist in a yellow raincoat brakes outside the signal box, facing right.                       | Approved exterior opening image with cyclist and building       |
| 2    | Wan 2.2, 5 s      | Continue from the stopped bicycle. The cyclist dismounts and reaches for the brass handle.                           | Last displayed frame of take 1 as the opening frame             |
| 3    | H3 Ref2VA, 10 s   | Cut inside to face the door. It opens. The cyclist stops on seeing a lamp burning on the desk. Hold on the reaction. | Cyclist portrait and interior reference, independently supplied |

Changing the bicycle in shot 1 affects the opening of shot 2. Shot 3 can keep its take because it used the character and interior references directly. This distinction determines which retakes to offer.

## Keeping shots consistent

- Keep a project library of named characters, locations, props and style references. Record persistent details such as costume alongside scene-specific changes such as a wet coat. Show which shots use each reference. Import originals into the project so moving the source file cannot break an overnight job.
- Give each shot a choice of **cut** or **continue from previous take**. A cut can return to canonical references and change camera angle. A continuation explicitly uses a frame or video segment from a particular take. Default to cuts between distinct shots to avoid propagating visual drift throughout the film.
- Let model workflow, references and LoRAs inherit project or scene defaults, with per-shot overrides. Each LoRA selection records the installed model-compatible file, strength, trigger words where needed, and any workflow-specific stage. Support zero, one or several when the chosen workflow allows it. Keep references and LoRAs independently optional.
- Compile each shot into the prompt format its model expects. A Wan image-to-video workflow gets its opening image and a description of motion. H3 Ref2VA gets ordered subject references and explicit instructions about what to retain. Build the reference labels and input slots from the same ordered list so a prompt cannot silently point at the wrong picture. Keep the exact submitted prompt visible and editable. [Wan 2.2 model repository](https://github.com/Wan-Video/Wan2.2) · [MiniMax H3 model and prompt guides](https://github.com/MiniMax-AI/MiniMax-H3)
- Store supported durations or frame counts on the installed workflow profile. Start with five-second Wan shots and H3 shots within its documented 4–15 s range. Track generated duration separately from the length used in the cut, so a three-second insert can come from a longer take. [Wan 2.2 model repository](https://github.com/Wan-Video/Wan2.2) · [MiniMax H3 specifications](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/README.md)

## Desktop workspace

Design and test the studio for desktop displays starting at **1920 × 1080**. Use the [Windows display targets](../README.md#wide-studio-layout) at 100% browser zoom. In Firefox and Chromium test Full HD at 100% scaling with 1920 × 900 usable pixels and 1920 × 1080 full screen. Test 4K at 150% scaling with 2560 × 1260 usable pixels and 2560 × 1440 full screen. Keep stage actions visible and scroll long lists inside their panes. Do not design layouts or require tests for lower display resolutions or mobile devices.

A single film format sets the generated frame size and MP4 resolution.

| Area   | Everyday use                                                                                                                                                |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Left   | Scenario, scene outline, and reference library with named thumbnails. Select a character to see the shots that use it.                                      |
| Centre | Large film or shot player. Loop a cut with a few seconds on either side. Toggle between the current and candidate takes at the same playhead position.      |
| Right  | Selected shot's action, prompt, duration, workflow, references and LoRA strengths. Show inherited settings and expose seed and sampling controls on demand. |
| Bottom | Full-width storyboard with thumbnails, durations and job states. Multi-select for retakes. Show affected continuations when changing a take.                |

The main actions are **Render final now**, **Rerun selected**, and **Use this take**. Follow the current shot, pause, assembly or **Needs attention** indicator beside **Render** from any tab. Open **Render** after a reload to see the same submitted revision, elapsed time, last backend update, completed count and any blocked shots. The previous cut stays available in **Review & export**. Pause lets the active shot finish and leaves the queue available to resume. Confirming **Cancel remaining shots** permanently skips this run’s unstarted shots, even across restart. The active shot can finish and its take stays available.

## Local ComfyUI integration

Use one ComfyUI adapter for both models. Register a versioned **workflow profile** for each supported setup, starting with Wan 2.2 image-to-video and H3 Ref2VA. A profile contains a known-working API-format graph, the nodes and inputs filmMaker may change, the output node, and the capabilities actually tested on that installation. Add a text-only profile for runs without reference images. Changing model on a shot triggers a compatibility check before it enters the queue.

1. **Prove the graph manually.** Generate a take in ComfyUI, export the API-format workflow and identify the output file. Record the ComfyUI version, required nodes, model files and LoRAs. A profile check compares those requirements with the installed generator before scheduling a long run.
2. **Upload the actual reference bytes.** The browser imports each image into filmMaker. The worker posts the image as multipart data to ComfyUI's `/upload/image`, then uses the returned name and subfolder in the workflow's image loader. Cache the mapping by content hash and backend instance. Re-upload if the backend copy disappears. Two files called `portrait.png` must remain distinct. The same transfer works when the generator is on a second PC.
3. **Bind and submit.** Fill the graph's declared prompt, seed, frame count, LoRA and reference slots. Send it to `POST /prompt`, save the returned prompt ID, and track it through `/ws`. Pin each render to its profile version so editing the workflow tomorrow cannot change what tonight's queued job means.
4. **Retrieve and verify.** On completion or reconnect, query `/history/{prompt_id}` and inspect the declared output node. Fetch its saved media through the backend's file route where supported. Validate that the file decodes and record its actual streams, dimensions and duration before marking the take ready. Make a real MP4 download, including H3 audio, part of profile acceptance because output metadata can differ by node. [ComfyUI server API](https://docs.comfy.org/development/comfyui-server/comms_routes)

Keep backend operations narrow: discover capabilities, stage assets, submit a render, inspect its status and collect its outputs. If an essential H3 workflow proves impractical in ComfyUI on the available hardware, WanGP is a candidate second adapter. It documents both reference upload and model-specific validation. [WanGP API](https://github.com/deepbeepmeep/WanGP/blob/main/docs/API.md)

## Retakes, assembly and overnight recovery

On Render, use **Recheck shot** after an unconfirmed submission to look up the existing job in the generator queue or history. After a confirmed failure, save corrections and choose **Retry film** to reuse compatible completed takes. A changed source take or frame requires a new continuation. Open **Review cut** after a successful recovery.

Use a React and TypeScript web UI, a local TypeScript service with one background render worker, SQLite for project state and jobs, and ordinary project folders for reference media, takes and exports. Configure the scenario-planning model separately from the video backend. Once the shot plan is saved, rendering and assembling that revision can run without another language-model call.

- **Retakes are additive.** Save each take with its prompt, seed, profile version, settings, asset versions, and any exact upstream take and frame it consumed. Offer same-seed and new-seed retakes. For a selected batch, allow automatic use of the successful set or comparison first. Keep the current cut playable until the replacement is complete.
- **Make dependent work visible.** When a selected take changes, identify downstream shots whose inputs came from the old one. Offer to keep their current appearance or rerender the affected chain in order. Shots that only share an unchanged portrait remain reusable. A trim that changes a continuation's source frame counts as an input change.
- **Assemble from a frozen cut.** Use FFmpeg to trim and normalise selected takes to the project's frame rate, dimensions and audio format, then concatenate them. Preserve generated sound by default and add silence for clips with no audio. When a continuation repeats its source frame at the join, allow a one-frame trim. Write and verify a new versioned MP4 before making it current. Changing take selection, order or trims alone triggers assembly automatically and consumes no model inference.
- **Persist progress outside the browser.** Queue one GPU job at a time, save the intended submission before sending it, and record the backend ID as soon as it arrives. On restart, reconcile queued and completed work with ComfyUI history and task-specific output names. If a disconnect leaves submission uncertain and no matching job or artifact can be identified, show that shot as needing attention. Retry transient transfers with bounded backoff. Keep completed takes across interruptions, continue independent shots after an isolated failure, and hold shots awaiting a failed dependency.

## Delivery sequence

| Milestone                | Demonstration required                                                                                                                                                                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Prove the generator   | From outside ComfyUI, upload an opening frame and render one Wan take with a compatible LoRA. Upload two distinguishable images for H3 Ref2VA and retrieve a playable take with audio. Verify prompt labels against actual slot order, inspect the pictures, and save both working profiles. |
| 2. Complete a first cut  | Enter the cyclist scenario in the web UI. Obtain an editable, duration-valid storyboard, render the sequence, and play its assembled MP4 with the browser closed during generation.                                                                                                          |
| 3. Complete a second cut | Rerun shot 1, see shot 2 identified as dependent, keep shot 3 byte-for-byte, and play the new cut. Switch back to an earlier take and verify that only assembly runs.                                                                                                                        |
| 4. Trust it overnight    | Restart filmMaker during rendering, disconnect ComfyUI during collection, and interrupt assembly. Recover completed work, surface ambiguous jobs, and keep the previous export playable. Then run a representative mixed-model project end to end on the intended PC.                        |

The first milestone is the main feasibility decision. It establishes which model builds, reference modes, LoRAs, resolutions and output nodes the user's hardware can actually run before the editor depends on them.
