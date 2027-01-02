import type { Storyboard } from "../shared/storyboard.ts";

import {
  selectedImageIds,
  effectiveInputs,
  planningImages,
} from "../shared/production.ts";
import type { useProjectImages } from "./ImagePicker.tsx";

export function PlanningImages({
  board,
  assets,
  available,
  generate,
  edit,
  openLibrary,
}: {
  board: Storyboard;
  assets: ReturnType<typeof useProjectImages>;
  available: ReturnType<typeof useProjectImages>["images"];
  generate: boolean;
  edit: (board: Storyboard) => void;
  openLibrary: (button: HTMLButtonElement) => void;
}) {
  if (!assets.ready)
    return (
      <p role="status">
        {assets.error
          ? "Reference images unavailable."
          : "Loading reference images…"}
      </p>
    );
  const selected = new Set(
    planningImages(board, assets.images).map((image) => image.id),
  );
  const names = new Map(
    available.map((image) => [
      image.id,
      board.library?.[image.id]?.name || image.name,
    ]),
  );
  return (
    <section
      className="planning-images production-pane"
      aria-label="Planning images"
    >
      <div className="board-actions">
        <strong>
          Film images · {selected.size} of {assets.images.length}
        </strong>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={(e) => openLibrary(e.currentTarget)}
        >
          Choose images
        </button>
      </div>
      {!assets.images.length && (
        <small>Optional props, style guidance and opening frames.</small>
      )}
      {assets.images.length > 0 && (
        <>
          <div className="planning-strip">
            {assets.images.map((image) => (
              <label key={image.id}>
                <img
                  src={`${assets.endpoint}/${image.id}`}
                  alt={names.get(image.id) ?? image.name}
                />
                <span>
                  <input
                    type="checkbox"
                    aria-label={`Plan with ${names.get(image.id)}`}
                    checked={selected.has(image.id)}
                    onChange={(e) => {
                      const ids = new Set(selectedImageIds(board, available));
                      if (e.currentTarget.checked) ids.add(image.id);
                      else ids.delete(image.id);
                      edit({ ...board, planningImageIds: [...ids] });
                    }}
                  />
                  {names.get(image.id)}
                </span>
              </label>
            ))}
          </div>
          <p>
            The planner reads names and descriptions. Only selected images are
            available for new assignments.
          </p>
        </>
      )}
      <label className="image-permission">
        <input
          type="checkbox"
          checked={generate}
          onChange={(e) =>
            edit({ ...board, allowImageGeneration: e.currentTarget.checked })
          }
        />
        Allow automatic image generation · Create missing references with Wan
      </label>
      <p>Applies to Plan timed beats and new opening frames at render time.</p>
      {board.shots.map((shot, index) => {
        if (!shot.locked && !shot.state?.preserve) return null;
        const kept = effectiveInputs(board, shot).references.map(
          ({ role, imageId }) =>
            `${role} · ${names.get(imageId) ?? "missing image"}`,
        );
        return kept.length ? (
          <p key={shot.id}>
            Protected shot {index + 1} keeps {kept.join(", ")} even when
            deselected.
          </p>
        ) : null;
      })}
    </section>
  );
}
