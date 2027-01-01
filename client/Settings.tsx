import { useId } from "react";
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
  const id = useId();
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
          aria-describedby={`${id}-layout`}
          maxLength={4000}
          defaultValue={setting?.layout}
        />
      </label>
      <small id={`${id}-layout`}>
        Describe where things are, such as a ticket office above the platform.
        Used in storyboard planning, view generation and automatic video
        prompts.
      </small>
      <label>
        Distinguishing features
        <textarea
          name="features"
          aria-describedby={`${id}-features`}
          maxLength={4000}
          defaultValue={setting?.features}
        />
      </label>
      <small id={`${id}-features`}>
        List details that make the place recognisable, such as a brass clock.
        Used in storyboard planning, view generation and automatic video
        prompts.
      </small>
    </EntryForm>
  );
}
