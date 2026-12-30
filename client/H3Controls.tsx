import type { CastMember } from "../shared/storyboard.ts";
import { ImagePicker, type useProjectImages } from "./ImagePicker.tsx";
import { pictureLabel, type PictureAssignment } from "../shared/h3.ts";
export type PictureSlot = PictureAssignment & {
  label: string;
  memberId?: string;
};
export function H3Controls({
  cast,
  assets,
  pictures,
  onSelect,
  onSwap,
  onError,
}: {
  cast: CastMember[];
  assets: ReturnType<typeof useProjectImages>;
  pictures: PictureSlot[];
  onSelect: (label: string, id: string) => void;
  onSwap: () => void;
  onError: (error: string) => void;
}) {
  return (
    <>
      <h3>Picture references</h3>
      {pictures.map(({ label, imageId, role, memberId }, i) => (
        <fieldset key={label}>
          <legend>
            {imageId &&
              `${pictureLabel(pictures.slice(0, i).filter((p) => p.imageId).length)} · `}
            {label}
          </legend>
          {role === "Character" ? (
            <select
              aria-label={label}
              value={memberId ?? ""}
              onChange={(e) => onSelect(label, e.target.value)}
            >
              <option value="">None · save a portrait in Cast</option>
              {cast
                .filter((m) => m.defaultPortraitId)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
            </select>
          ) : (
            <ImagePicker
              {...assets}
              optionalChoice="None"
              selected={imageId}
              onSelect={(id) => onSelect(label, id)}
              onError={onError}
              importLabel={`Import ${label.toLowerCase()} image`}
              selectionLabel={`${label} image`}
              previewLabel={`Selected ${label.toLowerCase()} image`}
            />
          )}
        </fieldset>
      ))}
      <button
        type="button"
        disabled={pictures.filter((p) => p.imageId).length < 2}
        onClick={onSwap}
      >
        Swap picture order
      </button>
    </>
  );
}
