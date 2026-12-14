import type { FilmPreset } from "../shared/native.ts";
import { filmSize } from "../shared/production.ts";
import type { Storyboard } from "../shared/storyboard.ts";

const formats = [
  ["wide", "Landscape (16:9)"],
  ["portrait", "Portrait (9:16)"],
  ["square", "Square (1:1)"],
] as const;

export function FilmFormat({
  board,
  setPreset,
}: {
  board: Storyboard;
  setPreset: (preset: FilmPreset) => void;
}) {
  const preset = board.filmPreset;
  const format = formats.find(([key]) => preset?.startsWith(key))?.[0];
  const high = preset?.endsWith("-large");
  return (
    <>
      <label>
        Aspect ratio
        <select
          value={format ?? ""}
          onChange={(e) => {
            const key = formats.find(([id]) => id === e.target.value)?.[0];
            if (key) setPreset(high ? `${key}-large` : key);
          }}
        >
          {!format && (
            <option value="" disabled>
              Legacy sizes
            </option>
          )}
          {formats.map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {format && (
        <label>
          Generation quality
          <select
            value={preset}
            onChange={(e) =>
              setPreset(e.target.value === format ? format : `${format}-large`)
            }
          >
            {([format, `${format}-large`] as const).map((id) => {
              const { width, height } = filmSize(board, id);
              return (
                <option key={id} value={id}>
                  {id === format ? "Draft" : "High"} · {width} × {height}
                </option>
              );
            })}
          </select>
        </label>
      )}
      <p className="format-note" aria-live="polite">
        {format
          ? "All shots and the MP4 use this size. Dimensions follow the workflows in your film."
          : "This project keeps its original shot and export sizes. Choose an aspect ratio to use one size for the whole film."}
        {high &&
          " High takes longer. VRAM use depends on the workflow, clip length and ComfyUI offloading."}
      </p>
    </>
  );
}
