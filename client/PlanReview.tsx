import { shotTitle } from "./shotTitle.ts";
import {
  comparePlan,
  fields,
  fieldValue,
  type ReviewContext,
  type ReviewShot,
} from "./plan-changes.ts";
import { openingProfile } from "../shared/opening.ts";
import type { useProjectImages } from "./ImagePicker.tsx";
import { resolveRuntime } from "../shared/timing.ts";
import { h3Profile } from "../shared/h3.ts";
import { CheckField } from "./CheckField.tsx";
import {
  takeTiming,
  planningProfiles,
  shotIssue,
  type Brief,
  type Shot,
  type Storyboard,
} from "../shared/storyboard.ts";
import { type Ref, useEffect, useRef, useState } from "react";
export function FilmBrief({
  profile,
  changeProfile,
  children,
  createFormat,
  manual,
  scenarioRef,
  firstCut,
  brief,
  change,
  plan,
  planning,
  reviewing,
  error,
}: {
  profile: string;
  changeProfile: (profile: string) => void;
  children: React.ReactNode;
  createFormat: Ref<HTMLDivElement>;
  manual?: () => void;
  scenarioRef: Ref<HTMLTextAreaElement>;
  firstCut: Ref<HTMLDivElement>;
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
  const failure = error && (
    <p role="alert">
      {error} Retry with {guided ? "Plan timed beats" : "Plan shots"} or edit
      manually in Storyboard.
    </p>
  );
  const wasReviewing = useRef(reviewing);
  useEffect(() => {
    if (error || (wasReviewing.current && !reviewing))
      planButton.current?.focus();
    wasReviewing.current = reviewing;
  }, [error, reviewing]);
  return (
    <section className="production-pane brief">
      <div className="board-actions">
        <h2>Film brief</h2>
        {manual && (
          <button type="button" onClick={manual}>
            Build storyboard manually
          </button>
        )}
      </div>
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
      </div>
      <div ref={createFormat} />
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
      </div>
      {!guided && failure}
      <details className="planning-options">
        <summary>Planning options</summary>
        <div className="shot-fields">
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
          <label>
            Planning workflow
            <select
              value={profile}
              onChange={(e) => changeProfile(e.target.value)}
            >
              <option value="">
                Automatic planning · Wan text for manual shots
              </option>
              {planningProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="board-actions">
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
      </details>
      {guided && failure}
      {children}
      {!reviewing && <div ref={firstCut} className="first-cut" />}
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
  board,
  assets,
  cut,
  output,
  takes,
  reviewRef,
  brief,
  apply,
  discard,
}: ReviewContext & {
  shots: Shot[];
  board: Storyboard;
  assets: ReturnType<typeof useProjectImages>;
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
  const { proposals, promptIds, removed } = comparePlan(board, shots, {
    cut,
    output,
    takes,
  });
  const images = new Map(assets.images.map((image) => [image.id, image]));
  function references(label: string, shot: ReviewShot) {
    const bindings = shot.references;
    return (
      <section aria-label={label}>
        <h4>{label}</h4>
        {bindings.length === 0 &&
          (shot.continuation
            ? "Source frame"
            : shot.profile === openingProfile.id
              ? "Generated from prompt"
              : "None")}
        <div className="review-images">
          {bindings.map(({ role, imageId }, i) => {
            const image = images.get(imageId);
            const name =
              board.library?.[imageId]?.name || image?.name || "Missing image";
            return (
              <div key={role}>
                {image && (
                  <img src={`${assets.endpoint}/${imageId}`} alt={name} />
                )}
                <span>
                  {i + 1} · {role}
                  <br />
                  {name} · {imageId.slice(0, 8)}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    );
  }
  return (
    <section ref={panel} className="plan-review" aria-label="Proposed changes">
      <h3>Proposed changes</h3>
      <p>
        {shots.length} shots ·{" "}
        {Number(shots.reduce((n, s) => n + s.duration, 0).toFixed(3))} s
        proposed · target {brief.runtime} s
        {shots.length > 0 && proposals.every((p) => !shotIssue(p.s)) && (
          <>
            {" "}
            · Estimated source per pass{" "}
            {Number(
              proposals
                .reduce((seconds, p) => {
                  const timing = takeTiming(p.s.profile, p.s.duration);
                  return seconds + timing.frames / timing.fps;
                }, 0)
                .toFixed(3),
            )}{" "}
            s
          </>
        )}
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
          {proposals.map((proposal, i) => {
            const { s, prior, old, changes, promptChanged, referencesChanged } =
              proposal;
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
                      : changes.length || referencesChanged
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
                  {!changes.includes("transition") && (
                    <div>
                      <dt>Transition</dt>
                      <dd>{s.transitionLabel}</dd>
                    </div>
                  )}
                  {changes
                    .filter(
                      (k) =>
                        k !== "prompt" &&
                        (old || (k !== "duration" && k !== "adapters")) &&
                        (s[k] || old?.[k]),
                    )
                    .map((k) => (
                      <div key={k}>
                        <dt>{fields[k]}</dt>
                        <dd>
                          {old && <del>{fieldValue(old, k)} → </del>}
                          {fieldValue(s, k)}
                        </dd>
                      </div>
                    ))}
                </dl>
                {referencesChanged && (
                  <div className="review-references">
                    {old && references("Previous references", old)}
                    {references("Proposed references", s)}
                  </div>
                )}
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
            Remove shot {board.shots.findIndex((shot) => shot.id === s.id) + 1}{" "}
            · {shotTitle(s)}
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
