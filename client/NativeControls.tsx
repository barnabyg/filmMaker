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
  onChange,
}: {
  profile: string;
  value?: NativePreset;
  onChange: (value?: NativePreset) => void;
}) {
  const id = useId();
  const base = nativeSize(profile);
  const size = nativeSize(profile, value);
  const factor = (size.width * size.height) / (base.width * base.height);
  return (
    <div className="native-controls">
      <label>
        Test render size
        <select
          aria-describedby={id}
          value={value ?? ""}
          onChange={(e) =>
            onChange(nativePresets.find((p) => p === e.target.value))
          }
        >
          {nativePresets.map((p) => (
            <option key={p} value={p}>
              {describe(profile, p)}
            </option>
          ))}
        </select>
      </label>
      <p id={id} aria-live="polite">
        {factor > 1 ? (
          <>
            {factor.toFixed(2)}× the default pixels per frame. VRAM use also
            depends on clip length and ComfyUI memory management.
          </>
        ) : (
          "Only affects this standalone test render."
        )}
      </p>
    </div>
  );
}
