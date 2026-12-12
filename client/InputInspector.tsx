import { useState } from "react";
import {
  planningProfiles,
  type Storyboard,
  type Shot,
} from "../shared/storyboard.ts";
import {
  effectiveInputs,
  inputRoles,
  type ProductionSettings,
  type Binding,
} from "../shared/production.ts";
import { openingProfile, type ImageAsset } from "../shared/opening.ts";
import { textProfile } from "../shared/types.ts";
import { api } from "./api.ts";
export function InputInspector({
  board,
  shot,
  edit,
  update,
  images,
  projectOnly = false,
}: {
  board: Storyboard;
  shot: Shot;
  edit: (b: Storyboard) => void;
  update: (s: Partial<Shot>) => void;
  images: ImageAsset[];
  projectOnly?: boolean;
}) {
  const [scope, setScope] = useState("shot");
  const [files, setFiles] = useState<string[]>([]);
  const [error, setError] = useState("");
  const effective = effectiveInputs(board, shot);
  const scene = shot.scene || "";
  const active = projectOnly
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
  const references = settings.references ?? [];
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
    { ...shot, profile: "", inputs: {} },
  );
  return (
    <div className="input-editor">
      {!projectOnly && (
        <>
          <label>
            Scene name
            <input
              maxLength={100}
              value={scene}
              list="scene-list"
              onChange={(e) => update({ scene: e.target.value })}
            />
          </label>
          <datalist id="scene-list">
            {Object.keys(board.scenes ?? {}).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </datalist>
          <label>
            Edit settings for
            <select value={active} onChange={(e) => setScope(e.target.value)}>
              <option value="project">Project defaults</option>
              <option value="scene" disabled={!scene}>
                Scene · {scene || "assign a scene"}
              </option>
              <option value="shot">Selected shot</option>
            </select>
          </label>
        </>
      )}
      <label>
        {active === "shot"
          ? "Planned workflow"
          : active === "project"
            ? "Project workflow"
            : "Scene workflow"}
        <select
          value={profile}
          onChange={(e) => change({ profile: e.target.value })}
        >
          <option value="">
            Inherit · {planningProfiles.find((p) => p.id === inherited)?.name}
          </option>
          {planningProfiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Reference overrides
        <select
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
      </label>
      {settings.references !== undefined && (
        <>
          {inputRoles.map((role) => (
            <label key={role}>
              {role} input
              <select
                value={references.find((r) => r.role === role)?.imageId ?? ""}
                onChange={(e) => {
                  const next = references.filter((r) => r.role !== role);
                  const item: Binding = { role, imageId: e.target.value };
                  const i = references.findIndex((r) => r.role === role);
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
            </label>
          ))}
          {references.length > 1 && (
            <button
              type="button"
              onClick={() => change({ references: [...references].reverse() })}
            >
              Reverse input order
            </button>
          )}
        </>
      )}
      <label>
        LoRA overrides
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
      </label>
      {settings.loras !== undefined && (
        <>
          {loras.map((l, i) => (
            <div className="lora-binding" key={l.id ?? l.file}>
              <label>
                Installed LoRA file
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
              </label>
              <label>
                Compatible workflow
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
              </label>
              <label>
                Noise stage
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
              </label>
              <label>
                Strength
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
              </label>
              <label>
                Trigger words
                <input
                  value={l.triggers || ""}
                  onChange={(e) =>
                    change({
                      loras: loras.map((v, j) =>
                        i === j ? { ...v, triggers: e.target.value } : v,
                      ),
                    })
                  }
                />
              </label>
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
      {!projectOnly && (
        <div className="effective-inputs">
          <h3>Resolved shot inputs</h3>
          <p>{effective.profile}</p>
          {effective.references.length ? (
            effective.references.map((r, i) => (
              <p key={r.role}>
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
