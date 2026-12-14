import { ImagePicker, type useProjectImages } from "./ImagePicker.tsx";
import {
  pictureLabel,
  type PictureAssignment,
  type ReferenceRole,
} from "../shared/h3.ts";
export function H3Controls({
  assets,
  pictures,
  onSelect,
  onSwap,
  onError,
}: {
  assets: ReturnType<typeof useProjectImages>;
  pictures: PictureAssignment[];
  onSelect: (role: ReferenceRole, id: string) => void;
  onSwap: () => void;
  onError: (error: string) => void;
}) {
  return (
    <>
      <h3>Picture references</h3>
      {pictures.map(({ role, imageId }, i) => (
        <fieldset key={role}>
          <legend>
            {imageId && `${pictureLabel(pictures[0].imageId ? i : 0)} · `}
            {role}
          </legend>
          <ImagePicker
            {...assets}
            optionalChoice="None"
            selected={imageId}
            onSelect={(id) => onSelect(role, id)}
            onError={onError}
            importLabel={`Import ${role.toLowerCase()} image`}
            selectionLabel={`${role} image`}
            previewLabel={`Selected ${role.toLowerCase()} image`}
          />
        </fieldset>
      ))}
      <button
        type="button"
        disabled={pictures.some((p) => !p.imageId)}
        onClick={onSwap}
      >
        Swap picture order
      </button>
    </>
  );
}
