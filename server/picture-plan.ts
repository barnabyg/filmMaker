import { randomUUID } from "node:crypto";
import { storePin } from "./character-pin.ts";
import { storeSettingPin } from "./film-settings.ts";
import type { FilmSetting } from "../shared/film-settings.ts";
import { preferredView } from "../shared/film-settings.ts";
import { castNameKey, resolveCast } from "../shared/cast.ts";
import { identityPictures } from "./identity-pictures.ts";
import { visibleIdentities } from "../shared/identity.ts";
import { openingProfile, type ImageAsset } from "../shared/opening.ts";
import {
  effectiveInputs,
  generatedCard,
  inputRoles,
  planningImages,
} from "../shared/production.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import { projectImages } from "./assets.ts";
import { generatePictures, type Picture } from "./references.ts";
import {
  saveGuidedReference,
  type SaveReference,
} from "./reference-submission.ts";
import {
  inspectReferences,
  type StillCheck,
  type ReferenceReview,
} from "./reference-review.ts";
import { StoryboardError } from "./storyboard.ts";
import { h3Profile, validH3Roles } from "../shared/h3.ts";
import type { Beat } from "./timed-plan.ts";
import { createHash } from "node:crypto";
import { disclosed } from "./staging.ts";
import { db } from "./store.ts";

db.exec(
  "CREATE TABLE IF NOT EXISTS reference_batches(project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,revision_key TEXT NOT NULL,outline TEXT NOT NULL)",
);

export const pictureGuide = `Also include scene (a short name) and pictures on each beat. Example: "scene":"Quay","pictures":[{"subject":"Captain","role":"Character","details":"Blue coat, brass buttons and red scarf, photographic"}]. Select only subjects visible on screen. Use stable subject names from state. Reuse each recurring portrait or location by copying its subject, role and details word for word across shots. Only change details when the story explicitly changes appearance or setting. The studio reuses a character portrait across cuts. For a new look, record a state change with attribute "appearance" or "costume" using the same subject name. Use the original portrait during a visible transformation and the new portrait afterwards. Keep gestures, expressions and changing prop positions in action and state. Preserve identity when the camera changes. A Character portrait shows the face and costume against a plain background without props. Copy relevant library names and details exactly, adding any scene changes separated by a space. For new images supply concise still-image descriptions including visual style, clothing, distinctive features and relevant scene details. H3 needs one to three pictures, up to two Characters (distinct portraits) and one Setting (empty location). Use exact Cast names as portrait subjects. Wan text uses []. Use continuePrevious:false for cuts. Wan opening uses one Opening image showing the exact starting composition. Put the brief's shot size, angle and subject positions in its details. Keep subsequent camera and subject movement for the video prompt. For an unbroken move from the previous shot use continuePrevious:true and pictures:[]. A new viewpoint needs a cut. Locked shots keep their own pictures.\n`;

export const portraitGuide = `Each beat has scene, portrait, secondPortrait and setting. Use one object {"subject":"stable name","details":"visual description"} per slot, or null when absent. Never use arrays. Include at least one. For two visible people use both portrait slots with exact Cast names as subjects. Omit portraits for textOnly people. A portrait is a single person against a plain background. Use a consistent name and identical details across beats unless costume or appearance changes. Settings show only the empty location or visible still life. For hands in a detail view give a portrait and track any handled object separately. Reuse catalog names and details when possible. Use cuts, never continuations.\n`;

export function readPictures(
  board: Storyboard,
  profile: string,
  shot: number,
  item: {
    scene: unknown;
    pictures?: unknown;
    continuePrevious?: unknown;
    portrait?: unknown;
    secondPortrait?: unknown;
    setting?: unknown;
  },
) {
  const { scene, continuePrevious = false } = item;
  let { pictures } = item;
  if (
    profile === h3Profile.id &&
    ("portrait" in item || "secondPortrait" in item || "setting" in item)
  ) {
    if (pictures !== undefined)
      throw new StoryboardError(
        `Shot ${shot}: use only portrait, secondPortrait and setting slots.`,
      );
    pictures = (
      [
        ["Character", item.portrait],
        ["Character", item.secondPortrait],
        ["Setting", item.setting],
      ] as const
    ).flatMap(([role, slot]) => {
      if (slot == null) return [];
      if (typeof slot !== "object" || Array.isArray(slot) || "role" in slot)
        throw new StoryboardError(
          `Shot ${shot}: supply one ${role} as subject and details or null.`,
        );
      return [{ role, ...slot }];
    });
  }
  if (
    typeof scene !== "string" ||
    scene.length > 255 ||
    !Array.isArray(pictures)
  )
    throw new StoryboardError(
      `Shot ${shot}: give a scene and a list of visible pictures.`,
    );
  const required = board.scenes?.[scene]?.profile || board.defaults?.profile;
  if (required && profile !== required)
    throw new StoryboardError(
      `Shot ${shot}: use the configured workflow ${required}.`,
    );
  const roles = pictures.map((p) => p?.role);
  if (
    typeof continuePrevious !== "boolean" ||
    (continuePrevious &&
      (shot === 1 || profile !== openingProfile.id || roles.length))
  )
    throw new StoryboardError(
      `Shot ${shot}: only Wan opening can continue the previous shot, with no other pictures.`,
    );
  if (profile === h3Profile.id) {
    if (!validH3Roles(roles))
      throw new StoryboardError(
        `Shot ${shot}: H3 needs one to three visible references, up to two Characters and one Setting. Choose the main subjects or split the shot.`,
      );
  } else if (profile === openingProfile.id) {
    if (
      !continuePrevious &&
      (roles.length !== 1 || roles[0] !== "Opening image")
    )
      throw new StoryboardError(`Shot ${shot}: supply one Wan Opening image.`);
  } else if (roles.length)
    throw new StoryboardError(`Shot ${shot}: Wan text cannot use references.`);
  return {
    scene,
    continuePrevious,
    pictures: pictures.map((p) => {
      const role = inputRoles.find((r) => r === p.role);
      if (
        !role ||
        typeof p.subject !== "string" ||
        !p.subject.trim() ||
        p.subject.length > 255 ||
        typeof p.details !== "string" ||
        !p.details.trim() ||
        p.details.length > 12000
      )
        throw new StoryboardError(
          `Shot ${shot}: name each visible subject and describe its appearance.`,
        );
      return { role, subject: p.subject.trim(), details: p.details.trim() };
    }),
  };
}

// Only continue an established location. Selecting a Setting for a film
// doesn't mean every scene takes place there.
export function plannedLocation(
  board: Storyboard,
  shot: { scene?: string | null; settingId?: string | null },
  prior?: {
    scene?: string;
    settingId?: string;
    viewId?: string | null;
    profile: string;
  },
) {
  const id =
    shot.settingId ??
    (prior?.profile === h3Profile.id &&
    prior.scene === (shot.scene ?? undefined) &&
    prior.viewId !== null
      ? prior.settingId
      : undefined);
  const place = board.filmSettings?.find((p) => p.id === id);
  if (place && preferredView(place)) return place;
}

export function referenceCatalog(board: Storyboard, images: ImageAsset[]) {
  return images.map((image, i) => {
    const { id, name } = image;
    const place = board.filmSettings?.find((item) =>
      item.setting.views.some((v) => v.id === id),
    );
    const person = board.cast?.find((member) =>
      member.character?.portraits.some((p) => p.id === id),
    );
    const card = place
      ? {
          category: "Location",
          name: place.setting.name,
          details: place.setting.views.find((v) => v.id === id)?.description,
        }
      : person
        ? {
            category: "Character",
            name: person.name,
            details: person.character?.portraits.find((p) => p.id === id)
              ?.description,
          }
        : (board.library?.[id] ?? generatedCard(image));
    const role =
      card?.category === "Location" || card?.category === "Prop"
        ? "Setting"
        : inputRoles.find((r) => r === card?.category);
    return {
      id: `ref${i + 1}`,
      assetId: id,
      ...(card ?? { name, details: undefined }),
      role,
    };
  });
}

function pictureKey({ role, subject, details }: Picture) {
  return JSON.stringify(
    [role, subject, details].map((t) =>
      t.trim().replace(/\s+/g, " ").toLowerCase(),
    ),
  );
}

type Replacements = Record<
  string,
  { original: string; id?: string; problem: string }
>;
type Outline = {
  places?: FilmSetting[];
  candidates?: { memberId: string; id: string }[];
  cast?: Storyboard["cast"];
  facts: string;
  beats: Beat[];
  replacements?: Replacements;
  generatedIds?: string[];
};

function replacementKey(image: ImageAsset) {
  return (
    image.generated && pictureKey({ ...image.generated, subject: image.name })
  );
}

function requestReplacement(
  board: Storyboard,
  image: ImageAsset,
  problem: string,
  replacements: Replacements,
) {
  const key = replacementKey(image);
  if (
    !key ||
    board.library?.[image.id] ||
    board.shots.some((s) =>
      effectiveInputs(board, s).references.some((r) => r.imageId === image.id),
    )
  )
    throw new StoryboardError(
      `${problem} Replace the assigned image or change the plan.`,
    );
  if (replacements[key]?.id)
    throw new StoryboardError(
      `${problem} Reference retry limit reached. Revise the composition.`,
    );
  replacements[key] = { original: image.id, problem };
}

// Commit the replacement identity and the recoverable job together before
// submission. A pause or a conflicting edit must not consume a retry.
function trackReplacements(
  replacements: Replacements,
  generatedIds: string[],
  persist: SaveReference,
  remember: () => void,
): SaveReference {
  return (job, rejected) => {
    const request = typeof job === "string" ? rejected : job;
    if (!request) return persist(job);
    const replacement =
      replacements[
        pictureKey({ ...request.generated, subject: request.subject })
      ];
    if (generatedIds.includes(request.id) && !rejected) return persist(job);
    db.exec("BEGIN IMMEDIATE");
    try {
      persist(job);
      // Only a definite rejection before acceptance releases this slot.
      // An accepted job that fails execution has already spent the attempt.
      if (rejected) {
        const index = generatedIds.indexOf(request.id);
        if (index >= 0) generatedIds.splice(index, 1);
      } else generatedIds.push(request.id);
      if (replacement) replacement.id = rejected ? undefined : request.id;
      remember();
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
}

// Preserve the first look until a visible change. Selected portraits still take priority.
function reusePortraits(beats: Beat[]) {
  const portraits = new Map<string, string>();
  const costumes = new Map<string, string>();
  const key = (name: string) => name.trim().toLowerCase();
  for (const beat of beats) {
    const looks = beat.conditions.filter((fact) =>
      ["appearance", "costume"].includes(key(fact.attribute)),
    );
    for (const fact of looks) {
      const subject = key(fact.subject);
      if (fact.reason) portraits.delete(subject);
      if (key(fact.attribute) === "costume") {
        const previous = costumes.get(subject);
        if (previous && previous !== key(fact.start)) portraits.delete(subject);
        costumes.set(subject, key(fact.end || fact.start));
      }
    }
    for (const picture of beat.pictures ?? []) {
      if (picture.role !== "Character") continue;
      const subject = key(picture.subject);
      picture.details = portraits.get(subject) ?? picture.details;
      portraits.set(subject, picture.details);
    }
    // A visible transformation starts with the previous look.
    for (const fact of looks)
      if (fact.change && key(fact.start) !== key(fact.end))
        portraits.delete(key(fact.subject));
  }
}

// Allocate identities in the recoverable outline, before submitting any still.
// Existing selections take precedence. An ambiguous name needs an explicit ID.
function identifySubjects(board: Storyboard, outline: Outline) {
  outline.cast = [...(outline.cast ?? board.cast ?? [])];
  const members = outline.cast;
  const settings: FilmSetting[] = [];
  outline.places = settings;
  outline.candidates = [];
  for (const beat of outline.beats) {
    const explicit = beat.cast?.length;
    for (const picture of beat.pictures ?? []) {
      const name = picture.subject;
      const matches = (subject: string) =>
        castNameKey(name) === castNameKey(subject);
      if (picture.role === "Character" && !explicit) {
        let member = members.find((m) => matches(m.name));
        if (!member) {
          member = {
            id: randomUUID(),
            name,
            appearance: "",
            costume: "",
            portraitIds: [],
          };
          members.push(member);
        }
        beat.cast ??= [];
        beat.cast.push({ memberId: member.id });
      }
      if (picture.role === "Character") {
        const member = members.find((m) => matches(m.name));
        if (
          member &&
          !board.cast?.some((m) => m.id === member.id) &&
          !outline.candidates.some((c) => c.memberId === member.id)
        )
          outline.candidates.push({ memberId: member.id, id: randomUUID() });
      }
      if (picture.role !== "Setting" || picture.stillLife || beat.settingId)
        continue;
      const known = [...(board.filmSettings ?? []), ...settings].filter((p) =>
        matches(p.setting.name),
      );
      if (known.length > 1)
        throw new StoryboardError("Choose a Setting by ID when names match.");
      let place = known[0];
      if (!place) {
        place = {
          id: randomUUID(),
          setting: {
            candidate: true,
            id: randomUUID(),
            revisionId: randomUUID(),
            parentId: null,
            name,
            layout: "",
            features: "",
            notes: "",
            views: [],
            viewRevisionId: null,
          },
        };
        settings.push(place);
      }
      beat.settingId = place.id;
    }
  }
}

// Preserve the exact subject descriptions between attempts. Library assets are
// looked up again on every retry, including any saved just before a crash.
export async function preparePictures(
  projectId: string,
  board: Storyboard,
  fps: number,
  plan: () => Promise<Outline>,
  onGenerating?: (count: number) => void,
  save?: SaveReference,
  protect = false,
  referenceReview?: ReferenceReview,
) {
  const revisionKey = createHash("sha256")
    .update(JSON.stringify([board, fps]))
    .digest("hex");
  const pending = db
    .prepare(
      "SELECT outline FROM reference_batches WHERE project_id=? AND revision_key=?",
    )
    .get(projectId, revisionKey);
  const saved: Outline | undefined =
    pending && JSON.parse(String(pending.outline));
  // Re-plan an older batch without staging or visibility, keeping its library available for reuse.
  const outline = saved?.beats.every(
    (b) =>
      b.moment &&
      (!protect || (b.visibility && !disclosed(board.brief.scenario, b))),
  )
    ? saved
    : await plan();
  outline.generatedIds ??= [];
  const { generatedIds } = outline;
  const library = projectImages(projectId);
  function eligible(images: ImageAsset[]) {
    if (!board.planningImageIds) return planningImages(board, images);
    return planningImages(
      {
        ...board,
        planningImageIds: [...board.planningImageIds, ...generatedIds],
      },
      images,
    );
  }
  const existing = eligible(library);
  if (outline !== saved && !board.shots.length) reusePortraits(outline.beats);
  if (!outline.places) identifySubjects(board, outline);
  function rememberOutline() {
    db.prepare(
      "INSERT OR REPLACE INTO reference_batches(project_id,revision_key,outline) VALUES(?,?,?)",
    ).run(projectId, revisionKey, JSON.stringify(outline));
  }
  // A pause can land between the outline and the first image, or after
  // the last image while the planner is writing the shot prompts.
  // Locked and preserved shots keep their image assignments instead of
  // requesting pictures. Still compare their props with later appearances.
  const stills = outline.beats.map((beat) => {
    const identities = visibleIdentities(beat.conditions);
    const props = identities.filter((x) => x.kind === "prop");
    const pictures =
      beat.pictures ??
      (beat.profile === h3Profile.id && props.length
        ? identityPictures(identities, [], false)
        : []);
    return { still: pictures.find((p) => p.stillLife), props };
  });
  const screen = protect || stills.some((x) => x.still);
  if ((save || screen) && outline !== saved) rememberOutline();
  const { beats } = outline;
  outline.replacements ??= {};
  const { replacements } = outline;
  const missing = new Map<string, Picture>();
  const checks: StillCheck[] = [];
  const bindImages: (() => void)[] = [];
  function assign(images: ImageAsset[]) {
    checks.length = 0;
    bindImages.length = 0;
    const catalog = referenceCatalog(board, images);
    const byId = new Map([...library, ...images].map((im) => [im.id, im]));
    for (const [i, beat] of beats.entries()) {
      const { still, props } = stills[i];
      // Check every beat before spending on any missing image.
      const { castError, cast } = resolveCast(
        outline.cast ?? [],
        beat,
        beat.profile,
        [],
      );
      if (castError)
        throw new StoryboardError(`Shot ${beat.shot}: ${castError}`);
      function check(id: string, portrait: boolean) {
        const visibility =
          still && !portrait
            ? {
                mustShow: "",
                mayShow: "",
                view: "",
                conceal: "",
                ...beat.visibility,
                still: beat.visibility?.still || still.details,
              }
            : beat.visibility;
        if (!visibility) return;
        const image = byId.get(id);
        if (!image)
          throw new StoryboardError(
            `Shot ${beat.shot}: missing reference image.`,
          );
        checks.push({
          shot: beat.shot,
          image,
          visibility,
          portrait,
          props: still && !portrait ? props : undefined,
        });
      }
      const original = board.shots[i];
      const preferred = original
        ? effectiveInputs(board, original).references
        : [];
      if (!beat.pictures) {
        for (const ref of preferred)
          check(ref.imageId, ref.role === "Character");
        continue;
      }
      function linkedPortrait(id: string) {
        const card = catalog.find((c) => c.assetId === id);
        if (!card)
          throw new StoryboardError(
            `Shot ${beat.shot}: select the linked portrait in Create.`,
          );
        check(id, true);
        return { role: "Character" as const, imageId: card.id };
      }
      const assignedPeople = new Set<string>();
      const pictures = [...beat.pictures];
      if (
        !original &&
        beat.profile === h3Profile.id &&
        !pictures.some((p) => p.role === "Setting")
      ) {
        const place = plannedLocation(board, beat, beats[i - 1]);
        if (place) {
          beat.settingId = place.id;
          pictures.push({
            role: "Setting",
            subject: place.setting.name,
            details: place.setting.features,
          });
        }
      }
      beat.references = pictures.flatMap((picture) => {
        let linkPortrait: ((id: string) => void) | undefined;
        if (picture.role === "Character" && beat.cast?.length) {
          const named = outline.cast?.find(
            (m) => castNameKey(m.name) === castNameKey(picture.subject),
          );
          const link = named
            ? beat.cast.find((person) => person.memberId === named.id)
            : beat.cast.length === 1
              ? beat.cast[0]
              : undefined;
          if (!link || link.textOnly)
            throw new StoryboardError(
              `Shot ${beat.shot}: use the visible Cast member’s name for each Character portrait.`,
            );
          if (assignedPeople.has(link.memberId))
            throw new StoryboardError(
              `Shot ${beat.shot}: choose a different person for each portrait.`,
            );
          assignedPeople.add(link.memberId);
          const member = outline.cast?.find((m) => m.id === link.memberId);
          const id = link.portraitId ?? member?.defaultPortraitId;
          if (id) return [linkedPortrait(id)];
          if (
            !member ||
            board.cast?.some((m) => m.id === member.id) ||
            castNameKey(member.name) !== castNameKey(picture.subject)
          )
            throw new StoryboardError(
              `Shot ${beat.shot}: link the Character portrait to the matching person in Cast and select it before planning.`,
            );
          linkPortrait = (imageId) => {
            if (!member.portraitIds.includes(imageId))
              member.portraitIds.push(imageId);
            link.portraitId = imageId;
          };
        }
        const candidate = outline.places?.find((p) => p.id === beat.settingId);
        if (
          picture.role === "Setting" &&
          !picture.stillLife &&
          beat.settingId &&
          !candidate
        ) {
          const place = board.filmSettings?.find(
            (p) => p.id === beat.settingId,
          );
          if (!place)
            throw new StoryboardError("Choose a Setting from the film.");
          const id =
            original?.settingId === place.id && original.viewId !== undefined
              ? original.viewId
              : preferredView(place);
          if (!id) return [];
          const card = catalog.find((c) => c.assetId === id);
          if (!card)
            throw new StoryboardError(
              "Select the linked Setting view for planning.",
            );
          check(id, false);
          return [{ role: picture.role, imageId: card.id }];
        }
        const key = pictureKey(picture);
        const matches = catalog.filter((card) => {
          const change =
            board.library?.[card.assetId]?.scenes[beat.scene ?? ""];
          const details = [card.details, change].filter(Boolean).join(" ");
          return (
            card.role === picture.role &&
            pictureKey({ role: card.role, subject: card.name, details }) === key
          );
        });
        const replacement = replacements[key];
        const selected = replacement
          ? matches.find((c) => c.assetId === replacement.id)
          : (matches.find((c) =>
              preferred.some(
                (r) => r.role === picture.role && r.imageId === c.assetId,
              ),
            ) ?? matches[0]);
        if (!selected) {
          if (replacement?.id)
            throw new StoryboardError(
              `Shot ${beat.shot}: missing replacement for ${picture.subject}. Check filmMaker/${replacement.id}-reference in ComfyUI. Restore its image or revise the brief.`,
            );
          missing.set(key, picture);
          return [];
        }
        check(selected.assetId, picture.role === "Character");
        if (picture.role === "Setting" && !picture.stillLife && candidate) {
          const image = byId.get(selected.assetId);
          if (image?.generated)
            bindImages.push(() => {
              const place = candidate.setting;
              if (!place.views.some((v) => v.id === image.id))
                place.views.push(candidateImage(image));
              place.defaultViewId ??= image.id;
              if (image.id !== place.defaultViewId) beat.viewId = image.id;
            });
          else
            bindImages.push(() => {
              beat.settingId = undefined;
            });
        }
        if (linkPortrait) bindImages.push(() => linkPortrait(selected.assetId));
        return [{ role: picture.role, imageId: selected.id }];
      });
      // A visible person's chosen portrait is required even if the outline
      // supplied only the principal portrait or the background.
      for (const person of cast ?? []) {
        if (!person.portraitId || assignedPeople.has(person.memberId)) continue;
        if (assignedPeople.size >= 2)
          throw new StoryboardError(
            `Shot ${beat.shot}: H3 accepts up to two portraits. Mark other people as Text only.`,
          );
        assignedPeople.add(person.memberId);
        beat.references.push(linkedPortrait(person.portraitId));
      }
    }
    return images;
  }
  let images = assign(existing);
  while (true) {
    if (missing.size) {
      if (board.allowImageGeneration === false) {
        const [picture] = missing.values();
        throw new StoryboardError(
          `Missing ${picture.role} · ${picture.subject}. Automatic image generation is off. Select or import a matching image, allow generation in Create or choose Wan text.`,
        );
      }
      onGenerating?.(missing.size);
      await generatePictures(
        projectId,
        [...missing.values()],
        save ? undefined : rememberOutline,
        trackReplacements(
          replacements,
          generatedIds,
          save ?? saveGuidedReference(projectId),
          rememberOutline,
        ),
      );
      missing.clear();
      images = assign(eligible(projectImages(projectId)));
      if (missing.size)
        throw new StoryboardError(
          "Missing generated references. Check the project library.",
        );
    }
    if (!screen || referenceReview === "skip") break;
    const failures = await inspectReferences(
      projectId,
      checks,
      revisionKey,
      referenceReview,
    );
    if (!failures.length) break;
    for (const failure of failures) {
      const image = images.find((im) => im.id === failure.imageId);
      if (!image) throw new StoryboardError("Missing checked reference.");
      const problem = `Shot ${failure.shot}: reference ${image.name} ${failure.required ? "does not show" : "reveals"} “${failure.feature}”.`;
      requestReplacement(board, image, problem, replacements);
    }
    rememberOutline();
    assign(images);
    if (!missing.size)
      throw new StoryboardError(
        "Check the assigned references before retrying.",
      );
  }
  // Only bind approved images, after any replacement or recovery.
  for (const link of bindImages) link();
  // Prompt writing can still fail after all images have been collected.
  // Keep this batch available to an unchanged retry until another plan replaces it.
  function candidateImage(asset: ImageAsset) {
    return {
      ...asset,
      studioId: randomUUID(),
      revisionId: randomUUID(),
      description: asset.generated?.details || asset.name,
    };
  }
  for (const member of outline.cast ?? []) {
    if (
      !member.portraitIds.length ||
      board.cast?.some((m) => m.id === member.id)
    )
      continue;
    member.defaultPortraitId = member.portraitIds[0];
    const portraits = images
      .filter((im) => member.portraitIds.includes(im.id))
      .map(candidateImage);
    const candidate = outline.candidates?.find((c) => c.memberId === member.id);
    if (candidate && portraits.some((p) => p.generated))
      member.character = storePin(projectId, {
        candidate: true,
        id: candidate.id,
        revisionId: randomUUID(),
        parentId: null,
        name: member.name,
        appearance: member.appearance,
        costume: member.costume,
        notes: "",
        portraits,
        portraitRevisionId: null,
        defaultPortraitId: member.defaultPortraitId,
      });
    for (const beat of beats) {
      const link = beat.cast?.find((l) => l.memberId === member.id);
      if (link && link.portraitId === member.defaultPortraitId)
        link.portraitId = undefined;
    }
  }
  const filmSettings = [
    ...(board.filmSettings ?? []),
    ...(outline.places ?? [])
      .filter((p) => p.setting.views.length)
      .map((p) => storeSettingPin(projectId, p.id, p.setting)),
  ];
  return { images, ...outline, filmSettings };
}
