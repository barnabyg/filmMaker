import type { Setting } from "../shared/studio-library.ts";
import {
  Gallery,
  EntryForm,
  type FilmActions,
  type EditorActions,
} from "./StudioGallery.tsx";

export function Settings({ film }: { film?: FilmActions }) {
  return (
    <Gallery<Setting>
      film={film}
      kind="Setting"
      summary={(item) => item.layout}
      editor={(setting, actions) => (
        <SettingEditor setting={setting} {...actions} />
      )}
    />
  );
}

export function SettingEditor({
  setting,
  ...actions
}: EditorActions<Setting> & { setting?: Setting }) {
  return (
    <EntryForm kind="Setting" item={setting} {...actions}>
      <p>
        Describe the place itself. Leave weather, lighting and time of day to
        each shot.
      </p>
      <label>
        Layout
        <textarea
          name="layout"
          maxLength={4000}
          defaultValue={setting?.layout}
        />
      </label>
      <label>
        Distinguishing features
        <textarea
          name="features"
          maxLength={4000}
          defaultValue={setting?.features}
        />
      </label>
    </EntryForm>
  );
}
