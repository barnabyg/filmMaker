import { useEffect, useState } from "react";
import {
  blankShot,
  blankStoryboard,
  planningProfiles,
  shotFields,
  shotIssue,
  type Shot,
  type Storyboard as Board,
} from "../shared/storyboard.ts";
import { OpeningTransition } from "./OpeningTransition.tsx";
import { openingProfile } from "../shared/opening.ts";
import { api } from "./api.ts";
import "./storyboard.css";
import { FilmBrief, PlanReview, dialogueNotes } from "./PlanReview.tsx";
export function Storyboard({
  projectId,
  renderFooter,
}: {
  projectId: string;
  renderFooter?: (revision: number, dirty: boolean) => React.ReactNode;
}) {
  const endpoint = `/api/projects/${projectId}/storyboard`;
  const [board, setBoard] = useState<Board>(blankStoryboard);
  const [selection, select] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [proposal, setProposal] = useState<Shot[] | null>(null);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    api<Board>(endpoint)
      .then((saved) => {
        setBoard(saved);
        setStatus(`Saved revision ${saved.revision}`);
      })
      .catch((e) => setError(String(e)))
      .finally(() => setBusy(false));
  }, [endpoint]);
  const index = Math.max(
    0,
    board.shots.findIndex((s) => s.id === selection),
  );
  const shot = board.shots[index];
  function edit(next: Board) {
    setBoard(next);
    setDirty(true);
    setProposal(null);
    setStatus("Unsaved changes");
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
  async function save() {
    setBusy(true);
    try {
      const saved = await api<Board>(endpoint, board);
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
  return (
    <section className="storyboard">
      <h2>Storyboard</h2>
      <fieldset disabled={busy}>
        <FilmBrief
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
                dirty ? "Unsaved changes" : `Saved revision ${board.revision}`,
              );
            }}
          />
        )}
        <div className="board-columns">
          <div>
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
                  <button
                    type="button"
                    aria-pressed={s.id === shot?.id}
                    onClick={() => select(s.id)}
                  >
                    {i + 1}. {s.action || s.prompt || "Untitled shot"} ·{" "}
                    {s.duration} s{s.locked ? " · locked" : ""}
                  </button>
                </li>
              ))}
            </ol>
            <button
              type="button"
              onClick={() => {
                const s = blankShot();
                select(s.id);
                edit({ ...board, shots: [...board.shots, s] });
              }}
            >
              Add shot
            </button>
          </div>
          {shot && (
            <div>
              <h3>Shot {index + 1}</h3>
              <fieldset className="shot-fields" disabled={shot.locked}>
                <label>
                  Planned workflow
                  <select
                    value={shot.profile}
                    onChange={(e) =>
                      updateShot({
                        profile: e.target.value,
                        continuation: undefined,
                        openingImageId: undefined,
                        loraStrength: undefined,
                      })
                    }
                  >
                    {planningProfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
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
                {shot.profile === openingProfile.id && (
                  <OpeningTransition
                    key={shot.id}
                    projectId={projectId}
                    shot={shot}
                    earlier={board.shots.slice(0, index)}
                    update={updateShot}
                    onError={setError}
                  />
                )}
                {Object.entries(shotFields).map(([key, label]) => (
                  <label key={key}>
                    {label}
                    <textarea
                      rows={2}
                      maxLength={12000}
                      value={shot[key as keyof typeof shotFields]}
                      onChange={(e) => updateShot({ [key]: e.target.value })}
                    />
                  </label>
                ))}
              </fieldset>
              {shotIssue(shot) && (
                <p role="alert">
                  Shot {index + 1}: {shotIssue(shot)}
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
        </div>
        {dialogueNotes(board.shots, board.brief).map((note) => (
          <p key={note} role="alert">
            {note}
          </p>
        ))}
        <button type="button" disabled={!!proposal} onClick={save}>
          Save storyboard
        </button>
      </fieldset>
      <p role="status" aria-label="Storyboard status">
        {status}
      </p>
      {renderFooter?.(board.revision, dirty || busy || !!proposal)}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
