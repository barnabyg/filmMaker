import { useEffect, useRef, useState } from "react";
import type { Storyboard } from "../shared/storyboard.ts";
import { ImagePicker, type useProjectImages } from "./ImagePicker.tsx";

function referenceGroups(board: Storyboard) {
  return [
    board.defaults,
    ...Object.values(board.scenes ?? {}),
    ...board.shots.map((s) => s.inputs),
  ].flatMap((s) => (s?.references ? [s.references] : []));
}

function replaceImage(
  board: Storyboard,
  from: string,
  to: string,
  affected: number[],
) {
  const next = structuredClone(board);
  for (const references of referenceGroups(next)) {
    for (const binding of references) {
      if (binding.imageId === from) binding.imageId = to;
    }
  }
  for (const member of next.cast ?? []) {
    if (!member.portraitIds.includes(from)) continue;
    member.portraitIds = [
      ...new Set(member.portraitIds.map((id) => (id === from ? to : id))),
    ];
    if (member.defaultPortraitId === from) member.defaultPortraitId = to;
  }
  for (const shot of next.shots)
    for (const link of shot.cast ?? [])
      if (link.portraitId === from) link.portraitId = to;
  for (const index of affected) {
    const shot = next.shots[index];
    if (shot.openingImageId === from) shot.openingImageId = to;
    if (shot.state) shot.state.preserve = true;
  }
  return next;
}

interface ReplacementProps {
  board: Storyboard;
  assets: ReturnType<typeof useProjectImages>;
  original: string;
  affected: number[];
  apply: (next: Storyboard, id: string) => void;
}

export function ReplaceReference(props: ReplacementProps) {
  const [open, setOpen] = useState(false);
  const { board, original, affected } = props;
  if (
    board.cast?.some((m) => m.character && m.portraitIds.includes(original)) ||
    board.filmSettings?.some((item) =>
      item.setting.views.some((v) => v.id === original),
    )
  )
    return null;
  if (
    !affected.length &&
    !referenceGroups(board).some((refs) =>
      refs.some((r) => r.imageId === original),
    )
  )
    return null;
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Replace image everywhere
      </button>
      {open && <ReplacementDialog {...props} close={() => setOpen(false)} />}
    </>
  );
}

function ReplacementDialog({
  board,
  assets,
  original,
  affected,
  apply,
  close,
}: ReplacementProps & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const [replacement, choose] = useState("");
  const [error, setError] = useState("");
  const locked = affected.filter((index) => board.shots[index].locked);
  const images = assets.images.map((image) => ({
    ...image,
    name: board.library?.[image.id]?.name || image.name,
  }));
  const conflict = referenceGroups(board).some(
    (refs) =>
      refs.some((r) => r.imageId === original) &&
      refs.some((r) => r.imageId === replacement),
  );
  return (
    <dialog
      className="shot-options replace-reference"
      ref={dialog}
      aria-label="Replace image everywhere"
      onClose={close}
    >
      <div className="card-fields">
        <h2>Replace image everywhere</h2>
        <p>
          {affected.length} {affected.length === 1 ? "shot" : "shots"} affected.
          Matching project and scene defaults will also change.
        </p>
        <div>
          <strong>
            Original · {images.find((i) => i.id === original)?.name}
          </strong>
          <img
            className="opening-preview"
            alt="Original reference"
            src={`${assets.endpoint}/${original}`}
          />
        </div>
        {locked.length ? (
          <p role="alert">
            Unlock {locked.length === 1 ? "shot" : "shots"}{" "}
            {locked.map((index) => index + 1).join(", ")} before replacing this
            image.
          </p>
        ) : (
          <>
            <ImagePicker
              {...assets}
              images={images.filter((i) => i.id !== original)}
              selected={replacement}
              onSelect={choose}
              onError={setError}
              importLabel="Upload replacement"
              selectionLabel="Replacement from library"
              previewLabel="Replacement reference"
            />
            {error && <p role="alert">{error}</p>}
            {conflict && (
              <p role="alert">
                This image already fills another role in the same inputs. Choose
                a different image.
              </p>
            )}
            <p>
              Save the storyboard, then choose Render final now to render all
              shots again.
            </p>
          </>
        )}
        <div className="board-actions">
          <button type="button" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button
            type="button"
            disabled={
              !replacement ||
              replacement === original ||
              !!locked.length ||
              conflict
            }
            onClick={() => {
              dialog.current?.close();
              apply(
                replaceImage(board, original, replacement, affected),
                replacement,
              );
            }}
          >
            Apply replacement
          </button>
        </div>
      </div>
    </dialog>
  );
}
