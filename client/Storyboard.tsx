import { FilmStudio } from "./FilmStudio.tsx";
import { defaultExport, type ExportSettings } from "../shared/film.ts";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  blankShot,
  blankStoryboard,
  shotFields,
  shotIssue,
  type Shot,
  type Storyboard as Board,
} from "../shared/storyboard.ts";
import type { Take } from "../shared/types.ts";
import { OpeningTransition } from "./OpeningTransition.tsx";
import { openingProfile } from "../shared/opening.ts";
import { ReferenceLibrary } from "./ReferenceLibrary.tsx";
import { InputInspector } from "./InputInspector.tsx";
import { effectiveInputs } from "../shared/production.ts";
import type { useProjectImages } from "./ImagePicker.tsx";
import { api } from "./api.ts";
import "./storyboard.css";
import "./production.css";
import { FilmBrief, PlanReview, dialogueNotes } from "./PlanReview.tsx";
function shotTitle(shot: Shot) {
  return shot.action.trim() || shot.prompt.trim() || "Untitled shot";
}

export function Storyboard({
  projectId,
  takes,
  assets,
}: {
  projectId: string;
  takes: Take[];
  assets: ReturnType<typeof useProjectImages>;
}) {
  const endpoint = `/api/projects/${projectId}/storyboard`;
  const [board, setBoard] = useState<Board>(blankStoryboard);
  const [selection, select] = useState("");
  const [marked, setMarked] = useState<string[]>([]);
  function mark(id: string, checked: boolean) {
    setMarked((previous) =>
      checked
        ? [...new Set([...previous, id])]
        : previous.filter((key) => key !== id),
    );
  }
  const selectedShots = board.shots.filter((s) => marked.includes(s.id));
  function lockSelection(locked: boolean) {
    edit({
      ...board,
      shots: board.shots.map((s) =>
        marked.includes(s.id) ? { ...s, locked } : s,
      ),
    });
  }
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [assetId, setAsset] = useState("");
  const [busy, setBusy] = useState(true);
  const [proposal, setProposal] = useState<Shot[] | null>(null);
  const [dirty, setDirty] = useState(false);
  const draftKey = `filmMaker.storyboard.draft:${projectId}`;
  const [savedSnapshot, setSavedSnapshot] = useState<string>();
  const storedDraft = useRef<string | null>(null);
  const [draft, setDraft] = useState<Board | null>(null);
  const [recoveryError, setRecoveryError] = useState(false);
  function clearMatchingDraft() {
    if (storedDraft.current === null) return;
    try {
      if (localStorage.getItem(draftKey) === storedDraft.current)
        localStorage.removeItem(draftKey);
      storedDraft.current = null;
    } catch {
      setRecoveryError(true);
    }
  }
  useEffect(() => {
    api<Board>(endpoint)
      .then((saved) => {
        setBoard(saved);
        const snapshot = JSON.stringify(saved);
        setSavedSnapshot(snapshot);
        try {
          const stored = localStorage.getItem(draftKey);
          storedDraft.current = stored;
          if (stored && stored !== snapshot) {
            const recovered: Board = JSON.parse(stored);
            if (
              !Number.isSafeInteger(recovered.revision) ||
              !recovered.brief ||
              !Array.isArray(recovered.shots)
            )
              throw new Error("Invalid storyboard draft");
            setDraft(recovered);
          }
        } catch {
          setRecoveryError(true);
        }
        setStatus(`Saved revision ${saved.revision}`);
      })
      .catch((e) => setError(String(e)))
      .finally(() => setBusy(false));
  }, [endpoint, draftKey]);
  const index = Math.max(
    0,
    board.shots.findIndex((s) => s.id === selection),
  );
  const shot = board.shots[index];
  function edit(next: Board) {
    setBoard(next);
    const serialized = JSON.stringify(next);
    const changed = serialized !== savedSnapshot;
    try {
      if (changed) {
        localStorage.setItem(draftKey, serialized);
        storedDraft.current = serialized;
        setRecoveryError(false);
      } else clearMatchingDraft();
    } catch {
      setRecoveryError(true);
    }
    setDirty(changed);
    setProposal(null);
    setStatus(changed ? "Unsaved changes" : `Saved revision ${next.revision}`);
    setError("");
  }
  function updateShot(changes: Partial<Shot>) {
    edit({
      ...board,
      shots: board.shots.map((s) =>
        s.id === shot.id ? { ...s, ...changes } : s,
      ),
    });
  }
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const briefRef = useRef<HTMLDetailsElement>(null);
  const scenarioRef = useRef<HTMLTextAreaElement>(null);
  function openBrief() {
    if (briefRef.current) briefRef.current.open = true;
    scenarioRef.current?.focus();
  }
  function addShot() {
    const added = blankShot();
    flushSync(() => {
      edit({ ...board, shots: [...board.shots, added] });
      select(added.id);
      setPreview("shot");
    });
    promptRef.current?.focus();
  }
  function move(offset: number) {
    const shots = [...board.shots];
    shots.splice(index, 1);
    shots.splice(index + offset, 0, shot);
    select(shot.id);
    edit({ ...board, shots });
  }
  async function plan() {
    setBusy(true);
    setError("");
    setStatus("Planning shots…");
    try {
      const result = await api<{ shots: Shot[] }>(`${endpoint}/plan`, board);
      setProposal(result.shots);
      setStatus("Review the proposed changes");
    } catch (e) {
      setError(String(e));
      setStatus(dirty ? "Unsaved changes" : `Saved revision ${board.revision}`);
    } finally {
      setBusy(false);
    }
  }
  async function preflight(settings: ExportSettings) {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ shots: number }>(`${endpoint}/preflight`, {
        ...board,
        settings,
      });
      setStatus(
        `${result.shots} shots ready · ${dirty ? "Unsaved changes" : `Saved revision ${board.revision}`}`,
      );
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    setBusy(true);
    try {
      const saved = await api<Board>(endpoint, board);
      clearMatchingDraft();
      setSavedSnapshot(JSON.stringify(saved));
      setDirty(false);
      setBoard(saved);
      setStatus(`Saved revision ${saved.revision}`);
      setError("");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  const [output, onOutput] = useState(defaultExport);
  const [workflowCheck, setWorkflowCheck] = useState("");
  useEffect(() => {
    setWorkflowCheck("");
    if (!shot?.prompt.trim()) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        await api(`/api/projects/${projectId}/storyboard/preflight`, {
          ...board,
          shotId: shot.id,
          settings: output,
        });
        if (current) setWorkflowCheck("Workflow ready");
      } catch (e) {
        if (current) setWorkflowCheck(String(e));
      }
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [board, shot, projectId, output]);
  const resolved = shot && effectiveInputs(board, shot);
  const issue = shot && shotIssue({ ...shot, profile: resolved.profile });
  const [preview, setPreview] = useState<"shot" | "reference">("shot");
  const readyTake = takes.find(
    (t) => t.shotId === shot?.id && t.status === "ready",
  );
  const picture =
    preview === "reference" && assetId
      ? assetId
      : resolved?.references[0]?.imageId || assetId;
  const pictureName =
    board.library?.[picture]?.name ||
    assets.images.find((i) => i.id === picture)?.name;
  return (
    <section className="production storyboard">
      {draft && (
        <section aria-label="Storyboard draft">
          <p>
            Unsaved draft based on revision {draft.revision}. Saved revision{" "}
            {board.revision} is open.
          </p>
          <button
            type="button"
            disabled={draft.revision !== board.revision}
            onClick={() => {
              setBoard(draft);
              setDirty(true);
              setStatus("Unsaved changes");
              setDraft(null);
            }}
          >
            Restore draft
          </button>
          <button
            type="button"
            onClick={() => {
              clearMatchingDraft();
              setDraft(null);
            }}
          >
            Discard draft
          </button>
        </section>
      )}
      <fieldset
        disabled={busy || !savedSnapshot || !!draft}
        className="production-layout"
      >
        <ReferenceLibrary
          board={board}
          edit={edit}
          assets={assets}
          selected={assetId}
          select={(id) => {
            setAsset(id);
            setPreview("reference");
          }}
          selectShot={(id) => {
            select(id);
            setPreview("shot");
          }}
          onError={setError}
          scene={shot?.scene || ""}
        />
        <div className="production-pane preview-pane">
          <div className="monitor-title">
            <h2>Preview</h2>
            {readyTake && (
              <button
                type="button"
                onClick={() =>
                  setPreview(preview === "shot" ? "reference" : "shot")
                }
              >
                {preview === "shot" ? "View reference" : "Play selected shot"}
              </button>
            )}
          </div>
          <div className="preview-canvas">
            {readyTake && preview === "shot" ? (
              <video
                aria-label="Selected shot preview"
                key={readyTake.id}
                src={`/api/takes/${readyTake.id}/media`}
                controls
                preload="metadata"
              >
                <track kind="captions" />
              </video>
            ) : picture ? (
              <figure>
                <img
                  src={`${assets.endpoint}/${picture}`}
                  alt={pictureName || "Reference preview"}
                />
                <figcaption>{pictureName}</figcaption>
              </figure>
            ) : shot ? (
              <span>{shot.prompt || "Untitled shot"}</span>
            ) : null}
            {!shot && (
              <div className="preview-start">
                <button type="button" onClick={addShot}>
                  Add first shot
                </button>
                <button type="button" onClick={openBrief}>
                  Plan from a brief
                </button>
              </div>
            )}
          </div>
          <FilmBrief
            briefRef={briefRef}
            scenarioRef={scenarioRef}
            brief={board.brief}
            change={(brief) => edit({ ...board, brief })}
            plan={plan}
          />
          {proposal && (
            <PlanReview
              shots={proposal}
              original={board.shots}
              brief={board.brief}
              apply={() => edit({ ...board, shots: proposal })}
              discard={() => {
                setProposal(null);
                setStatus(
                  dirty
                    ? "Unsaved changes"
                    : `Saved revision ${board.revision}`,
                );
              }}
            />
          )}

          <FilmStudio
            onOutput={onOutput}
            marked={marked}
            mark={mark}
            projectId={projectId}
            revision={board.revision}
            dirty={dirty || busy || !!proposal}
            check={board.shots.length > 0 && !proposal ? preflight : undefined}
          />
        </div>
        <aside
          className="production-pane production-inspector"
          aria-label="Storyboard inspector"
        >
          <h2>Shot inspector</h2>
          {!shot && (
            <InputInspector
              projectOnly
              board={board}
              edit={edit}
              shot={blankShot()}
              update={updateShot}
              images={assets.images}
            />
          )}
          {shot && (
            <div>
              <h3 className="active-shot-title">
                Shot {index + 1} · {shotTitle(shot)}
              </h3>
              <fieldset className="shot-fields" disabled={shot.locked}>
                <label>
                  Render prompt
                  <textarea
                    ref={promptRef}
                    aria-label="Render prompt"
                    rows={4}
                    maxLength={12000}
                    value={shot.prompt}
                    onChange={(e) => updateShot({ prompt: e.target.value })}
                  />
                </label>
                <InputInspector
                  board={board}
                  edit={edit}
                  shot={shot}
                  update={updateShot}
                  images={assets.images}
                />
                <label>
                  Cut duration (seconds)
                  <input
                    type="number"
                    step="any"
                    value={shot.duration || ""}
                    onChange={(e) =>
                      updateShot({ duration: Number(e.target.value) })
                    }
                  />
                </label>
                {resolved?.profile === openingProfile.id && (
                  <OpeningTransition
                    key={shot.id}
                    projectId={projectId}
                    shot={shot}
                    earlier={board.shots.slice(0, index)}
                    update={updateShot}
                    onError={setError}
                  />
                )}
                {Object.entries(shotFields)
                  .filter(([key]) => key !== "prompt")
                  .map(([key, label]) => (
                    <label key={key}>
                      {label}
                      <textarea
                        aria-label={label}
                        rows={2}
                        maxLength={12000}
                        value={shot[key as keyof typeof shotFields]}
                        onChange={(e) => updateShot({ [key]: e.target.value })}
                      />
                    </label>
                  ))}
              </fieldset>
              {workflowCheck && (
                <p role="status" aria-label="Workflow check">
                  {workflowCheck}
                </p>
              )}
              {issue && (
                <p role="alert">
                  Shot {index + 1}: {issue}
                </p>
              )}
              <div className="board-actions">
                <button
                  type="button"
                  disabled={index === 0}
                  onClick={() => move(-1)}
                >
                  Move up
                </button>
                <button
                  type="button"
                  disabled={index === board.shots.length - 1}
                  onClick={() => move(1)}
                >
                  Move down
                </button>
                <button
                  type="button"
                  onClick={() => updateShot({ locked: !shot.locked })}
                >
                  {shot.locked ? "Unlock shot" : "Lock shot"}
                </button>
                <button
                  type="button"
                  disabled={shot.locked}
                  onClick={() =>
                    edit({
                      ...board,
                      shots: board.shots.filter((s) => s.id !== shot.id),
                    })
                  }
                >
                  Remove shot
                </button>
              </div>
            </div>
          )}
        </aside>
        <section className="production-pane shot-rail">
          <div className="rail-heading">
            <h2>Storyboard</h2>
            <p role="status" aria-label="Storyboard status">
              {status}
            </p>
            {recoveryError && (
              <p role="alert">
                Local draft recovery is unavailable in this browser.
              </p>
            )}
          </div>
          <p>
            Total cut length ·{" "}
            {Number(
              board.shots
                .reduce((total, s) => total + s.duration, 0)
                .toFixed(3),
            )}{" "}
            s
          </p>
          <ol>
            {board.shots.map((s, i) => (
              <li key={s.id}>
                <input
                  type="checkbox"
                  aria-label={`Include shot ${i + 1} in batch`}
                  checked={marked.includes(s.id)}
                  onChange={(e) => mark(s.id, e.target.checked)}
                />
                <button
                  type="button"
                  aria-pressed={s.id === shot?.id}
                  onClick={() => {
                    select(s.id);
                    setPreview("shot");
                  }}
                >
                  {effectiveInputs(board, s).references[0] && (
                    <img
                      alt=""
                      src={`${assets.endpoint}/${effectiveInputs(board, s).references[0].imageId}`}
                    />
                  )}
                  <span className="rail-copy">
                    <span className="rail-title">
                      {i + 1}. {shotTitle(s)}
                    </span>
                    <span className="rail-duration">
                      {s.duration} s{s.locked ? " · locked" : ""}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          {selectedShots.length > 0 && (
            <div className="board-actions">
              <span>{selectedShots.length} selected</span>
              <button
                type="button"
                disabled={selectedShots.every((s) => s.locked)}
                onClick={() => lockSelection(true)}
              >
                Lock selected shots
              </button>
              <button
                type="button"
                disabled={selectedShots.every((s) => !s.locked)}
                onClick={() => lockSelection(false)}
              >
                Unlock selected shots
              </button>
              <button type="button" onClick={() => setMarked([])}>
                Clear selection
              </button>
            </div>
          )}
          <button type="button" onClick={addShot}>
            Add shot
          </button>

          {dialogueNotes(board.shots, board.brief).map((note) => (
            <p key={note} role="alert">
              {note}
            </p>
          ))}
          <button type="button" disabled={!!proposal} onClick={save}>
            Save storyboard
          </button>

          {error && <p role="alert">{error}</p>}
        </section>
      </fieldset>
    </section>
  );
}
