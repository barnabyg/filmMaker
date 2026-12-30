import type { PinnedImage } from "./film-media.ts";
import type { StudioRevision, SettingDetails } from "./studio-library.ts";

export interface SettingPin extends StudioRevision, SettingDetails {
  candidate?: boolean;
  views: PinnedImage[];
  viewRevisionId: string | null;
  defaultViewId?: string;
}

export interface FilmSetting {
  id: string;
  setting: SettingPin;
  // Omitted inherits the pinned default. Null explicitly requests text only.
  preferredViewId?: string | null;
}

export function preferredView({ preferredViewId, setting }: FilmSetting) {
  return preferredViewId === undefined
    ? setting.defaultViewId
    : preferredViewId;
}
export function shotSetting(
  settings: FilmSetting[] | undefined,
  shot: { locked: boolean; lockedSetting?: FilmSetting; settingId?: string },
) {
  return (
    (shot.locked && shot.lockedSetting) ||
    settings?.find((s) => s.id === shot.settingId)
  );
}
export function shotViewId(
  place: FilmSetting | undefined,
  shot: { viewId?: string | null },
) {
  return shot.viewId === undefined && place
    ? preferredView(place)
    : shot.viewId;
}
