import { PaneControls } from "./PaneControls.tsx";
import "./test-render.css";
import type { CastMember } from "../shared/storyboard.ts";
import { voiceLabel } from "../shared/voice-reference.ts";
import { NativeControls } from "./NativeControls.tsx";
import { nativeSize, type NativePreset } from "../shared/native.ts";
import { Fragment } from "react";
import {
  h3Profile,
  h3SettingsForDuration,
  pictureIssue,
  pictureLabel,
  swapPictureLabels,
} from "../shared/h3.ts";
import { H3Controls, type PictureSlot } from "./H3Controls.tsx";
import type { useProjectTakes } from "./useProjectTakes.ts";
import { useState } from "react";
import { textProfile, type Project, type Take } from "../shared/types.ts";
import { openingProfile } from "../shared/opening.ts";
import { OpeningControls } from "./OpeningControls.tsx";
import type { useProjectImages } from "./ImagePicker.tsx";
import { api } from "./api.ts";
export function ShotStudio({
  project,
  cast = [],
  projectWorkflow,
  takes,
  setTakes,
  assets,
}: {
  project: Project;
  cast?: CastMember[];
  projectWorkflow?: string;
  assets: ReturnType<typeof useProjectImages>;
} & ReturnType<typeof useProjectTakes>) {
  const [prompt, setPrompt] = useState(""),
    [seed, setSeed] = useState(() =>
      String(crypto.getRandomValues(new Uint32Array(1))[0]),
    ),
    [workflowOverride, setWorkflowId] = useState<string>(),
    workflowId = workflowOverride || projectWorkflow || textProfile.id,
    [preset, setPreset] = useState<NativePreset>("default"),
    [h3Length, setH3Length] = useState(10),
    [slots, setPictures] = useState<PictureSlot[]>([
      { role: "Character", label: "Cast member", imageId: "" },
      { role: "Character", label: "Second cast member", imageId: "" },
      { role: "Setting", label: "Setting", imageId: "" },
    ]),
    [openingSelection, setOpeningId] = useState(""),
    [uploadingOpening, setUploadingOpening] = useState(false),
    [strength, setStrength] = useState<number | null>(1),
    [selected, setSelected] = useState(""),
    [error, setError] = useState(""),
    [submitting, setSubmitting] = useState(false);
  const endpoint = `/api/projects/${project.id}/takes`;
  const available = new Set(assets.images.map((image) => image.id));
  const openingId = available.has(openingSelection) ? openingSelection : "";
  const pictures = slots.map((slot) =>
    slot.role === "Character"
      ? {
          ...slot,
          imageId:
            cast.find((m) => m.id === slot.memberId)?.defaultPortraitId ?? "",
        }
      : available.has(slot.imageId)
        ? slot
        : { ...slot, imageId: "" },
  );
  const take = takes.find((t) => t.id === selected) ?? takes[0],
    opening = workflowId === openingProfile.id,
    h3 = workflowId === h3Profile.id,
    assigned = pictures
      .filter((p) => p.imageId)
      .map(({ role, imageId, memberId }) => ({ role, imageId, memberId })),
    previews = h3
      ? assigned.map(({ role, imageId }, index) => ({
          imageId,
          label: `${role} ${pictureLabel(index)}`,
        }))
      : opening && openingId
        ? [{ imageId: openingId, label: "Opening image" }]
        : [],
    issue = h3 ? pictureIssue(assigned, prompt) : "",
    settings = {
      ...(h3
        ? h3SettingsForDuration(h3Length)
        : opening
          ? openingProfile.settings
          : textProfile.settings),
      ...nativeSize(workflowId, preset),
    };
  return (
    <>
      <div className="workspace">
        <PaneControls workspace="test" />
        <section className="monitor" aria-label="Take monitor">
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
              {previews.length > 0 && (
                <div className="test-inputs">
                  {previews.map(({ imageId, label }) => (
                    <figure key={label}>
                      <img src={`${assets.endpoint}/${imageId}`} alt={label} />
                      <figcaption>
                        {label} ·{" "}
                        {
                          assets.images.find((image) => image.id === imageId)
                            ?.name
                        }
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
              <span>
                {take?.status === "review"
                  ? "Submission needs review"
                  : take?.status === "failed"
                    ? "Render failed"
                    : take?.status === "rendering"
                      ? "Rendering take…"
                      : take?.status === "waiting"
                        ? "Waiting for source take"
                        : take?.status === "blocked"
                          ? "Continuation blocked"
                          : take?.status === "cancelled"
                            ? "Take cancelled"
                            : take?.status === "queued"
                              ? "Take queued"
                              : "Render a test take to preview it here"}
              </span>
            </div>
          )}
          {take && (
            <>
              <section aria-label="Submitted take">
                <h3>Submitted take</h3>
                <p>{take.prompt}</p>
                <dl>
                  <dt>Workflow version</dt>
                  <dd>{take.profile}</dd>
                  {take.voices?.map((v, i) => (
                    <Fragment key={v.memberId}>
                      <dt>Voice reference</dt>
                      <dd>{voiceLabel(v, i)}</dd>
                    </Fragment>
                  ))}
                  {take.cast?.map((person) => (
                    <Fragment key={person.memberId}>
                      <dt>Cast</dt>
                      <dd>
                        {person.name} ·{" "}
                        {person.picture !== undefined
                          ? `Character · ${take.references?.[person.picture]?.image.name}`
                          : take.continuation
                            ? "Continuation"
                            : take.openingImage
                              ? `Opening image · ${take.openingImage.name}`
                              : "Text only"}
                      </dd>
                    </Fragment>
                  ))}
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
                  {take.references?.map(({ role, image }, i) => (
                    <Fragment key={image.id}>
                      <dt>
                        {pictureLabel(i)} · {role}
                      </dt>
                      <dd className="lora-files">
                        {image.name} · {image.sha256.slice(0, 12)}
                      </dd>
                    </Fragment>
                  ))}
                  <dt>Seed</dt>
                  <dd>{take.seed}</dd>
                  <dt>Settings</dt>
                  <dd>
                    {take.settings.width} × {take.settings.height} ·{" "}
                    {take.settings.frames} frames · {take.settings.fps} fps
                  </dd>
                </dl>
              </section>
              {take.status === "review" && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    setSubmitting(true);
                    setError("");
                    try {
                      const updated = await api<Take>(endpoint, {
                        action: "recheck",
                        takeId: take.id,
                      });
                      setTakes((previous) =>
                        previous.map((t) =>
                          t.id === updated.id ? updated : t,
                        ),
                      );
                    } catch (error) {
                      setError(String(error));
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                >
                  Recheck generator
                </button>
              )}
              {take.error && <p role="alert">{take.error}</p>}
            </>
          )}
        </section>
        <section className="inspector">
          <h2>Test take settings</h2>
          <form
            aria-label="Test take settings"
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
                    ? {
                        openingImageId: openingId || undefined,
                        loraStrength: strength,
                      }
                    : {}),
                  ...(h3 ? { references: assigned } : {}),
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
            <div className="test-prompt">
              <label>
                Workflow
                <select
                  aria-label="Workflow"
                  value={workflowId}
                  onChange={(e) => setWorkflowId(e.target.value)}
                >
                  <option value={textProfile.id}>{textProfile.name}</option>
                  <option value={h3Profile.id}>{h3Profile.name}</option>
                  <option value={openingProfile.id}>
                    {openingProfile.name}
                  </option>
                </select>
              </label>
              <label>
                {opening ? "Motion prompt" : "Shot prompt"}
                <textarea
                  rows={4}
                  required
                  maxLength={12000}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                />
              </label>
            </div>
            <section className="test-options" aria-label="Advanced settings">
              <h3>Advanced settings</h3>
              <NativeControls
                profile={workflowId}
                value={preset}
                onChange={(p) => setPreset(p ?? "default")}
              />
              {h3 && (
                <H3Controls
                  cast={cast}
                  assets={assets}
                  pictures={pictures}
                  onError={setError}
                  onSelect={(label, id) =>
                    setPictures((current) =>
                      current.map((p) =>
                        p.label === label
                          ? p.role === "Character"
                            ? { ...p, memberId: id }
                            : { ...p, imageId: id }
                          : p,
                      ),
                    )
                  }
                  onSwap={() => {
                    setPictures((current) => [...current].reverse());
                    setPrompt((current) =>
                      swapPictureLabels(current, assigned.length),
                    );
                  }}
                />
              )}
              {opening && (
                <OpeningControls
                  assets={assets}
                  onUploading={setUploadingOpening}
                  selected={openingId}
                  onSelect={setOpeningId}
                  strength={strength}
                  onStrength={setStrength}
                  onError={setError}
                />
              )}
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
              {h3 && (
                <label>
                  Generated length
                  <select
                    aria-label="Generated length"
                    value={h3Length}
                    onChange={(e) => setH3Length(Number(e.target.value))}
                  >
                    {h3Profile.cutLengths.map((seconds) => (
                      <option key={seconds} value={seconds}>
                        {seconds} s cut ·{" "}
                        {h3SettingsForDuration(seconds).frames} source frames
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </section>
            <div className="test-action">
              <div>
                <div className="readout">
                  {settings.width} × {settings.height} · {settings.frames}{" "}
                  frames at {settings.fps} fps
                </div>
                {error && <p role="alert">{error}</p>}
                {issue && <p role="status">{issue}</p>}
              </div>
              <button
                className="primary"
                type="submit"
                disabled={
                  submitting || Boolean(issue) || (opening && uploadingOpening)
                }
              >
                Render test take
              </button>
            </div>
          </form>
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
