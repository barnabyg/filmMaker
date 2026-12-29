import { ImagePicker, type useProjectImages } from "./ImagePicker.tsx";
import { pictureLabel, type PictureAssignment } from "../shared/h3.ts";
export type PictureSlot = PictureAssignment & { label: string };
export function H3Controls({
  assets,
  pictures,
  onSelect,
  onSwap,
  onError,
}: {
  assets: ReturnType<typeof useProjectImages>;
  pictures: PictureSlot[];
  onSelect: (label: string, id: string) => void;
  onSwap: () => void;
  onError: (error: string) => void;
}) {
  return (
    <>
      <h3>Picture references</h3>
      {pictures.map(({ label, imageId }, i) => (
        <fieldset key={label}>
          <legend>
            {imageId &&
              `${pictureLabel(pictures.slice(0, i).filter((p) => p.imageId).length)} · `}
            {label}
          </legend>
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
