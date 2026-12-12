import { ImagePicker, type useProjectImages } from "./ImagePicker.tsx";
import { openingProfile } from "../shared/opening.ts";
export function OpeningControls({
  assets,
  onUploading,
  selected,
  onSelect,
  strength,
  onStrength,
  onError,
}: {
  assets: ReturnType<typeof useProjectImages>;
  onUploading: (pending: boolean) => void;
  selected: string;
  onSelect: (id: string) => void;
  strength: number | null;
  onStrength: (strength: number | null) => void;
  onError: (message: string) => void;
}) {
  return (
    <>
      <ImagePicker
        {...assets}
        optionalChoice="Generate from motion prompt"
        onUploading={onUploading}
        onError={onError}
        selected={selected}
        onSelect={onSelect}
        importLabel="Import opening image"
        selectionLabel="Opening frame"
        previewLabel="Selected opening frame"
      />
      <LoraControls strength={strength} onStrength={onStrength} />
    </>
  );
}
export function LoraControls({
  strength,
  onStrength,
}: {
  strength: number | null;
  onStrength: (value: number | null) => void;
}) {
  return (
    <>
      <label>
        LoRA
        <select
          aria-label="LoRA"
          value={strength === null ? "none" : "lightx2v"}
          onChange={(e) => onStrength(e.target.value === "none" ? null : 1)}
        >
          <option value="lightx2v">Lightx2v · high + low noise</option>
          <option value="none">None</option>
        </select>
      </label>
      {strength !== null && (
        <>
          <label>
            LoRA strength
            <input
              type="number"
              min={0}
              max={2}
              step="any"
              required
              value={strength}
              onChange={(e) => onStrength(Number(e.target.value))}
            />
          </label>
          <p className="lora-files">
            {openingProfile.loras.map((lora) => lora.file).join(" · ")}
          </p>
        </>
      )}
    </>
  );
}
