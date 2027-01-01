import { useId } from "react";
import type { Character } from "../shared/studio-library.ts";
import {
  Gallery,
  EntryForm,
  type FilmActions,
  type EditorActions,
} from "./StudioGallery.tsx";

export function Characters({ film }: { film?: FilmActions }) {
  return (
    <Gallery<Character>
      film={film}
      kind="Character"
      summary={(item) => item.appearance}
      editor={(character, actions) => (
        <CharacterEditor character={character} {...actions} />
      )}
    />
  );
}

export function CharacterEditor({
  character,
  ...actions
}: EditorActions<Character> & { character?: Character }) {
  const id = useId();
  return (
    <EntryForm kind="Character" item={character} {...actions}>
      <label>
        Fixed appearance
        <textarea
          name="appearance"
          aria-describedby={`${id}-appearance`}
          maxLength={4000}
          defaultValue={character?.appearance}
        />
      </label>
      <small id={`${id}-appearance`}>
        Describe lasting traits such as hair, build and facial features. Used in
        storyboard planning, portrait generation and automatic video prompts.
      </small>
      <label>
        Default costume
        <textarea
          name="costume"
          aria-describedby={`${id}-costume`}
          maxLength={4000}
          defaultValue={character?.costume}
        />
      </label>
      <small id={`${id}-costume`}>
        Describe the clothes and accessories they usually wear. Used in
        storyboard planning and portrait generation. Automatic video prompts use
        this outfit unless the shot specifies another.
      </small>
    </EntryForm>
  );
}
