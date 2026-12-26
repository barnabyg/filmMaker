import { openingProfile, type ImageAsset } from "../shared/opening.ts";
import {
  effectiveInputs,
  generatedCard,
  inputRoles,
} from "../shared/production.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import { projectImages } from "./assets.ts";
import { generatePictures, type Picture } from "./references.ts";
import type { SaveReference } from "./reference-submission.ts";
import { StoryboardError } from "./storyboard.ts";
import { h3Profile } from "../shared/h3.ts";
import type { Beat } from "./timed-plan.ts";
import { createHash } from "node:crypto";
import { db } from "./store.ts";

db.exec(
  "CREATE TABLE IF NOT EXISTS reference_batches(project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,revision_key TEXT NOT NULL,outline TEXT NOT NULL)",
);

export const pictureGuide = `Also include scene (a short name) and pictures on each beat. Example: "scene":"Quay","pictures":[{"subject":"Captain","role":"Character","details":"Blue coat, brass buttons and red scarf, photographic"}]. Select only subjects visible on screen. Use stable subject names from state. Reuse each recurring portrait or location by copying its subject, role and details word for word across shots. Only change details when the story explicitly changes appearance or setting. The studio reuses a character portrait across cuts. For a new look, record a state change with attribute "appearance" or "costume" using the same subject name. Use the original portrait during a visible transformation and the new portrait afterwards. Put gestures, expressions, camera angles and changing prop positions in action and state. A Character portrait shows the face and costume against a plain background without props. Copy relevant library names and details exactly, adding any scene changes separated by a space. For new images supply concise still-image descriptions including visual style, clothing, distinctive features and relevant scene details. H3 needs one or two pictures, at most one Character (portrait) and one Setting (empty location); select the main character when several appear. Wan text uses []. Use continuePrevious:false for cuts. Wan opening uses one Opening image showing the exact starting composition or, for an unbroken move from the previous shot, continuePrevious:true and pictures:[]. Locked shots keep their own pictures.\n`;

export function readPictures(
  board: Storyboard,
  profile: string,
  shot: number,
  {
    scene,
    pictures,
    continuePrevious = false,
  }: { scene: unknown; pictures: unknown; continuePrevious?: unknown },
) {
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
    if (
      !roles.length ||
      roles.length > 2 ||
      new Set(roles).size !== roles.length ||
      roles.some((r) => !h3Profile.roles.includes(r))
    )
      throw new StoryboardError(
        `Shot ${shot}: H3 needs one or two visible references, at most one Character and one Setting. Choose the main subjects or split the shot.`,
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

export function referenceCatalog(board: Storyboard, images: ImageAsset[]) {
  return images.map((image, i) => {
    const { id, name } = image;
    const card = board.library?.[id] ?? generatedCard(image);
    const role =
      card?.category === "Location"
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

type Outline = { facts: string; beats: Beat[] };

// Only a fresh outline for an empty library can establish a portrait this
// way. A saved batch, existing image assignment or manual card takes priority.
function reusePortraits(beats: Beat[]) {
  const portraits = new Map<string, string>();
  const key = (name: string) => name.trim().toLowerCase();
  for (const beat of beats) {
    const looks = beat.conditions.filter((fact) =>
      ["appearance", "costume"].includes(key(fact.attribute)),
    );
    for (const fact of looks)
      if (fact.reason) portraits.delete(key(fact.subject));
    for (const picture of beat.pictures ?? []) {
      if (picture.role !== "Character") continue;
      const subject = key(picture.subject);
      picture.details = portraits.get(subject) ?? picture.details;
      portraits.set(subject, picture.details);
    }
    // A visible transformation starts with the previous look.
    for (const fact of looks)
      if (key(fact.start) !== key(fact.end))
        portraits.delete(key(fact.subject));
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
) {
  const revisionKey = createHash("sha256")
    .update(JSON.stringify([board, fps]))
    .digest("hex");
  const pending = db
    .prepare(
      "SELECT outline FROM reference_batches WHERE project_id=? AND revision_key=?",
    )
    .get(projectId, revisionKey);
  const outline: Outline = pending
    ? JSON.parse(String(pending.outline))
    : await plan();
  const existing = projectImages(projectId);
  if (!pending && !board.shots.length && !existing.length)
    reusePortraits(outline.beats);
  function rememberOutline() {
    db.prepare(
      "INSERT OR REPLACE INTO reference_batches(project_id,revision_key,outline) VALUES(?,?,?)",
    ).run(projectId, revisionKey, JSON.stringify(outline));
  }
  // A pause can land between the outline and the first image, or after
  // the last image while the planner is writing the shot prompts.
  if (save && !pending) rememberOutline();
  const { beats } = outline;
  const missing = new Map<string, Picture>();
  function assign(images: ImageAsset[]) {
    const catalog = referenceCatalog(board, images);
    for (const [i, beat] of beats.entries()) {
      if (!beat.pictures) continue;
      const original = board.shots[i];
      const preferred = original
        ? effectiveInputs(board, original).references
        : [];
      beat.references = beat.pictures.flatMap((picture) => {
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
        const selected =
          matches.find((c) =>
            preferred.some(
              (r) => r.role === picture.role && r.imageId === c.assetId,
            ),
          ) ?? matches[0];
        if (!selected) {
          missing.set(key, picture);
          return [];
        }
        return [{ role: picture.role, imageId: selected.id }];
      });
    }
    return images;
  }
  let images = assign(existing);
  if (missing.size) {
    onGenerating?.(missing.size);
    await generatePictures(
      projectId,
      [...missing.values()],
      save ? undefined : rememberOutline,
      save,
    );
    missing.clear();
    images = assign(projectImages(projectId));
    if (missing.size)
      throw new StoryboardError(
        "Missing generated references. Check the project library.",
      );
  }
  if (!save)
    db.prepare(
      "DELETE FROM reference_batches WHERE project_id=? AND revision_key=?",
    ).run(projectId, revisionKey);
  return { images, ...outline };
}
