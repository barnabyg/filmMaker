import { useState } from "react";
import {
  h3Profile,
  type ReferenceRole,
  type TakeReference,
} from "../shared/h3.ts";
import { defaultReferenceQuality, type ImageAsset } from "../shared/opening.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import { api } from "./api.ts";
import { ReferenceQuality } from "./ReferenceCreator.tsx";

export function CreateImage({
  startSetting = false,
  endpoint,
  created,
  brief: { scenario, style },
}: {
  startSetting?: boolean;
  endpoint: string;
  brief: Storyboard["brief"];
  created: (image: ImageAsset) => void;
}) {
  const [open, setOpen] = useState(startSetting);
  const [role, setRole] = useState<ReferenceRole>(
    startSetting ? "Setting" : "Character",
  );
  const [prompts, setPrompts] = useState<
    Partial<Record<ReferenceRole, string>>
  >({});
  const prompt = prompts[role] ?? "";
  const [quality, setQuality] = useState<string>(defaultReferenceQuality);
  const [operation, setOperation] = useState<"draft" | "generate">();
  const creating = operation === "generate";
  const [error, setError] = useState("");
  async function run(action: "draft" | "generate") {
    setOperation(action);
    setError("");
    try {
      if (action === "draft") {
        const result = await api<Partial<Record<ReferenceRole, string>>>(
          `${endpoint}/reference-prompts`,
          { scenario, style, roles: [role] },
        );
        setPrompts({ ...prompts, [role]: result[role] });
        return;
      }
      const result = await api<{ created: TakeReference[]; error: string }>(
        `${endpoint}/references`,
        { role, prompt, quality },
      );
      setError(result.error);
      if (result.created[0]) {
        created(result.created[0].image);
        setOpen(false);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setOperation(undefined);
    }
  }
  return (
    <>
      <button
        type="button"
        disabled={!!operation}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "Hide image prompt" : "Create an image"}
      </button>
      {open && (
        <fieldset className="card-fields" disabled={!!operation}>
          <p>
            Create one MiniMax H3 reference with Wan 2.2. This does not assign
            it to any shots or enable automatic image creation.
          </p>
          <label>
            Image role
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as ReferenceRole)}
            >
              {h3Profile.roles.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!scenario.trim()}
            onClick={() => run("draft")}
          >
            {operation === "draft"
              ? "Drafting image prompt…"
              : prompt.trim()
                ? "Replace prompt with planner draft"
                : "Draft image prompt"}
          </button>
          <small>
            Write a prompt or enter a scenario in Create to draft one from the
            scenario and visual style.
          </small>
          <label>
            {role} image prompt
            <textarea
              maxLength={12000}
              rows={3}
              value={prompt}
              onChange={(e) =>
                setPrompts({ ...prompts, [role]: e.target.value })
              }
            />
          </label>
          <ReferenceQuality
            quality={quality}
            setQuality={setQuality}
            creating={creating}
          />
          <button
            type="button"
            className="primary"
            disabled={!prompt.trim()}
            onClick={() => run("generate")}
          >
            {creating ? "Creating image…" : "Generate 1 image"}
          </button>
        </fieldset>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
