import { ImagePicker, useProjectImages } from "./ImagePicker.tsx";
import {
  pictureLabel,
  type PictureAssignment,
  type ReferenceRole,
} from "../shared/h3.ts";
export function H3Controls({
  projectId,
  pictures,
  onSelect,
  onSwap,
  onError,
}: {
  projectId: string;
  pictures: PictureAssignment[];
  onSelect: (role: ReferenceRole, id: string) => void;
  onSwap: () => void;
  onError: (error: string) => void;
}) {
  const library = useProjectImages(projectId, onError);
  return (
    <>
      <h3>Picture references</h3>
      {pictures.map(({ role, imageId }, i) => (
        <fieldset key={role}>
          <legend>
            {pictureLabel(i)} · {role}
          </legend>
          <ImagePicker
            {...library}
            selected={imageId}
            onSelect={(id) => onSelect(role, id)}
            onError={onError}
            importLabel={`Import ${role.toLowerCase()} image`}
            selectionLabel={`${role} image`}
            previewLabel={`Selected ${role.toLowerCase()} image`}
          />
        </fieldset>
      ))}
      <button type="button" onClick={onSwap}>
        Swap picture order
      </button>
    </>
  );
}
