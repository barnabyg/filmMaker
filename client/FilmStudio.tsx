import { FilmFormat } from "./FilmFormat.tsx";
import { automaticOption } from "../shared/automatic.ts";
import { VisualReview } from "./VisualReview.tsx";
import { DeliveryResult } from "./DeliveryResult.tsx";
import { CutHistory } from "./CutHistory.tsx";
import { CutRepairs } from "./CutRepairs.tsx";
import { CorrectionPreview } from "./CorrectionPreview.tsx";
import { resolveRuntime } from "../shared/timing.ts";
import { openingProfile } from "../shared/opening.ts";
import { effectiveInputs, filmSize, isH3Film } from "../shared/production.ts";
import type { Storyboard } from "../shared/storyboard.ts";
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
import { AudioReview } from "./AudioReview.tsx";
import { useCutChecks } from "./useCutChecks.ts";
function aspect(size: ExportSettings) {
  const { x, y } = aspectRatio(size);
  return `${x}:${y}`;
}
const passes = {
  draft: {
    label: "Draft",
    action: "Render draft",
    summary: "Render a playable draft and stop.",
  },
  review: {
    label: "Draft for approval",
    action: "Render draft for approval",
    summary:
      "Stop for review. Only Render final approves the selected draft and applied edits.",
  },
  direct: {
    label: "Final now",
    action: "Render final now",
    summary:
      "Spend the full render cost immediately without a draft or approval step.",
  },
  automatic: {
    label: "Automatic review and repair",
    action: "Start automatic review and repair",
    summary:
      "Check picture and sound, repair within budget and render final if the draft passes. Check the final again.",
  },
};
export function FilmStudio({
  board,
  firstCut,
  automaticImages,
  planningImageIds,
  createFormat,
  onFirstCut,
  onImages,
  setPreset,
  navigation: { stage, setCut, navigate, setJobStatus },
  projectId,
  projectName,
  check,
  continueButton,
  returnToStoryboard,
  checkSummary,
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
  firstCut: HTMLDivElement | null;
  automaticImages: boolean | undefined;
  planningImageIds: string[];
  onFirstCut: (saved: Storyboard, submitted?: Storyboard) => void;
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
  const checks = useCutChecks(current);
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
  const [chosenFormat, setChosenFormat] = useState(false);
  const [mode, setMode] = useState<keyof typeof passes>("draft");
  const automatic = mode === "automatic";
  const direct = mode === "direct";
  const [advisory, setAdvisory] = useState(false);
  const [limit, setLimit] = useState("6");
  const reviewDraft = mode === "review";
  const guided = stage === "Brief" && !board.shots.length && firstCut;
  const formatBoard: Storyboard =
    guided &&
    !chosenFormat &&
    !board.revision &&
    board.filmPreset === "wide" &&
    !board.h3Resolution
      ? { ...board, filmPreset: "wide-large" }
      : board;
  const previous = latest?.target ?? latest?.settings ?? initialExport(board);
  const output = {
    ...(formatBoard.filmPreset
      ? filmSize(formatBoard, formatBoard.filmPreset, direct)
      : previous),
    fps: rate ?? previous.fps,
  };
  const { width, height, fps } = output;
  const draft = draftFormat(formatBoard, output);
  const option = automaticOption(film.automatic, formatBoard, draft, output);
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
      if (data.action === "first-cut" && result.latest)
        onFirstCut(result.latest.board, board);
      setCorrection(result.correction);
      if (result.correction) return;
      if (result.affected?.length)
        setReview({ data, affected: result.affected });
      else {
        setReview(null);
        setFilm(result);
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
  const primary = stage === "Brief" ? undefined : "primary";
  const reviewing = stage === "Review & export";
  const [formatOpen, setFormatOpen] = useState(false);
  const outputLabel = width
    ? `${width} × ${height} · ${fps || "—"} fps`
    : "Check resolution";
  const durationLabel = invalidExportField(output)
    ? "—"
    : `${Number(((cutTimeline({ board, settings: output }).at(-1)?.endFrame ?? 0) / fps).toFixed(3))} s`;
  const stillCount = board.shots.filter((shot) => {
    const { profile, references } = effectiveInputs(board, shot);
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
        <FilmFormat
          board={formatBoard}
          direct={direct}
          setPreset={(preset, resolution) => {
            setChosenFormat(true);
            setPreset(preset, resolution);
          }}
        />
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
  return (
    <section aria-label="Film export">
      {stage === "Brief" &&
        createFormat &&
        createPortal(settings, createFormat)}
      {guided &&
        createPortal(
          <>
            {draft && (
              <output aria-label="First cut settings">
                {!direct && (
                  <>
                    Draft {draft.width} × {draft.height} · {aspect(draft)} ·{" "}
                  </>
                )}
                Final {outputLabel} · {aspect(output)} · Target{" "}
                {resolveRuntime(board.brief).seconds} s. Shot count and duration
                pending planning. No take reuse.
              </output>
            )}
            {!board.defaults?.profile && (
              <p>
                The planner may mix workflows.{" "}
                {direct
                  ? "The displayed size works across all workflows and stays fixed after planning."
                  : "All shots use the smallest shared preset. Confirm the resulting sizes in Render."}
              </p>
            )}
            <label>
              First cut mode
              <select
                value={mode}
                disabled={busy || disabled}
                onChange={(e) => setMode(e.target.value as keyof typeof passes)}
              >
                {Object.entries(passes).map(([value, pass]) => (
                  <option
                    key={value}
                    value={value}
                    disabled={value === "automatic" && !option.id}
                  >
                    {pass.label}
                  </option>
                ))}
              </select>
            </label>
            {option.reason && <p>{option.reason}</p>}
            {!automatic && (
              <label>
                <input
                  type="checkbox"
                  checked={advisory}
                  disabled={busy || disabled}
                  onChange={(e) => setAdvisory(e.target.checked)}
                />
                Review references, picture and sound
              </label>
            )}
            {!automatic && advisory && (
              <p>
                Local checks can add time. Findings are advisory. They never
                start a retake or approve a final.
              </p>
            )}
            {automatic && (
              <label>
                Extra video render limit
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={limit}
                  disabled={busy || disabled}
                  onChange={(e) => setLimit(e.target.value)}
                />
              </label>
            )}
            <p>
              Save the brief and plan shots.{" "}
              {automaticImages === undefined
                ? "Waiting for reference images."
                : automaticImages
                  ? "Wan can generate missing portraits, settings or opening frames before video."
                  : "Use selected images only. No new stills."}{" "}
              {passes[mode].summary}
            </p>
            <button
              type="button"
              className="primary"
              disabled={
                !loaded ||
                busy ||
                disabled ||
                !!unresolved ||
                !!latest?.firstCut?.reference ||
                !draft ||
                (automatic &&
                  (!option.id ||
                    !limit ||
                    !Number.isSafeInteger(Number(limit)) ||
                    Number(limit) < 0)) ||
                !board.brief.scenario.trim() ||
                !!resolveRuntime(board.brief).blocker
              }
              onClick={() =>
                submit({
                  ...formatBoard,
                  action: "first-cut",
                  allowImageGeneration: automaticImages,
                  planningImageIds,
                  direct,
                  review: !automatic && advisory,
                  automatic,
                  ceiling: Number(limit),
                  reviewDraft,
                  settings: output,
                })
              }
            >
              {passes[mode].action}
            </button>
          </>,
          guided,
        )}
      <Rendering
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
          <h2>{starting ? "Starting film" : "Render film"}</h2>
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
                {draft.width === width &&
                  draft.height === height &&
                  " · Same size, one pass. No resolution savings. Approval skips a second render."}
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
            {draft && (
              <p>
                Draft stops after preview. Draft for approval waits for your
                decision in Review &amp; export.
              </p>
            )}
            <p>Final now · {passes.direct.summary}</p>
            {!board.filmPreset && (
              <p>Choose and save a film aspect ratio to render a draft.</p>
            )}
          </section>
          {settings}
          <div className="generation-state" data-blocked={!!reason}>
            <div role="status" aria-label="Workflow check">
              <span id="generation-readiness">{reason || workflow}</span>
            </div>
            {checkSummary}
          </div>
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
            <button
              type="button"
              aria-describedby={reason ? "generation-readiness" : undefined}
              disabled={!!reason || disabled || !draft}
              onClick={() => generate("draft")}
            >
              {passes.draft.action}
            </button>
            <button
              type="button"
              aria-describedby={reason ? "generation-readiness" : undefined}
              disabled={!!reason || disabled || !draft}
              onClick={() => generate("review-draft")}
            >
              {passes.review.action}
            </button>
            <button
              type="button"
              aria-describedby={reason ? "generation-readiness" : undefined}
              disabled={!!reason || disabled}
              className={reason || jobAction ? undefined : primary}
              onClick={() => generate()}
            >
              {passes.direct.action}
            </button>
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
      >
        <div className={reviewing ? "production-pane current-cut" : undefined}>
          <div hidden={!reviewing}>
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
            {[current, retained].map(
              (cut) =>
                cut && (
                  <section
                    key={cut.id}
                    aria-label={
                      cut === current ? "Selected cut" : "Retained cut"
                    }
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
                        Job {latest.id} failed. Download still uses cut {cut.id}
                        .
                      </p>
                    )}
                    {cut === current && revision > cut.board.revision && (
                      <p>Revision {revision} is not in this download.</p>
                    )}
                    {cut === current && dirty && (
                      <p>Unsaved changes are not in this download.</p>
                    )}
                    <video
                      ref={cut === current ? player : undefined}
                      aria-label={
                        cut.pass === "draft" ? "Draft player" : "Film player"
                      }
                      src={`/api/films/${cut.id}/media`}
                      controls
                      preload="metadata"
                    >
                      <track kind="captions" />
                    </video>
                    <DeliveryResult cut={cut} />
                    <p className="readout">
                      Cut {cut.id} · storyboard revision {cut.board.revision} ·{" "}
                      {cut.settings.width} × {cut.settings.height} ·{" "}
                      {cut.settings.fps} fps ·{" "}
                      {cut.pass === "draft" ? "Draft" : "Final"}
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
                      {cut.pass === "draft"
                        ? "Download draft"
                        : "Download film"}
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
            )}
            {current && (
              <CutHistory
                key={`history-${current.id}`}
                endpoint={endpoint}
                currentId={current.id}
              />
            )}
            {current && (
              <VisualReview
                key={current.id}
                cut={current}
                player={player}
                checks={checks}
              />
            )}
            {current?.pass === "draft" && current.target && (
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
                {latest?.status === "failed" &&
                latest.approvedDraftId === current.id ? (
                  <button type="button" onClick={() => navigate("Generate")}>
                    Review failed final
                  </button>
                ) : dirty || revision !== current.board.revision ? (
                  <p>
                    Save your changes and review a draft for the latest
                    storyboard.
                  </p>
                ) : (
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
                )}
              </section>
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
          {stage !== "Generate" && stage !== "Brief" && settings}
          {reviewing && (current || latest?.repair) && (
            <CutRepairs
              undo={() =>
                submit({ action: "undo-interval", cutId: current?.id })
              }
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
          )}
          {reviewing && latest && awaitingDecision(latest) && (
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
                Watch the whole cut with sound. Accept only if you agree with
                the difference.{" "}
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
          )}
          {reviewing && current && (
            <AudioReview
              key={current.id}
              assessment={checks.audio}
              cut={current}
              player={player}
              candidates={film.candidates}
              busy={busy || !!unresolved || review?.data.cutId === current.id}
              submit={(data) =>
                submit({ ...data, action: "mix", cutId: current.id })
              }
            />
          )}
        </div>
        <div hidden={!reviewing || !current} className="review-details">
          {current && (
            <CutEditor
              key={current.id}
              impacts={impacts}
              reviewing={reviewing}
              cut={current}
              locked={locked}
              marked={marked.filter(
                (id) =>
                  !locked.has(id) &&
                  current.board.shots.some((s) => s.id === id),
              )}
              reorderCut={reorderCut}
              mark={mark}
              playhead={() => player.current?.currentTime ?? 0}
              candidates={film.candidates}
              busy={busy || !!unresolved || review?.data.cutId === current.id}
              submit={(data) => submit({ ...data, cutId: current.id })}
            />
          )}
        </div>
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
