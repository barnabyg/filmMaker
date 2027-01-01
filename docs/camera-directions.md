# Choosing a camera view for Wan and H3

Start with what the viewer needs to see. For a handover, keep both hands and the object in view through the release. For a discovery, decide whose view it is and when the object becomes visible. If the filmmaker specifies a view, carry it through. Otherwise use the simplest view that tells the story.

This [#110 study](https://github.com/barnabyg/filmMaker/issues/110) guides [planning and prompt writing](https://github.com/barnabyg/filmMaker/issues/111). It uses existing evidence only. The [design decision](adr/0002-use-demonstrated-capabilities.md) explains how to handle limitations.

## Short H3 descriptions

The planner targets fewer than 100 words of visual direction per H3 shot. The limit guides the writer. It does not truncate dialogue, reference definitions or manual prompts. Check the starting positions, the order of contact and movement, and what the viewer sees at the end. For example, if a courier speaks before offering a parcel, keep the parcel still during the line, then extend it across the counter. The courier still holds it until the recipient takes its weight.

## Cut between two speakers

When planning an H3 conversation, describe who starts on the viewer’s left. During mutual attention filmMaker directs that person to look right in frame and the other to look left. A single can centre the visible person. An off-screen line can use the speaker’s voice without their portrait. Describe a deliberate glance away in the action. A glance or an insert leaves the saved screen order intact for the return to wide.

## Inspect a plan before rendering

Use PowerShell 7 from the repository root on a [configured Windows PC](dedicated-comfyui.md) with Node 24.24+, npm, FFmpeg, FFprobe and a working [storyboard planner](../README.md#plan-and-edit-a-storyboard). Launch the studio and the dedicated generator with

```powershell
pwsh -File ./scripts/start-studio.ps1 -WithComfyUI
```

1. In a new project, keep MiniMax H3. Open the library and import `examples/cyclist/rider.jpg` as Character and `examples/cyclist/signal-box.jpg` as Location. Close the library.
2. In **Create**, enter “A 20-second film. In a medium side view the cyclist walks up to the workshop desk. Cut to a high-angle close-up of both hands as the cyclist sets down the helmet.” Open **Planning options** and choose **Plan timed beats** with **Create missing references with Wan** off. Apply the proposal. This checks planning without rendering media.
3. Select each shot in **Storyboard**. Compare **Framing** under **Advanced shot inputs** with **Render prompt**. Look for the side view and then the high close-up in `detailed_description`, with references numbered in the order shown. Check the actions too. Save and reload to inspect the same inputs again.

filmMaker carries planned framing into new H3 descriptions and Wan text prompts. A Wan opening still generated in the same job shares the video prompt. When an image or continuation is already assigned, inspect the image or source frame for composition and the prompt for movement. A planned still's details should describe the opening view. An angle change usually needs a cut.

H3 framing uses plain prose. If the planner names a visible reference by its subject label in the camera direction, filmMaker expands that label using its existing description before saving the shot. A camera direction cannot add a missing reference, introduce dialogue or start another shot.

The planner can miss a direction. If it does, edit **Render prompt** or the assigned opening image before generating. **Framing** alone is a note after planning. The studio leaves saved prompts and approved draft inputs alone. These checks establish what the workflow receives. Only footage shows how the model interpreted it.

## Describe the same beat in three workflows

The examples below are suggested wording for a handover. They have not been rendered. The local [model inventory](dedicated-comfyui.md#copy-the-weights) and [versioned graphs](../profiles) determine which inputs can actually be sent.

| Workflow                                         | Where the view belongs                                                                                                                                                                                   | Example                                                                                                                                                                                                                                                                 |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wan 2.2 text, `wan-text@1`                       | Describe the view, subjects, setting and motion together in the positive prompt.                                                                                                                         | “Fixed eye-level medium two-shot, side view across a counter. Courier on the left facing right, watchmaker on the right facing left, both visible from the waist up. The courier places the red box in the watchmaker's hands between them and lets go.”                |
| Wan 2.2 opening or continuation, `wan-opening@1` | Choose or compose the opening image with the two people in profile and the counter between them. For a continuation, respect the selected source frame. Put subsequent motion in the video prompt.       | “Fixed camera. The person on the left moves the box to the centre. The person on the right takes its weight. The giver withdraws both hands.” A different viewpoint calls for a planned cut.                                                                            |
| MiniMax H3 Ref2VA, `h3-ref2va@1`                 | Put the composition and movement in `detailed_description`. Keep all six sections. This example uses the watchmaker as Character 1 and counter as Setting 2. The courier has no separate reference here. | `[Shot 1] Fixed eye-level medium two-shot in profile. The courier stands on the left facing <Subject 1> on the right across <Subject 2>. Both are visible from the waist up. Between them, the courier passes the red box into the watchmaker's hands and releases it.` |

The [Wan prompt guide](https://www.alibabacloud.com/help/en/model-studio/text-to-video-prompt) describes shot sizes, angles and camera moves, and recommends motion-focused instructions with an opening image. [Wan 2.2](https://github.com/Wan-Video/Wan2.2) supplies distinct text and image models. [MiniMax's reference guide](https://raw.githubusercontent.com/MiniMax-AI/MiniMax-H3/main/skills/h3-prompt-writing/references/ref-en.txt) puts visible composition, positions and movement in the shot description. These are authoring conventions. The local H3 graph takes at most one Character and one Setting in the selected order. It cannot bind both actors as independent Character references.

## Which controls have evidence?

Read each row independently. A clear view of a face says little about angle or movement. **Observed** means a documented example, **variable** means a mismatch or drift was seen, and **unknown** means the available examples cannot settle the question. None is a success rate.

| Control                                                        | Wan text        | Wan opening / continuation                                                                | H3 Ref2VA                                                                                                              |
| -------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Shot size, from wide to close-up                               | Unknown locally | Opening image supplies the initial crop. Later crop control unknown.                      | Close detail observed. Exact framing variable across resolutions.                                                      |
| Vertical angle, such as eye-level, high or low                 | Unknown         | Starts from the image. Independent angle control unknown.                                 | A view from slightly above worked for the box. Precise angle and low views unknown.                                    |
| Viewpoint, such as profile, over the shoulder or point of view | Unknown         | The frame-linked cyclist retained the spatial arrangement. A new view was a separate cut. | Foreground observer visible in the offer. First-person framing variable. Full side two-shot untested in the handover.  |
| Placement and visibility                                       | Unknown         | Rider, bicycle and building retained their positions across two observed joins.           | Hands and box clear in one close-up. Obstruction and cropping in others.                                               |
| Camera movement, such as fixed, pan or tracking                | Unknown         | No isolated movement comparison                                                           | A requested hold did not ensure a stable clear view of the watch. Pan and tracking unknown.                            |
| Subject motion relative to camera                              | Unknown         | Approach and dismount observed. Timing varied.                                            | The cyclist moved toward the exit in one entrance take. Screen direction and action timing need separate observations. |

Do not infer a reliable camera move from subject movement, a point of view from a downward angle, or a model failure from an instruction that never reached it.

## What reached the generator

In the [courier study](action-intervals.md), the four saved storyboard prompts match the four take records in the private library at `projects/courier/1798398475266`. Compare each shot's separate `framing` field with its prompt and the sampled source frames. The H3 drafts are 512 × 288 at 24 fps. Samples are half a second apart. The original cut uses source frames 0–119 for each shot.

| Shot and seed          | Storyboard and submitted description                                                                                            | Sampled result                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Offer · 1208913710     | Both request a view from behind the watchmaker's shoulder.                                                                      | Foreground apron and arm on the left, courier beyond the counter. The observer occupies much of the frame.                                        |
| Transfer · 3974729898  | The board specifies a medium two-shot from the side showing both people. Only “From the side” survives as a camera instruction. | The apron faces the camera. A dark sleeve crosses the exchange. The shot cannot test compliance with the missing two-shot instruction.            |
| Opening · 1860310534   | Both request a close-up from slightly above on the hands and box.                                                               | The crop shows hands, clasp and moving lid. This is a useful example of a legible action. Matching the lining across cuts is a separate question. |
| Discovery · 2390842266 | A downward point of view survives. The prompt also asks for a steady camera and a watch face filling the frame.                 | Foreground figures partially obscure the box. The later 120–239 interval gives a clearer view. Both intervals received the same visibility score. |

Three other comparisons limit what we can infer.

- [Wan opening, mixed cyclist](../examples/cyclist/qualification.md). Frame 79 of each approach supplied its dismount. At 640 × 368 the join retained the layout in the original and replacement. The initial dismount began early. This supports using the displayed frame for continuity. It does not test text-only camera control.
- [H3 resolution pairs](h3-pairs-3090.md). Seed 71001 requested a locked wide head-to-toe view. At 8 s the feet were cropped. Seed 71002 requested a face and helmet close-up. At 6 s the tighter final cut off part of the helmet. Keep the prompt and seed for provenance and inspect each resolution independently.
- [H3 isolated extension](isolated-shots.md). Changing only the requested proportion from two thirds to four fifths at seed 103001 produced similar compositions. Do not rely on exact fractions.

The local project libraries contained 37 distinct ready take IDs, all H3. This inventory includes work outside the examples above. It is neither a set of independent trials nor a count of visually reviewed shots. The Wan observation comes from the recorded workstation report. No new jobs, private media uploads or filmmaker ratings were needed.

## When another test is worthwhile

Run a comparison only if the answer would change a planning decision. For example, does adding visible placement to “medium side two-shot” keep both people and the object visible? Test one workflow and one question at a time.

1. Define observable criteria before rendering. At the start and during the exchange, look for two profiles, both torsos, visible hands and the object between them. Record size, viewpoint and obstruction separately. Check camera motion against the background.
2. Compare the camera term alone, a spatial description alone, and both together. Keep the action, setting, duration, profile, sampling, references and seed fixed. For Wan opening, test composition in the opening image separately. Holding that image fixed only tests subsequent motion.
3. Inspect the submitted inputs and a contact sheet covering the intended cut, including the exchange and both ends. Record the profile, settings, seed, reference roles, sample times, actual observations, elapsed time and memory. Leave ambiguous details unknown.
4. Stop after the three drafts if the distinction is unclear. Otherwise try the most useful wording once with another seed and once with a different subject at that second seed. At most five drafts for that question. These are exploratory checks. No final pass, retries to force a pass, new evaluator or recurring score sheet.

If results vary, record the limitation and move on. Keep recommendations scoped to the tested profile and inputs.
