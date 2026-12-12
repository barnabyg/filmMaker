import { useEffect, useState } from "react";
import {
  defaultExport,
  type FilmState,
  type ExportSettings,
} from "../shared/film.ts";
import type { Project } from "../shared/types.ts";
import { api } from "./api.ts";
export function FilmStudio({
  project,
  revision,
  dirty,
}: {
  project: Project;
  revision: number;
  dirty: boolean;
}) {
  const endpoint = `/api/projects/${project.id}/films`;
  const [film, setFilm] = useState<FilmState>({});
  const [settings, change] = useState<ExportSettings | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const state = await api<FilmState>(endpoint);
        if (active) {
          setFilm(state);
          setLoaded(true);
        }
      } catch (e) {
        if (active) setError(String(e));
      } finally {
        if (active) timer = setTimeout(refresh, 800);
      }
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [endpoint]);
  const { current, latest } = film;
  const output = settings ?? latest?.settings ?? defaultExport;
  const busy =
    pending ||
    latest?.status === "rendering" ||
    latest?.status === "assembling";
  return (
    <section aria-label="Film export">
      <h2>Film export</h2>
      {current && (
        <>
          <video
            key={current.id}
            aria-label="Film player"
            src={`/api/films/${current.id}/media`}
            controls
            preload="metadata"
          >
            <track kind="captions" />
          </video>
          <p>
            Cut {current.id} · storyboard revision {current.board.revision} ·{" "}
            {current.settings.width} × {current.settings.height} ·{" "}
            {current.settings.fps} fps
          </p>
          <a
            href={`/api/films/${current.id}/media`}
            download={`cut-${current.id}.mp4`}
          >
            Download film
          </a>
        </>
      )}
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setPending(true);
          setError("");
          try {
            setFilm(
              await api<FilmState>(endpoint, { revision, settings: output }),
            );
          } catch (e) {
            setError(String(e));
          } finally {
            setPending(false);
          }
        }}
      >
        <fieldset disabled={busy}>
          <legend>Project export settings</legend>
          {(["width", "height", "fps"] as const).map((key) => (
            <label key={key}>
              {key === "fps" ? "Export frame rate" : `Export ${key}`}
              <input
                type="number"
                min={key === "fps" ? 1 : 2}
                max={key === "fps" ? 120 : 4096}
                step={key === "fps" ? 1 : 2}
                value={output[key] || ""}
                required
                onChange={(e) =>
                  change({ ...output, [key]: Number(e.target.value) })
                }
              />
            </label>
          ))}
        </fieldset>
        <button
          type="submit"
          disabled={!loaded || busy || dirty || revision < 1}
        >
          Generate film
        </button>
      </form>
      {latest?.status === "rendering" && (
        <p role="status">
          Rendering film · storyboard revision {latest.board.revision}
        </p>
      )}
      {latest?.status === "assembling" && (
        <p role="status">
          Assembling film · storyboard revision {latest.board.revision}
        </p>
      )}
      {latest?.status === "failed" && (
        <p role="alert">Film failed · {latest.error}</p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
