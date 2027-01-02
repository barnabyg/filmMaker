import { PaneControls } from "./PaneControls.tsx";
import { cutPreview } from "./cutPreview.ts";
import { FilmFormat } from "./FilmFormat.tsx";
import { ShotTimeline } from "./ShotTimeline.tsx";
import { shotTitle } from "./shotTitle.ts";
import { PictureMarkers, VisualReview } from "./VisualReview.tsx";
import { DeliveryResult } from "./DeliveryResult.tsx";
import { CutHistory } from "./CutHistory.tsx";
import { CutRepairs } from "./CutRepairs.tsx";
import { CorrectionPreview } from "./CorrectionPreview.tsx";
import { openingProfile } from "../shared/opening.ts";
import {
  effectiveInputs,
  filmSize,
  isH3Film,
  promptNeedsReview,
  takePrompt,
} from "../shared/production.ts";
import "./preflight.css";
import {
  type CheckTarget,
  planningProfiles,
  type Storyboard,
} from "../shared/storyboard.ts";
import type { FilmPreset, H3Resolution } from "../shared/native.ts";
import "./review.css";
import { createPortal } from "react-dom";
import type { Navigation } from "./Stages.tsx";
import { CheckField } from "./CheckField.tsx";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import {
  cutTimeline,
  shotSeconds,
  invalidExportField,
  draftFormat,
  awaitingDecision,
  pendingPromotion,
  aspectRatio,
  initialExport,
  type FilmState,
  type ExportSettings,
} from "../shared/film.ts";
import { FilmJob, describeJob } from "./FilmJob.tsx";
import { Rendering } from "./Rendering.tsx";
import { CutEditor, type ReorderCut } from "./CutEditor.tsx";
import { api } from "./api.ts";
import { AudioReview, CutWaveform } from "./AudioReview.tsx";
import { useCutChecks } from "./useCutChecks.ts";
import { matchesPictureTimeline } from "../shared/visual-review.ts";
import { ReviewTabs, type ReviewTab } from "./ReviewTabs.tsx";

function aspect(size: ExportSettings) {
  const { x, y } = aspectRatio(size);
  return `${x}:${y}`;
}
export function FilmStudio({
  board,
  imageEndpoint,
  referenceName,
  automaticImages,
  createFormat,
  onFirstCut,
  onImages,
  setPreset,
  navigation: { stage, setCut, navigate, navigateIfUnchanged, setJobStatus },
  projectId,
  projectName,
  check,
  continueButton,
  returnToStoryboard,
  checkSummary,
  fixTarget,
  correct,
  bar,
  disabled,
  workflow,
  onOutput,
  marked,
  mark,
  reorderCut,
  revision,
  dirty,
  generationBlocker,
  onGenerationStart,
  onGenerationFailure,
  saveMessage,
}: {
  board: Storyboard;
  createFormat: HTMLDivElement | null;
  imageEndpoint: string;
  referenceName: (id: string) => string | undefined;
  automaticImages: boolean | undefined;
  onFirstCut: (saved: Storyboard) => void;
  onImages: () => void;
  setPreset: (preset: FilmPreset, resolution?: H3Resolution) => void;
  navigation: Navigation;
  projectId: string;
  projectName: string;
  onOutput: (settings: ExportSettings) => void;
  reorderCut: ReorderCut;
  marked: string[];
  mark: (id: string, checked: boolean) => void;
  bar: HTMLDivElement | null;
  disabled: boolean;
  workflow: string;
  returnToStoryboard: () => void;
  checkSummary?: ReactNode;
  fixTarget?: CheckTarget;
  correct: (target: CheckTarget) => void;
  check: ReactNode;
  continueButton: ReactNode;
  revision: number;
  dirty: boolean;
  generationBlocker: string;
  onGenerationStart: () => void;
  onGenerationFailure: (error: unknown) => Promise<void>;
  saveMessage: string;
}) {
  const viewPrompt = useRef<(index: number) => void>(null);
  const player = useRef<HTMLVideoElement>(null);
  const [trimPanel, setTrimPanel] = useState<HTMLDivElement | null>(null);
  const endpoint = `/api/projects/${projectId}/films`;
  const [film, setFilm] = useState<FilmState>({});
  const [rate, change] = useState<number>();
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [editReview, setReview] = useState<{
    data: Record<string, unknown>;
    affected: NonNullable<FilmState["affected"]>;
  } | null>(null);
  const [submission, setSubmission] = useState<"generate" | "edit">();
  const pending = !!submission;
  const starting = submission === "generate";
  const [correction, setCorrection] = useState<FilmState["correction"]>();
  const locked = new Set(board.shots.filter((s) => s.locked).map((s) => s.id));
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    // Ignore any poll started before a pause, resume or other job change.
    if (pending) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const state = await api<FilmState>(endpoint);
        if (active) {
          setFilm(state);
          setLoaded(true);
          setPollError("");
        }
      } catch (e) {
        if (active) setPollError(String(e));
      } finally {
        if (active) timer = setTimeout(refresh, 800);
      }
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [endpoint, pending]);
  const { current, latest, retained } = film;
  const pictureBlock = dirty
    ? "Save the storyboard before inspecting the picture."
    : current && !matchesPictureTimeline(current.board, board)
      ? "Inspect picture when the cut matches the storyboard timeline."
      : "";
  const checks = useCutChecks(current, pictureBlock ? undefined : revision);
  const refreshImages = useEffectEvent(onImages);
  const referencesDone =
    latest?.firstCut &&
    (latest.status !== "preparing" ||
      latest.firstCut.stage === "Writing prompts");
  const completedReferences = latest?.firstCut?.references?.completed;
  useEffect(() => {
    if (referencesDone || completedReferences) refreshImages();
  }, [referencesDone, completedReferences]);
  useEffect(() => {
    if (
      (latest?.firstCut || (latest?.repair?.passed && !dirty)) &&
      latest.board.revision > revision
    )
      onFirstCut(latest.board);
  }, [latest, revision, onFirstCut, dirty]);
  const { unresolved } = film;
  const job = describeJob(film);
  useEffect(
    () => setJobStatus(starting ? "Starting film" : job.navigation),
    [starting, job.navigation, setJobStatus],
  );
  const retryable =
    latest?.status === "failed" &&
    !latest.repair &&
    latest.board.shots.length > 0 &&
    !unresolved;
  const jobAction =
    retryable ||
    unresolved ||
    (latest?.status === "rendering" && latest.pauseRequested);
  useEffect(
    () =>
      setCut((previous) => (previous?.id === current?.id ? previous : current)),
    [current, setCut],
  );
  const review =
    editReview ??
    (film.boardEdit && current
      ? {
          data: {
            action: "storyboard",
            cutId: current.id,
            revision: film.boardEdit.revision,
          },
          affected: film.boardEdit.affected,
        }
      : null);
  const previous = latest?.target ?? latest?.settings ?? initialExport(board);
  const output = {
    ...(board.filmPreset ? filmSize(board, board.filmPreset) : previous),
    fps: rate ?? previous.fps,
  };
  const { width, height, fps } = output;
  const draft = draftFormat(board, output);
  useEffect(
    () => onOutput({ width, height, fps }),
    [onOutput, width, height, fps],
  );
  const monitoring =
    latest?.status === "rendering" || latest?.status === "assembling";
  const busy =
    pending ||
    monitoring ||
    pendingPromotion(latest) ||
    latest?.status === "preparing";
  const blocker = !loaded
    ? pollError || "Loading film export."
    : busy
      ? "Wait for the current film job to finish."
      : unresolved || latest?.firstCut?.reference
        ? "Resolve the unconfirmed submission before rendering again."
        : generationBlocker;
  const needsSave = !blocker && (dirty || revision < 1);
  const reason =
    blocker ||
    (needsSave
      ? saveMessage || "Save the storyboard before generating this film."
      : "");
  async function submit(
    data: Record<string, unknown>,
    onFailure: (error: unknown) => void | Promise<void> = (error) =>
      setError(String(error)),
  ) {
    setSubmission(data.action === undefined ? "generate" : "edit");
    setError("");
    try {
      if (data.action === "recheck") {
        await api(`/api/projects/${projectId}/takes`, data);
        setFilm(await api<FilmState>(endpoint));
        return;
      }
      const result = await api<FilmState>(endpoint, data);
      setCorrection(result.correction);
      if (result.correction) return;
      if (result.affected?.length)
        setReview({ data, affected: result.affected });
      else {
        setReview(null);
        setFilm(result);
        if (data.action === "promote") navigateIfUnchanged("Generate");
      }
    } catch (e) {
      await onFailure(e);
    } finally {
      setSubmission(undefined);
    }
  }
  function generate(action?: "draft" | "review-draft" | number) {
    onGenerationStart();
    void submit(
      {
        revision,
        settings: output,
        ...(typeof action === "number"
          ? { action: "retry", cutId: action }
          : { action }),
      },
      onGenerationFailure,
    );
  }
  const renderFinal = current?.pass === "draft" &&
    current.target &&
    !dirty &&
    revision === current.board.revision && (
      <button
        type="button"
        className="primary"
        disabled={busy || !!unresolved || disabled}
        onClick={() =>
          submit({
            action: "promote",
            cutId: current.id,
            revision,
            jobId: latest?.id,
          })
        }
      >
        Render final
      </button>
    );
  const primary = stage === "Brief" ? undefined : "primary";
  const reviewing = stage === "Review & export";
  const editFormat = useState(false);
  const setupFormat = useState(true);
  const [formatOpen, setFormatOpen] =
    stage === "Brief" || stage === "Generate" ? setupFormat : editFormat;
  const outputLabel = width
    ? `${width} × ${height} · ${fps || "—"} fps`
    : "Check resolution";
  const durationLabel = invalidExportField(output)
    ? "—"
    : `${Number(((cutTimeline({ board, settings: output }).at(-1)?.endFrame ?? 0) / fps).toFixed(3))} s`;
  const shotInputs = board.shots.map((shot) => effectiveInputs(board, shot));
  const [inspected, inspect] = useState<string>();
  const selectedIndex = Math.max(
    0,
    board.shots.findIndex((s) => s.id === inspected),
  );
  const selected = board.shots[selectedIndex];
  const selectedInputs = shotInputs[selectedIndex];
  const reviewPrompts = board.shots.flatMap((shot, i) =>
    shot.manualPrompt && promptNeedsReview(shot, shotInputs[i]) ? [i + 1] : [],
  );
  const stillCount = board.shots.filter((shot, i) => {
    const { profile, references } = shotInputs[i];
    return (
      profile === openingProfile.id && !shot.continuation && !references.length
    );
  }).length;
  const settings = (
    <details
      className="export-settings"
      open={formatOpen}
      onToggle={(event) => setFormatOpen(event.currentTarget.open)}
    >
      <summary data-output={stage === "Generate" ? undefined : outputLabel}>
        Film format
      </summary>
      <fieldset disabled={busy || disabled} aria-label="Film format settings">
        <FilmFormat board={board} setPreset={setPreset} />
        <CheckField field="export-fps" label="Film frame rate">
          <input
            type="number"
            min={1}
            max={120}
            step={1}
            value={fps || ""}
            required
            onChange={(e) => change(Number(e.target.value))}
          />
        </CheckField>
      </fieldset>
    </details>
  );
  const impacts = review && current?.id === review.data.cutId && (
    <section
      className="production-pane impacts"
      aria-label="Affected continuations"
    >
      <h3>Affected continuations</h3>
      <ul>
        {review.affected.map((item) => (
          <li key={item.shot}>
            Shot {item.shot} · {item.title} used frame {item.consumed.frame} of
            take {item.consumed.takeId} from shot {item.source}.{" "}
            {item.downstream
              ? "Rebuilding the preceding continuation will change its source."
              : `The edited source supplies frame ${item.proposed.frame}.`}
          </li>
        ))}
      </ul>
      <div className="impact-actions">
        <button
          type="button"
          disabled={busy}
          onClick={() => submit({ ...review.data, continuations: "keep" })}
        >
          Keep existing continuations
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            submit({ ...review.data, continuations: "regenerate" })
          }
        >
          Regenerate affected continuations
        </button>
        {editReview && (
          <button type="button" onClick={() => setReview(null)}>
            Cancel edit
          </button>
        )}
      </div>
    </section>
  );
  // A previous job puts a full-height monitor ahead of the setup form.
  // Keep its next-run actions in the persistent bar while that monitor exists.
  const pinRenderActions = !!film.progress?.length;

  const sameSize = draft?.width === width && draft.height === height;
  const renderChoice = (label: string, action?: "draft" | "review-draft") => {
    const size = action ? draft : output;
    const id = `render-choice-${action ?? "direct-final"}`;
    const approval = action === "review-draft";
    const nextPass = approval && draft && !sameSize;
    return (
      <button
        type="button"
        className={action || reason || jobAction ? undefined : primary}
        aria-label={label}
        aria-describedby={reason ? "generation-readiness" : id}
        disabled={!!reason || disabled || !size}
        onClick={() => generate(action)}
      >
        {label}
        <span className="pass-details" id={id}>
          <span>
            {size?.width ? `${size.width} × ${size.height}` : "Size unknown"} ·
            1 pass · {board.shots.length}{" "}
            {board.shots.length === 1 ? "shot" : "shots"}
          </span>
          <span>
            {nextPass
              ? `+1 at ${width} × ${height} on approval`
              : approval
                ? "Wait for approval"
                : action
                  ? "Preview only"
                  : "Skip draft"}{" "}
            · Time unknown
          </span>
        </span>
      </button>
    );
  };
  const renderActions = (
    <div className="generation-actions">
      <button type="button" onClick={returnToStoryboard}>
        Go to storyboard
      </button>
      {check}
      {dirty && continueButton}
      {current && (
        <button
          type="button"
          disabled={!!reason || disabled}
          onClick={() =>
            submit(
              {
                action: "preview-corrections",
                cutId: current.id,
                revision,
              },
              onGenerationFailure,
            )
          }
        >
          Preview corrections
        </button>
      )}

      {renderChoice("Render draft", "draft")}
      {renderChoice("Render draft for approval", "review-draft")}
      {renderChoice("Render final now")}
    </div>
  );
  const panel = useRef<HTMLDivElement>(null);
  const tabbed = reviewing && !!current;
  const thumbnailUrl = cutPreview(current);
  const initialTab: ReviewTab = impacts
    ? "Retakes"
    : awaitingDecision(latest)
      ? "Export"
      : latest?.repair?.attention
        ? "Repairs"
        : latest?.status === "review"
          ? "Compare & trim"
          : "Export";
  const [choice, choose] = useState<{
    tab: ReviewTab;
    cut?: number;
    initial: ReviewTab;
  }>();
  const tab =
    choice?.cut === current?.id && choice?.initial === initialTab
      ? choice.tab
      : initialTab;
  function selectTab(next: ReviewTab) {
    if (next === tab) return;
    choose({ tab: next, cut: current?.id, initial: initialTab });
    const tools = panel.current;
    if (!tools) return;
    tools.scrollTo(0, 0);
    for (const media of tools.querySelectorAll<HTMLMediaElement>(
      "video, audio",
    ))
      media.pause();
  }
  const [selectedDetails, retainedDetails] = [current, retained].map(
    (cut) =>
      cut && (
        <section
          className="cut-details"
          key={`details-${cut.id}`}
          aria-label={cut === current ? "Selected cut" : "Retained cut"}
        >
          <h2>
            {(busy ||
              latest?.status === "failed" ||
              revision > cut.board.revision ||
              dirty) &&
            cut === current
              ? "Previous cut"
              : cut.pass === "draft"
                ? "Draft cut"
                : cut === current
                  ? "Current cut"
                  : "Last finished film"}
          </h2>
          {cut === current && latest?.status === "failed" && (
            <p>
              Job {latest.id} failed. Download still uses cut {cut.id}.
            </p>
          )}
          {cut === current && revision > cut.board.revision && (
            <p>Revision {revision} is not in this download.</p>
          )}
          {cut === current && dirty && (
            <p>Unsaved changes are not in this download.</p>
          )}
          {cut !== current && (
            <video
              aria-label={cut.pass === "draft" ? "Draft player" : "Film player"}
              src={`/api/films/${cut.id}/media`}
              controls
              preload="metadata"
            >
              <track kind="captions" />
            </video>
          )}
          {cut !== current && <DeliveryResult cut={cut} retained />}
          <p className="readout">
            MP4 · Cut {cut.id} · storyboard revision {cut.board.revision} ·{" "}
            {cut.settings.width} × {cut.settings.height} · {cut.settings.fps}{" "}
            fps · {cut.pass === "draft" ? "Draft" : "Final"}
            {cut === current && " · Selected"}
          </p>
          {cut.target && (
            <p>
              Final target {cut.target.width} × {cut.target.height} ·{" "}
              {cut.target.fps} fps
            </p>
          )}
          <a
            className="download-film"
            href={`/api/films/${cut.id}/media`}
            download={`cut-${cut.id}.mp4`}
          >
            {cut.pass === "draft" ? "Download draft" : "Download film"}
          </a>
          {(cut.correctedFrom || cut.previousFilmId) && (
            <p>
              <a
                href={`/api/films/${cut.correctedFrom ?? cut.previousFilmId}/media`}
                target="_blank"
                rel="noreferrer"
              >
                Play previous cut
              </a>
            </p>
          )}
        </section>
      ),
  );
  const history = current && (
    <CutHistory
      key={`history-${current.id}`}
      endpoint={endpoint}
      currentId={current.id}
    />
  );
  const picture = current && (
    <VisualReview
      key={current.id}
      cut={{ ...current, board }}
      blocked={pictureBlock}
      player={player}
      checks={checks}
    />
  );
  const approval = current?.pass === "draft" && current.target && (
    <section aria-label="Draft approval">
      <h3>
        Approve cut {current.id} for {current.target.width} ×{" "}
        {current.target.height}
      </h3>
      <p>Only takes marked “in cut” and applied edits carry over.</p>
      <p>
        {current.target.width === current.settings.width &&
        current.target.height === current.settings.height
          ? "Takes already at the final size need no new render."
          : isH3Film(current.board)
            ? "The five-pair H3 study could not establish whether a good draft predicts a usable final. Even with the same seed, changing resolution can alter framing, motion, timing and sound."
            : "Wan continuations follow their final source unless pinned. Changing resolution can alter framing, motion, timing and sound."}
      </p>
      {latest?.status === "failed" && latest.approvedDraftId === current.id ? (
        <button type="button" onClick={() => navigate("Generate")}>
          Review failed final
        </button>
      ) : dirty || revision !== current.board.revision ? (
        <p>Save your changes and review a draft for the latest storyboard.</p>
      ) : (
        renderFinal
      )}
    </section>
  );
  const repairs = reviewing && (current || latest?.repair) && (
    <CutRepairs
      key={current?.id}
      current={current}
      candidates={film.candidates}
      audio={checks.audio.report}
      picture={checks.picture.report}
      undo={() => submit({ action: "undo-interval", cutId: current?.id })}
      latest={latest}
      disabled={
        busy ||
        dirty ||
        !!unresolved ||
        latest?.status === "failed" ||
        current?.board.revision !== revision
      }
      start={(ceiling) =>
        submit({ action: "repair", cutId: current?.id, ceiling })
      }
    />
  );
  const decision = reviewing && latest && awaitingDecision(latest) && (
    <section>
      <h3>Review the {latest.pass ?? "final"} before accepting</h3>
      <video
        aria-label={latest.pass ? "Draft preview" : "Final preview"}
        controls
        preload="metadata"
        src={`/api/films/${latest.id}/preview`}
      >
        <track kind="captions" />
      </video>
      <p>
        Watch the whole cut with sound. Accept only if you agree with the
        difference.{" "}
        {latest.pass
          ? "You can choose Render final later."
          : "Acceptance makes this the finished film."}
      </p>
      {latest.board.revision !== revision && (
        <p>The storyboard changed. Review the latest revision.</p>
      )}
      <button
        type="button"
        disabled={
          busy ||
          dirty ||
          disabled ||
          !!unresolved ||
          latest.board.revision !== revision
        }
        onClick={() =>
          submit({
            action: "accept-review",
            cutId: latest.id,
            revision,
          })
        }
      >
        Accept reviewed {latest.pass ?? "final"}
      </button>
    </section>
  );
  const audio = reviewing && current && (
    <AudioReview
      key={current.id}
      assessment={checks.audio}
      cut={current}
      player={player}
      candidates={film.candidates}
      busy={busy || !!unresolved || review?.data.cutId === current.id}
      submit={(data) => submit({ ...data, action: "mix", cutId: current.id })}
    />
  );
  return (
    <section aria-label="Film export">
      {stage === "Brief" &&
        createFormat &&
        createPortal(settings, createFormat)}
      <Rendering
        imageEndpoint={imageEndpoint}
        referenceName={referenceName}
        renderFinal={
          latest &&
          latest.id === current?.id &&
          !pendingPromotion(latest) &&
          renderFinal
        }
        viewPrompt={(index) => viewPrompt.current?.(index)}
        key={latest?.id}
        visible={stage === "Generate" && !starting}
        monitoring={monitoring}
        job={job}
        film={film}
        navigate={navigate}
      />
      {stage === "Generate" && !monitoring && (
        <section
          id="film-generation"
          tabIndex={-1}
          aria-label="Film generation"
          className="production-pane render-empty"
        >
          <PaneControls workspace="render" />
          <h2>{starting ? "Starting film" : "Render film"}</h2>
          {pinRenderActions && bar
            ? createPortal(renderActions, bar)
            : renderActions}
          {reviewPrompts.length > 0 && (
            <p role="alert">
              References changed for{" "}
              {reviewPrompts.length === 1 ? "shot" : "shots"}{" "}
              {reviewPrompts.join(", ")}. Review the manual prompts in
              Storyboard. Rendering will use your text unchanged.
            </p>
          )}
          <section className="film-summary" aria-label="Film summary">
            <strong>{projectName}</strong>
            <p>
              {dirty && <strong>Unsaved draft · </strong>}
              {revision ? `Saved revision ${revision}` : "No saved revision"}
            </p>
            <p>
              {board.shots.length} {board.shots.length === 1 ? "shot" : "shots"}{" "}
              · {durationLabel}
            </p>
            <p aria-live="polite">
              Final {outputLabel}
              {width > 0 && ` · ${aspect(output)}`}
            </p>
            {draft && (
              <p>
                Draft {draft.width} × {draft.height} · {aspect(draft)}
                {sameSize && " · Same size. Approval skips a second render."}
              </p>
            )}
            <p>
              No take reuse for a new pass.{" "}
              {automaticImages === undefined
                ? "Waiting for reference images."
                : stillCount
                  ? automaticImages
                    ? `Generate ${stillCount} opening ${stillCount === 1 ? "still" : "stills"}.`
                    : "Missing opening images. Automatic image generation is off."
                  : "No new stills."}
            </p>

            <p>Final now commits to full render cost.</p>
            {!board.filmPreset && (
              <p>Choose and save a film aspect ratio to render a draft.</p>
            )}
          </section>
          {settings}
          <section className="render-order">
            <h3 id="order-title">Render order</h3>
            <table aria-labelledby="order-title">
              <thead>
                <tr>
                  {[
                    "Order",
                    "Shot",
                    "Duration",
                    "Workflow profile",
                    "References",
                    "Warnings",
                  ].map((label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {board.shots.map((shot, i) => {
                  const inputs = shotInputs[i];
                  const number = i + 1;
                  const image = inputs.references[0]?.imageId;
                  const blocked = fixTarget?.shotId === shot.id;
                  const reviewPrompt = reviewPrompts.includes(number);
                  return (
                    <tr key={shot.id} data-active={i === selectedIndex}>
                      <td>{number}</td>
                      <td>
                        <button
                          className="inspect"
                          type="button"
                          aria-label={`Inspect shot ${number} · ${shotTitle(shot, true)}`}
                          aria-pressed={i === selectedIndex}
                          onClick={() => inspect(shot.id)}
                        >
                          {shotTitle(shot)}
                        </button>
                      </td>
                      <td>{Number(shotSeconds(board, shot).toFixed(3))} s</td>
                      <td>
                        {planningProfiles.find((p) => p.id === inputs.profile)
                          ?.name ?? inputs.profile}
                      </td>
                      <td>
                        {shot.continuation ? (
                          "Prior frame"
                        ) : (
                          <>
                            {image && (
                              <img
                                src={`${imageEndpoint}/${image}`}
                                loading="lazy"
                                alt=""
                              />
                            )}{" "}
                            {inputs.references.length}
                          </>
                        )}
                      </td>
                      <td>
                        {blocked && (
                          <button
                            type="button"
                            onClick={() => correct(fixTarget)}
                          >
                            Fix shot {number}
                          </button>
                        )}
                        {reviewPrompt && (
                          <button
                            type="button"
                            onClick={() =>
                              correct({ shotId: shot.id, field: "prompt" })
                            }
                          >
                            Review prompt {number}
                          </button>
                        )}
                        {!blocked && !reviewPrompt && "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
          <div className="generation-state" data-blocked={!!reason}>
            <div role="status" aria-label="Workflow check">
              <span id="generation-readiness">{reason || workflow}</span>
            </div>
            {checkSummary}

            {fixTarget && !fixTarget.shotId && (
              <button type="button" onClick={() => correct(fixTarget)}>
                {fixTarget.field === "check" ? "Go to check" : "Fix setting"}
              </button>
            )}
            {selected && (
              <section
                className="render-inputs"
                aria-label={`Inputs for shot ${selectedIndex + 1}`}
              >
                <h3>
                  Shot {selectedIndex + 1} · {shotTitle(selected)}
                </h3>
                <small>
                  {selectedInputs.profile} · {selectedInputs.nativePreset}
                </small>
                {selected.continuation && <p>Continues from a frame</p>}
                {selectedInputs.references.map(({ role, imageId }) => (
                  <p key={`${role}-${imageId}`}>
                    <img
                      src={`${imageEndpoint}/${imageId}`}
                      loading="lazy"
                      alt=""
                    />
                    {role} · {referenceName(imageId) || "Reference unavailable"}
                  </p>
                ))}
                {!selected.continuation &&
                  !selectedInputs.references.length && (
                    <p>No reference images assigned.</p>
                  )}
                <strong>Render prompt</strong>
                <p>
                  {takePrompt(selected, selectedInputs) || "Missing prompt"}
                </p>
              </section>
            )}
          </div>
          {correction &&
            current?.id === correction.cutId &&
            revision === correction.revision &&
            !dirty && (
              <CorrectionPreview
                plan={correction}
                board={board}
                draft={current.pass === "draft"}
                disabled={!!reason || disabled}
                apply={(seed) =>
                  submit(
                    { action: "correct", cutId: current.id, revision, seed },
                    onGenerationFailure,
                  )
                }
              />
            )}
        </section>
      )}
      <div
        hidden={stage === "Generate"}
        className={reviewing ? "review-grid" : undefined}
        data-tabbed={tabbed || undefined}
        data-tool={tabbed ? tab : undefined}
      >
        <section
          className={reviewing ? "production-pane current-cut" : undefined}
          aria-label={tabbed ? "Cut monitor" : undefined}
        >
          <div hidden={!reviewing} className="cut-monitor">
            {loaded && !current && !awaitingDecision(latest) && (
              <div className="preview-message">
                <strong>No cut yet</strong>
                <p>
                  Save your storyboard and generate a film to compare takes,
                  trim shots and download your MP4.
                </p>
                <button type="button" onClick={returnToStoryboard}>
                  Go to storyboard
                </button>
              </div>
            )}
            {current && (
              <video
                key={current.id}
                ref={player}
                aria-label={
                  current.pass === "draft" ? "Draft player" : "Film player"
                }
                src={`/api/films/${current.id}/media`}
                controls
                preload="metadata"
              >
                <track kind="captions" />
              </video>
            )}
            {tab !== "Export" && selectedDetails}
            {tabbed && tab === "Compare & trim" && (
              <div className="trim-panel cut-tools" ref={setTrimPanel} />
            )}
            {latest?.status === "review" && !latest.repair && (
              <p role="status">Retakes ready to compare</p>
            )}
          </div>
          {!reviewing && impacts && (
            <button
              className="impact-link"
              type="button"
              onClick={() => navigate("Review & export")}
            >
              Review affected continuations
            </button>
          )}
          {!tabbed && stage !== "Generate" && stage !== "Brief" && settings}
          {!tabbed && (
            <>
              {repairs}
              {decision}
            </>
          )}
        </section>
        {tabbed && tab !== "Compare & trim" && (
          <PaneControls workspace="review" />
        )}
        <div hidden={!tabbed} className="review-details">
          {tabbed && <ReviewTabs active={tab} select={selectTab} />}
          <div
            ref={panel}
            className="review-panel"
            role="tabpanel"
            id="review-panel"
            aria-label={tab}
          >
            {tabbed && (
              <>
                <div className="cut-export" hidden={tab !== "Export"}>
                  {tab === "Export" && selectedDetails}
                  <DeliveryResult cut={current} />
                  {decision}
                  {approval}
                  {history}
                  {settings}
                  {retainedDetails}
                </div>
                <div hidden={tab !== "Picture"}>{picture}</div>
                <div hidden={tab !== "Audio"}>{audio}</div>
                <div className="repair-pane" hidden={tab !== "Repairs"}>
                  {repairs}
                </div>
              </>
            )}
            {current && (
              <CutEditor
                tab={tab}
                key={current.id}
                audio={checks.audio.report}
                picture={checks.picture.report}
                impacts={impacts}
                reviewing={reviewing && tab === "Compare & trim"}
                cut={current}
                locked={locked}
                marked={marked.filter(
                  (id) =>
                    !locked.has(id) &&
                    current.board.shots.some((s) => s.id === id),
                )}
                reorderCut={reorderCut}
                mark={mark}
                filmPlayer={player}
                trimPanel={trimPanel}
                candidates={film.candidates}
                busy={busy || !!unresolved || review?.data.cutId === current.id}
                submit={(data) => submit({ ...data, cutId: current.id })}
              />
            )}
          </div>
        </div>
        {reviewing && current && (
          <ShotTimeline
            key={current.id}
            board={current.board}
            spans={cutTimeline(current)}
            fps={current.settings.fps}
            player={player}
            marked={marked.filter((id) => !locked.has(id))}
            thumbnail={(i) => (
              <video
                muted
                preload="metadata"
                src={thumbnailUrl(current.takeIds[i], true)}
              >
                <track kind="captions" />
              </video>
            )}
          >
            {tab === "Picture" && checks.picture.report && (
              <PictureMarkers
                player={player}
                cut={current}
                report={checks.picture.report}
              />
            )}
            <CutWaveform cut={current} active={tab === "Audio"} />
          </ShotTimeline>
        )}
      </div>
      {bar &&
        createPortal(
          <>
            {stage === "Generate" && !starting && latest && film.progress && (
              <FilmJob
                key={latest.id}
                viewPrompt={viewPrompt}
                job={job}
                primary={primary}
                revision={revision}
                dirty={dirty}
                cut={latest}
                approvedDraft={[current, retained].find(
                  (cut) => cut?.id === latest.approvedDraftId,
                )}
                retry={retryable ? () => generate(latest.id) : undefined}
                retryDisabled={!!reason || disabled}
                unresolved={unresolved}
                progress={film.progress}
                pending={pending}
                submit={(action) => submit({ action, cutId: latest.id })}
                recheck={(takeId) => submit({ action: "recheck", takeId })}
              />
            )}
            {pollError && <p role="alert">{pollError}</p>}
            {error && <p role="alert">{error}</p>}
          </>,
          bar,
        )}
    </section>
  );
}
