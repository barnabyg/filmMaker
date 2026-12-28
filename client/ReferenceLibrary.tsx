import { h3Profile } from "../shared/h3.ts";
import { openingProfile } from "../shared/opening.ts";
import { CheckField } from "./CheckField.tsx";
import { ReplaceReference } from "./ReplaceReference.tsx";
import type { Storyboard, Shot } from "../shared/storyboard.ts";
import {
  categories,
  generatedCard,
  maxReferenceDetails,
  effectiveInputs,
  type ReferenceCard,
  type Binding,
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
  closeButton,
  close,
  shot,
  update,
}: {
  board: Storyboard;
  edit: (b: Storyboard) => void;
  assets: ReturnType<typeof useProjectImages>;
  selected: string;
  select: (s: string) => void;
  onError: (s: string) => void;
  selectShot: (id: string) => void;
  shot?: Shot;
  update: (s: Partial<Shot>) => void;
  closeButton: React.RefObject<HTMLButtonElement | null>;
  close: () => void;
}) {
  const scene = shot?.scene;
  const inputs = shot && effectiveInputs(board, shot);
  const roles: readonly Binding["role"][] =
    inputs?.profile === openingProfile.id && !shot?.continuation
      ? (["Opening image"] as const)
      : inputs?.profile === h3Profile.id
        ? h3Profile.roles
        : [];
  function assign(role: Binding["role"]) {
    if (!shot || shot.locked || !inputs) return;
    const references = inputs.references.filter((r) => roles.includes(r.role));
    const index = references.findIndex((r) => r.role === role);
    const binding = { role, imageId: selected };
    if (index < 0) references.push(binding);
    else references[index] = binding;
    update({ inputs: { ...shot.inputs, references } });
    close();
  }
  const asset = assets.images.find((i) => i.id === selected);
  const card: ReferenceCard = board.library?.[selected] ??
    (asset && generatedCard(asset)) ?? {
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
  const affected = board.shots.flatMap((s, index) =>
    effectiveInputs(board, s).references.some((r) => r.imageId === selected)
      ? [index]
      : [],
  );
  return (
    <aside
      className="production-pane reference-library"
      aria-label="Reference library"
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          !event.currentTarget.querySelector("dialog[open]")
        )
          close();
      }}
    >
      <div className="reference-heading">
        <h2>Reference library</h2>
        <button type="button" ref={closeButton} onClick={close}>
          Close library
        </button>
      </div>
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
            <small>
              {board.library?.[i.id]?.category ??
                generatedCard(i)?.category ??
                "Image"}
            </small>
          </button>
        ))}
      </div>
      {asset && (
        <div className="card-fields">
          <ReplaceReference
            key={selected}
            board={board}
            assets={assets}
            original={selected}
            affected={affected}
            apply={(next, id) => {
              edit(next);
              select(id);
              closeButton.current?.focus();
            }}
          />
          {asset.generated && (
            <details>
              <summary>
                Wan 2.2 · {asset.generated.role} · seed {asset.generated.seed}
              </summary>
              <p>
                {asset.generated.profile} · {asset.generated.width} ×{" "}
                {asset.generated.height}
              </p>
              <p>{asset.generated.prompt}</p>
            </details>
          )}
          {shot &&
            inputs &&
            (roles.length ? (
              <div className="board-actions">
                {roles.map((role) => (
                  <button
                    type="button"
                    key={role}
                    disabled={shot.locked}
                    onClick={() => assign(role)}
                  >
                    Use as {role.toLowerCase()}
                  </button>
                ))}
                {shot.locked && (
                  <span>Unlock the shot to assign a reference.</span>
                )}
              </div>
            ) : (
              <p>
                {shot.continuation
                  ? "The continuation uses its source frame."
                  : "Choose Wan opening or MiniMax H3 in Advanced shot inputs to assign a reference."}
              </p>
            ))}
          <label>
            Reference name
            <input
              id="reference-name"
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
          {affected.length ? (
            affected.map((index) => (
              <button
                type="button"
                className="usage-link"
                key={board.shots[index].id}
                onClick={() => selectShot(board.shots[index].id)}
              >
                Edit shot {index + 1}
              </button>
            ))
          ) : (
            <p className="muted">No assigned shots</p>
          )}
        </div>
      )}
    </aside>
  );
}
