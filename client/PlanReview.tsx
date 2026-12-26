import { shotTitle } from "./shotTitle.ts";
import { resolveRuntime } from "../shared/timing.ts";
import { h3Profile } from "../shared/h3.ts";
import { CheckField } from "./CheckField.tsx";
import {
  planningProfiles,
  shotFields,
  shotIssue,
  type Brief,
  type Shot,
} from "../shared/storyboard.ts";
import { type Ref, useEffect, useRef, useState } from "react";
export function FilmBrief({
  scenarioRef,
  brief,
  change,
  plan,
  planning,
  reviewing,
  error,
}: {
  scenarioRef: Ref<HTMLTextAreaElement>;
  brief: Brief;
  change: (next: Brief) => void;
  plan: (guided: boolean, prepareReferences?: boolean) => void;
  planning: boolean;
  reviewing: boolean;
  error: string;
}) {
  const planButton = useRef<HTMLButtonElement | null>(null);
  const [guided, setGuided] = useState(false);
  const [prepareReferences, setPrepareReferences] = useState(false);
  const target = resolveRuntime(brief);
  const wasReviewing = useRef(reviewing);
  useEffect(() => {
    if (error || (wasReviewing.current && !reviewing))
      planButton.current?.focus();
    wasReviewing.current = reviewing;
  }, [error, reviewing]);
  return (
    <section className="production-pane brief">
      <h2>Film brief</h2>
      <div className="shot-fields">
        <label>
          Scenario
          <textarea
            ref={scenarioRef}
            value={brief.scenario}
            maxLength={12000}
            rows={2}
            onChange={(e) => change({ ...brief, scenario: e.target.value })}
          />
        </label>
        <div className="brief-runtime">
          <CheckField field="runtime" label="Target runtime (seconds)">
            <input
              type="number"
              step="any"
              min="0.001"
              max="3600"
              value={brief.runtime || ""}
              onInput={(e) =>
                change({
                  ...brief,
                  runtime: Number(e.currentTarget.value),
                  runtimeEdited: true,
                })
              }
            />
          </CheckField>
          <p>
            Guided target · {target.seconds} s · {target.explanation}
          </p>
          {target.blocker && <p>{target.blocker}</p>}
        </div>
        <label>
          Visual style
          <textarea
            value={brief.style}
            rows={2}
            maxLength={12000}
            onChange={(e) => change({ ...brief, style: e.target.value })}
          />
        </label>
        <label>
          Supplied dialogue
          <textarea
            value={brief.dialogue}
            rows={2}
            maxLength={12000}
            onChange={(e) => change({ ...brief, dialogue: e.target.value })}
          />
        </label>
      </div>
      {error && (
        <p role="alert">
          {error} Retry with {guided ? "Plan timed beats" : "Plan shots"} or
          edit manually in Storyboard.
        </p>
      )}
      <div className="board-actions">
        <button
          type="button"
          className={reviewing ? undefined : "primary"}
          disabled={reviewing || !brief.scenario.trim()}
          onClick={(e) => {
            planButton.current = e.currentTarget;
            setGuided(false);
            plan(false);
          }}
        >
          {planning && !guided ? "Planning shots…" : "Plan shots"}
        </button>
        <button
          type="button"
          disabled={reviewing || !brief.scenario.trim() || !!target.blocker}
          onClick={(e) => {
            planButton.current = e.currentTarget;
            setGuided(true);
            plan(true, prepareReferences);
          }}
        >
          {planning && guided ? "Planning timed beats…" : "Plan timed beats"}
        </button>
        <label>
          <input
            type="checkbox"
            checked={prepareReferences}
            disabled={reviewing}
            onChange={(e) => setPrepareReferences(e.target.checked)}
          />
          Create missing references with Wan when planning timed beats
        </label>
      </div>
    </section>
  );
}
export function dialogueNotes(shots: Shot[], brief: Brief) {
  const notes: string[] = [];
  if (brief.performances) {
    for (const [i, shot] of shots.entries()) {
      if (
        shot.sound === "Silent Wan" &&
        [shots[i - 1], shots[i + 1]].some(
          (next) =>
            next?.profile === h3Profile.id &&
            next.sound !== "Complete silence.",
        )
      )
        notes.push(
          `Shot ${i + 1} is silent. Check the break in ambience at this cut or use H3.`,
        );
    }
    return notes;
  }
  const lines = shots.map((s) => s.dialogue).join("\n");
  for (const line of brief.dialogue
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)) {
    if (!lines.includes(line)) notes.push(`Unassigned dialogue: “${line}”`);
  }
  for (const [i, s] of shots.entries()) {
    const words = s.dialogue.trim().split(/\s+/).filter(Boolean).length;
    if (words > 2.5 * s.duration)
      notes.push(
        `Shot ${i + 1} dialogue needs approximately ${(words / 2.5).toFixed(1)} s at 150 words/min. The shot has ${s.duration} s.`,
      );
  }
  return [...new Set(notes)];
}
const fields = {
  ...shotFields,
  profile: "Workflow",
  duration: "Cut duration (seconds)",
} as const;
function PromptValue({ label, text }: { label: string; text: string }) {
  return (
    <section aria-label={label}>
      <h4>{label}</h4>
      <div className="prompt-text">{text.trim() ? text : "(cleared)"}</div>
    </section>
  );
}

export function PlanReview({
  shots,
  original,
  reviewRef,
  brief,
  apply,
  discard,
}: {
  shots: Shot[];
  original: Shot[];
  reviewRef: React.RefObject<HTMLElement | null>;
  brief: Brief;
  apply: () => void;
  discard: () => void;
}) {
  useEffect(() => {
    reviewRef.current?.focus();
  }, [reviewRef]);
  const [expanded, setExpanded] = useState<string[]>([]);
  const panel = useRef<HTMLElement>(null);
  function showPrompts(ids: string[]) {
    setExpanded(ids);
    panel.current?.scrollIntoView({ block: "nearest" });
  }
  const previous = new Map(
    original.map((shot, index) => [shot.id, { shot, index }]),
  );
  const proposals = shots.map((s) => {
    const prior = previous.get(s.id);
    const old = prior?.shot;
    const changes = (Object.keys(fields) as (keyof typeof fields)[]).filter(
      (key) => !old || old[key] !== s[key],
    );
    return {
      s,
      prior,
      old,
      changes,
      promptChanged: changes.includes("prompt"),
    };
  });
  const promptIds = proposals.filter((p) => p.promptChanged).map((p) => p.s.id);
  const removed = original.filter(
    (prev) => !shots.some((next) => prev.id === next.id),
  );
  return (
    <section ref={panel} className="plan-review" aria-label="Proposed changes">
      <h3>Proposed changes</h3>
      <p>
        {shots.length} shots ·{" "}
        {Number(shots.reduce((n, s) => n + s.duration, 0).toFixed(3))} s
        proposed · target {brief.runtime} s
      </p>
      <div className="board-actions">
        {promptIds.length > 0 && (
          <>
            <button type="button" onClick={() => showPrompts(promptIds)}>
              Expand all prompts
            </button>
            <button type="button" onClick={() => showPrompts([])}>
              Collapse all prompts
            </button>
          </>
        )}
        <button type="button" className="primary" onClick={apply}>
          Apply proposal
        </button>
        <button type="button" onClick={discard}>
          Discard proposal
        </button>
      </div>
      <section
        className="shot-changes"
        tabIndex={-1}
        aria-label="Shot changes"
        ref={reviewRef}
      >
        <ol>
          {proposals.map(({ s, prior, old, changes, promptChanged }, i) => {
            const open = expanded.includes(s.id);
            const words = s.prompt.match(/\S+/g)?.length ?? 0;
            return (
              <li key={s.id}>
                <strong>
                  Shot {i + 1} · {shotTitle(s)}
                </strong>
                {brief.performances
                  ?.filter((line) => line.shotId === s.id)
                  .map((line) => (
                    <p key={line.start}>
                      Shot {i + 1} · {line.start}–{line.end} s · {line.speaker}{" "}
                      (S{line.voice}) {line.offScreen && "off-screen"} ·{" "}
                      {line.language} · “{line.text}”
                    </p>
                  ))}
                <p>
                  {s.duration} s ·{" "}
                  {s.locked
                    ? "Locked"
                    : !old
                      ? "New shot"
                      : changes.length
                        ? "Revised"
                        : "Retained"}
                  {old &&
                    promptChanged &&
                    (s.prompt.trim()
                      ? " · Prompt changed"
                      : " · Prompt cleared")}
                  {prior && i !== prior.index
                    ? ` · previously shot ${prior.index + 1}`
                    : ""}
                </p>
                <dl>
                  {changes
                    .filter(
                      (k) =>
                        k !== "prompt" &&
                        (k !== "duration" || old) &&
                        (s[k] || old?.[k]),
                    )
                    .map((k) => (
                      <div key={k}>
                        <dt>{fields[k]}</dt>
                        <dd>
                          {old?.[k] && <del>{old[k]} → </del>}
                          {k === "profile"
                            ? planningProfiles.find((p) => p.id === s.profile)
                                ?.name || s.profile
                            : String(s[k]) || "(cleared)"}
                        </dd>
                      </div>
                    ))}
                </dl>
                {promptChanged && (
                  <>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() =>
                        setExpanded(
                          open
                            ? expanded.filter((id) => id !== s.id)
                            : [...expanded, s.id],
                        )
                      }
                    >
                      <span aria-hidden="true">{open ? "▾" : "▸"} </span>Shot{" "}
                      {i + 1} render prompt · {words}{" "}
                      {words === 1 ? "word" : "words"}
                    </button>
                    {open && (
                      <>
                        {old && (
                          <PromptValue
                            label="Previous prompt"
                            text={old.prompt}
                          />
                        )}
                        <PromptValue label="Proposed prompt" text={s.prompt} />
                      </>
                    )}
                  </>
                )}
                {shotIssue(s) && (
                  <p role="alert">
                    Shot {i + 1}: {shotIssue(s)}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
        {removed.map((s) => (
          <p key={s.id}>
            Remove shot {original.indexOf(s) + 1} · {shotTitle(s)}
          </p>
        ))}
        {dialogueNotes(shots, brief).map((note) => (
          <p key={note} role="alert">
            {note}
          </p>
        ))}
      </section>
    </section>
  );
}
