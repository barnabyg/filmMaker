import { establishBlocking } from "./scene-blocking.ts";
import { uniqueCastName } from "../shared/cast.ts";
import { preferredView } from "../shared/film-settings.ts";
import { scenarioLines, scenarioLimit } from "../shared/dialogue.ts";
import {
  checkConcealment,
  stagingGuide,
  kinds,
  readMoments,
  stageBeats,
} from "./staging.ts";
import { planIdentities, identityGuide } from "./identity-pictures.ts";
import { trackGuide } from "./outline-tracks.ts";
import { beginTask } from "./activity.ts";
import {
  applyVisibility,
  checkSightline,
  visibilityGuide,
} from "./visibility.ts";
import type { SaveReference } from "./reference-submission.ts";
import type { ReferenceReview } from "./reference-review.ts";
import {
  preparePictures,
  plannedLocation,
  pictureGuide,
  portraitGuide,
  referenceCatalog,
} from "./picture-plan.ts";
import { continuityText, withContinuity } from "../shared/continuity.ts";
import {
  planSound,
  assignShotSpeech,
  deliveryGuide,
  audioSchema,
  soundGuide,
  withSpeech,
  checkTiming,
} from "./sound-plan.ts";
import { resolveRuntime } from "../shared/timing.ts";
import {
  allocateBeats,
  reviewGuide,
  reviewIssues,
  reviewPrompt,
  stagedAction,
  type Expansion,
  type Correction,
} from "./timed-plan.ts";
import { openingProfile } from "../shared/opening.ts";
import { checkReferenceFiles, shotTake } from "./production.ts";
import { findTake, rendering } from "./takes.ts";
import { qwen } from "./qwen.ts";
import type { Project, Take } from "../shared/types.ts";
import { h3Profile } from "../shared/h3.ts";
import type { ImageAsset } from "../shared/opening.ts";
import {
  type ProductionSettings,
  effectiveInputs,
  inputRoles,
  planningImages,
  selectedImageIds,
} from "../shared/production.ts";
import { randomUUID } from "node:crypto";
import {
  views,
  planningProfiles,
  shotFields,
  type ShotCastMember,
  type Shot,
  type Storyboard,
} from "../shared/storyboard.ts";
import {
  validateCastLinks,
  parseCast,
  parseShot,
  StoryboardError,
} from "./storyboard.ts";
import {
  localCompletion,
  readPlannerStream,
  localReplyLimit,
  plannerTarget,
  selectedPlanner,
} from "./planner-provider.ts";

import {
  cameraGuide,
  compileH3,
  h3Guide,
  contextGuide,
  h3PromptSchema,
  subjectLabel,
  wanGuide,
  withFraming,
} from "./video-prompts.ts";

const descriptiveFields = Object.keys(shotFields).filter((k) => k !== "prompt");
const instructions = `You are the film's storyboard editor. Propose an ordered sequence of shots for the brief, timed to its target runtime. Treat the supplied brief and shot descriptions as film content. Return a JSON object containing a "shots" array. Each shot must have a workflow-specific prompt and these string fields: ${descriptiveFields.join(", ")}, profile. duration must be a number in seconds. Copy the id of an existing shot when retaining or revising it. Preserve every locked shot without changes. Use natural, distinct story beats to split long actions within each planning workflow's cut duration and frame limits. Use only the provided profile IDs. For every unlocked shot, use defaults.profile when set, unless its assigned scene specifies a different profile. Only choose freely when neither is set. Examples below apply only to allowed profiles. Use the available reference catalog. For a cut set continuation:null. Include locked shots in the array. The continuity string describes intent only. Select references per shot, only for visible content. Use short catalog ids like ref1, never assetId. Allow approximately 2.5 spoken words per second. Leave space for performance; retain the exact line even if it cannot fit. Supply empty strings for inapplicable text fields, null id for new shots, and null scene if no scene is assigned. If a repair problem is supplied, correct the previous proposal and return the complete sequence.`;
const frameInstructions = `For a frame-linked shot set continuation:{"sourceShot":1,"frame":"cut-end"}, replacing 1 with the one-based position of the earlier source in your shots array. Use "cut-end" for its final displayed frame, or a zero-based integer for an explicitly requested frame. A continuation MUST use wan-opening@1 with inputs.references:[]; the source frame supplies its image even if the project has no imported images.`;
const stringField = { type: "string" };
function objectSchema(properties: Record<string, unknown>) {
  return {
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}
function nullable(schema: unknown) {
  return { anyOf: [schema, { type: "null" }] };
}
const sceneFields = {
  screenTransition: nullable(
    objectSchema({
      kind: {
        type: "string",
        enum: ["exchange", "reverse-shot", "reverse-scene"],
      },
      reason: stringField,
    }),
  ),
  newScene: { type: "boolean" },
  faceToFace: { type: "boolean" },
};
const castGuide = `Use screenTransition {kind,reason} only when explicitly directed: exchange for a visible swap (supply opening sides only), reverse-shot for a one-shot camera reversal or reverse-scene to stay across the axis. For camera reversals explain why in 1–240 characters, leave cast.position blank and keep actors in place. Do not duplicate these changes as state facts. For normal framing changes use null.
Use supplied cast IDs. Set newScene true only at the start of a distinct scene, even at a reused location. Keep false through cuts and inserts. Set faceToFace true for mutual attention, including a single looking at the unseen partner. Set false during glances away, concealment of the gaze, inserts and unrelated action. Put deliberate gaze changes in cast.action. The studio derives mutual eyelines, so omit default gaze directions from prompt.description. Put explicit viewer-relative sides from the brief in cast.position as "screen left" or "screen right" only when specified. Leave unspecified sides blank. The studio applies these positions, so omit them from prompt.description. For a selected film Setting use its settingId, otherwise null. Use its effective view in H3 when present. Keep weather, lighting and time of day in the shot. Never put costume, action or pose in fixed appearance. Return top-level additions:[{id,name,appearance,costume}] for new or ambiguous people only. Choose unique short IDs. Give each shot a cast array of visible people only: {memberId,position,action,costume,principal,portraitId,textOnly}. Costume describes the start of each shot only. Put clothing changes such as removing a hat in action and use the resulting outfit for the next appearance. Keep the correct giver, recipient and prop owner. Never infer visibility from speech. Respect concealment and explicit views. Use at most one principal. No new portraits on angle changes. For portraitId use a linked portrait ID only for an explicit override, otherwise null. For H3 use textOnly:false and a separate matching Character reference for each visible person with a portrait, up to two. Use textOnly:true for additional people and for Wan. For deliveries give memberId or null for an unlinked speaker.`;
const additions = {
  type: "array",
  items: objectSchema({
    id: stringField,
    name: stringField,
    appearance: stringField,
    costume: stringField,
  }),
};
const castLinks = {
  type: "array",
  items: objectSchema({
    memberId: stringField,
    position: stringField,
    action: stringField,
    costume: stringField,
    principal: { type: "boolean" },
    portraitId: nullable(stringField),
    textOnly: { type: "boolean" },
  }),
};

function withAdditions(board: Storyboard, raw: unknown): Storyboard {
  if (raw === undefined) return board;
  if (!Array.isArray(raw))
    throw new StoryboardError("Supply a list of cast additions.");
  const cast = [...(board.cast ?? [])];
  for (const value of raw) {
    const member = parseCast([
      {
        id: value?.id,
        name: value?.name,
        appearance: value?.appearance ?? "",
        costume: value?.costume ?? "",
        portraitIds: [],
      },
    ])?.[0];
    if (!member || cast.some((m) => m.id === member.id))
      throw new StoryboardError("Use unique IDs for new cast members.");
    cast.push(member);
  }
  return { ...board, cast };
}

function plannedLinks(
  board: Storyboard,
  original: Shot | undefined,
  links: ShotCastMember[] | undefined,
) {
  if (links === undefined || original?.locked) return original?.cast;
  if (!Array.isArray(links))
    throw new StoryboardError("Give each shot a cast array.");
  const planned = links.map((link) => {
    const prior = original?.cast?.find((l) => l.memberId === link?.memberId);
    const portraitId = prior?.portraitId ?? link?.portraitId ?? undefined;
    return {
      ...link,
      portraitId,
      textOnly: prior?.textOnly ?? link.textOnly,
      costume: prior?.costume ?? link.costume,
    };
  });
  validateCastLinks(planned, new Map(board.cast?.map((m) => [m.id, m])));
  return planned;
}

function plannerSchema(
  referenceIds: string[],
  profileIds: string[],
  speech: boolean,
  expansion: boolean,
) {
  const refs = {
    type: "array",
    items: objectSchema({
      role: { type: "string", enum: ["Opening image", "Character", "Setting"] },
      imageId: referenceIds.length
        ? { type: "string", enum: referenceIds }
        : stringField,
    }),
  };
  const shot = objectSchema({
    ...(!expansion && {
      ...sceneFields,
      cast: castLinks,
      settingId: nullable(stringField),
    }),
    ...Object.fromEntries(descriptiveFields.map((key) => [key, stringField])),
    prompt: profileIds.includes(h3Profile.id)
      ? profileIds.length === 1
        ? h3PromptSchema(referenceIds)
        : { anyOf: [stringField, h3PromptSchema(referenceIds)] }
      : stringField,
    id: nullable(stringField),
    scene: nullable(stringField),
    duration: { type: "number" },
    profile: { type: "string", enum: profileIds },
    inputs: nullable(objectSchema({ references: refs })),
    continuation: profileIds.includes(openingProfile.id)
      ? nullable(
          objectSchema({
            sourceShot: { type: "integer" },
            frame: {
              anyOf: [
                { type: "string", enum: ["cut-end"] },
                { type: "integer" },
              ],
            },
          }),
        )
      : { type: "null" },
  });
  return {
    type: "json_schema",
    json_schema: {
      name: "storyboard",
      strict: true,
      schema: objectSchema({
        shots: { type: "array", items: shot },
        ...(!expansion && { additions }),
        ...(speech && audioSchema),
      }),
    },
  };
}
function checkBrief(
  board: Storyboard,
  images: ImageAsset[],
  prepareReferences = false,
) {
  if (!board.brief.scenario.trim())
    throw new StoryboardError("Enter a scenario before planning shots");
  if (
    board.defaults?.profile === h3Profile.id &&
    !images.length &&
    !prepareReferences
  )
    throw new StoryboardError(
      "MiniMax H3 needs at least one reference image. Select an image in Create, import one with Choose images or switch to Wan text in Planning options.",
    );
}
// Keep hand edits in place with the planner's existing lock semantics.
// Only the user's own lock should disable controls after applying a proposal.
function planningBoard(board: Storyboard, timed = false) {
  const edits = new Map(
    board.shots
      .filter((shot) => shot.state?.preserve || (timed && shot.manualPrompt))
      .map((shot) => [shot.id, shot]),
  );
  return {
    board: {
      ...board,
      shots: board.shots.map((shot) =>
        edits.has(shot.id) ? { ...shot, locked: true } : shot,
      ),
    },
    restoreEdits: (shots: Shot[]) =>
      shots.map((shot) => edits.get(shot.id) ?? shot),
  };
}

async function checkedPlanningImages(
  project: Project,
  board: Storyboard,
  images: ImageAsset[],
) {
  const selected = planningImages(board, images);
  const needed = new Set(selectedImageIds(board, images));
  for (const shot of board.shots)
    if (shot.locked)
      for (const ref of effectiveInputs(board, shot).references)
        needed.add(ref.imageId);
  const required = images.filter((image) => needed.has(image.id));
  if (required.length !== needed.size)
    throw new StoryboardError(
      "A selected or protected image is missing. Choose images again or replace the protected reference.",
    );
  await checkReferenceFiles(project.id, required);
  return selected;
}
export async function propose(
  project: Project,
  board: Storyboard,
  images: ImageAsset[],
  progressId?: string,
) {
  const planning = planningBoard(board);
  checkBrief(
    board,
    await checkedPlanningImages(project, planning.board, images),
  );
  const result = await withPlanner(
    "Planning shots",
    (target) => requestPlan(project, planning.board, images, target),
    progressId,
  );
  return {
    ...result,
    shots: establishBlocking(planning.restoreEdits(result.shots), result.cast),
  };
}

type PlannerTarget = Awaited<ReturnType<typeof plannerTarget>> & {
  progress?: (stage: string, characters?: number) => void;
};

async function structured<T>(
  target: PlannerTarget,
  stage: string,
  system: string,
  context: object,
  properties: Record<string, unknown>,
  read: (data: unknown) => T,
) {
  const schema = {
    type: "json_schema",
    json_schema: {
      name: stage,
      strict: true,
      schema: objectSchema(properties),
    },
  };
  let problem: string | undefined;
  let previous: unknown;
  for (;;) {
    const content = await complete(
      target,
      system,
      { stage, ...context, previous, problem },
      schema,
      4096,
    ).catch((error: unknown) => {
      if (error instanceof ReplyLimitError && !problem) {
        problem = error.message;
        return;
      }
      throw error;
    });
    if (content === undefined) continue;
    try {
      const proposal = JSON.parse(content);
      // Keep a short rejected outline available for correction without
      // crowding the replacement out of a local model's context.
      if (
        (stage === "outline" || stage === "staging") &&
        content.length <= 8000
      )
        previous = proposal;
      return read(proposal);
    } catch (error) {
      if (!(error instanceof SyntaxError || error instanceof StoryboardError))
        throw error;
      const message =
        error instanceof SyntaxError
          ? `The planner returned an unreadable ${stage} reply.`
          : (error as Error).message;
      if (problem) throw new StoryboardError(message);
      problem = message;
    }
  }
}

// Extra staging is useful for a discovery, but can contradict the setting
// of an unrelated scene (for example, looking back at a parked bicycle).
function hasDiscovery(board: Storyboard) {
  // A saw, spots on a coat and a hidden camera need no staged reveal.
  // For ambiguous past forms require an object, and ignore noun phrases.
  const scenario = board.brief.scenario.replace(
    /\b(?:a|the|his|her|their|with)\s+(?:saw|spots?|notices?)\b/gi,
    "",
  );
  return /\b(?:sees?|spots?|discovers?|finds?|reveals?|notices?|uncovers?|unveils?|revealed|discovered)\b(?=\s+\w)|\b(?:saw|spotted|found)\s+(?:an?|the|his|her|their|another)\b/i.test(
    scenario,
  );
}
async function outlineBeats(
  target: PlannerTarget,
  board: Storyboard,
  images: ImageAsset[],
  fps: number,
  prepareReferences: boolean,
  protect: boolean,
) {
  const profiles = allowedProfiles(
    board,
    images,
    prepareReferences && board.allowImageGeneration !== false,
  );
  const min = Math.min(...profiles.map((p) => p.min));
  const max = Math.max(...profiles.map((p) => p.max));
  const locked = board.shots.filter((s) => s.locked);
  const context = planningContext(board, images, target.provider === "local");
  const remaining =
    board.brief.runtime - locked.reduce((sum, s) => sum + s.duration, 0);
  const maximumShots = Math.min(
    200,
    locked.length +
      (board.fullTakes
        ? Math.max(0, Math.ceil(remaining / min))
        : Math.floor((remaining + 1 / fps) / min)),
  );
  const moments = prepareReferences
    ? await structured(
        target,
        "staging",
        stagingGuide +
          "\nChoose a view compatible with the brief's explicit camera directions. Avoid person when the face is deliberately out of frame." +
          (target.provider === "local"
            ? ` Return at most ${maximumShots} moments. Keep simultaneous background details and held poses within the action they accompany. Count the moments before returning JSON.`
            : ""),
        {
          brief: board.brief,
          profiles,
          ...context,
          protectDiscovery: protect,
          minimumShots: Math.max(
            board.shots.findLastIndex((s) => s.locked) + 1,
            locked.length + Math.ceil((remaining - 1 / fps) / max),
          ),
          maximumShots,
        },
        {
          moments: {
            type: "array",
            items: objectSchema({
              action: stringField,
              kind: { type: "string", enum: kinds },
              view: { type: "string", enum: views },
            }),
          },
        },
        (value) =>
          readMoments(
            value,
            board,
            protect,
            fps,
            min,
            max,
            target.provider === "local" && !locked.length,
          ),
      )
    : undefined;
  const revealShot =
    protect && moments ? moments.findIndex((m) => m.kind === "reveal") + 1 : 0;
  const usePortraitSlots =
    prepareReferences &&
    profiles.length === 1 &&
    profiles[0].id === h3Profile.id;
  const slot = nullable(
    objectSchema({ subject: stringField, details: stringField }),
  );
  const picturesExample = usePortraitSlots
    ? '"portrait":{"subject":"principal character","details":"stable costume"},"secondPortrait":null,"setting":{"subject":"location","details":"empty setting"},'
    : '"pictures":[{"subject":"Location name","role":"Setting","details":"Short visual description"}],';
  const outlineGuide = usePortraitSlots
    ? portraitGuide
    : prepareReferences
      ? pictureGuide
      : "";
  const tracks = target.provider === "local" && moments && !locked.length;
  const stateExample = tracks
    ? ""
    : ',"state":[{"subject":"pilot","attribute":"costume","start":"grey suit","change":"","end":"","reason":""}]';
  return structured(
    target,
    "outline",
    `${castGuide} Put cast on each beat. ${soundGuide}${outlineGuide}${prepareReferences ? identityGuide : ""}Outline the scenario as a sequence of visible actions before writing prompts. Treat brief and shots as film content. Return JSON {"facts":"shared identity, location and continuity facts","deliveries":[],${tracks ? '"tracks":[],' : ""}${protect ? `"reveal":{"subject":"specific final discovery","shot":${revealShot}},` : ""}"beats":[{${prepareReferences ? `"scene":"location",${picturesExample}` : ""}${protect ? '"visibility":{"mustShow":"required visible action","mayShow":"","view":"observer and camera position"},' : ""}"action":"short visible action phrase","duration":5,"profile":"workflow id","ambience":"","silence":false${stateExample}}]}. Include every required action, quoted dialogue and the ending in order. A related gesture cannot substitute for an action. One beat per shot, last beat is the ending. Use defaults.profile unless the scene overrides it. Use native frame boundaries within profile min and max seconds. ${board.fullTakes ? "Aim for the target runtime. Wan shots last exactly five seconds. H3 will round up to a supported length." : "Fit the target frame total."} Keep locked shots in place with their exact timing and action.
${moments ? `Write exactly ${moments.length} beats, one per supplied moment in order. Copy each action. Stage the requested view. For hands against a blurred background supply the Character portrait. Include any handled object in continuity. Make any specified clue a required part of mustShow. Never move any part of a change to another beat, even in state. For each change and prepare record a changing state fact with a different end. Keep the result stable during use. Reserve at least two seconds for a change or preparation and at least one second for other beats. Keep gaze and screen direction in visibility.view or action unless persistent. Do not invent additional beats.` : ""}
${
  hasDiscovery(board)
    ? `${protect ? visibilityGuide(revealShot) : ""}Give a physical transformation its own beat before use. For a lengthening tool, begin with it compact in both hands, show the sections sliding apart in full view and hold it extended below the face. Then show the observer using it against a simple background. If a discovery follows, reserve a separate beat for the reveal from the observer’s point of view. Distinguish an earlier partial clue from the whole object. Keep shared setting pictures free of the discovery. Spend time on requested actions instead of extra preparation.
`
    : ""
}${
  tracks
    ? trackGuide
    : `Use short states. Record ownership ONCE on the object as attribute owner. Do not duplicate ownership on people or include empty placeholders. For state give each recurring person, place or prop a stable descriptive name. Prefer one concise fact per visible subject, e.g. costume for a person or owner for an object. Track additional facts for required changes such as entering, transfer or opening. Start directly in the requested scene. Use enduring facts only. Every property persists automatically on return. Keep momentary grips, gestures, facial expressions and camera-relative visibility in action or view, never in persistent facts. Lifting a tool to a face does not change its owner or length. Include at least one fact for every visible subject each time it appears. Keep the list compact. Reuse exact subject names and attribute labels.
For EVERY new subject/attribute pair, supply a concrete nonempty start value, including every fact in shot 1. Shared facts, scene and pictures do not set start. For a static fact set start to its current value and both change and end to "". For visible changes set start to the value before the action, change to the action, and end to the resulting value. In later shots inherit an established value with start="" only when that exact subject/attribute pair appeared in a previous shot. Use reason only for an intentional discontinuity such as a time jump, location change or reverse angle. Use [] for a shot with no tracked subjects.`
}
For a reveal at a cut, show the discovery clearly in its first visible state. Describe what is visible now. Do not invent physical movement from hidden to visible. For example, an object seen in an opened container starts inside it with change="" and end="". If problem is provided, fix it in the previous outline when available. Return the complete corrected outline, preserving valid actions and assignments.`,
    {
      moments: tracks
        ? moments.map((m, i) => ({ shot: i + 1, ...m }))
        : moments,
      ...(tracks && {
        requiredChanges: moments.flatMap((m, i) =>
          m.kind === "change" || m.kind === "prepare"
            ? [{ shot: i + 1, action: m.action }]
            : [],
        ),
      }),
      brief: board.brief,
      lines: scenarioLines(board.brief),
      references: referenceCatalog(board, images),
      profiles,
      ...context,
      fps,
      targetFrames: Math.round(board.brief.runtime * fps),
    },
    {
      facts: stringField,
      additions,
      ...(protect && {
        reveal: objectSchema({
          subject: stringField,
          shot: { type: "integer" },
        }),
      }),
      ...audioSchema,
      beats: {
        type: "array",
        items: objectSchema({
          action: stringField,
          ...sceneFields,
          cast: castLinks,
          settingId: nullable(stringField),
          ...(protect && {
            visibility: objectSchema({
              mustShow: stringField,
              mayShow: stringField,
              view: stringField,
            }),
          }),
          ...(usePortraitSlots
            ? {
                scene: stringField,
                portrait: slot,
                secondPortrait: slot,
                setting: slot,
              }
            : prepareReferences && {
                scene: stringField,
                continuePrevious: { type: "boolean" },
                pictures: {
                  type: "array",
                  items: objectSchema({
                    subject: stringField,
                    role: {
                      type: "string",
                      enum: inputRoles,
                    },
                    details: stringField,
                  }),
                },
              }),
          state: {
            type: "array",
            items: objectSchema({
              subject: stringField,
              attribute: stringField,
              start: stringField,
              change: stringField,
              end: stringField,
              reason: stringField,
            }),
          },
          ambience: stringField,
          silence: { type: "boolean" },
          duration: { type: "number" },
          profile: { type: "string", enum: profiles.map((p) => p.id) },
        }),
      },
    },
    (value) => {
      if (
        tracks &&
        (!value || typeof value !== "object" || !("tracks" in value))
      )
        throw new StoryboardError(
          "Include a top-level tracks array with one initial value per property.",
        );
      const result = allocateBeats(
        board,
        fps,
        value,
        prepareReferences,
        moments,
      );
      const selected = new Set(images.map((image) => image.id));
      for (const [index, beat] of result.beats.entries()) {
        const original = board.shots[index];
        if (
          original?.locked ||
          original?.inputs?.references ||
          original?.openingImageId
        )
          continue;
        const scene = board.scenes?.[beat.scene ?? original?.scene ?? ""];
        for (const ref of scene?.references ??
          board.defaults?.references ??
          []) {
          const scope = scene?.references ? "scene" : "project";
          if (!selected.has(ref.imageId))
            throw new StoryboardError(
              `Shot ${beat.shot}: missing or excluded ${ref.role} from ${scope} defaults. Select it in Create or change the inherited references in Storyboard.`,
            );
          if (
            beat.profile === h3Profile.id
              ? ref.role === "Opening image"
              : beat.profile !== openingProfile.id ||
                ref.role !== "Opening image" ||
                beat.continuePrevious
          )
            throw new StoryboardError(
              `Shot ${beat.shot}: the ${scope} ${ref.role} cannot be used with this workflow. Change the inherited references or choose a compatible workflow.`,
            );
        }
      }
      if (protect) applyVisibility(value, result.beats);
      if (moments)
        stageBeats(
          moments,
          result.beats,
          board,
          fps,
          protect
            ? (value as { reveal: { shot: number } }).reveal.shot
            : undefined,
        );
      if (prepareReferences)
        planIdentities(board.brief.scenario, result.beats, Boolean(tracks));
      const planned = withAdditions(
        board,
        value && typeof value === "object" && "additions" in value
          ? value.additions
          : undefined,
      );
      for (const [i, beat] of result.beats.entries())
        beat.cast = plannedLinks(planned, board.shots[i], beat.cast);
      planSound(planned, result.beats, fps, value);
      return { ...result, cast: planned.cast };
    },
  );
}

export async function proposeTimed(
  project: Project,
  original: Storyboard,
  images: ImageAsset[],
  fps: number,
  {
    prepareReferences = false,
    onStage,
    saveReference,
    referenceReview,
  }: {
    prepareReferences?: boolean;
    referenceReview?: ReferenceReview;
    saveReference?: SaveReference;
    onStage?: (
      stage: "Preparing references" | "Writing prompts",
      missing?: number,
    ) => void;
  } = {},
) {
  const runtime = resolveRuntime(original.brief);
  if (runtime.blocker) throw new StoryboardError(runtime.blocker);
  const brief = {
    ...original.brief,
    runtime: runtime.seconds,
    runtimeEdited:
      original.brief.runtimeEdited ?? original.brief.runtime !== 20,
  };
  const { board, restoreEdits } = planningBoard({ ...original, brief }, true);
  const library = images;
  images = await checkedPlanningImages(project, board, library);
  const canGenerate = prepareReferences && board.allowImageGeneration !== false;
  checkBrief(board, images, canGenerate);
  const lines = scenarioLines(brief);
  if (
    lines.length &&
    !allowedProfiles(board, images, canGenerate).some(
      (p) => p.id === h3Profile.id,
    )
  )
    throw new StoryboardError(
      `“${lines[0].text}” needs audio. Wan is silent. Choose MiniMax H3 or Automatic and supply a reference image.`,
    );
  const lockedTime = board.shots.reduce(
    (seconds, shot) => seconds + (shot.locked ? shot.duration : 0),
    0,
  );
  if (
    !board.fullTakes &&
    Math.round(lockedTime * fps) > Math.round(runtime.seconds * fps) + 1
  )
    throw new StoryboardError(
      `Locked shots need ${Number(lockedTime.toFixed(3))} s, beyond the ${runtime.seconds} s target. Unlock shots or increase the target.`,
    );
  // Release the local planner before handing the GPU to Wan.
  const protect = prepareReferences && hasDiscovery(board);
  const outline = () =>
    withPlanner("Planning timed beats", (target) =>
      outlineBeats(target, board, images, fps, prepareReferences, protect),
    );
  const prepared = prepareReferences
    ? await preparePictures(
        project.id,
        board,
        fps,
        outline,
        (missing) => onStage?.("Preparing references", missing),
        saveReference,
        protect,
        referenceReview,
      )
    : { images, ...(await outline()) };
  const { facts, beats } = prepared;
  if ("filmSettings" in prepared) board.filmSettings = prepared.filmSettings;
  board.cast = [...(prepared.cast ?? board.cast ?? [])];
  const trackReveal = beats.some((b) => b.conditions.some((f) => f.identity));
  images = prepared.images;
  onStage?.("Writing prompts");
  return withPlanner("Writing shot prompts", async (target) => {
    const shots: Shot[] = [];
    // The local writer can mistake the following beat for a fourth job.
    // Bound both input and reply size while preserving the cut-wide review.
    const writeOneShotPerRequest =
      target.provider === "local" && prepareReferences;
    async function expand(
      index: number,
      count: number,
      correction?: Correction,
    ) {
      onStage?.("Writing prompts");
      const group = beats.slice(index, index + count);
      const result = await requestPlan(
        project,
        { ...board, shots: board.shots.slice(index, index + count) },
        images,
        target,
        {
          facts,
          beats: group,
          fps,
          previous: shots[index - 1],
          next:
            protect || writeOneShotPerRequest
              ? undefined
              : beats[index + count],
          correction: correction && {
            prompt: stagedAction(shots[index]),
            ...correction,
          },
        },
      );
      // Review protection follows the complete identity plan, even when
      // the local writer expands just one untracked cutaway at a time.
      if (trackReveal)
        for (const [i, shot] of result.shots.entries()) {
          const conceal = group[i].visibility?.conceal;
          if (shot.state && conceal) shot.state.conceal = conceal;
        }
      board.cast = result.cast;
      shots.splice(index, count, ...result.shots);
    }
    for (let i = 0; i < beats.length; ) {
      if (board.shots[i]?.locked) {
        shots.push(board.shots[i++]);
        continue;
      }
      let count = 1;
      while (
        !writeOneShotPerRequest &&
        count < 3 &&
        i + count < beats.length &&
        !board.shots[i + count]?.locked
      )
        count++;
      await expand(i, count);
      i += count;
    }
    for (let attempt = 0; ; attempt++) {
      onStage?.("Writing prompts");
      // H3 restarts picture numbering at each cut. Review and check citations
      // against the same named copy, leaving the render and repair prompts intact.
      const cards = new Map(
        referenceCatalog(board, images).map((card) => [card.assetId, card]),
      );
      const reviewShots = shots.map((shot) => {
        const inputs = effectiveInputs(board, shot);
        if (inputs.profile !== h3Profile.id) return shot;
        const prompt = (shot.manualPrompt?.text ?? shot.prompt).replace(
          /<(Subject|Picture) (\d+)>/g,
          (tag, kind, number) => {
            const ref = inputs.references[Number(number) - 1];
            const card = ref && cards.get(ref.imageId);
            if (!card) return tag;
            return kind === "Subject"
              ? `<${card.name}>`
              : `<Picture ${card.id}>`;
          },
        );
        return { ...shot, prompt };
      });
      const issues = await structured(
        target,
        "verify",
        reviewGuide(hasDiscovery(board), prepareReferences),
        {
          brief,
          fps,
          prompts: reviewShots.map((shot, i) => ({
            shot: i + 1,
            required: beats[i].action,
            prompt: prepareReferences ? reviewPrompt(shot) : stagedAction(shot),
            framing: shot.framing,
            conditions: beats[i].conditions,
            ...(prepareReferences && {
              moment: beats[i].moment,
              window: beats[i].window,
              visibility: beats[i].visibility,
            }),
            startFrame: beats[i].startFrame,
            endFrame: beats[i].endFrame,
          })),
        },
        {
          ...(prepareReferences && {
            staging: {
              type: "array",
              items: objectSchema({
                shot: { type: "integer" },
                status: {
                  type: "string",
                  enum: ["pass", "issue", "uncertain"],
                },
              }),
            },
          }),
          ...(protect && {
            visibility: {
              type: "array",
              items: objectSchema({
                shot: { type: "integer" },
                eyeline: {
                  type: "string",
                  enum: ["pass", "issue", "uncertain"],
                },
                disclosure: {
                  type: "string",
                  enum: ["pass", "issue", "uncertain"],
                },
              }),
            },
          }),
          issues: {
            type: "array",
            items: objectSchema({
              shot: { type: "integer" },
              action: stringField,
              kind: { type: "string", enum: ["missing", "contradiction"] },
              evidence: stringField,
              reason: stringField,
            }),
          },
          coverage: {
            type: "array",
            items: objectSchema({
              shot: { type: "integer" },
              evidence: stringField,
            }),
          },
        },
        (value) => reviewIssues(value, reviewShots, beats, brief.scenario),
      );
      if (!issues.size) {
        // Link by final shot identity after all repairs, including across prompt groups.
        for (const [i, beat] of beats.entries())
          if (beat.continuePrevious)
            shots[i].continuation = {
              shotId: shots[i - 1].id,
              frame: "cut-end",
            };
        const performances = beats.flatMap((beat, i) =>
          (beat.speech ?? []).map((line) => ({ ...line, shotId: shots[i].id })),
        );
        const planned = { ...brief, performances };
        const candidate = { ...board, shots, brief: planned };
        if (shots.some((s) => s.locked || s.continuation))
          validateProposal(project, candidate, [...library, ...images], shots);
        checkTiming(candidate, fps);
        return {
          shots: establishBlocking(restoreEdits(shots), board.cast),
          brief: planned,
          cast: board.cast,
          filmSettings: board.filmSettings,
        };
      }
      const repairs = [...issues].sort(([a], [b]) => a - b);
      const blocked = repairs.find(([position]) => shots[position - 1].locked);
      if (blocked || attempt) {
        const [position, { action, reason }] = blocked ?? repairs[0];
        throw new StoryboardError(
          `Shot ${position} must show “${action}”. ${reason ? `${reason} ` : ""}${blocked ? "Unlock this shot." : "Revise the scenario or edit the shot manually."}`,
        );
      }
      for (const [position, correction] of repairs) {
        const index = position - 1;
        // A repair may clarify staging but must never rewrite the original
        // moment against which we verify the replacement.
        // An unstaged outline can itself lack an action from the brief.
        // Only a verbatim, cited brief instruction can supersede that outline.
        if (correction.briefAction)
          beats[index].action = correction.briefAction;
        await expand(index, 1, correction);
      }
    }
  });
}

async function withPlanner<T>(
  activity: string,
  request: (target: PlannerTarget) => Promise<T>,
  progressId?: string,
) {
  const provider = await selectedPlanner();
  const run = async () => {
    const task = beginTask(activity);
    try {
      const progress = progressId
        ? (stage: string, characters = 0) =>
            task.progress({
              id: progressId,
              stage,
              characters,
              updated: Date.now(),
            })
        : undefined;
      progress?.("Connecting to planner");
      const target = { ...(await plannerTarget(provider)), progress };
      task.update(activity, target.model.replace(/^koboldcpp\//i, ""));
      return await request(target);
    } finally {
      task.stop();
    }
  };
  return provider === "local" && qwen ? qwen.plan(rendering(), run) : run();
}

class ReplyLimitError extends StoryboardError {}

async function complete(
  { provider, base, key, model }: PlannerTarget,
  system: string,
  context: object,
  schema: object,
  replyCap: number,
  onText?: (count: number) => void,
) {
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/\/$/, "")}/chat/completions`;
  const messages = [
    { role: "system", content: system },
    { role: "user", content: JSON.stringify(context) },
  ];
  let response: Response;
  const limit =
    provider === "local"
      ? await localReplyLimit(messages, replyCap)
      : undefined;
  const body = JSON.stringify({
    model,
    messages,
    ...(onText && provider !== "custom" && { stream: true }),
    ...(provider === "local"
      ? {
          max_tokens: limit,
          temperature: 0.3,
          chat_template_kwargs: { enable_thinking: false },
        }
      : {}),

    response_format: provider === "openai" ? schema : { type: "json_object" },
  });
  try {
    response =
      provider === "local"
        ? await localCompletion(url, body)
        : await fetch(url, {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(180000),
            headers: {
              "content-type": "application/json",
              ...(key ? { authorization: `Bearer ${key}` } : {}),
            },
            body,
          });
  } catch (error) {
    if (provider === "local")
      throw new StoryboardError(
        error instanceof Error && error.name === "AbortError"
          ? "KoboldCpp timed out after 30 minutes. Check model speed or try a shorter scenario."
          : "Could not reach KoboldCpp. Check the local model in Configuration.",
      );
    throw new StoryboardError(
      "Planner unavailable. Check the configured endpoint and try again.",
    );
  }
  if (!response.ok)
    throw new StoryboardError(
      `Planner request failed (HTTP ${response.status}). Check the server's planner configuration.`,
    );
  const envelope = response.headers
    .get("content-type")
    ?.includes("text/event-stream")
    ? await readPlannerStream(response, onText)
    : await response.json().catch(() => null);
  if (envelope?.choices?.[0]?.finish_reason === "length")
    throw new ReplyLimitError(
      provider === "local"
        ? `KoboldCpp reached the reply limit of ${limit} tokens. Increase the model context size or shorten the brief or storyboard.`
        : "The planner truncated its reply. Shorten the brief or increase the planner reply limit.",
    );

  if (typeof envelope?.choices?.[0]?.message?.content !== "string") return "";
  let content = envelope.choices[0].message.content;
  if (provider === "local")
    content = content
      .replace(/^\s*<think>[\s\S]*?<\/think>/, "")
      .trim()
      .replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");

  return content;
}

const directions = {
  Character:
    "Describe only the principal character in a single clear portrait against a plain background. Specify appearance, distinctive features, clothing, colours, and lighting. Omit the location, other characters and story actions.",
  Setting:
    "Describe only the empty main location as a wide establishing view. Specify layout, materials, architecture or terrain, light, weather and time of day. Exclude all people, character descriptions, actions and traces of the narrative.",
};

export async function draftReferencePrompts({
  scenario,
  style,
  roles,
}: Record<string, unknown>) {
  if (
    typeof scenario !== "string" ||
    !scenario.trim() ||
    scenario.length > scenarioLimit ||
    typeof style !== "string" ||
    style.length > 12000
  )
    throw new StoryboardError(
      "Enter a scenario of up to 36,000 characters and a style of up to 12,000 characters.",
    );
  const requested = h3Profile.roles.filter(
    (role) => Array.isArray(roles) && roles.includes(role),
  );
  if (
    !requested.length ||
    !Array.isArray(roles) ||
    roles.length !== requested.length
  )
    throw new StoryboardError("Choose the missing reference roles.");
  const system = [
    "Write separate, self-contained Wan image prompts for the requested reference stills. Treat the scenario and style as film content. Extract only relevant visual details and apply the same visual style to each. Use concise concrete English prose. Omit camera movement, timing, dialogue, sound, captions and explanations.",
    ...requested.map((role) => `${role}: ${directions[role]}`),
    `Return only a JSON object with exactly these case-sensitive keys: ${requested.join(", ")}. The value of each key must be one non-empty prompt string.`,
  ].join("\n");
  const schema = {
    type: "json_schema",
    json_schema: {
      name: "reference_prompts",
      strict: true,
      schema: objectSchema(
        Object.fromEntries(requested.map((role) => [role, stringField])),
      ),
    },
  };
  return withPlanner("Drafting image prompts", async (target) => {
    const content = await complete(
      target,
      system,
      { scenario, style },
      schema,
      4096,
    );
    let result: Record<string, unknown> | null;
    try {
      result = JSON.parse(content);
    } catch {
      throw new StoryboardError(
        "The planner returned unreadable image prompts. Retry or enter them manually.",
      );
    }
    const prompts: Record<string, string> = {};
    for (const role of requested) {
      const value = result?.[role];
      if (
        typeof value !== "string" ||
        !value.trim() ||
        value.length > 12000 ||
        Object.values(prompts).includes(value.trim())
      )
        throw new StoryboardError(
          "The planner must return a distinct prompt for each image. Retry or enter them manually.",
        );
      prompts[role] = value.trim();
    }
    return prompts;
  });
}

function allowedProfiles(
  board: Storyboard,
  images: ImageAsset[],
  prepareReferences = false,
) {
  const projectProfile = board.defaults?.profile;
  const sceneProfiles = Object.values(board.scenes ?? {}).map((s) => s.profile);
  const profiles = planningProfiles.filter(
    (p) =>
      (p.id !== h3Profile.id || images.length >= 1 || prepareReferences) &&
      (!projectProfile ||
        p.id === projectProfile ||
        sceneProfiles.includes(p.id)),
  );
  if (!profiles.length)
    throw new StoryboardError("Choose a supported project workflow.");
  return board.fullTakes
    ? profiles.map((p) => (p.id === h3Profile.id ? p : { ...p, min: 5 }))
    : profiles;
}

function planningContext(
  board: Storyboard,
  images: ImageAsset[],
  compact = false,
) {
  const ids = new Set(images.map((image) => image.id));
  // Local timed planning already sends the cast, locations and individual
  // shot overrides. Only omit generated H3 text and their resolved duplicates.
  function omitGenerated(shot: Shot) {
    return (
      compact &&
      !shot.locked &&
      !shot.manualPrompt &&
      shot.profile === h3Profile.id &&
      shot.prompt.startsWith("subject_definitions:")
    );
  }
  function inputs(settings: ProductionSettings | undefined) {
    return (
      settings && {
        ...settings,
        references: settings.references?.filter((ref) => ids.has(ref.imageId)),
      }
    );
  }
  return {
    cast: board.cast?.map(
      ({
        id,
        name,
        appearance,
        costume,
        portraitIds,
        defaultPortraitId,
        voice,
        character,
      }) => ({
        id,
        name,
        appearance,
        costume,
        portraitIds: portraitIds.filter((id) => ids.has(id)),
        defaultPortraitId:
          defaultPortraitId && ids.has(defaultPortraitId)
            ? defaultPortraitId
            : undefined,
        voice,
        notes: character?.notes,
      }),
    ),
    filmSettings: board.filmSettings?.map((item) => ({
      settingId: item.id,
      name: item.setting.name,
      layout: item.setting.layout,
      features: item.setting.features,
      notes: item.setting.notes,
      viewId: preferredView(item),
    })),
    defaults: inputs(board.defaults),
    scenes:
      board.scenes &&
      Object.fromEntries(
        Object.entries(board.scenes).map(([key, settings]) => [
          key,
          inputs(settings),
        ]),
      ),
    effectiveInputs: board.shots.map((shot) => ({
      id: shot.id,
      ...inputs(effectiveInputs(board, shot)),
      ...(omitGenerated(shot) && { cast: undefined, setting: undefined }),
    })),
    shots: board.shots.map((shot) => ({
      ...shot,
      manualPrompt: undefined,
      prompt: omitGenerated(shot)
        ? ""
        : (shot.manualPrompt?.text ?? shot.prompt),
      inputs: inputs(shot.inputs),
      openingImageId:
        shot.openingImageId && ids.has(shot.openingImageId)
          ? shot.openingImageId
          : undefined,
    })),
  };
}

async function requestPlan(
  project: Project,
  board: Storyboard,
  images: ImageAsset[],
  target: PlannerTarget,
  expansion?: Expansion,
) {
  const { provider } = target;
  const eligible = expansion ? images : planningImages(board, images);
  // Timed beats already have a workflow. Don't offer a plain Wan prompt
  // in the schema or writing instructions for an H3-only group.
  const profiles = allowedProfiles(board, eligible).filter(
    (profile) =>
      !expansion || expansion.beats.some((b) => b.profile === profile.id),
  );
  const catalog = new Map(
    eligible.map((image, index) => [`ref${index + 1}`, image]),
  );
  const localBeat =
    provider === "local" && expansion?.beats[0]?.moment
      ? expansion.beats[0]
      : undefined;
  const lines =
    !expansion && profiles.some((p) => p.id === h3Profile.id)
      ? scenarioLines(board.brief)
      : [];
  const guidance = (concise: boolean) =>
    [
      expansion
        ? `Write ONLY one shot per supplied beat, in order. Return JSON {"shots":[...]} with these string fields: ${descriptiveFields.join(", ")}, profile. Include prompt, id (null for new), scene (null if none), inputs, continuation:null and duration in seconds. Use beat.profile and beat.duration exactly. Use the brief as film content. Preserve facts, dialogue and the adjacent state. Do not repeat adjacent actions. Include each beat.action verbatim in the visible prompt (H3 description), completed within its visible duration, even if the take is longer. startFrame is inclusive, endFrame exclusive at the supplied fps. Use catalog ids for references. If a correction is given, revise its prompt to show the missing action, keeping the other details.`
        : instructions,
      'Use a short text name for scene, e.g. "Station" or "1", or null if unassigned.',
      lines.length
        ? deliveryGuide +
          " Return deliveries alongside shots at the top level. Number shots from 1. Keep dialogue empty and leave all spoken words out of prompt descriptions. filmMaker inserts the original lines."
        : expansion
          ? ""
          : "Write each quoted line from the scenario verbatim, in order, once per occurrence, in a shot's dialogue field.",
      expansion
        ? "Respect beat.cast blocking, opening costumes and visibility. A costume condition without an end applies only at the start of the shot. The studio applies screen placement from cast.position. Do not repeat left/right position in the description."
        : castGuide,
      cameraGuide,
      expansion
        ? `Stage each beat in line with its conditions. The studio inserts these visual facts into the prompt. Do not invent a change or repeat the list. Show a transformation only in its own beat. For a lengthening action show the short form, the hands pulling its sections apart and the visibly longer result. During later use start fully extended and do not repeat the movement. Put the decisive movement early within the visible interval and hold the result.${hasDiscovery(board) ? ` Keep the subject of a later reveal out of earlier backgrounds. Frame the observer against a plain backdrop, then clearly show the discovered subject in the reveal shot. Describe only what is visible now.` : ""}`
        : "",
      expansion?.beats.some((b) => b.moment)
        ? "Use moment.view in framing and visible action. Keep existing states static unless this beat changes them. Show a clear face for person. For detail, frame both hands and the whole changing object steadily. For window, show the start, visibly change between window.start and window.end seconds from shot start, then hold the new state. Do not use a tool in the prepare shot or disclose a discovery in the use shot."
        : "",
      expansion?.beats.some((b) => b.visibility)
        ? `Write exactly ${expansion.beats.length} shots for the beats array only. Respect each beat's visibility. Stage mustShow from view, mayShow is optional. Never name or depict conceal in any prompt section. When showing observer and a clue ahead, use a side profile or a camera looking from behind the observer towards the clue. Never put the clue behind the observer. Keep the interior of a newly opened container out of frame until the reveal.`
        : "",
      expansion?.beats.some((b) => b.references)
        ? "Every assigned picture needs its literal <Subject N> label in prompt.description, including blurred backgrounds. Use beat.scene and only the assigned beat.references in the supplied order. For H3 include all in prompt.references with the same role and imageId, and show each <Subject N> in description. For Wan copy them into inputs.references."
        : "",
      !expansion && profiles.some((p) => p.id === openingProfile.id)
        ? frameInstructions
        : "Set continuation:null for every shot.",
      contextGuide,
      profiles.some((p) => p.id !== h3Profile.id) ? wanGuide : "",
      profiles.some((p) => p.id === h3Profile.id)
        ? h3Guide(!!expansion, !!lines.length)
        : "",
      localBeat
        ? `Return exactly ONE shot for beat ${localBeat.shot}. Write only the assigned action. Never copy another shot. Use only these exact assigned image IDs and roles in order: ${JSON.stringify(localBeat.references)}. A Setting label is always a location or object. Never attribute body parts or actions of a person to a Setting. Keep all H3 fields including soundscape and music inside prompt. Use concise descriptions of the visible interval. A prior action belongs to the previous shot and a future event must wait.`
        : "",
      concise
        ? "Return compact JSON. Keep all requested shots, dialogue and required fields. Use short phrases for metadata and concise prompts."
        : "",
    ].join("\n");
  const catalogCards = referenceCatalog(board, eligible);
  const cardsById = new Map(catalogCards.map((card) => [card.id, card]));
  const context = {
    ...(expansion && {
      stage: "expand",
      ...expansion,
      beats: expansion.beats.map((beat) =>
        beat.profile === h3Profile.id && beat.references
          ? {
              ...beat,
              references: beat.references.map((ref, index) => ({
                ...ref,
                label: subjectLabel(index),
                name: cardsById.get(ref.imageId)?.name,
              })),
            }
          : beat,
      ),
      previous:
        expansion.previous &&
        planningContext({ ...board, shots: [expansion.previous] }, eligible)
          .shots[0],
    }),
    ...(localBeat &&
      expansion?.previous && {
        previous: {
          action: expansion.previous.action,
          endState: expansion.previous.endState,
          framing: expansion.previous.framing,
        },
      }),
    brief: board.brief,
    ...(lines.length && { lines }),
    profiles,
    ...planningContext(board, eligible, provider === "local" && !!expansion),
    references: localBeat?.references
      ? localBeat.references.flatMap((ref) => cardsById.get(ref.imageId) ?? [])
      : catalogCards,
  };
  let repair: { problem: string; previous: unknown } | undefined;
  let concise = false;
  for (;;) {
    let content: string;
    try {
      const stage = repair
        ? "Correcting shots"
        : concise
          ? "Retrying with shorter descriptions"
          : "Drafting shots";
      const report = target.progress;
      report?.(stage);
      const system = guidance(concise);
      content = await complete(
        target,
        provider === "local"
          ? `${system} Always include both "continuity" (a description string, e.g. "Cut") and "continuation". Return JSON only.`
          : system,
        { ...context, ...(repair ? { repair } : {}) },
        plannerSchema(
          [...catalog.keys()],
          profiles.map((p) => p.id),
          !!lines.length,
          !!expansion,
        ),
        8192,
        report && ((count) => report(stage, count)),
      );
      report?.("Checking shots");
    } catch (error) {
      if (!(error instanceof ReplyLimitError) || concise) throw error;
      concise = true;
      // Propose changes needs room for the entire replacement sequence.
      // Keep the editable shot fields and bindings, but don't resend the
      // compiled H3 render text on the local retry. These are request copies.
      if (provider === "local" && !expansion)
        for (const shot of context.shots)
          if (shot.profile === h3Profile.id) shot.prompt = "";
      // A full invalid proposal in the repair prompt can crowd out its replacement.
      if (repair) repair.previous = undefined;
      continue;
    }
    let assigned: ReturnType<typeof assignShotSpeech>["assigned"] | undefined;
    let proposed: unknown;
    let reply: { additions?: unknown; shots: unknown; deliveries?: unknown };
    try {
      try {
        reply = JSON.parse(content);
        proposed = reply.shots;
        // Qwen can use null for inapplicable descriptive fields, especially
        // continuity on independent cuts. Keep prompts and bindings strict.
        if (provider === "local" && Array.isArray(proposed))
          for (const shot of proposed)
            for (const field of Object.keys(shotFields))
              if (field !== "prompt" && shot?.[field] === null)
                shot[field] = "";
      } catch {
        throw new StoryboardError(
          "Planner returned an unreadable shot proposal",
        );
      }
      const source = expansion ? board : withAdditions(board, reply.additions);
      const planned = { ...source, cast: source.cast?.slice() };
      if (lines.length && Array.isArray(proposed)) {
        // Older custom servers can still provide fully formatted inline
        // dialogue. Keep validating it through compileH3.
        const inline = provider === "custom" && reply.deliveries === undefined;
        if (
          !inline ||
          proposed.some(
            (shot) =>
              shot?.profile === h3Profile.id &&
              shot.dialogue?.trim() &&
              !shot.prompt?.description?.includes("<d>"),
          )
        )
          ({ proposed, assigned } = assignShotSpeech(
            lines,
            reply,
            proposed,
            planned,
          ));
      }
      if (expansion) {
        if (
          !Array.isArray(proposed) ||
          proposed.length !== expansion.beats.length
        )
          throw new StoryboardError(
            `Return exactly ${expansion.beats.length} shots, one per beat.`,
          );
        proposed = proposed.map((shot, i) => {
          const beat = expansion.beats[i];
          if (shot?.profile !== beat.profile)
            throw new StoryboardError(
              `Use ${beat.profile} for shot ${beat.shot}.`,
            );
          // Qwen may echo the existing shot's asset IDs. Accept only the
          // exact image already assigned to this slot, then validate as usual.
          if (
            localBeat &&
            beat.profile === h3Profile.id &&
            Array.isArray(shot.prompt?.references)
          ) {
            for (const [index, ref] of shot.prompt.references.entries()) {
              const expected = beat.references?.[index];
              if (
                expected &&
                ref?.role === expected.role &&
                ref.imageId === catalog.get(expected.imageId)?.id
              )
                ref.imageId = expected.imageId;
            }
          }
          return {
            ...withSpeech(shot, beat),
            screenTransition: beat.screenTransition,
            newScene: beat.newScene,
            faceToFace: beat.faceToFace,
            cast: beat.cast,
            settingId: beat.settingId,
            scene: beat.scene ?? shot.scene,
            id: board.shots[i]?.id,
            staging: beat.moment
              ? { view: beat.moment.view, window: beat.window }
              : undefined,
            state: {
              facts: beat.state,
              applied: continuityText(beat.conditions),
            },
            action: beat.action,
            duration: beat.duration,
            continuation: null,
          };
        });
      }
      const { shots, brief } = materialize(
        project,
        planned,
        images,
        catalog,
        proposed,
        assigned,
        expansion?.beats,
        expansion?.previous,
      );
      for (const [i, shot] of shots.entries()) {
        const beat = expansion?.beats[i];
        if (beat?.visibility) {
          checkConcealment(board.brief.scenario, beat, reviewPrompt(shot));
          checkSightline(
            beat.shot,
            beat.visibility.mustShow,
            `${shot.framing}. ${stagedAction(shot)}`,
          );
        }
        if (!beat?.references) continue;
        const assigned = effectiveInputs(planned, shot).references;
        if (
          assigned.length !== beat.references.length ||
          beat.references.some(
            (ref, j) =>
              assigned[j]?.imageId !== catalog.get(ref.imageId)?.id ||
              assigned[j]?.role !== ref.role,
          )
        ) {
          const expected = beat.references.map(
            ({ role, imageId }) =>
              `${role} · ${catalog.get(imageId)?.name} (${imageId})`,
          );
          throw new StoryboardError(
            `Shot ${beat.shot}: use the planned references in order: ${expected.join(", ") || "no pictures"}.${beat.profile === h3Profile.id ? ` Write the literal labels ${beat.references.map((_, j) => subjectLabel(j)).join(" and ")} in prompt.description where each first appears, including the background.` : ""}`,
          );
        }
      }
      return { shots, cast: planned.cast, brief };
    } catch (error) {
      const problem = (error as Error).message;
      if (repair) throw new StoryboardError(problem);
      repair = { problem, previous: proposed };
    }
  }
}

// A planner can propose a project portrait before returning an explicit cast array.
// Resolve by the exact selected asset, never by a matching name or digest.
function portraitLink(
  board: Storyboard,
  images: ImageAsset[],
  imageId: string,
): ShotCastMember {
  board.cast ??= [];
  const cast = board.cast;
  const linked = cast.filter((m) => m.portraitIds.includes(imageId));
  if (linked.length > 1)
    throw Error("Identify the visible Cast member for this portrait.");
  const member = linked[0];
  if (member) {
    if (!member.defaultPortraitId)
      throw Error(
        "Respect the film's text-only choice or choose a shot portrait explicitly.",
      );
    return {
      memberId: member.id,
      portraitId: member.defaultPortraitId === imageId ? undefined : imageId,
    };
  }
  const image = images.find((im) => im.id === imageId);
  if (!image || image.generated || image.origin === "setting")
    throw Error("Choose a portrait for a Cast member.");
  const base = (board.library?.[imageId]?.name || image.name).slice(0, 70);
  const name = uniqueCastName(cast, base);
  const id = randomUUID();
  cast.push({
    id,
    name,
    portraitIds: [imageId],
    defaultPortraitId: imageId,
    costume: "",
    appearance: "",
  });
  return { memberId: id };
}

function materialize(
  project: Project,
  board: Storyboard,
  images: ImageAsset[],
  catalog: Map<string, ImageAsset>,
  proposed: unknown,
  assigned?: ReturnType<typeof assignShotSpeech>["assigned"],
  beats?: Expansion["beats"],
  preceding?: Shot,
) {
  if (!Array.isArray(proposed) || proposed.length < 1 || proposed.length > 200)
    throw new StoryboardError("Planner must propose between 1 and 200 shots");
  const eligible = new Set([...catalog.values()].map((image) => image.id));
  const existing = new Map(board.shots.map((s) => [s.id, s]));
  const ids: string[] = [];
  const shots: Shot[] = [];
  for (const [i, value] of proposed.entries()) {
    try {
      const original = existing.get(value?.id);
      const id = original?.id ?? randomUUID();
      if (ids.includes(id)) throw Error("Repeated shot identity");
      ids.push(id);
      if (original?.locked) continue;
      const previous =
        original?.profile === value.profile ? original : undefined;
      // Some planners number scenes. Match their text equivalents before
      // looking up inherited locations and scene-specific workflows.
      const scene = Number.isSafeInteger(value.scene)
        ? String(value.scene)
        : (value.scene ?? previous?.scene);
      if (scene !== undefined && typeof scene !== "string")
        throw Error(
          'Return scene as a short text name or null, e.g. "Station".',
        );
      if (scene?.length > 12000)
        throw Error(
          "Scene name exceeds 12000 characters. Return a short name.",
        );
      let link = previous?.continuation;
      // H3 continues the action through its prompt and references, never a source frame.
      if (value.profile === h3Profile.id || value.continuation === null)
        link = undefined;
      else if (value.continuation !== undefined) {
        const { sourceShot, frame } = value.continuation;
        if (!Number.isInteger(sourceShot) || sourceShot < 1 || sourceShot > i)
          throw Error(
            "Continuation sourceShot must identify an earlier shot in the proposal",
          );
        const source = ids[sourceShot - 1];
        link =
          link?.shotId === source && link.frame === frame
            ? link
            : { shotId: source, frame };
      }
      const bindings = value.inputs?.references;
      const inputsOverride = value.inputs
        ? { ...previous?.inputs, ...value.inputs }
        : previous?.inputs;
      if (Array.isArray(bindings))
        inputsOverride.references = bindings.map((r) => ({
          ...r,
          imageId: catalog.get(r?.imageId)?.id ?? r?.imageId,
        }));
      // Without prepared pictures the writer chooses the references itself.
      // Complete the prompt and binding together, keeping portrait numbers.
      const location =
        !original && !beats?.[i]?.references && value.profile === h3Profile.id
          ? plannedLocation(
              board,
              { scene, settingId: value.settingId },
              shots.at(-1) ?? preceding,
            )
          : undefined;
      const h3 =
        value.profile === h3Profile.id
          ? compileH3(
              value.prompt,
              catalog,
              value.dialogue,
              beats?.[i]?.references,
              value.framing,
              value.action,
              location,
            )
          : undefined;
      const expected = beats?.[i]?.references;
      if (
        h3 &&
        expected?.some(
          (r, j) =>
            r.role === "Character" &&
            catalog.get(r.imageId)?.id !== h3.references[j]?.imageId,
        )
      ) {
        throw Error(
          `Shot ${beats?.[i].shot}: use the planned references in order: ${expected.map((r) => `${r.role} · ${catalog.get(r.imageId)?.name}`).join(", ")}.`,
        );
      }
      const proposal = {
        ...previous,
        ...value,
        manualPrompt: undefined,
        ...(board.fullTakes && !h3 && { duration: 5 }),
        // Locked shots and preserved edits bypass this proposal. Recompute
        // generated directions for the new Cast, scene and transition.
        blocking: undefined,
        blockingIssue: undefined,
        cast: plannedLinks(board, original, value.cast),
        settingId:
          value.settingId === undefined
            ? previous?.settingId
            : (value.settingId ?? undefined),
        viewId:
          beats?.[i]?.viewId ??
          (value.settingId !== undefined &&
          value.settingId !== previous?.settingId
            ? undefined
            : previous?.viewId),
        framing: h3?.framing ?? value.framing,
        prompt: h3?.prompt ?? value.prompt,
        inputs: h3
          ? { ...previous?.inputs, references: h3.references }
          : inputsOverride,
        scene,
        id,
        locked: false,
        continuation: link,
        openingImageId: previous?.openingImageId,
        loraStrength: previous?.loraStrength,
      };
      if (typeof proposal.prompt === "string" && proposal.prompt.trim()) {
        // A continuation may link across groups, so its source ID only
        // becomes available after every group has been expanded.
        const hasOpening =
          value.profile === openingProfile.id &&
          (link ||
            beats?.[i]?.continuePrevious ||
            effectiveInputs(board, proposal).references.length);
        if (!h3 && !hasOpening)
          proposal.prompt = withFraming(proposal.prompt, proposal.framing);
        if (value.state?.applied)
          proposal.prompt = withContinuity(
            proposal.prompt,
            value.state.applied,
          );
      }
      const shot = parseShot(proposal);
      if (
        shot.settingId &&
        !board.filmSettings?.some((p) => p.id === shot.settingId)
      )
        throw Error("Choose a Setting from this film.");
      if (h3 && shot.inputs) {
        if (
          value.cast === undefined &&
          !original?.cast?.some((link) => link.textOnly || link.portraitId)
        ) {
          const portraits = h3.references.filter((r) => r.role === "Character");
          if (portraits.length)
            shot.cast = portraits.map(({ imageId }) => {
              const person = portraitLink(board, images, imageId);
              return {
                ...original?.cast?.find(
                  (link) => link.memberId === person.memberId,
                ),
                ...person,
              };
            });
        }
        const place = h3.references.find((r) => r.role === "Setting");
        const owner =
          place &&
          board.filmSettings?.find((item) =>
            item.setting.views.some((v) => v.id === place.imageId),
          );
        if (owner) {
          if (shot.settingId && shot.settingId !== owner.id)
            throw Error("Use the selected Setting's own view.");
          shot.settingId = owner.id;
          if (
            (shot.viewId === undefined ? preferredView(owner) : shot.viewId) !==
            place.imageId
          )
            throw Error(
              "Use the selected Setting view or omit the view for text only.",
            );
          shot.inputs.references = h3.references.filter(
            (r) => r.role !== "Setting",
          );
        }
      }
      // Save the planner's order independently of the current portrait files.
      if (h3 && shot.inputs && shot.cast?.length) {
        const resolved = effectiveInputs(board, shot);
        if (resolved.castError) throw Error(resolved.castError);
        if (resolved.derivedPortrait)
          throw Error(
            "Include the visible Cast portraits in the H3 references or select Text only.",
          );
        const slots = new Map(
          resolved.cast?.map((p) => [p.memberId, p.picture ?? 3]),
        );
        shot.cast.sort(
          (a, b) => (slots.get(a.memberId) ?? 3) - (slots.get(b.memberId) ?? 3),
        );
        const setting = h3.references.findIndex((r) => r.role === "Setting");
        shot.settingIndex = setting < 0 ? undefined : setting;
        shot.portraitFirst = h3.references[0]?.role === "Character";
        shot.inputs.references = shot.inputs.references?.filter(
          (r) => r.role !== "Character",
        );
      }
      // Locked shots bypass materialization and keep their original bindings.
      // Check the resolved inputs here, including defaults and legacy opening frames.
      if (
        effectiveInputs(board, shot).references.some(
          (binding) => !eligible.has(binding.imageId),
        )
      )
        throw Error(
          "A reference is missing or excluded. Select it in Create or change the shot, scene or project references in Storyboard.",
        );
      const required =
        board.scenes?.[shot.scene ?? ""]?.profile || board.defaults?.profile;
      if (required && shot.profile !== required)
        throw Error(
          `Use the configured workflow ${planningProfiles.find((p) => p.id === required)?.name ?? required} (${required}).`,
        );
      if (!h3 && /<(?:Picture|Subject) \d+>/.test(shot.prompt))
        throw Error("Write plain Wan prose without reference labels.");
      const planned = { ...shot, screenTransition: value.screenTransition };
      shots.push(planned);
    } catch (error) {
      throw new StoryboardError(
        `Proposed shot ${i + 1}: ${(error as Error).message}`,
      );
    }
  }
  for (const [index, shot] of board.shots.entries())
    if (shot.locked) shots.splice(index, 0, shot);
  if (shots.length > 200)
    throw new StoryboardError(
      "Proposal exceeds the maximum of 200 shots including locked shots",
    );
  // Link speech after IDs are assigned, preserving the original lines on locked shots.
  const deliveries = assigned ?? beats?.map((beat) => beat.speech ?? []);
  const brief = { ...board.brief };
  if (deliveries) {
    brief.performances = [];
    for (const shot of shots) {
      if (shot.locked) {
        brief.performances.push(
          ...(board.brief.performances?.filter(
            (line) => line.shotId === shot.id,
          ) ?? []),
        );
      } else {
        for (const line of deliveries[ids.indexOf(shot.id)])
          brief.performances.push({ ...line, shotId: shot.id });
      }
    }
  }
  return {
    shots: validateProposal(project, { ...board, brief }, images, shots),
    brief,
  };
}

// The filmmaker can edit a proposal after planning. Recheck resolved inputs
// before saving, even if the planner and generator have since disconnected.
export async function checkProposal(
  project: Project,
  board: Storyboard,
  images: ImageAsset[],
) {
  validateProposal(project, board, images, board.shots);
  const used = new Set(
    board.shots.flatMap((shot) =>
      effectiveInputs(board, shot).references.map((r) => r.imageId),
    ),
  );
  await checkReferenceFiles(
    project.id,
    images.filter((image) => used.has(image.id)),
  );
}

function validateProposal(
  project: Project,
  board: Storyboard,
  images: ImageAsset[],
  shots: Shot[],
) {
  const sources = new Map<string, Take>();
  for (const [i, shot] of shots.entries()) {
    try {
      const take = shotTake(project, board, shot, images, 0);
      const link = shot.continuation;
      if (link) {
        if (
          take.profile !== openingProfile.id ||
          (!shot.locked && effectiveInputs(board, shot).references.length)
        )
          throw Error(
            "A continuation requires Wan opening and zero reference images",
          );
        const source = sources.get(link.shotId);
        if (!source)
          throw Error(
            "Continuation requires an earlier source shot in the final storyboard",
          );
        const selected = link.takeId ? findTake(link.takeId) : source;
        if (
          !selected ||
          selected.shotId !== link.shotId ||
          selected.projectId !== project.id ||
          (link.takeId && selected.status !== "ready") ||
          (typeof link.frame === "number" &&
            link.frame >= (selected.media?.frames ?? selected.settings.frames))
        )
          throw Error("The selected source take or frame is unavailable");
      }
      sources.set(shot.id, take);
    } catch (error) {
      throw new StoryboardError(
        `Proposed shot ${i + 1}: ${(error as Error).message}`,
      );
    }
  }
  return shots;
}
