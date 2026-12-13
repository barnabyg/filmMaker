import { useId } from "react";
import {
  nativePresets,
  nativeSize,
  type NativePreset,
} from "../shared/native.ts";

function describe(profile: string, preset: NativePreset) {
  const { width, height } = nativeSize(profile, preset);
  const ratio =
    preset === "default"
      ? "Model default"
      : width === height
        ? "1:1"
        : width > height
          ? "16:9"
          : "9:16";
  return `${ratio} · ${width} × ${height}`;
}

export function NativeControls({
  profile,
  value,
  inherited,
  onChange,
}: {
  profile: string;
  value?: NativePreset;
  inherited?: NativePreset;
  onChange: (value?: NativePreset) => void;
}) {
  const id = useId();
  const base = nativeSize(profile);
  const size = nativeSize(profile, value ?? inherited);
  const factor = (size.width * size.height) / (base.width * base.height);
  return (
    <div className="native-controls">
      <label>
        Native resolution &amp; aspect ratio
        <select
          aria-describedby={id}
          value={value ?? ""}
          onChange={(e) =>
            onChange(nativePresets.find((p) => p === e.target.value))
          }
        >
          {inherited && (
            <option value="">Inherit · {describe(profile, inherited)}</option>
          )}
          {nativePresets.map((p) => (
            <option key={p} value={p}>
              {describe(profile, p)}
            </option>
          ))}
        </select>
      </label>
      <p
        id={id}
        aria-live="polite"
        className={factor > 1 ? "memory-warning" : undefined}
      >
        {factor > 1 ? (
          <>
            <strong>
              {factor >= 2 ? "High GPU memory risk" : "More GPU memory needed"}
            </strong>{" "}
            · {factor.toFixed(2)}× the default pixels per frame. If rendering
            runs out of VRAM, choose a smaller size.
          </>
        ) : (
          "Sets the generated frame. Export size is separate."
        )}
      </p>
    </div>
  );
}
