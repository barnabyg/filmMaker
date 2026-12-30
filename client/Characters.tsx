import type { Character } from "../shared/studio-library.ts";
import { Gallery, EntryForm, type EditorActions } from "./StudioGallery.tsx";

export function Characters() {
  return (
    <Gallery<Character>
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
  return (
    <EntryForm kind="Character" item={character} {...actions}>
      <label>
        Fixed appearance
        <textarea
          name="appearance"
          maxLength={4000}
          defaultValue={character?.appearance}
        />
      </label>
      <label>
        Default costume
        <textarea
          name="costume"
          maxLength={4000}
          defaultValue={character?.costume}
        />
      </label>
    </EntryForm>
  );
}
