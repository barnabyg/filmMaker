import { RemoveCastMember } from "./CastEditor.tsx";
import type { Storyboard, CastMember } from "../shared/storyboard.ts";
import type { useProjectImages } from "./ImagePicker.tsx";
import type { LibraryView } from "./FilmLibrary.tsx";
import { FilmSettings } from "./FilmSettings.tsx";

export function FilmSelections({
  board,
  assets,
  edit,
  projectId,
  imageCount,
  chooseImages,
  galleryRevision,
  setStudio,
  openCast,
}: {
  board: Storyboard;
  assets: ReturnType<typeof useProjectImages>;
  edit: (board: Storyboard) => void;
  projectId: string;
  imageCount: number;
  chooseImages?: (trigger: HTMLButtonElement) => void;
  galleryRevision: number;
  setStudio: (view: LibraryView) => void;
  openCast: (button: HTMLButtonElement, initial: CastMember | "new") => void;
}) {
  const cast = board.cast ?? [];
  const settings = board.filmSettings ?? [];

  return (
    <section className="film-selections" aria-label="In this film">
      <div className="board-actions">
        <h2>In this film</h2>
        {chooseImages && (
          <button
            type="button"
            className="quick-images"
            disabled={!assets.ready}
            aria-haspopup="dialog"
            onClick={(e) => chooseImages(e.currentTarget)}
          >
            Choose images
          </button>
        )}
        <small>
          {cast.length} cast {cast.length === 1 ? "member" : "members"} ·{" "}
          {settings.length} setting{settings.length === 1 ? "" : "s"} ·{" "}
          {imageCount} additional image{imageCount === 1 ? "" : "s"}
        </small>
      </div>
      <div className="film-pair">
        <section aria-label="Film cast">
          <div className="board-actions">
            <h3>Cast</h3>
            <button
              type="button"
              disabled={!assets.ready}
              onClick={() => setStudio({ kind: "Characters", picking: true })}
            >
              Choose characters
            </button>
            <button
              type="button"
              disabled={!assets.ready}
              onClick={(e) => openCast(e.currentTarget, "new")}
            >
              New character
            </button>
          </div>
          {!cast.length && <p>Add people from Characters to your cast.</p>}
          {cast.map((m) => (
            <article className="cast-row" key={m.id}>
              {m.defaultPortraitId ? (
                <img src={`${assets.endpoint}/${m.defaultPortraitId}`} alt="" />
              ) : (
                <span>{m.name.slice(0, 1)}</span>
              )}
              <div>
                <strong>{m.name}</strong>
                <small>
                  {m.defaultPortraitId ? "Portrait" : "Text only"} ·{" "}
                  {m.voiceReference ? "Voice recording" : "No recording"}
                </small>
              </div>
              <button
                type="button"
                onClick={(e) => openCast(e.currentTarget, m)}
              >
                Edit for this film
              </button>
              <RemoveCastMember board={board} member={m} edit={edit} compact />
            </article>
          ))}
          <button
            type="button"
            className="gallery-link"
            onClick={() => setStudio({ kind: "Characters", picking: false })}
          >
            Open Characters library
          </button>
        </section>
        <div>
          <FilmSettings
            key={galleryRevision}
            board={board}
            edit={edit}
            projectId={projectId}
            assets={assets}
            choose={() => setStudio({ kind: "Settings", picking: true })}
          />
          <button
            type="button"
            className="gallery-link"
            onClick={() => setStudio({ kind: "Settings", picking: false })}
          >
            Open Settings library
          </button>
        </div>
      </div>
    </section>
  );
}
