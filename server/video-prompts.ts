import {
  h3Profile,
  pictureLabel,
  type PictureAssignment,
} from "../shared/h3.ts";
import type { Binding } from "../shared/production.ts";
import { type FilmSetting, preferredView } from "../shared/film-settings.ts";
import type { ImageAsset } from "../shared/opening.ts";
import { words } from "./phrases.ts";

const markers = [
  "fully_preserved",
  "partially_preserved",
  "attribute_transfer",
  "weak_reference",
];

export const cameraGuide = `Preserve explicit camera directions from the brief, including unusual angles and deliberate changes of view at cuts. Otherwise choose the simplest view that keeps the important action visible through its result. In framing use concise English prose without tags. Give relevant shot size, camera height or angle, viewpoint and subject placement. Pair a camera term with visible landmarks such as both hands in frame. Avoid inventing exact percentages. Distinguish camera movement from subject motion. Keep the action and dialogue out of framing. Stage the same view in the prompt, respecting visibility, screen direction and assigned references.`;

// Give the planned view its own line so it cannot count as action evidence.
export function framingLine(framing: string) {
  const view = framing.trim().replace(/\s+/g, " ");
  return view && `${view}${/[.!?]$/.test(view) ? "" : "."}\n`;
}

export function withFraming(description: string, framing: string) {
  const line = framingLine(framing);
  if (!line || !description.trim()) return description;
  if (/[<>]|\[shot\s+\d+\]|\(S\d+\)/i.test(line))
    throw Error(
      "Write framing as plain prose without reference or dialogue tags.",
    );
  // Only deduplicate an opening direction. An action such as "opens the
  // door wide" or a spoken line can contain the same words as the view.
  const view = words(framing);
  const opening = words(description.split("<d>")[0]).replace(
    /^(?:a|an|the) /,
    "",
  );
  const alreadyFramed =
    description.startsWith(line) ||
    (view.includes(" ") && `${opening} `.startsWith(`${view} `));
  return alreadyFramed ? description : line + description;
}

export const contextGuide =
  "Make each render prompt understandable with only its assigned pictures or starting frame. Establish people, objects, setting and ongoing actions locally. Replace references to earlier shots with concrete visible details. For a person's POV specify the camera location and what it faces without putting the observer in frame.";

export const wanGuide = `For Wan use inputs:{"references":[{"role":"Opening image","imageId":"ref1"}]} or inputs:{"references":[]}. Use a plain English prompt string for one continuous silent shot. No reference tokens, section headings, sound or dialogue instructions.
wan-text@1: use inputs.references=[]. Describe subject and appearance, environment, action unfolding over time, camera framing and movement, light and style.
wan-opening@1: use one Opening image matching the exact first frame, or [] for a generated still or continuation. For an assigned image or continuation, respect its composition and identity. Put the starting view in framing. In the prompt describe only changes from that frame: subject and background motion, direction, speed, and how the camera moves or holds. Use a cut for a new viewpoint. For a still generated together with the video, first describe the opening composition as for Wan text, then develop the motion.`;

export function h3Guide(timed = false, deliveries = false) {
  const dialogue =
    timed || deliveries
      ? `filmMaker adds planned speech. Leave dialogue empty and omit spoken words and <d> tags. In prompt.description insert one standalone [Speech] marker per ${timed ? "beat.speech entry using its planned start for placement only" : "assigned delivery"}, in order, where the line starts. Never write speech times in the render prompt. Show what stays still or moves during the line and what follows it. Example: She holds the parcel still. [Speech] Only after the last word does she extend it. Follow the brief if speech and motion overlap. Use no markers for silent shots. Keep off-screen speakers out of view. For soundscape give continuous physical sounds without repeating planned ambience.`
      : "Give speakers stable IDs, e.g. <Subject 1> (S1) whispers <d>[French] Bonjour.</d> with verbatim original dialogue. Soundscape covers ambience and physical sounds only.";
  const staging = `Keep prompt.description under 100 words of English visual direction. Use fewer for simple shots. Preserve required actions, speech and visible text. Prioritize precise staging over decorative detail.
Open with the physical layout needed to understand the action. Place people and props relative to the camera and each other. Say what lies between them, who holds what and what must stay visible. Match the opening framing and eyelines.
Describe only this shot's actions in playback order. Name the actor, contact point, direction and result. Specify distance and speed when they matter. For moving parts, say what stays fixed. For a handoff, show the recipient taking the weight before the giver releases it. For an offer alone, the giver keeps hold. Place each synchronized sound beside its cause. End on the intended visible state without anticipating the next beat. Omit repeated framing, state lists and incidental detail.`;
  return `For h3-ref2va@1 set inputs=null and continuation=null. Carry action across cuts through continuity, prompt descriptions and matching references. The prompt must be a JSON object, never prose. The top-level subjects field is a string. The references array is inside prompt. Follow this complete shot example exactly for the JSON structure, replacing all content and ids:
{${deliveries ? '"deliveries":[],' : ""}"shots":[{"id":null,"profile":"h3-ref2va@1","duration":5,"scene":null,"continuation":null,"continuity":"Cut","inputs":null,"framing":"Fixed high close-up with the hinge and both hands visible","action":"Mara opens the case","subjects":"Mara's hands and the case","startState":"Case closed","endState":"Case open","sound":"Latch click","dialogue":"","prompt":{"references":[{"imageId":"ref2","role":"Setting","description":"the wooden case with a brass latch","retention":"partially_preserved","preserve":"Keep the wood and hardware. Allow the lid to open."}],"summary":"Mara opens <Subject 1>.","style":"Soft daylight.","description":"<Subject 1> rests on the table with the latch facing the camera. Mara steadies the base with her left hand. Her right thumb frees the latch with a click. She slowly lifts the front edge of the lid around the rear hinge. The base stays flat. She holds the lid upright with the interior in view.","soundscape":"Quiet room tone.","music":"None."}}]}
First decide what is actually visible in this shot. Select one to three distinct catalog images in prompt.references, up to two Characters and one Setting. Include both visible people's linked portraits as separate Character entries. Defaults are candidates only. Use names, categories, details, scene changes and assigned roles. Do not invent features of unseen assets. Omit absent characters even if they speak off screen. An empty establishing shot uses only a relevant Setting. If nothing fits choose Wan text when allowed, otherwise report the missing reference with an empty references array.
Restart numbering for every shot. In both summary and description, number only the images in this shot's prompt.references. With one image the ONLY label is <Subject 1>, even for ref2, the second cast member or speaker S2. When beat.references is supplied, use each label for its named subject throughout this shot, regardless of catalog order or earlier shots. A Setting is a place or object. Never give it human actions or body parts. For anyone without an assigned portrait, use their name in plain prose, including when they act on a pictured object. Keep the giver, recipient and final owner consistent with the action and continuity.
filmMaker writes subject_definitions and retention_analysis in array order. For each subject describe the visible content and defining features as a noun phrase. Choose retention from ${markers.join(", ")} and explain exactly what stays or changes in preserve. No picture tokens. In summary link the main action to each visible reference by its defined label. In prompt.description use each selected label (<Subject 1>, <Subject 2>, <Subject 3>) at their first visible appearance, even when the action mentions them in a different order. Omit references with no visible role. Use one short style sentence. filmMaker adds the shot heading. No extra shots or timestamps.
${staging}
${dialogue} Preserve visible text. Music is audience-only score or None. Do not repeat dialogue in soundscape or music.`;
}

export function subjectLabel(index: number) {
  return `<Subject ${index + 1}>`;
}

export function compileH3(
  draft: unknown,
  catalog: Map<string, ImageAsset>,
  dialogue: string,
  assigned?: Binding[],
  framing = "",
  action?: string,
  location?: FilmSetting,
) {
  if (
    !draft ||
    typeof draft !== "object" ||
    !("references" in draft) ||
    !Array.isArray(draft.references)
  )
    throw Error(
      "Return an H3 prompt object with references, summary, style, description, soundscape and music.",
    );
  const subjects = [...draft.references];
  if (!subjects.length || subjects.length > 3)
    throw Error(
      "H3 needs one to three relevant images. Import a matching reference or choose Automatic planning.",
    );
  const labels = subjects.map((_, i) => subjectLabel(i));
  function field(
    record: unknown,
    key: string,
    allowSubjects = false,
    fallback?: string,
  ) {
    const value = (record as Record<string, unknown>)?.[key];
    if (typeof value !== "string") throw Error(`Provide H3 ${key}.`);
    const content =
      record === draft && key === "description"
        ? value.trim().replace(/^\[Shot 1\]\s*/i, "")
        : value.trim();
    if (!content) throw Error(`Provide H3 ${key}.`);
    let missingPicture = false;
    for (const [tag] of content.matchAll(
      /<(?:picture|subject|video|audio)\b[^>]*>|\[shot\s+\d+\]/gi,
    )) {
      if (allowSubjects && subjects.length === 1 && tag === "<Subject 2>") {
        missingPicture = true;
        continue;
      }
      if (!allowSubjects || !labels.includes(tag))
        throw Error(
          `Unexpected ${tag} in H3 ${key}. Use only defined subjects in summary and description.`,
        );
    }
    if (missingPicture) {
      if (fallback) return fallback;
      throw Error(
        `The planner referred to a second picture in the H3 ${key}, but this shot has only one reference image. Use the person's name for anyone without a portrait in this shot.`,
      );
    }
    return content;
  }
  const references: PictureAssignment[] = [];
  const definitions: string[] = [],
    retention: string[] = [];
  let description = field(draft, "description", true);
  // Only replace a redundant overview. The detailed shot must already
  // identify the real picture without any ambiguous labels.
  const fallback =
    description.includes(labels[0]) &&
    typeof action === "string" &&
    !/[<>]|\[shot\s+\d+\]/i.test(action)
      ? action.trim()
      : undefined;
  let summary = field(draft, "summary", true, fallback);
  // Establish a summary-only reference without replaying the outcome
  // before the first action. A Setting slot may also contain a prop.
  const missing = labels.filter(
    (label) => summary.includes(label) && !description.includes(label),
  );
  if (missing.length)
    description = `The shot shows ${missing.join(" and ")}. ${description}`;
  // A timed plan can explicitly bind a setting which the writer describes
  // without its label. Never invent a subject or fix up a different assignment.
  if (
    assigned &&
    assigned.length === subjects.length &&
    assigned.length >= 2 &&
    assigned.at(-1)?.role === "Setting" &&
    assigned.slice(0, -1).every((r) => r.role === "Character") &&
    assigned.every(
      (ref, i) =>
        ref.imageId === subjects[i]?.imageId && ref.role === subjects[i]?.role,
    ) &&
    labels.slice(0, -1).every((label) => description.includes(label)) &&
    !description.includes(labels[labels.length - 1])
  )
    description = `The shot shows ${labels.at(-1)}. ${description}`;
  if (
    location &&
    subjects.length < 3 &&
    subjects.every((s) => s?.role === "Character")
  ) {
    const view = preferredView(location);
    const card = [...catalog].find(([, image]) => image.id === view);
    if (card) {
      const label = subjectLabel(subjects.length);
      labels.push(label);
      subjects.push({
        role: "Setting",
        imageId: card[0],
        description: location.setting.name,
        retention: "fully_preserved",
        preserve: "Keep the layout and distinctive features of the location.",
      });
      description = `The scene opens in ${label}. ${description}`;
    }
  }
  for (const [i, s] of subjects.entries()) {
    const original = labels[i];
    if (!description.includes(original)) continue;
    const index = references.length;
    const label = labels[index];
    if (original !== label) {
      summary = summary.replaceAll(original, label);
      description = description.replaceAll(original, label);
    }
    const image = catalog.get(s?.imageId);
    const role = h3Profile.roles.find((r) => r === s?.role);
    if (!image || !role)
      throw Error(
        "Choose an H3 Character or Setting from the catalog by short id.",
      );
    if (!markers.includes(s.retention))
      throw Error(`Choose a valid retention marker for ${label}.`);
    references.push({ role, imageId: image.id });
    const subject = field(s, "description").replace(/[.]+$/, "");
    // Only expand a label already bound by the action. Use its original
    // number so a dropped reference cannot change the camera's subject.
    framing = framing.replaceAll(original, () => subject);
    definitions.push(`${label} is ${subject} in ${pictureLabel(index)}.`);
    retention.push(
      `${label} (appears in [Shot 1]): ${s.retention} - ${field(s, "preserve")}`,
    );
  }
  if (!references.length)
    throw Error(
      "The planner did not identify any visible reference in this H3 shot. Use <Subject 1> where the first reference appears in the description.",
    );
  const unlisted = references
    .map((_, i) => subjectLabel(i))
    .filter((label) => !summary.includes(label));
  if (unlisted.length)
    summary = `${summary}${/[.!?]$/.test(summary) ? "" : "."} The shot features ${unlisted.join(" and ")}.`;
  const spoken = Array.from(
    description.matchAll(/<d>\[[^\]]+\]\s*([\s\S]*?)<\/d>/g),
    (m) => m[1],
  );
  if (
    dialogue?.trim() &&
    (!/\(S\d+\)/.test(description) ||
      dialogue
        .trim()
        .split(/\r?\n/)
        .some((line) => !spoken.some((text) => text.includes(line.trim()))))
  )
    throw Error(
      "Include each H3 dialogue line verbatim with speaker (S1) and <d>[Language] text</d> in description.",
    );
  const prompt = [
    `subject_definitions:\n${definitions.join("\n")}`,
    `summary: [reference generation] ${summary}`,
    `retention_analysis:\n${retention.join("\n")}`,
    `detailed_description:\n${field(draft, "style")}\n[Shot 1] ${withFraming(description, framing)}`,
    `overall_soundscape: ${field(draft, "soundscape")}`,
    `non_diegetic_music: ${field(draft, "music")}`,
  ].join("\n\n");
  return { prompt, references, framing };
}

export function h3PromptSchema(ids: string[]) {
  const string = { type: "string" };
  const object = (properties: Record<string, unknown>) => ({
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  });
  return object({
    references: {
      type: "array",
      items: object({
        imageId: { type: "string", enum: ids },
        role: { type: "string", enum: h3Profile.roles },
        description: string,
        retention: { type: "string", enum: markers },
        preserve: string,
      }),
    },
    summary: string,
    style: string,
    description: string,
    soundscape: string,
    music: string,
  });
}
