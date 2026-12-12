import { CheckField } from "./CheckField.tsx";
import type { Storyboard, Shot } from "../shared/storyboard.ts";
import {
  categories,
  maxReferenceDetails,
  effectiveInputs,
  type ReferenceCard,
} from "../shared/production.ts";
import { ImagePicker, type useProjectImages } from "./ImagePicker.tsx";
export function ReferenceLibrary({
  board,
  edit,
  assets,
  selected,
  select,
  onError,
  selectShot,
  scene,
}: {
  board: Storyboard;
  edit: (b: Storyboard) => void;
  assets: ReturnType<typeof useProjectImages>;
  selected: string;
  select: (s: string) => void;
  onError: (s: string) => void;
  selectShot: (id: string) => void;
  scene: string;
}) {
  const asset = assets.images.find((i) => i.id === selected);
  const card: ReferenceCard = board.library?.[selected] ?? {
    name: asset?.name ?? "",
    category: "Character",
    details: "",
    scenes: {},
  };
  function change(value: Partial<ReferenceCard>) {
    edit({
      ...board,
      library: { ...board.library, [selected]: { ...card, ...value } },
    });
  }
  function uses(s: Shot) {
    return effectiveInputs(board, s).references.some(
      (r) => r.imageId === selected,
    );
  }
  return (
    <aside
      className="production-pane reference-library"
      aria-label="Reference library"
    >
      <h2>Reference library</h2>
      <div className="library-import">
        <ImagePicker
          {...assets}
          onError={onError}
          selected=""
          onSelect={(id) => {
            if (id) select(id);
          }}
          importLabel="Import reference"
          selectionLabel="Browse imported images"
          previewLabel="Imported reference"
        />
      </div>
      <div className="library-grid">
        {assets.images.map((i) => (
          <button
            type="button"
            key={i.id}
            aria-label={board.library?.[i.id]?.name || i.name}
            aria-pressed={i.id === selected}
            onClick={() => select(i.id)}
          >
            <img src={`${assets.endpoint}/${i.id}`} alt="" />
            <strong>{board.library?.[i.id]?.name || i.name}</strong>
            <small>{board.library?.[i.id]?.category ?? "Image"}</small>
          </button>
        ))}
      </div>
      {asset && (
        <div className="card-fields">
          <label>
            Reference name
            <input
              value={card.name}
              maxLength={255}
              onChange={(e) => change({ name: e.target.value })}
            />
          </label>
          <label>
            Reference category
            <select
              value={card.category}
              onChange={(e) =>
                change({
                  category: e.target.value as ReferenceCard["category"],
                })
              }
            >
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <CheckField
            field={`card-${selected}-details`}
            label="Persistent details"
          >
            <textarea
              maxLength={maxReferenceDetails}
              value={card.details}
              onChange={(e) => change({ details: e.target.value })}
            />
          </CheckField>
          {scene && (
            <label>
              Changes in {scene}
              <textarea
                maxLength={maxReferenceDetails}
                value={card.scenes[scene] ?? ""}
                onChange={(e) =>
                  change({
                    scenes: { ...card.scenes, [scene]: e.target.value },
                  })
                }
              />
            </label>
          )}
          <h3>Shots using this reference</h3>
          {board.shots.some(uses) ? (
            board.shots.map(
              (s, i) =>
                uses(s) && (
                  <button
                    type="button"
                    className="usage-link"
                    key={s.id}
                    onClick={() => selectShot(s.id)}
                  >
                    Edit shot {i + 1}
                  </button>
                ),
            )
          ) : (
            <p className="muted">No assigned shots</p>
          )}
        </div>
      )}
    </aside>
  );
}
