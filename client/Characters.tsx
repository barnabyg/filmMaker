import { ImageEditor, GalleryImage } from "./ImageEditor.tsx";
import {
  CharacterVoice,
  voiceChange,
  type VoiceDraft,
} from "./CharacterVoice.tsx";
import { useState, useEffect } from "react";
import type { Character } from "../shared/studio-library.ts";
import { api } from "./api.ts";
import "./characters.css";

export function Characters() {
  const [items, setItems] = useState<Character[]>();
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Character | "new">();
  useEffect(() => {
    api<Character[]>("/api/characters")
      .then(setItems)
      .catch((e) => setError(e.message));
  }, []);
  if (editing)
    return (
      <CharacterEditor
        character={editing === "new" ? undefined : editing}
        onRetire={(id) => {
          setItems((current) => current?.filter((item) => item.id !== id));
          setEditing(undefined);
        }}
        onCancel={() => setEditing(undefined)}
        onSave={(saved) => {
          setItems((current) =>
            [
              ...(current ?? []).filter((item) => item.id !== saved.id),
              saved,
            ].sort((a, b) => a.name.localeCompare(b.name)),
          );
          setEditing(undefined);
        }}
      />
    );
  return (
    <>
      <h1>Characters</h1>
      <button type="button" disabled={!items} onClick={() => setEditing("new")}>
        New Character
      </button>
      {items?.length === 0 && (
        <p>
          Create a Character to reuse in your films. A name is enough to start.
        </p>
      )}
      <ul className="studio-gallery">
        {items?.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => setEditing(item)}>
              <GalleryImage name={item.name} images={item.images} />
              <strong>{item.name}</strong>
              <small>{item.appearance}</small>
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

export function CharacterEditor({
  character,
  onSave,
  onCancel,
  onRetire,
}: {
  onRetire?: (id: string) => void;
  character?: Character;
  onSave: (saved: Character) => void;
  onCancel: () => void;
}) {
  const [error, setError] = useState("");
  const [imageBusy, setImageBusy] = useState(false);
  const [images, setImages] = useState(character?.images);
  const [voice, setVoice] = useState<VoiceDraft>();
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          onSave(
            await api<Character>("/api/characters", {
              images,
              id: character?.id,
              revisionId: character?.revisionId,
              ...Object.fromEntries(new FormData(e.currentTarget)),
              voiceChange: await voiceChange(voice),
            }),
          );
        } catch (error) {
          setError(String(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      <h1>{character ? "Edit" : "New"} Character</h1>
      <label>
        Character name
        <input
          required
          maxLength={200}
          name="name"
          defaultValue={character?.name}
        />
      </label>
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
      <label>
        Notes
        <textarea
          name="notes"
          maxLength={4000}
          defaultValue={character?.notes}
        />
      </label>
      <ImageEditor
        onBusyChange={setImageBusy}
        kind="portrait"
        images={images}
        onChange={setImages}
      />
      <CharacterVoice
        character={character}
        draft={voice}
        onChange={(next) => {
          setVoice(next);
          setError("");
        }}
        disabled={busy}
      />
      <div className="studio-actions">
        <button type="submit" disabled={busy || imageBusy}>
          Save Character
        </button>
        <button type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        {character && onRetire && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (
                !window.confirm(
                  `Retire “${character.name}” from new selections? Its history will be kept.`,
                )
              )
                return;
              setBusy(true);
              try {
                await api(`/api/characters/${character.id}/retire`, {
                  revisionId: character.revisionId,
                });
                onRetire(character.id);
              } catch (error) {
                setError(String(error));
              } finally {
                setBusy(false);
              }
            }}
          >
            Retire Character
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
