import { SaveCandidate } from "./SaveCandidate.tsx";
import { StudioUpdate } from "./StudioUpdate.tsx";
import { useRef, useState, useEffect } from "react";
import type { Setting } from "../shared/studio-library.ts";
import type { FilmSetting } from "../shared/film-settings.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import type { useProjectImages } from "./ImagePicker.tsx";
import { imageAssignments } from "../shared/production.ts";
import { api } from "./api.ts";
import { GalleryImage } from "./ImageEditor.tsx";
import { SettingEditor } from "./Settings.tsx";

export function FilmSettings({
  board,
  edit,
  projectId,
  assets,
}: {
  board: Storyboard;
  edit: (next: Storyboard) => void;
  projectId: string;
  assets: ReturnType<typeof useProjectImages>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const selected = board.filmSettings ?? [];
  const [latest, setLatest] = useState<Setting[]>([]);
  const [refreshError, setRefreshError] = useState("");
  const hasSettings = selected.length > 0;
  useEffect(() => {
    if (!hasSettings) return;
    const refresh = () =>
      api<Setting[]>("/api/settings")
        .then((data) => {
          setLatest(data);
          setRefreshError("");
        })
        .catch((e) => setRefreshError(String(e)));
    void refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [hasSettings]);
  const assignments = imageAssignments({ ...board, filmSettings: undefined });
  function remove(item: FilmSetting) {
    const views = new Set(item.setting.views.map((v) => v.id));
    const library = { ...board.library };
    for (const id of views) delete library[id];
    edit({
      ...board,
      filmSettings: selected.filter((s) => s.id !== item.id),
      library,
      planningImageIds: board.planningImageIds?.filter((id) => !views.has(id)),
      removedImageIds: [...(board.removedImageIds ?? []), ...views],
    });
  }
  async function add({ id, revisionId }: Setting) {
    setCreating(false);
    setError("");
    setBusy(true);
    try {
      const pin = await api<FilmSetting>(
        `/api/projects/${projectId}/settings`,
        { id, revisionId },
      );
      pin.setting.views.forEach(assets.onImport);
      edit({ ...board, filmSettings: [...selected, pin] });
      dialog.current?.close();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  const [creating, setCreating] = useState(false);
  const [choices, setChoices] = useState<Setting[]>([]);
  async function choose() {
    setCreating(false);
    setError("");
    dialog.current?.showModal();
    setBusy(true);
    try {
      const library = await api<Setting[]>("/api/settings");
      setChoices(
        library.filter(
          (item) => !selected.some((s) => s.setting.id === item.id),
        ),
      );
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="film-settings" aria-label="Film Settings">
      <div className="board-actions">
        <h3>Settings</h3>
        <button type="button" disabled={!assets.ready} onClick={choose}>
          Choose Setting
        </button>
        <button
          type="button"
          disabled={!assets.ready}
          onClick={() => {
            setError("");
            setCreating(true);
            dialog.current?.showModal();
          }}
        >
          New Setting
        </button>
      </div>
      <dialog
        ref={dialog}
        aria-label="Setting"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        onClose={() => {
          setCreating(false);
          setChoices([]);
        }}
      >
        {creating && !busy && (
          <SettingEditor
            onCancel={() => dialog.current?.close()}
            onSave={add}
          />
        )}
        {busy && <p role="status">Loading Setting…</p>}
        {!creating && !busy && (
          <>
            <h2>Choose Setting</h2>
            {!choices.length && !error && <p>No other Settings available.</p>}
            <ul className="studio-gallery">
              {choices.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => add(item)}>
                    <GalleryImage name={item.name} images={item.images} />
                    <strong>{item.name}</strong>
                    <small>{item.layout}</small>
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </dialog>
      {refreshError && <p role="alert">{refreshError}</p>}
      {selected.map((item) => {
        const current = latest.find((s) => s.id === item.setting.id);
        const { id, setting, preferredViewId } = item;
        const assigned =
          board.shots.some((s) => s.settingId === id) ||
          setting.views.some((v) => assignments.has(v.id));
        const defaultView = setting.views.find(
          (v) => v.id === setting.defaultViewId,
        );
        const view =
          preferredViewId === undefined
            ? defaultView
            : setting.views.find((v) => v.id === preferredViewId);
        return (
          <article key={id}>
            <strong>{setting.name}</strong>
            {setting.candidate && (
              <SaveCandidate
                projectId={projectId}
                name={setting.name}
                data={{ selection: item }}
                onSaved={(next: FilmSetting) =>
                  edit({
                    ...board,
                    filmSettings: selected.map((place) =>
                      item === place ? next : place,
                    ),
                  })
                }
              />
            )}
            {current && (
              <StudioUpdate
                board={board}
                projectId={projectId}
                assets={assets}
                edit={edit}
                selection={item}
                latest={current}
              />
            )}
            {setting.layout && <p>{setting.layout}</p>}
            {setting.features && <p>{setting.features}</p>}
            {setting.notes && <p>{setting.notes}</p>}
            {view && (
              <img
                width="144"
                src={`${assets.endpoint}/${view.id}`}
                alt={view.description || view.name}
              />
            )}
            {!!setting.views.length && (
              <label>
                Preferred view for {setting.name}
                <select
                  value={
                    preferredViewId === null ? "none" : (preferredViewId ?? "")
                  }
                  onChange={(e) => {
                    const value = e.target.value;
                    edit({
                      ...board,
                      filmSettings: selected.map((s) =>
                        s.id === id
                          ? {
                              ...s,
                              preferredViewId:
                                value === "none" ? null : value || undefined,
                            }
                          : s,
                      ),
                    });
                  }}
                >
                  <option value="">
                    Default ·{" "}
                    {defaultView?.description ||
                      defaultView?.name ||
                      "Text only"}
                  </option>
                  <option value="none">Text only</option>
                  {setting.views.map((v) => (
                    <option value={v.id} key={v.id}>
                      {v.description || v.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="button"
              disabled={assigned}
              onClick={() => remove(item)}
            >
              Remove {setting.name} from film
            </button>
            {assigned && (
              <small>Unlink this Setting and its views first.</small>
            )}
          </article>
        );
      })}
    </section>
  );
}
