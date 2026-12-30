import { useRef, useState } from "react";
import {
  h3Profile,
  type ReferenceRole,
  type TakeReference,
} from "../shared/h3.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import {
  defaultReferenceQuality,
  referencePresets,
} from "../shared/opening.ts";
import type { useProjectImages } from "./ImagePicker.tsx";
import { api } from "./api.ts";

export function ReferenceCreator({
  board,
  assets,
  endpoint,
  edit,
  creating,
  drafting,
  setOperation,
}: {
  board: Storyboard;
  assets: ReturnType<typeof useProjectImages>;
  endpoint: string;
  edit: (board: Storyboard) => void;
  creating: boolean;
  drafting: boolean;
  setOperation: (operation: "drafting" | "references" | "idle") => void;
}) {
  const generateButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [quality, setQuality] = useState<string>(defaultReferenceQuality);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<ReferenceRole>();
  const [prompts, setPrompts] = useState<
    Partial<Record<ReferenceRole, string>>
  >({});
  const [completed, setCompleted] = useState<TakeReference[]>([]);
  const existing = assets.images.length === 1 ? assets.images[0] : undefined;
  const assigned = board.defaults?.references?.find(
    (r) => r.imageId === existing?.id,
  )?.role;
  const existingRole =
    selected ??
    (assigned === "Setting" || assigned === "Character"
      ? assigned
      : existing && board.library?.[existing.id]?.category === "Location"
        ? "Setting"
        : "Character");
  const missing = h3Profile.roles.filter(
    (role) => !existing || role !== existingRole,
  );
  const { scenario, style } = board.brief;
  async function draft() {
    setOperation("drafting");
    setError("");
    try {
      const result = await api<Partial<Record<ReferenceRole, string>>>(
        `${endpoint}/reference-prompts`,
        { scenario, style, roles: missing },
      );
      generateButton.current?.scrollIntoView({ block: "nearest" });
      setPrompts((current) => ({ ...current, ...result }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setOperation("idle");
    }
  }
  async function create() {
    setOperation("references");
    setError("");
    try {
      const result = await api<{ created: TakeReference[]; error: string }>(
        `${endpoint}/references`,
        {
          quality,
          removedImageIds: board.removedImageIds,
          ...Object.fromEntries(missing.map((role) => [role, prompts[role]])),
        },
      );
      setError(result.error);
      if (!result.created.length) return;
      const library = { ...board.library };
      const pair = [...result.created];
      if (existing) pair.push({ role: existingRole, image: existing });
      for (const { role, image } of result.created) {
        assets.onImport(image);
        library[image.id] = {
          name: image.name,
          category: role === "Setting" ? "Location" : "Character",
          details: prompts[role]?.trim() ?? "",
          scenes: {},
        };
      }
      const references = h3Profile.roles.flatMap((role) => {
        const match = pair.find((r) => r.role === role);
        return match ? [{ role, imageId: match.image.id }] : [];
      });
      const portrait = pair.find((item) => item.role === "Character")?.image;
      const cast = [...(board.cast ?? [])];
      if (portrait && !cast.some((m) => m.portraitIds.includes(portrait.id))) {
        let name = portrait.name;
        for (
          let i = 2;
          cast.some((m) => m.name.toLowerCase() === name.toLowerCase());
          i++
        )
          name = `${portrait.name} ${i}`;
        cast.push({
          id: crypto.randomUUID(),
          name,
          appearance: "",
          costume: "",
          portraitIds: [portrait.id],
          defaultPortraitId: portrait.id,
        });
      }
      edit({
        ...board,
        cast,
        library,
        ...(!board.shots.length &&
          references.length === 2 && {
            defaults: {
              ...board.defaults,
              references: references.filter((r) => r.role !== "Character"),
            },
          }),
      });
      setSelected(undefined);
      if (pair.length === 2)
        setCompleted(pair.sort((a, b) => a.role.localeCompare(b.role)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setOperation("idle");
    }
  }
  if (assets.images.length >= 2 && !completed.length) return null;
  return (
    <section
      className="production-pane reference-creator"
      aria-label="MiniMax H3 references"
    >
      {completed.length ? (
        <>
          <h2>References ready for MiniMax H3</h2>
          <div className="shot-fields">
            {completed.map(({ role, image }) => (
              <div key={role}>
                <img
                  alt={`${role} reference`}
                  src={`${assets.endpoint}/${image.id}`}
                />
                {role}
              </div>
            ))}
          </div>
          <p>
            Images saved in the library.{" "}
            {!error && "Choose either planning method to continue."}
          </p>
        </>
      ) : (
        <>
          <div className="reference-heading">
            <h2>MiniMax H3 references</h2>
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? "Hide reference prompts" : "Create missing references"}
            </button>
          </div>
          {!open ? (
            <p>
              Import a character and a setting in References or create the
              missing {existing ? "image" : "images"} with Wan 2.2.
            </p>
          ) : (
            <>
              {existing && (
                <label>
                  Use {board.library?.[existing.id]?.name || existing.name} as
                  <select
                    value={existingRole}
                    onChange={(e) =>
                      setSelected(e.target.value as ReferenceRole)
                    }
                  >
                    {h3Profile.roles.map((role) => (
                      <option key={role}>{role}</option>
                    ))}
                  </select>
                </label>
              )}
              <p>
                Draft from the scenario and visual style with your planner, or
                write your own prompts. Review before generating stills with Wan
                2.2.
              </p>
              <button
                type="button"
                disabled={!scenario.trim() || drafting}
                onClick={draft}
              >
                {drafting
                  ? "Drafting image prompts…"
                  : missing.some((role) => prompts[role]?.trim())
                    ? "Replace prompts with planner drafts"
                    : "Draft image prompts"}
              </button>
              <div className="shot-fields">
                {missing.map((role) => (
                  <label key={role}>
                    {role} image prompt
                    <textarea
                      rows={3}
                      maxLength={12000}
                      value={prompts[role] ?? ""}
                      onChange={(e) =>
                        setPrompts({ ...prompts, [role]: e.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
              <ReferenceQuality
                quality={quality}
                setQuality={setQuality}
                creating={creating}
              />
              <button
                type="button"
                ref={generateButton}
                className="primary"
                disabled={
                  creating || missing.some((role) => !prompts[role]?.trim())
                }
                onClick={create}
              >
                {creating
                  ? "Creating references…"
                  : existing
                    ? "Generate 1 image"
                    : "Generate 2 images"}
              </button>
              {creating && (
                <p>Keep this page open until the images are saved.</p>
              )}
            </>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export function ReferenceQuality({
  quality,
  setQuality,
  creating,
}: {
  quality: string;
  setQuality: (quality: string) => void;
  creating: boolean;
}) {
  return (
    <label>
      Reference image quality
      <select
        value={quality}
        disabled={creating}
        onChange={(e) => setQuality(e.target.value)}
      >
        {referencePresets.map(({ quality, label, width, height }) => (
          <option key={quality} value={quality}>
            {label} · {width} × {height}
          </option>
        ))}
      </select>
    </label>
  );
}
