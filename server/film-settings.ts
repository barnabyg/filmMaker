import { randomUUID } from "node:crypto";
import type { FilmSetting, SettingPin } from "../shared/film-settings.ts";
import { pinImages } from "./film-media.ts";
import { InputError } from "./http.ts";
import { db } from "./store.ts";
import { settings } from "./studio-library.ts";

// Hold immutable pins for unsaved drafts too. Never trust submitted view IDs or descriptions.
db.exec(`CREATE TABLE IF NOT EXISTS film_setting_pins(
 project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 id TEXT NOT NULL,
 revision_id TEXT NOT NULL,
 content TEXT NOT NULL,
 PRIMARY KEY(project_id,id,revision_id)
)`);

export async function pinSetting(
  projectId: string,
  data: Record<string, unknown>,
): Promise<FilmSetting> {
  const current = settings().find(
    (s) => s.id === data.id && s.revisionId === data.revisionId,
  );
  if (!current)
    throw new InputError(
      "Setting changed or retired. Choose again from the library.",
    );
  const { images, ...details } = current;
  const prior =
    data.previous === undefined
      ? undefined
      : parseFilmSettings(projectId, [data.previous])?.[0];
  if (prior && prior.setting.id !== current.id)
    throw new InputError("Choose the same Setting to update.");
  const id = prior?.id ?? randomUUID();
  const views = await pinImages(
    projectId,
    images,
    "setting",
    prior?.setting.views,
    data.retain,
  );
  const setting: SettingPin = {
    ...details,
    views,
    viewRevisionId: images.revisionId,
    defaultViewId: views.find((v) => v.studioId === images.defaultId)?.id,
  };

  return storeSettingPin(projectId, id, setting);
}

export function storeSettingPin(
  projectId: string,
  id: string,
  setting: SettingPin,
): FilmSetting {
  db.prepare(
    "INSERT OR IGNORE INTO film_setting_pins(project_id,id,revision_id,content) VALUES(?,?,?,?)",
  ).run(projectId, id, setting.revisionId, JSON.stringify(setting));
  return (
    parseFilmSettings(projectId, [{ id, setting }])?.[0] ?? { id, setting }
  );
}

export function parseFilmSettings(
  projectId: string,
  raw: unknown,
): FilmSetting[] | undefined {
  if (raw === undefined) return;
  if (!Array.isArray(raw))
    throw new InputError("List the Settings for this film.");
  const seen = new Set<string>();
  const query = db.prepare(
    "SELECT content FROM film_setting_pins WHERE project_id=? AND id=? AND revision_id=?",
  );
  return raw.map((item) => {
    const id = item?.id,
      revision = item?.setting?.revisionId;
    const pin =
      typeof id === "string" &&
      typeof revision === "string" &&
      query.get(projectId, id, revision);
    if (!pin) throw new InputError("Choose a Setting from this film.");
    const setting: SettingPin = JSON.parse(String(pin.content));
    if (seen.has(setting.id))
      throw new InputError("Select each Setting only once.");
    seen.add(setting.id);
    const preferredViewId = item.preferredViewId;
    if (
      preferredViewId != null &&
      !setting.views.some((v) => v.id === preferredViewId)
    )
      throw new InputError("Choose a preferred view from this Setting.");
    return { id, setting, preferredViewId };
  });
}
