import type { PinnedImage } from "./film-media.ts";
import type { StudioRevision, SettingDetails } from "./studio-library.ts";

export interface SettingPin extends StudioRevision, SettingDetails {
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
