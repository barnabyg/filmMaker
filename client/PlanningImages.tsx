import type { Storyboard } from "../shared/storyboard.ts";
import { h3Profile } from "../shared/h3.ts";
import {
  automaticImages,
  effectiveInputs,
  planningImages,
} from "../shared/production.ts";
import type { useProjectImages } from "./ImagePicker.tsx";

export function PlanningImages({
  board,
  assets,
  edit,
  openLibrary,
}: {
  board: Storyboard;
  assets: ReturnType<typeof useProjectImages>;
  edit: (board: Storyboard) => void;
  openLibrary: (button: HTMLButtonElement, role?: "Setting") => void;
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
    assets.images.map((image) => [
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
          Selected for planning · {selected.size} of {assets.images.length} in
          library
        </strong>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={(e) => openLibrary(e.currentTarget)}
        >
          Choose images
        </button>
        {(!board.defaults?.profile ||
          board.defaults.profile === h3Profile.id) && (
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={(e) => openLibrary(e.currentTarget, "Setting")}
          >
            Add setting
          </button>
        )}
      </div>
      {assets.images.length > 0 && (
        <>
          <div className="planning-strip">
            {assets.images.map((image) => (
              <label key={image.id}>
                <img src={`${assets.endpoint}/${image.id}`} alt="" />
                <span>
                  <input
                    type="checkbox"
                    aria-label={`Plan with ${names.get(image.id)}`}
                    checked={selected.has(image.id)}
                    onChange={(e) => {
                      if (e.currentTarget.checked) selected.add(image.id);
                      else selected.delete(image.id);
                      edit({ ...board, planningImageIds: [...selected] });
                    }}
                  />
                  {names.get(image.id)}
                </span>
              </label>
            ))}
          </div>
          <p>
            The planner reads names and descriptions. Only selected images are
            available for new assignments, including timed beats and first cuts.
          </p>
        </>
      )}
      <label className="image-permission">
        <input
          type="checkbox"
          checked={automaticImages(board, assets.images)}
          onChange={(e) =>
            edit({ ...board, allowImageGeneration: e.currentTarget.checked })
          }
        />
        Allow automatic image generation · Create missing references with Wan
      </label>
      <p>
        Applies to Plan timed beats, first cuts and new opening frames at render
        time. Plan shots never generates images.
      </p>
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
