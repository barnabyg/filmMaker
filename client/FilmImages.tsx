import { useLayoutEffect, useRef, useState } from "react";
import { assignmentTitle, assignmentRoles } from "./ShotReferences.tsx";
import { CheckField } from "./CheckField.tsx";
import { referenceUsage } from "./referenceUsage.ts";
import { ReplaceReference } from "./ReplaceReference.tsx";
import type { Storyboard, Shot } from "../shared/storyboard.ts";
import {
  filmImageCategories,
  generatedCard,
  imageAssignments,
  maxReferenceDetails,
  effectiveInputs,
  selectedImageIds,
  type ReferenceCard,
  type Binding,
} from "../shared/production.ts";
import { LibraryImport, type useLibraryImport } from "./LibraryImport.tsx";
import { referenceLabels, type useProjectImages } from "./ImagePicker.tsx";
import "./film-images.css";
export function FilmImages({
  galleryScroll,
  board,
  edit,
  assets,
  generated,
  selected,
  select,
  imports,
  selectShot,
  closeButton,
  close,
  shot,
  pickerRole,
  proposed = false,
  update,
}: {
  board: Storyboard;
  edit: (b: Storyboard) => void;
  galleryScroll: React.RefObject<number>;
  assets: ReturnType<typeof useProjectImages>;
  generated: ReturnType<typeof useProjectImages>["images"];
  selected: string;
  select: (s: string) => void;
  imports: ReturnType<typeof useLibraryImport>;
  selectShot: (id: string) => void;
  shot?: Shot;
  pickerRole?: Binding["role"];
  proposed?: boolean;
  update: (s: Partial<Shot>) => void;
  closeButton: React.RefObject<HTMLButtonElement | null>;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const gallery = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    dialog.current?.showModal();
    const panel = gallery.current;
    if (!panel) return;
    panel.scrollTop = galleryScroll.current;
    return () => {
      galleryScroll.current = panel.scrollTop;
    };
  }, [galleryScroll]);

  const inputs = shot && effectiveInputs(board, shot);
  const roles =
    shot && inputs ? assignmentRoles(inputs.profile, shot, board) : [];
  const target = shot ? board.shots.indexOf(shot) : -1;
  const title =
    pickerRole && target >= 0
      ? assignmentTitle(pickerRole, target)
      : "Film images";
  const conflict = (role: Binding["role"]) =>
    inputs?.references.some((r) => r.role !== role && r.imageId === selected);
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
      category: "Opening image",
      details: "",
      scenes: {},
    };
  function change(value: Partial<ReferenceCard>) {
    edit({
      ...board,
      library: { ...board.library, [selected]: { ...card, ...value } },
    });
  }
  const planning = new Set(selectedImageIds(board, assets.images));
  const usage = referenceUsage(board);
  const label = referenceLabels(board, assets.images);
  const uses = usage.get(selected) ?? [];
  const assigned = imageAssignments(board).get(selected);
  const previews = generated.filter(
    (image) =>
      !board.cast?.some((member) => member.portraitIds.includes(image.id)) &&
      !board.filmSettings?.some(({ setting }) =>
        setting.views.some((view) => view.id === image.id),
      ),
  );
  function removeImage() {
    if (
      !asset ||
      assigned ||
      !window.confirm(
        `Remove “${label(selected)}” from this film and planning? Existing takes keep their media. Save the storyboard to keep this change.`,
      )
    )
      return;
    const library = { ...board.library };
    delete library[selected];
    edit({
      ...board,
      library,
      planningImageIds: board.planningImageIds?.filter((id) => id !== selected),
      removedImageIds: [...(board.removedImageIds ?? []), selected],
    });
    select(assets.images.find((image) => image.id !== selected)?.id ?? "");
    closeButton.current?.focus();
  }
  const affected = [...new Set(uses.map(({ index }) => index))];
  return (
    <dialog
      ref={dialog}
      className="production-pane reference-library film-images"
      aria-label={title}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}
    >
      <div className="reference-heading">
        <h2>{title}</h2>
        <button type="button" ref={closeButton} onClick={close}>
          Close images
        </button>
      </div>
      <p>
        Import opening frames, props, costumes or style guides. Choose portraits
        in Cast and views in Settings. A prop can use the H3 Setting input.
      </p>
      <div className="film-image-import">
        <LibraryImport {...imports} />
      </div>
      <div className="film-image-workspace">
        <section
          ref={gallery}
          aria-label="Film image gallery"
          className="film-image-gallery"
        >
          {!pickerRole && previews.length > 0 && (
            <section aria-label="Generated previews">
              <h3>Generated previews</h3>
              <p>
                These images remain available for planning after an interrupted
                render.
              </p>
              <div className="library-grid">
                {previews.map((image) => (
                  <figure key={image.id}>
                    <img
                      src={`${assets.endpoint}/${image.id}`}
                      alt={image.name}
                    />
                    <figcaption>
                      {image.generated?.role} · {image.name}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}
          <div className="library-grid">
            {assets.images.map((i) => (
              <button
                type="button"
                key={i.id}
                aria-label={label(i.id)}
                aria-describedby={`planning-${i.id}`}
                aria-pressed={i.id === selected}
                onClick={() => select(i.id)}
              >
                <img src={`${assets.endpoint}/${i.id}`} alt="" />
                <strong>{label(i.id)}</strong>
                <small>
                  {board.library?.[i.id]?.category ??
                    generatedCard(i)?.category ??
                    "Image"}
                  {board.cast?.some((m) => m.portraitIds.includes(i.id))
                    ? " · Cast portrait"
                    : !usage.has(i.id) && " · Unused"}
                </small>
                <small id={`planning-${i.id}`}>
                  {planning.has(i.id)
                    ? "Selected for planning"
                    : "Not selected for planning"}
                </small>
                {usage.has(i.id) && (
                  <small>{`${proposed ? "Proposed for" : "Used in"} shots ${usage
                    .get(i.id)
                    ?.map(({ index }) => index + 1)
                    .join(", ")}`}</small>
                )}
              </button>
            ))}
          </div>
        </section>
        {asset ? (
          <>
            <img
              className="film-image-preview"
              src={`${assets.endpoint}/${selected}`}
              alt={card.name || asset.name}
            />
            <div className="card-fields" key={selected}>
              {!proposed && !pickerRole && (
                <ReplaceReference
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
              )}
              {asset.generated && (
                <details>
                  <summary>
                    Wan 2.2 · {asset.generated.role} · seed{" "}
                    {asset.generated.seed}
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
                    <p>
                      Assign to shot {target + 1} only. Its references will
                      override defaults.
                    </p>
                    {roles
                      .filter((role) => !pickerRole || role === pickerRole)
                      .map((role) => (
                        <button
                          type="button"
                          key={role}
                          disabled={
                            shot.locked ||
                            conflict(role) ||
                            (role === "Setting" &&
                              !!board.cast?.some((m) =>
                                m.portraitIds.includes(selected),
                              ))
                          }
                          onClick={() => assign(role)}
                        >
                          Use as {role.toLowerCase()}
                        </button>
                      ))}
                    {pickerRole && conflict(pickerRole) && (
                      <span>
                        Choose a different image for the character and setting.
                      </span>
                    )}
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
                  {filmImageCategories.map((c) => (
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
              {!proposed && !pickerRole && (
                <>
                  <button
                    type="button"
                    disabled={!!assigned || imports.uploading}
                    onClick={removeImage}
                  >
                    Remove film image
                  </button>
                  {assigned && (
                    <small>
                      Unlink or replace this image in {assigned} before removing
                      it.
                    </small>
                  )}
                </>
              )}
              <SceneChanges
                card={card}
                board={board}
                current={shot?.scene}
                change={change}
              />
              <h3>
                {proposed ? "Proposed shots" : "Shots"} using this reference
              </h3>
              {affected.length ? (
                uses.map(({ index, label }) => (
                  <div key={label}>
                    <span>{label}</span>{" "}
                    <button
                      type="button"
                      className="usage-link"
                      onClick={() => selectShot(board.shots[index].id)}
                    >
                      {proposed ? "View proposed" : "Edit"} shot {index + 1}
                    </button>
                  </div>
                ))
              ) : (
                <p className="muted">No assigned shots</p>
              )}
            </div>
          </>
        ) : (
          <p className="empty-film-image">
            Import an image to preview it and edit its details.
          </p>
        )}
      </div>
    </dialog>
  );
}

function SceneChanges({
  board,
  card,
  current,
  change,
}: {
  board: Storyboard;
  card: ReferenceCard;
  current?: string;
  change: (value: Partial<ReferenceCard>) => void;
}) {
  const choices = new Set([
    ...Object.keys(card.scenes),
    ...board.shots.flatMap((s) => (s.scene ? [s.scene] : [])),
    ...Object.keys(board.scenes ?? {}),
  ]);
  const [name, setName] = useState(
    current || Object.keys(card.scenes)[0] || "",
  );
  const scene = name.trim();
  const invalid =
    Object.hasOwn(Object.prototype, scene) || scene === "prototype";
  return (
    <>
      <label>
        Scene for changes
        <input
          list="reference-scenes"
          maxLength={255}
          placeholder="Choose or enter a scene name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <datalist id="reference-scenes">
        {[...choices].map((choice) => (
          <option key={choice} value={choice} />
        ))}
      </datalist>
      {invalid ? (
        <p role="alert">Choose another scene name.</p>
      ) : (
        scene && (
          <label>
            Changes in {scene}
            <textarea
              maxLength={maxReferenceDetails}
              value={card.scenes[scene] ?? ""}
              onChange={(e) =>
                change({ scenes: { ...card.scenes, [scene]: e.target.value } })
              }
            />
          </label>
        )
      )}
    </>
  );
}
