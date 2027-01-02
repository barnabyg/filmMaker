import { StudioImport } from "./StudioImport.tsx";
import type { StudioUse } from "../shared/studio-library.ts";
import { StudioExport } from "./StudioExport.tsx";
import {
  CharacterVoice,
  voiceChange,
  type VoiceDraft,
} from "./CharacterVoice.tsx";
import { ImageEditor, GalleryImage } from "./ImageEditor.tsx";
import { useState, useEffect, useId } from "react";
import type { ReactNode } from "react";
import type { Character, Setting } from "../shared/studio-library.ts";
import { api } from "./api.ts";
import "./characters.css";

export type Entry = Character | Setting;
type Kind = "Character" | "Setting";
export interface EditorActions<T> {
  onRemove?: (id: string) => void;
  onSave: (saved: T) => void;
  onCancel: () => void;
}

export interface FilmActions {
  picking: boolean;
  action: (item: Entry, preview: ReactNode) => ReactNode;
}
export function Gallery<T extends Entry>({
  kind,
  film,
  summary,
  editor,
}: {
  kind: Kind;
  film?: FilmActions;
  summary: (item: T) => string;
  editor: (item: T | undefined, actions: EditorActions<T>) => ReactNode;
}) {
  const endpoint = `/api/${kind.toLowerCase()}s`;
  const [items, setItems] = useState<T[]>();
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<T | "new">();
  useEffect(() => {
    api<T[]>(endpoint)
      .then(setItems)
      .catch((e) => setError(e.message));
  }, [endpoint]);
  if (editing)
    return editor(editing === "new" ? undefined : editing, {
      onRemove: (id) => {
        setItems((current) => current?.filter((item) => item.id !== id));
        setEditing(undefined);
      },
      onCancel: () => setEditing(undefined),
      onSave: (saved) => {
        setItems((current) =>
          [
            ...(current ?? []).filter((item) => item.id !== saved.id),
            saved,
          ].sort((a, b) => a.name.localeCompare(b.name)),
        );
        setEditing(undefined);
      },
    });
  return (
    <>
      <h1>
        {film?.picking && "Choose "}
        {kind}s
      </h1>
      {!film?.picking && (
        <div className="library-actions">
          <button
            type="button"
            disabled={!items}
            onClick={() => setEditing("new")}
          >
            New {kind}
          </button>
          <StudioExport />
          <StudioImport
            onImported={() => {
              api<T[]>(endpoint)
                .then(setItems)
                .catch((e) => setError(e.message));
            }}
          />
        </div>
      )}
      {items?.length === 0 && (
        <p>
          Create a {kind} to reuse in your films. A name is enough to start.
        </p>
      )}
      <ul className="studio-gallery">
        {items?.map((item) => {
          const preview = (
            <>
              <GalleryImage images={item.images} name={item.name} />
              <strong>{item.name}</strong>
              <small>{summary(item)}</small>
            </>
          );
          return (
            <li key={item.id}>
              {!film?.picking && (
                <button type="button" onClick={() => setEditing(item)}>
                  {preview}
                  {film && <small>Edit in library</small>}
                </button>
              )}
              {film?.action(item, preview)}
            </li>
          );
        })}
      </ul>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

function useEntryUsage(id?: string) {
  const [uses, setUses] = useState<StudioUse[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!id) return;
    let active = true;
    api<StudioUse[]>(`/api/studio-usage/${id}`)
      .then((result) => {
        if (active) setUses(result);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [id]);
  return { uses, error };
}

function EntryUsage({
  item,
  kind,
  uses,
  error,
}: { item: Entry; kind: Kind } & ReturnType<typeof useEntryUsage>) {
  return (
    <section aria-label="Saved films">
      <h2>Saved films</h2>
      {error && <p role="alert">{error}</p>}
      {uses?.length === 0 && <p>No current selections.</p>}
      {!!uses?.length && (
        <p>
          A saved film uses this {kind}. You can retire it, but you cannot
          delete it.
        </p>
      )}
      {uses?.map((u) => {
        const voice = "voice" in item ? item.voice?.revisionId : undefined;
        const changed = u.revisionId !== item.revisionId || u.voice !== voice;
        return (
          <p key={u.projectId + u.selectionId}>
            <a href={`/?project=${u.projectId}`}>{u.name}</a> · Details{" "}
            {u.revisionId.slice(0, 8)} ·{" "}
            {kind === "Character" ? "Portraits" : "Views"}{" "}
            {u.images?.slice(0, 8) ?? "none"}
            {kind === "Character" &&
              ` · Voice ${u.voice?.slice(0, 8) ?? "none"}`}{" "}
            · {changed ? "Update available" : "Current"}
          </p>
        );
      })}
    </section>
  );
}

export function EntryForm<T extends Entry>({
  kind,
  item,
  children,
  onSave,
  onCancel,
  onRemove,
}: EditorActions<T> & { children: ReactNode } & (
    | { kind: "Character"; item?: Character }
    | { kind: "Setting"; item?: Setting }
  )) {
  const endpoint = `/api/${kind.toLowerCase()}s`;
  const [error, setError] = useState("");
  const notesHint = useId();
  const nameHint = useId();
  const [voice, setVoice] = useState<VoiceDraft>();
  const [images, setImages] = useState(item?.images);
  const [loadingImage, setLoadingImage] = useState(false);
  const [busy, setBusy] = useState(false);
  const usage = useEntryUsage(onRemove ? item?.id : undefined);
  async function remove(action: "retire" | "delete") {
    if (!item || !onRemove) return;
    const message =
      action === "delete"
        ? `Permanently delete “${item.name}” and all its revisions? This cannot be undone.`
        : `Retire “${item.name}” from new selections? Existing films keep their selections and history.`;
    if (!window.confirm(message)) return;
    setBusy(true);
    try {
      await api(`${endpoint}/${item.id}/${action}`, {
        revisionId: item.revisionId,
      });
      onRemove(item.id);
    } catch (error) {
      setError(String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="entry-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || loadingImage) return;
        setBusy(true);
        try {
          onSave(
            await api<T>(endpoint, {
              images,
              id: item?.id,
              revisionId: item?.revisionId,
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
      <div className="entry-toolbar">
        <h1>
          {item ? "Edit" : "New"} {kind}
        </h1>
        <div className="studio-actions">
          <button
            className="primary"
            type="submit"
            disabled={busy || loadingImage}
          >
            Save {kind}
          </button>
          <button
            type="button"
            disabled={busy || loadingImage}
            onClick={onCancel}
          >
            Cancel
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="entry-columns">
        <div className="entry-details">
          <label>
            {kind} name
            <input
              required
              maxLength={200}
              name="name"
              defaultValue={item?.name}
              aria-describedby={kind === "Character" ? nameHint : undefined}
            />
          </label>
          {kind === "Character" && (
            <small id={nameHint}>
              The storyboard planner and automatic video prompts use the
              character’s name in the film. Portrait generation skips the name.
            </small>
          )}
          {children}
          <label>
            Notes
            <textarea
              name="notes"
              maxLength={4000}
              defaultValue={item?.notes}
              aria-describedby={notesHint}
            />
          </label>
          <small id={notesHint}>
            Give the storyboard planner background or continuity reminders.
            Notes can influence the plan but aren’t added directly to{" "}
            {kind === "Setting" ? "view" : "portrait"} or video prompts.
          </small>
        </div>
        <div className="entry-media">
          <ImageEditor
            kind={kind === "Setting" ? "view" : "portrait"}
            images={images}
            onChange={setImages}
            onBusyChange={setLoadingImage}
          />
          {kind === "Character" && (
            <CharacterVoice
              character={item}
              draft={voice}
              onChange={(next) => {
                setVoice(next);
                setError("");
              }}
              disabled={busy}
            />
          )}
        </div>
      </div>
      {item && onRemove && (
        <div className="entry-usage">
          <EntryUsage item={item} kind={kind} {...usage} />
          <div className="studio-actions">
            <button
              type="button"
              disabled={busy || loadingImage}
              onClick={() => remove("retire")}
            >
              Retire {kind}
            </button>
            <button
              type="button"
              disabled={busy || loadingImage || usage.uses?.length !== 0}
              onClick={() => remove("delete")}
            >
              Delete {kind}
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
