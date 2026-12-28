import {
  h3Size,
  validH3Side,
  type FilmPreset,
  type H3Resolution,
} from "../shared/native.ts";
import { isH3Film, presetSize } from "../shared/production.ts";
import type { Storyboard } from "../shared/storyboard.ts";

const formats = [
  ["wide", "Landscape (16:9)"],
  ["portrait", "Portrait (9:16)"],
  ["square", "Square (1:1)"],
] as const;

export function FilmFormat({
  board,
  direct,
  setPreset,
}: {
  board: Storyboard;
  direct?: boolean;
  setPreset: (preset: FilmPreset, resolution?: H3Resolution) => void;
}) {
  const preset = board.filmPreset;
  const format = formats.find(([key]) => preset?.startsWith(key))?.[0];
  const high = preset?.endsWith("-large");
  const h3 = isH3Film(board);
  const resolution = h3 ? board.h3Resolution : undefined;
  const size = preset && resolution && h3Size(preset, resolution);
  const custom = resolution?.mode === "custom";
  return (
    <>
      <label>
        Aspect ratio
        <select
          disabled={custom}
          value={custom ? "custom" : (format ?? "")}
          onChange={(e) => {
            const key = formats.find(([id]) => id === e.target.value)?.[0];
            if (key) setPreset(high ? `${key}-large` : key, resolution);
          }}
        >
          {custom && <option value="custom">From dimensions</option>}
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
      {format && preset && (
        <label>
          Generation quality
          <select
            value={resolution?.mode ?? preset}
            onChange={(e) => {
              const value = e.target.value;
              if (value === "target")
                setPreset(preset, { mode: "target", megapixels: 1 });
              else if (value === "custom")
                setPreset(preset, {
                  mode: "custom",
                  ...(size ?? presetSize(board, preset)),
                });
              else setPreset(value === format ? format : `${format}-large`);
            }}
          >
            {([format, `${format}-large`] as const).map((id) => {
              const { width, height } = presetSize(board, id, direct);
              return (
                <option key={id} value={id}>
                  {id === format ? "Draft" : "High"} · {width} × {height}
                </option>
              );
            })}
            {h3 && <option value="target">Target megapixels</option>}
            {h3 && <option value="custom">Custom resolution</option>}
          </select>
        </label>
      )}
      {preset && resolution?.mode === "target" && (
        <label>
          Target megapixels
          <input
            id="board-export-width"
            type="number"
            min="0"
            step="any"
            required
            value={
              Number.isFinite(resolution.megapixels)
                ? resolution.megapixels
                : ""
            }
            aria-invalid={!size}
            onChange={(e) =>
              setPreset(preset, {
                mode: "target",
                megapixels: e.target.valueAsNumber,
              })
            }
          />
        </label>
      )}
      {preset &&
        custom &&
        (["width", "height"] as const).map((axis) => (
          <label key={axis}>
            {axis === "width" ? "Width (px)" : "Height (px)"}
            <input
              id={`board-export-${axis}`}
              type="number"
              min={32}
              max={4096}
              step={1}
              required
              value={resolution[axis] || ""}
              aria-invalid={!validH3Side(resolution[axis])}
              onChange={(e) =>
                setPreset(preset, {
                  ...resolution,
                  [axis]: Number(e.target.value),
                })
              }
            />
          </label>
        ))}
      <p className="format-note" aria-live="polite">
        {resolution ? (
          size ? (
            <>
              <strong>
                {size.width} × {size.height} ·{" "}
                {Number(((size.width * size.height) / 1_000_000).toFixed(3))} MP
              </strong>{" "}
              for all shots and the MP4. H3 rounds each side to the nearest 32
              pixels.
            </>
          ) : (
            <span className="field-error">
              Choose {custom ? "whole dimensions" : "a positive target"} giving
              32 to 4096 pixels per side.
            </span>
          )
        ) : format ? (
          "All shots and the MP4 use this size. Dimensions follow the workflows in your film."
        ) : (
          "This project keeps its original shot and export sizes. Choose an aspect ratio to use one size for the whole film."
        )}
        {!h3 &&
          board.h3Resolution &&
          " Your H3 resolution applies only when all shots use H3."}
        {high &&
          !h3 &&
          " High takes longer. VRAM use depends on the workflow, clip length and ComfyUI offloading."}
      </p>
    </>
  );
}
