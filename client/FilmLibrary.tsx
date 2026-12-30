import "./film-selections.css";
import { useLayoutEffect, useRef, useState } from "react";
import { uniqueCastName } from "../shared/cast.ts";
import type { CastMember, Storyboard } from "../shared/storyboard.ts";
import type { FilmSetting } from "../shared/film-settings.ts";
import type { useProjectImages } from "./ImagePicker.tsx";
import type { Entry, FilmActions } from "./StudioGallery.tsx";
import { Characters } from "./Characters.tsx";
import { Settings } from "./Settings.tsx";
import { api } from "./api.ts";

export type LibraryView = { kind: "Characters" | "Settings"; picking: boolean };

export function FilmLibrary({
  view,
  projectName,
  projectId,
  board,
  assets,
  edit,
  close,
  disabled,
}: {
  view: LibraryView;
  projectName: string;
  projectId: string;
  board: Storyboard;
  assets: ReturnType<typeof useProjectImages>;
  edit: (board: Storyboard) => void;
  close: () => void;
  disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const [pending, setPending] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { kind, picking } = view;
  const people = kind === "Characters";
  const Gallery = people ? Characters : Settings;
  const included = new Set(
    people
      ? board.cast?.map((m) => m.character?.id)
      : board.filmSettings?.map((s) => s.setting.id),
  );
  async function add(items: Entry[]) {
    setBusy(true);
    setError("");
    const endpoint = `/api/projects/${projectId}`;
    try {
      const changes: Partial<Storyboard> = {};
      if (people) {
        const cast = [...(board.cast ?? [])];
        for (const { id, revisionId } of items) {
          const member = await api<CastMember>(`${endpoint}/cast`, {
            id,
            revisionId,
          });
          cast.push({ ...member, name: uniqueCastName(cast, member.name) });
        }
        for (const m of cast.slice(board.cast?.length ?? 0))
          m.character?.portraits.forEach(assets.onImport);
        changes.cast = cast;
      } else {
        const places: FilmSetting[] = [];
        for (const { id, revisionId } of items) {
          places.push(
            await api<FilmSetting>(`${endpoint}/settings`, { id, revisionId }),
          );
        }
        for (const place of places)
          place.setting.views.forEach(assets.onImport);
        changes.filmSettings = [...(board.filmSettings ?? []), ...places];
      }
      edit({ ...board, ...changes });
      if (picking) close();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  const action: FilmActions["action"] = (item, preview) => {
    const chosen = pending.includes(item);
    const used = included.has(item.id);
    const label = used
      ? people
        ? "In cast"
        : "In film"
      : chosen
        ? "✓ Selected"
        : people
          ? "Add to cast"
          : "Add to film";
    return (
      <button
        type="button"
        disabled={disabled || used || busy}
        aria-label={picking ? undefined : `${label} · ${item.name}`}
        aria-pressed={picking ? used || chosen : undefined}
        onClick={() => {
          if (!picking) void add([item]);
          else
            setPending(
              chosen ? pending.filter((i) => i !== item) : [...pending, item],
            );
        }}
      >
        {picking && preview}
        {label}
      </button>
    );
  };
  return (
    <dialog
      className="film-library"
      ref={dialog}
      aria-label={kind}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="board-actions">
        <button type="button" disabled={busy} onClick={close}>
          {picking ? "Cancel" : `← Return to ${projectName}`}
        </button>
        {picking && (
          <button
            type="button"
            className="primary"
            disabled={disabled || busy || !pending.length}
            onClick={() => void add(pending)}
          >
            Add {pending.length} {people ? "character" : "setting"}
            {pending.length === 1 ? "" : "s"}
          </button>
        )}
        {busy && <span role="status">Adding to {projectName}…</span>}
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="gallery-scroll">
        <p>
          {picking
            ? `Select one or more for ${projectName}.`
            : "Library edits are shared. Saved films keep their current versions until you accept an update."}
        </p>
        <Gallery film={{ picking, action }} />
      </div>
    </dialog>
  );
}
