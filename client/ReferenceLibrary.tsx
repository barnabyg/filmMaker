import { h3Profile } from "../shared/h3.ts";
import { flushSync } from "react-dom";
import { useLayoutEffect, useRef, useState } from "react";
import { assignmentTitle, assignmentRoles } from "./ShotReferences.tsx";
import { CheckField } from "./CheckField.tsx";
import { CreateImage } from "./CreateImage.tsx";
import { referenceUsage } from "./referenceUsage.ts";
import { ReplaceReference } from "./ReplaceReference.tsx";
import type { Storyboard, Shot } from "../shared/storyboard.ts";
import {
  categories,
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
export function ReferenceLibrary({
  createMember,
  endpoint,
  board,
  edit,
  assets,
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
  createMember: (portrait: string) => void;
  endpoint: string;
  board: Storyboard;
  edit: (b: Storyboard) => void;
  assets: ReturnType<typeof useProjectImages>;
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
  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);

  const nameField = useRef<HTMLInputElement>(null);
  const canCreate =
    !board.defaults?.profile ||
    board.defaults.profile === h3Profile.id ||
    board.shots.some((s) => effectiveInputs(board, s).profile === h3Profile.id);
  const inputs = shot && effectiveInputs(board, shot);
  const roles = shot && inputs ? assignmentRoles(inputs.profile, shot) : [];
  const target = shot ? board.shots.indexOf(shot) : -1;
  const title =
    pickerRole && target >= 0
      ? assignmentTitle(pickerRole, target)
      : "Reference library";
  const conflict = (role: Binding["role"]) =>
    inputs?.references.some((r) => r.role !== role && r.imageId === selected);
  function assign(role: Binding["role"]) {
    if (!shot || shot.locked || !inputs) return;
    const references = inputs.references.filter(
      (r) =>
        roles.includes(r.role) &&
        !(inputs.derivedPortrait && r.role === "Character"),
    );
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
  const planning = new Set(selectedImageIds(board, assets.images));
  const usage = referenceUsage(board);
  const label = referenceLabels(board, assets.images);
  const uses = usage.get(selected) ?? [];
  const assigned = imageAssignments(board).get(selected);
  function removeImage() {
    if (
      !asset ||
      assigned ||
      !window.confirm(
        `Remove “${label(selected)}” from the reference library and planning? Existing takes keep their media. Save the storyboard to keep this change.`,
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
      className="production-pane reference-library"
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
          Close library
        </button>
      </div>
      <p>
        The planner reads names, persistent details and scene changes.
        Categories organise images. Assign a shot role to send the renderer an
        opening frame, character or setting.
      </p>
      <LibraryImport {...imports} />
      {!shot && pickerRole === "Setting" && (
        <p>Import a location above or generate a setting below.</p>
      )}
      {canCreate && (
        <CreateImage
          startSetting={!shot && pickerRole === "Setting"}
          endpoint={endpoint}
          brief={board.brief}
          created={(image) => {
            flushSync(() => {
              assets.onImport(image);
              select(image.id);
              if (!shot && pickerRole === "Setting" && board.planningImageIds)
                edit({
                  ...board,
                  planningImageIds: [...board.planningImageIds, image.id],
                });
            });
            nameField.current?.select();
          }}
        />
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
      {asset && (
        <div className="card-fields" key={selected}>
          <img
            className="opening-preview"
            src={`${assets.endpoint}/${selected}`}
            alt={card.name || asset.name}
          />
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
                <p>
                  Assign to shot {target + 1} only. Its references will override
                  defaults.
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
              ref={nameField}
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
          {!proposed && !pickerRole && (
            <button type="button" onClick={() => createMember(selected)}>
              Create cast member
            </button>
          )}
          {!proposed && !pickerRole && (
            <>
              <button
                type="button"
                disabled={!!assigned || imports.uploading}
                onClick={removeImage}
              >
                Remove image from library
              </button>
              {assigned && (
                <small>
                  Unlink or replace this image in {assigned} before removing it.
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
          <h3>{proposed ? "Proposed shots" : "Shots"} using this reference</h3>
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
      )}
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
