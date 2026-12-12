import { useEffect, useState } from "react";
import { textProfile, type Project, type Take } from "../shared/types.ts";
import { openingProfile } from "../shared/opening.ts";
import { OpeningControls } from "./OpeningControls.tsx";
import { api } from "./api.ts";
export function ShotStudio({ project }: { project: Project }) {
  const [prompt, setPrompt] = useState(""),
    [seed, setSeed] = useState(() =>
      String(crypto.getRandomValues(new Uint32Array(1))[0]),
    ),
    [workflowId, setWorkflowId] = useState<string>(textProfile.id),
    [openingId, setOpeningId] = useState(""),
    [strength, setStrength] = useState<number | null>(1),
    [takes, setTakes] = useState<Take[]>([]),
    [selected, setSelected] = useState(""),
    [error, setError] = useState(""),
    [submitting, setSubmitting] = useState(false);
  const endpoint = `/api/projects/${project.id}/takes`;
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const latest = await api<Take[]>(endpoint);
        if (active) setTakes(latest);
      } catch (error) {
        if (active) setError(String(error));
      } finally {
        if (active) timer = setTimeout(refresh, 900);
      }
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [endpoint]);
  const take = takes.find((t) => t.id === selected) ?? takes[0],
    opening = workflowId === openingProfile.id,
    settings = opening ? openingProfile.settings : textProfile.settings;
  return (
    <>
      <h1>{project.name}</h1>
      <div className="workspace">
        <section className="monitor">
          <h2>Take monitor</h2>
          {take?.status === "ready" ? (
            <>
              <video
                key={take.id}
                aria-label="Take player"
                src={`/api/takes/${take.id}/media`}
                controls
                preload="metadata"
              >
                <track kind="captions" />
              </video>
              <div className="readout">
                {take.media?.width} × {take.media?.height} ·{" "}
                {take.media?.duration.toFixed(2)} s ·{" "}
                {take.media?.streams.join(" + ")}
              </div>
            </>
          ) : (
            <div className="screen">
              <span>
                {take?.status === "failed"
                  ? "Render failed"
                  : take?.status === "rendering"
                    ? "Rendering take…"
                    : take?.status === "waiting"
                      ? "Waiting for source take"
                      : take?.status === "blocked"
                        ? "Continuation blocked"
                        : take?.status === "queued"
                          ? "Take queued"
                          : "Render a shot to preview it here"}
              </span>
            </div>
          )}
          {take && (
            <>
              <h3>Submitted take</h3>
              <p>{take.prompt}</p>
              <dl>
                <dt>Workflow version</dt>
                <dd>{take.profile}</dd>
                {take.continuation && (
                  <>
                    <dt>Continuation</dt>
                    <dd>
                      Source frame {take.continuation.frame} of take{" "}
                      {take.continuation.takeId}
                    </dd>
                  </>
                )}
                {take.openingImage && (
                  <>
                    <dt>Opening image</dt>
                    <dd>{take.openingImage.name}</dd>
                    <dt>Image version (SHA-256)</dt>
                    <dd className="lora-files">{take.openingImage.sha256}</dd>
                    <dt>Applied LoRAs</dt>
                    <dd className="lora-files">
                      {take.loras
                        ?.map(
                          (lora) =>
                            lora.file +
                            " · " +
                            lora.stage +
                            " · " +
                            lora.strength,
                        )
                        .join(" / ") || "None"}
                    </dd>
                  </>
                )}
                <dt>Seed</dt>
                <dd>{take.seed}</dd>
                <dt>Settings</dt>
                <dd>
                  {take.settings.width} × {take.settings.height} ·{" "}
                  {take.settings.frames} frames · {take.settings.fps} fps
                </dd>
              </dl>
              {take.error && <p role="alert">{take.error}</p>}
            </>
          )}
        </section>
        <section className="inspector">
          <h2>Shot inspector</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError("");
              setSubmitting(true);
              try {
                const take = await api<Take>(endpoint, {
                  prompt,
                  seed: Number(seed),
                  profile: workflowId,
                  ...(opening
                    ? { openingImageId: openingId, loraStrength: strength }
                    : {}),
                  settings,
                });
                setSelected(take.id);
                setTakes((previous) => [
                  take,
                  ...previous.filter((t) => t.id !== take.id),
                ]);
              } catch (error) {
                setError(String(error));
              } finally {
                setSubmitting(false);
              }
            }}
          >
            <label>
              Workflow
              <select
                aria-label="Workflow"
                value={workflowId}
                onChange={(e) => setWorkflowId(e.target.value)}
              >
                <option value={textProfile.id}>{textProfile.name}</option>
                <option value={openingProfile.id}>{openingProfile.name}</option>
              </select>
            </label>
            {opening && (
              <OpeningControls
                projectId={project.id}
                selected={openingId}
                onSelect={setOpeningId}
                strength={strength}
                onStrength={setStrength}
                onError={setError}
              />
            )}
            <label>
              {opening ? "Motion prompt" : "Shot prompt"}
              <textarea
                rows={6}
                required
                maxLength={12000}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
            </label>
            <label>
              Seed
              <input
                type="number"
                min="0"
                step="1"
                max={Number.MAX_SAFE_INTEGER}
                required
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
              />
            </label>
            <div className="readout">
              {settings.width} × {settings.height} · {settings.frames} frames at{" "}
              {settings.fps} fps
            </div>
            <button
              type="submit"
              disabled={submitting || (opening && !openingId)}
            >
              Render shot
            </button>
          </form>
          {error && <p role="alert">{error}</p>}
        </section>
      </div>
      {takes.length > 0 && (
        <section>
          <h2>Takes</h2>
          <ul className="takes">
            {takes.map((t, i) => (
              <li key={t.id}>
                <button
                  type="button"
                  aria-pressed={take?.id === t.id}
                  onClick={() => setSelected(t.id)}
                >
                  Take {takes.length - i} · {t.status}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
