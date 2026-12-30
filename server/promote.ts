import { readFile } from "node:fs/promises";
import type { PinnedImage } from "../shared/film-media.ts";
import type { StudioImages } from "../shared/studio-images.ts";
import { imagePath } from "./assets.ts";
import { characterPin, storePin } from "./character-pin.ts";
import { parseFilmSettings, storeSettingPin } from "./film-settings.ts";
import { InputError } from "./http.ts";
import { db } from "./store.ts";
import { saveEntry } from "./studio-library.ts";

// Only immutable project pins may supply the identity and source files.
// A lost response or discarded draft can reattach the first shared revision.
async function publish(
  projectId: string,
  id: string,
  kind: string,
  details: Record<string, string> & { name: string },
  pictures: PinnedImage[],
  defaultId?: string,
) {
  if (
    details.name.length > 200 ||
    Object.values(details).some((value) => value.length > 4000)
  )
    throw new InputError(
      "Use a name up to 200 characters and details up to 4000 characters.",
    );
  const items = await Promise.all(
    pictures.map(async (p) => {
      const bytes = await readFile(imagePath(projectId, p));
      return {
        id: p.id,
        description: p.description.slice(0, 4000),
        removed: false,
        upload: {
          filename: p.id + (p.mime === "image/png" ? ".png" : ".jpg"),
          src: `data:${p.mime};base64,${bytes.toString("base64")}`,
        },
      };
    }),
  );
  const existing = db
    .prepare(
      "SELECT revision_id, details FROM studio_revisions WHERE entry_id=? AND parent_id IS NULL",
    )
    .get(id);
  const { images, revisionId }: { images: StudioImages; revisionId: string } =
    existing
      ? {
          images: JSON.parse(String(existing.details)).images,
          revisionId: String(existing.revision_id),
        }
      : await saveEntry(
          kind,
          { images: { items, defaultId: defaultId ?? null } },
          details,
          undefined,
          id,
        );
  const pins = pictures.map((p, i) => {
    const item = images.items[i];
    return { ...p, studioId: item.id, revisionId: item.versions[0].revisionId };
  });
  return { revisionId, pins, collection: images.revisionId };
}

export async function promoteCandidate(
  projectId: string,
  data: Record<string, unknown>,
) {
  if (data.pinId !== undefined) {
    const pin = characterPin(projectId, data.pinId);
    if (!pin.candidate) throw new InputError("Choose a film-only Character.");
    const { name, appearance, costume, notes } = pin;
    const result = await publish(
      projectId,
      pin.id,
      "character",
      { name, appearance, costume, notes },
      pin.portraits,
      pin.defaultPortraitId,
    );
    return storePin(projectId, {
      ...pin,
      candidate: undefined,
      revisionId: result.revisionId,
      portraitRevisionId: result.collection,
      portraits: result.pins,
    });
  }
  const selection = parseFilmSettings(projectId, [data.selection])?.[0];
  if (!selection?.setting.candidate)
    throw new InputError("Choose a film-only Setting.");
  const pin = selection.setting;
  const { name, layout, features, notes } = pin;
  const result = await publish(
    projectId,
    pin.id,
    "setting",
    { name, layout, features, notes },
    pin.views,
    pin.defaultViewId,
  );
  const shared = storeSettingPin(projectId, selection.id, {
    ...pin,
    candidate: undefined,
    revisionId: result.revisionId,
    viewRevisionId: result.collection,
    views: result.pins,
  });
  return { ...shared, preferredViewId: selection.preferredViewId };
}
