import { h3Profile, swapPictureLabels } from "../shared/h3.ts";
import { CheckField } from "./CheckField.tsx";
import { useState } from "react";
import {
  planningProfiles,
  type Storyboard,
  type InputScope,
  type Shot,
} from "../shared/storyboard.ts";
import {
  effectiveInputs,
  inputRoles,
  maxTriggerLength,
  type ProductionSettings,
  type Binding,
} from "../shared/production.ts";
import { openingProfile, type ImageAsset } from "../shared/opening.ts";
import { textProfile } from "../shared/types.ts";
import { api } from "./api.ts";
export type EditorScope = InputScope | `scene:${string}`;
export function InputInspector({
  board,
  shot,
  edit,
  update,
  images,
  sharedOnly = false,
  scope,
  setScope,
}: {
  board: Storyboard;
  shot: Shot;
  edit: (b: Storyboard) => void;
  update: (s: Partial<Shot>) => void;
  images: ImageAsset[];
  sharedOnly?: boolean;
  scope: EditorScope;
  setScope: (value: EditorScope) => void;
}) {
  const [files, setFiles] = useState<string[]>([]);
  const [error, setError] = useState("");
  const effective = effectiveInputs(board, shot);
  const assignedScene = shot.scene || "";
  const scene = scope.startsWith("scene:") ? scope.slice(6) : assignedScene;
  const active = scope.startsWith("scene:")
    ? "scene"
    : sharedOnly
      ? "project"
      : scope === "scene" && !scene
        ? "shot"
        : scope;
  const settings =
    active === "project"
      ? (board.defaults ?? {})
      : active === "scene"
        ? (board.scenes?.[scene] ?? {})
        : (shot.inputs ?? {});
  const profile = active === "shot" ? shot.profile : (settings.profile ?? "");
  const inherited =
    active === "project"
      ? textProfile.id
      : active === "scene"
        ? board.defaults?.profile || textProfile.id
        : board.scenes?.[scene]?.profile ||
          board.defaults?.profile ||
          textProfile.id;
  const selectedProfile = profile || inherited;
  function change(p: Partial<ProductionSettings>) {
    const next = { ...settings, ...p };
    if (active === "project") edit({ ...board, defaults: next });
    else if (active === "scene")
      edit({ ...board, scenes: { ...board.scenes, [scene]: next } });
    else
      update(
        p.profile !== undefined ? { profile: p.profile } : { inputs: next },
      );
  }
  const affected = board.shots.flatMap((current, index) => {
    if (
      active === "shot" ||
      current.inputs?.references ||
      current.openingImageId
    )
      return [];
    if (
      active === "scene"
        ? current.scene !== scene
        : board.scenes?.[current.scene ?? ""]?.references
    )
      return [];
    return [{ number: index + 1, locked: current.locked }];
  });
  const protectedReferences = affected.some((s) => s.locked);
  const references = settings.references ?? [];
  function reverseInputs() {
    const next = { ...settings, references: [...references].reverse() };
    const reorder = (current: Shot) =>
      effectiveInputs(board, current).profile === h3Profile.id
        ? {
            ...current,
            prompt: swapPictureLabels(current.prompt, references.length),
          }
        : current;
    if (active === "shot") {
      update({ inputs: next, prompt: reorder(shot).prompt });
      return;
    }
    const inheritedBy = new Set(affected.map((s) => s.number));
    edit({
      ...board,
      ...(active === "project"
        ? { defaults: next }
        : { scenes: { ...board.scenes, [scene]: next } }),
      shots: board.shots.map((s, i) =>
        inheritedBy.has(i + 1) ? reorder(s) : s,
      ),
    });
  }
  const loras = settings.loras ?? [];
  const names = (id: string) =>
    board.library?.[id]?.name ||
    images.find((i) => i.id === id)?.name ||
    "Missing reference";
  const inheritedSettings = effectiveInputs(
    active === "project"
      ? { ...board, defaults: {}, scenes: {} }
      : active === "scene"
        ? { ...board, scenes: {} }
        : board,
    { ...shot, cast: undefined, profile: "", inputs: {} },
  );
  return (
    <div className="input-editor">
      {!sharedOnly && (
        <>
          <label>
            Scene name
            <input
              maxLength={100}
              value={assignedScene}
              list="scene-list"
              onChange={(e) => update({ scene: e.target.value })}
            />
          </label>
          <datalist id="scene-list">
            {Object.keys(board.scenes ?? {}).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </datalist>
        </>
      )}
      {(!sharedOnly || Object.keys(board.scenes ?? {}).length > 0) && (
        <label>
          Edit settings for
          <select
            value={scope.startsWith("scene:") ? scope : active}
            onChange={(e) => setScope(e.target.value as EditorScope)}
          >
            <option value="project">Project defaults</option>
            {!sharedOnly && (
              <>
                <option value="scene" disabled={!assignedScene}>
                  Scene · {assignedScene || "assign a scene"}
                </option>
                <option value="shot">Selected shot</option>
              </>
            )}
            {Object.keys(board.scenes ?? {})
              .filter(
                (name) => name !== assignedScene || scope === `scene:${name}`,
              )
              .map((name) => (
                <option key={name} value={`scene:${name}`}>
                  Scene · {name}
                </option>
              ))}
          </select>
        </label>
      )}
      <CheckField
        field="profile"
        label={
          active === "shot"
            ? "Planned workflow"
            : active === "project"
              ? "Project workflow"
              : "Scene workflow"
        }
      >
        <select
          value={profile}
          onChange={(e) => change({ profile: e.target.value })}
        >
          <option value="">
            {active === "project"
              ? "Automatic planning · Wan text for manual shots"
              : `Inherit · ${planningProfiles.find((p) => p.id === inherited)?.name}`}
          </option>
          {planningProfiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </CheckField>
      {affected.length > 0 && (
        <small>
          Reference changes affect {affected.length === 1 ? "shot" : "shots"}{" "}
          {affected
            .map((s) => s.number + (s.locked ? " (locked)" : ""))
            .join(", ")}
          .
          {protectedReferences &&
            " Unlock affected shots before changing defaults."}
        </small>
      )}
      <CheckField field="references" label="Reference overrides">
        <select
          disabled={protectedReferences}
          value={settings.references === undefined ? "inherit" : "custom"}
          onChange={(e) =>
            change({
              references:
                e.target.value === "inherit"
                  ? undefined
                  : [...inheritedSettings.references],
            })
          }
        >
          <option value="inherit">Inherit references</option>
          <option value="custom">Choose or omit references</option>
        </select>
      </CheckField>
      {settings.references !== undefined && (
        <>
          {([...inputRoles, "Character 2"] as const).map((label) => {
            if (
              label === "Character 2" &&
              !references.some((r) => r.role === "Character")
            )
              return null;
            const role = label === "Character 2" ? "Character" : label;
            const slot = references.filter((r) => r.role === role)[
              label === "Character 2" ? 1 : 0
            ];
            return (
              <CheckField
                key={label}
                field={`reference-${label.replace(" ", "-")}`}
                label={`${label} input`}
              >
                <select
                  disabled={protectedReferences}
                  value={slot?.imageId ?? ""}
                  onChange={(e) => {
                    const next = references.filter((r) => r !== slot);
                    const item: Binding = { role, imageId: e.target.value };
                    const i = references.indexOf(slot);
                    if (item.imageId)
                      next.splice(i < 0 ? next.length : i, 0, item);
                    change({ references: next });
                  }}
                >
                  <option value="">None</option>
                  {images.map((i) => (
                    <option key={i.id} value={i.id}>
                      {names(i.id)}
                    </option>
                  ))}
                </select>
              </CheckField>
            );
          })}
          {references.length >= 2 && (
            <button
              type="button"
              disabled={protectedReferences}
              onClick={reverseInputs}
            >
              Reverse input order
            </button>
          )}
        </>
      )}
      <CheckField field="loras" label="LoRA overrides">
        <select
          value={settings.loras === undefined ? "inherit" : "custom"}
          onChange={(e) =>
            change({
              loras:
                e.target.value === "inherit"
                  ? undefined
                  : [...inheritedSettings.loras],
            })
          }
        >
          <option value="inherit">Inherit LoRAs</option>
          <option value="custom">Choose or omit LoRAs</option>
        </select>
      </CheckField>
      {settings.loras !== undefined && (
        <>
          {loras.map((l, i) => (
            <div className="lora-binding" key={l.id ?? l.file}>
              <CheckField field={`lora-${i}-file`} label="Installed LoRA file">
                <input
                  list="installed-loras"
                  value={l.file}
                  onChange={(e) =>
                    change({
                      loras: loras.map((v, j) =>
                        i === j ? { ...v, file: e.target.value } : v,
                      ),
                    })
                  }
                />
              </CheckField>
              <CheckField
                field={`lora-${i}-profile`}
                label="Compatible workflow"
              >
                <select
                  value={l.profile || ""}
                  onChange={(e) =>
                    change({
                      loras: loras.map((v, j) =>
                        i === j ? { ...v, profile: e.target.value } : v,
                      ),
                    })
                  }
                >
                  <option value="">Unknown · verify before rendering</option>
                  {[textProfile, openingProfile].map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </CheckField>
              <CheckField field={`lora-${i}-stage`} label="Noise stage">
                <select
                  value={l.stage}
                  onChange={(e) =>
                    change({
                      loras: loras.map((v, j) =>
                        i === j
                          ? { ...v, stage: e.target.value as "high" | "low" }
                          : v,
                      ),
                    })
                  }
                >
                  <option value="high">High</option>
                  <option value="low">Low</option>
                </select>
              </CheckField>
              <CheckField field={`lora-${i}-strength`} label="Strength">
                <input
                  type="number"
                  step=".05"
                  min="0"
                  max="2"
                  value={l.strength}
                  onChange={(e) =>
                    change({
                      loras: loras.map((v, j) =>
                        i === j
                          ? { ...v, strength: Number(e.target.value) }
                          : v,
                      ),
                    })
                  }
                />
              </CheckField>
              <CheckField field={`lora-${i}-triggers`} label="Trigger words">
                <input
                  maxLength={maxTriggerLength}
                  value={l.triggers || ""}
                  onChange={(e) =>
                    change({
                      loras: loras.map((v, j) =>
                        i === j ? { ...v, triggers: e.target.value } : v,
                      ),
                    })
                  }
                />
              </CheckField>
              <button
                type="button"
                onClick={() =>
                  change({ loras: loras.filter((_, j) => j !== i) })
                }
              >
                Remove LoRA
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={async () => {
              try {
                setFiles(await api<string[]>("/api/installed-loras"));
                setError("");
              } catch (e) {
                setError(String(e));
              }
              change({
                loras: [
                  ...loras,
                  {
                    id: crypto.randomUUID(),
                    file: "",
                    stage: "high",
                    strength: 1,
                    profile: "",
                    triggers: "",
                  },
                ],
              });
            }}
          >
            Register installed LoRA
          </button>
          <datalist id="installed-loras">
            {files.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
          {selectedProfile === openingProfile.id && (
            <button
              type="button"
              onClick={() =>
                change({
                  loras: [
                    ...loras.filter(
                      (l) =>
                        !openingProfile.loras.some((a) => a.file === l.file),
                    ),
                    ...openingProfile.loras.map((l) => ({
                      ...l,
                      strength: 1,
                      profile: openingProfile.id,
                      triggers: "",
                    })),
                  ],
                })
              }
            >
              Use LightX2V pair
            </button>
          )}
          {error && <p role="alert">{error}</p>}
        </>
      )}
      {!sharedOnly && (
        <div className="effective-inputs">
          <h3>Resolved shot inputs</h3>
          <p>{effective.profile}</p>
          {effective.references.length ? (
            effective.references.map((r, i) => (
              <p key={r.imageId}>
                {i + 1} · {r.role} · {names(r.imageId)}
              </p>
            ))
          ) : (
            <p>
              {effective.profile === openingProfile.id && !shot.continuation
                ? "Opening image will be generated from the shot prompt."
                : "No reference images"}
            </p>
          )}
          {effective.loras.length ? (
            effective.loras.map((l) => (
              <p key={l.id ?? l.file}>
                {l.file} · {l.stage} · {l.strength}
                {l.triggers && (
                  <>
                    {" "}
                    · {l.triggers}{" "}
                    <button
                      type="button"
                      onClick={() =>
                        update({
                          prompt: `${shot.prompt} ${l.triggers}`.trim(),
                        })
                      }
                    >
                      Insert trigger words
                    </button>
                  </>
                )}
              </p>
            ))
          ) : (
            <p>No LoRAs</p>
          )}
        </div>
      )}
    </div>
  );
}
