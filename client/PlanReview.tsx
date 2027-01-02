import { PaneControls } from "./PaneControls.tsx";
import "./plan-comparison.css";
import { PlanningStatus } from "./StudioStatus.tsx";
import { castIssue } from "../shared/cast.ts";
import { ShotCast, ShotSetting } from "./ShotCast.tsx";
import { cue, scenarioLines, scenarioLimit } from "../shared/dialogue.ts";
import {
  ShotReferences,
  assignmentRoles,
  assignmentTitle,
} from "./ShotReferences.tsx";
import { referenceUsage } from "./referenceUsage.ts";
import {
  automaticImages,
  planningImages,
  type Binding,
} from "../shared/production.ts";
import { shotTitle } from "./shotTitle.ts";
import {
  comparePlan,
  fields,
  fieldValue,
  type ReviewContext,
  type ReviewShot,
} from "./plan-changes.ts";
import { openingProfile } from "../shared/opening.ts";
import { referenceLabels, type useProjectImages } from "./ImagePicker.tsx";
import { resolveRuntime } from "../shared/timing.ts";
import { shotSeconds } from "../shared/film.ts";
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
import { type Ref, type RefObject, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

function ScenarioEditor({
  scenarioRef,
  value,
  change,
}: {
  scenarioRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  change: (value: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(false);
  function moveEditor(open: boolean) {
    const field = scenarioRef.current;
    if (!field) return;
    const { selectionStart, selectionEnd, selectionDirection } = field;
    flushSync(() => setExpanded(open));
    if (open) dialog.current?.showModal();
    scenarioRef.current?.setSelectionRange(
      selectionStart,
      selectionEnd,
      selectionDirection,
    );
  }
  const field = (
    <label>
      Scenario
      <textarea
        ref={scenarioRef}
        value={value}
        maxLength={scenarioLimit}
        placeholder="Describe each scene and put spoken lines in quotation marks."
        rows={2}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
  return (
    <div className="prompt-editor">
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => moveEditor(true)}
      >
        Expand editor
      </button>
      {!expanded && field}
      <dialog
        className="prompt-dialog"
        ref={dialog}
        aria-label="Expanded editor"
        onClose={(e) => {
          if (!e.currentTarget.open) moveEditor(false);
        }}
      >
        {expanded && field}
        <div className="prompt-actions">
          <output>
            {value.length} / {scenarioLimit} characters
          </output>
          <button type="button" onClick={() => dialog.current?.close()}>
            Close editor
          </button>
        </div>
      </dialog>
    </div>
  );
}

export function FilmBrief({
  settings,
  profile,
  changeProfile,
  children,
  images,
  imagesReady,
  planFromText,
  generateImages,
  createFormat,
  manual,
  scenarioRef,
  brief,
  change,
  plan,
  planning,
  request,
  reviewing,
  existing,
  stale,
  error,
}: {
  profile: string;
  changeProfile: (profile: string) => void;
  settings: React.ReactNode;
  children: React.ReactNode;
  images: React.ReactNode;
  imagesReady: boolean;
  planFromText: boolean;
  generateImages: boolean;
  createFormat: Ref<HTMLDivElement>;
  manual?: () => void;
  scenarioRef: RefObject<HTMLTextAreaElement | null>;
  brief: Brief;
  change: (next: Brief) => void;
  plan: (guided: boolean) => void;
  planning: boolean;
  request?: { id: string; started: number };
  reviewing: boolean;
  existing: boolean;
  stale: boolean;
  error: string;
}) {
  const planButton = useRef<HTMLButtonElement | null>(null);
  const [guided, setGuided] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(true);
  const target = resolveRuntime(brief);
  const planLabel = existing ? "Propose changes" : "Plan shots";
  const operation = guided ? "Plan timed beats" : planLabel;
  const planDisabled =
    !imagesReady || (reviewing && !stale) || !brief.scenario.trim();
  const failure = error && (
    <p role="alert">
      <strong>{operation} failed.</strong> {error} Your storyboard is unchanged.
      Retry with {operation} or edit manually in Storyboard.
    </p>
  );
  const wasReviewing = useRef(reviewing);
  useEffect(() => {
    if (error || (wasReviewing.current && !reviewing)) {
      planButton.current?.focus();
      if (error) planButton.current?.scrollIntoView({ block: "center" });
    }
    wasReviewing.current = reviewing;
  }, [error, reviewing]);
  const form = (
    <section className="production-pane brief">
      <PaneControls workspace="create" />
      <div className="brief-main">
        <div className="board-actions">
          <h2>Film brief</h2>
          {manual && (
            <button type="button" onClick={manual}>
              Build storyboard manually
            </button>
          )}
        </div>
        <div className="shot-fields">
          <ScenarioEditor
            scenarioRef={scenarioRef}
            value={brief.scenario}
            change={(scenario) => change({ ...brief, scenario })}
          />
        </div>
        <div className="brief-format">
          <div className="brief-runtime">
            <CheckField field="runtime" label="Target runtime (seconds)">
              <input
                type="number"
                step="any"
                min="0.001"
                max="3600"
                value={target.seconds || ""}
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
          </div>
          <div ref={createFormat} />
        </div>
        {settings}
        <div className="plan-controls">
          {stale && (
            <p role="alert">
              Proposal out of date. Plan again to replace it or return to
              Storyboard to discard it.
            </p>
          )}
          {failure}
          <fieldset className="planning-choice">
            <legend>
              Choose either method to propose an editable storyboard from your
              scenario. Review it before saving. No video will render.
            </legend>
            <div>
              <button
                type="button"
                className={reviewing ? undefined : "primary"}
                aria-describedby="shots-description"
                disabled={planDisabled}
                onClick={(e) => {
                  planButton.current = e.currentTarget;
                  setGuided(false);
                  plan(false);
                }}
              >
                {planning && !guided ? "Planning shots…" : planLabel}
              </button>
              <small id="shots-description">
                {planning && request ? (
                  <PlanningStatus request={request} />
                ) : (
                  <>
                    Propose shots directly for any positive runtime up to 3,600
                    seconds. No new images.
                    {planFromText && " Uses Wan text only · 16 fps default."}
                  </>
                )}
              </small>
            </div>
            <div>
              <button
                type="button"
                aria-describedby="beats-description"
                disabled={planDisabled || !!target.blocker}
                onClick={(e) => {
                  planButton.current = e.currentTarget;
                  setGuided(true);
                  plan(true);
                }}
              >
                {planning && guided
                  ? "Planning timed beats…"
                  : "Plan timed beats"}
              </button>
              <small id="beats-description">
                {target.blocker ? (
                  <>
                    {target.blocker}{" "}
                    {target.seconds > 0 && target.seconds <= 3600 && (
                      <>
                        Use <strong>{planLabel}</strong> instead.
                      </>
                    )}
                  </>
                ) : (
                  <>
                    Fit actions to a target of 20–60 seconds.{" "}
                    {generateImages
                      ? "Can generate missing stills with Wan."
                      : "Enable automatic image generation to create missing stills."}
                  </>
                )}
              </small>
            </div>
          </fieldset>
        </div>
      </div>
      <div className="planning-side">
        <details
          className="planning-options"
          open={optionsOpen}
          onToggle={(event) => setOptionsOpen(event.currentTarget.open)}
        >
          <summary>Planning options</summary>
          <div className="shot-fields">
            <label>
              Visual style
              <textarea
                value={brief.style}
                rows={4}
                maxLength={12000}
                onChange={(e) => change({ ...brief, style: e.target.value })}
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
        </details>
        <div className="brief-images">{images}</div>
        {children}
      </div>
    </section>
  );
  return form;
}
export function dialogueNotes(shots: Shot[], brief: Brief, board: Storyboard) {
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
  let remaining = shots.map((s) => s.dialogue).join("\n");
  for (const { text } of scenarioLines(brief)) {
    const index = remaining.indexOf(text);
    if (index < 0) notes.push(`Unassigned dialogue: “${text}”`);
    else remaining = remaining.slice(index + text.length);
  }
  for (const [i, s] of shots.entries()) {
    const words = s.dialogue.trim().split(/\s+/).filter(Boolean).length;
    const seconds = Number(shotSeconds(board, s).toFixed(3));
    if (words > 2.5 * seconds)
      notes.push(
        `Shot ${i + 1} dialogue needs approximately ${(words / 2.5).toFixed(1)} s at 150 words/min. The shot has ${seconds} s.`,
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

function ShotSummary({
  s,
  i,
  board,
  current = false,
  children,
}: {
  s: ReviewShot;
  i: number;
  board: Storyboard;
  current?: boolean;
  children?: React.ReactNode;
}) {
  const side = current ? "Current" : "Proposed";
  return (
    <section aria-label={`${side} shot ${i + 1}`}>
      <small>{side}</small>
      <strong>
        Shot {i + 1} · {shotTitle(s)}
      </strong>
      <p>
        {Number(shotSeconds(board, s).toFixed(3))} s{s.locked && " · Locked"}
        {children}
      </p>
      {s.state?.preserve && <p>Protected hand edit</p>}
      {board.brief.performances
        ?.filter((line) => line.shotId === s.id)
        .map((line, index) => (
          <p key={JSON.stringify([index, line.text])}>
            Shot {i + 1} · {"start" in line && `${line.start}–${line.end} s · `}
            {line.speaker} (S{line.voice}) {line.offScreen && "off-screen"} ·{" "}
            {line.language} · “{line.text}”
          </p>
        ))}
    </section>
  );
}

export function PlanReview({
  shots,
  members,
  revise,
  board,
  assets,
  cut,
  output,
  takes,
  reviewRef,
  error,
  brief,
  stale,
  assign,
  editBrief,
  update,
  apply,
  discard,
}: ReviewContext & {
  shots: Shot[];
  members: NonNullable<Storyboard["cast"]>;
  revise: (
    changes: Partial<Pick<Storyboard, "shots" | "cast" | "brief">>,
  ) => void;
  board: Storyboard;
  assets: ReturnType<typeof useProjectImages>;
  reviewRef: React.RefObject<HTMLElement | null>;
  error: string;
  brief: Brief;
  stale: boolean;
  assign: (
    trigger: HTMLButtonElement,
    index: number,
    role: Binding["role"],
    imageId?: string,
  ) => void;
  editBrief: () => void;
  update: (id: string, changes: Partial<Shot>) => void;
  apply: () => void;
  discard: () => void;
}) {
  const failure = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    reviewRef.current?.focus();
  }, [reviewRef]);
  useEffect(() => {
    if (error) failure.current?.focus();
  }, [error]);
  const [editing, setEditing] = useState("");
  const [expanded, setExpanded] = useState<string[]>([]);
  const panel = useRef<HTMLElement>(null);
  function showPrompts(ids: string[]) {
    setExpanded(ids);
    panel.current?.scrollIntoView({ block: "nearest" });
  }
  function togglePrompt(id: string) {
    setExpanded((ids) =>
      ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id],
    );
  }
  const proposed = { ...board, shots, cast: members, brief };
  const problem = castIssue(members);
  const [pending, setPending] = useState<{
    id: string;
    target: string;
    from: number;
    voice: number;
  }>();
  function match(id: string, target: string, confirmed = false) {
    setPending(undefined);
    if (!target) return;
    const lines = brief.performances ?? [];
    const voice =
      lines.find((p) => p.memberId === target)?.voice ??
      members.find((m) => m.id === target)?.voice;
    const conflict = lines.find((p) => p.memberId === id && p.voice !== voice);
    if (voice && conflict && !confirmed) {
      setPending({ id, target, voice, from: conflict.voice });
      return;
    }
    const performances = brief.performances?.map((p) =>
      p.memberId === id
        ? { ...p, memberId: target, voice: voice ?? p.voice }
        : p,
    );
    revise({
      cast: members
        .filter((m) => m.id !== id)
        .map((m) => {
          const portraits = members.find(
            (person) => person.id === id,
          )?.portraitIds;
          return m.id === target && portraits?.length
            ? {
                ...m,
                portraitIds: [...new Set([...m.portraitIds, ...portraits])],
              }
            : m;
        }),
      shots: shots.map((s) => ({
        ...s,
        prompt: lines.reduce(
          (prompt, line, i) =>
            line.memberId === id && line.shotId === s.id && performances
              ? prompt.replace(cue(line), () => cue(performances[i]))
              : prompt,
          s.prompt,
        ),
        cast: s.cast?.map((l) =>
          l.memberId === id ? { ...l, memberId: target } : l,
        ),
      })),
      brief: {
        ...brief,
        performances,
      },
    });
  }
  const images = new Map(assets.images.map((image) => [image.id, image]));
  const usage = referenceUsage(proposed);
  const unused = planningImages(board, assets.images).filter(
    (asset) => !usage.has(asset.id),
  );
  const name = referenceLabels(board, assets.images);
  const { proposals, promptIds, removed } = comparePlan(board, proposed, {
    cut,
    output,
    takes,
    referenceName: name,
  });
  const targets = proposals.flatMap(({ s }, i) =>
    s.locked
      ? []
      : assignmentRoles(s.profile, s, proposed).map((role) => ({
          role,
          index: i,
        })),
  );
  const [target, setTarget] = useState(0);
  const choice = targets[target] ?? targets[0];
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
              <div key={imageId}>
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
      <h3>
        Proposed · Storyboard{" "}
        <small>“Use this plan” saves the storyboard immediately.</small>
      </h3>
      <p>
        {Number(
          board.shots.reduce((n, s) => n + shotSeconds(board, s), 0).toFixed(3),
        )}{" "}
        s current · {shots.length} shots ·{" "}
        {Number(
          shots.reduce((n, s) => n + shotSeconds(board, s), 0).toFixed(3),
        )}{" "}
        s proposed · target {brief.runtime} s
        {shots.length > 0 && proposals.every((p) => !shotIssue(p.s)) && (
          <>
            {" "}
            · Estimated source per pass{" "}
            {Number(
              proposals
                .reduce((seconds, p) => {
                  const timing = takeTiming(
                    p.s.profile,
                    p.s.duration,
                    board.fullTakes,
                  );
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
            <button
              type="button"
              onClick={() =>
                showPrompts([...promptIds, ...removed.map((s) => s.id)])
              }
            >
              Expand all prompts
            </button>
            <button type="button" onClick={() => showPrompts([])}>
              Collapse all prompts
            </button>
          </>
        )}
        <button type="button" onClick={editBrief}>
          Edit brief
        </button>
        <button
          type="button"
          className="primary"
          onClick={apply}
          disabled={
            !!pending ||
            !!problem ||
            stale ||
            proposals.some((p) => !!shotIssue(p.s))
          }
        >
          Use this plan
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
        {error && (
          <p role="alert" ref={failure} tabIndex={-1}>
            {error}
          </p>
        )}
        {stale && (
          <p role="alert">
            Proposal out of date. Edit brief and plan again before accepting.
          </p>
        )}
        {unused.length > 0 && (
          <section
            className="unused-images"
            aria-label="Unused selected images"
          >
            <strong>Selected but unused in this proposal</strong>
            {choice ? (
              <label>
                Assign to
                <select
                  value={target}
                  onChange={(e) => setTarget(Number(e.target.value))}
                >
                  {targets.map(({ role, index }, i) => (
                    <option key={assignmentTitle(role, index)} value={i}>
                      Shot {index + 1} · {role}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p>
                No unlocked shot takes images. Edit the brief to change
                workflow.
              </p>
            )}
            {unused.map(({ id }) =>
              choice ? (
                <button
                  type="button"
                  key={id}
                  onClick={(e) =>
                    assign(e.currentTarget, choice.index, choice.role, id)
                  }
                >
                  Assign {name(id)}
                </button>
              ) : (
                <span key={id}>{name(id)} </span>
              ),
            )}
          </section>
        )}
        {!board.shots.length && (
          <p>No current shots. All shots below are new.</p>
        )}
        {board.filmSettings
          ?.filter((item) => item.setting.candidate)
          .map(({ id, setting }) => (
            <p key={id}>Film-only Setting candidate · {setting.name}</p>
          ))}
        {members
          .filter((m) => !board.cast?.some((old) => old.id === m.id))
          .map((m) => (
            <details
              key={m.id}
              open={members.length > 1 || !m.portraitIds.length}
            >
              <summary>
                Proposed cast addition · {m.name}{" "}
                {m.character?.candidate && "· Film-only candidate"}
              </summary>
              <fieldset className="shot-fields">
                <small>
                  {[m.appearance, m.costume].filter(Boolean).join(" · ")}
                </small>
                <label>
                  New cast name
                  <input
                    maxLength={255}
                    value={m.name}
                    onChange={(e) =>
                      revise({
                        cast: members.map((other) =>
                          other === m ? { ...m, name: e.target.value } : other,
                        ),
                      })
                    }
                  />
                </label>
                {members.length > 1 && (
                  <label>
                    Match {m.name}
                    <select
                      aria-label={`Match ${m.name}`}
                      value={pending?.id === m.id ? pending.target : ""}
                      onChange={(e) => match(m.id, e.target.value)}
                    >
                      <option value="">Keep as new person</option>
                      {members
                        .filter((other) => other !== m)
                        .map((other) => (
                          <option
                            key={other.id}
                            value={other.id}
                            disabled={shots.some(
                              (s) =>
                                s.cast?.some((l) => l.memberId === other.id) &&
                                s.cast.some((l) => l.memberId === m.id),
                            )}
                          >
                            {other.name}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </fieldset>
            </details>
          ))}
        {pending ? (
          <div role="alert">
            This match changes the proposed voice from S{pending.from} to S
            {pending.voice}.
            <button
              type="button"
              onClick={() => match(pending.id, pending.target, true)}
            >
              Match and use S{pending.voice}
            </button>
            <button type="button" onClick={() => setPending(undefined)}>
              Cancel match
            </button>
          </div>
        ) : (
          problem && (
            <p role="alert">
              {problem} Match an existing person or rename the addition.
            </p>
          )
        )}
        <ol>
          {proposals.map((proposal, i) => {
            const { s, prior, old, changes, promptChanged, referencesChanged } =
              proposal;
            const open = expanded.includes(s.id);
            const words = s.renderPrompt.match(/\S+/g)?.length ?? 0;
            return (
              <li key={s.id} id={`proposal-${s.id}`} tabIndex={-1}>
                <div className="plan-pair">
                  {prior ? (
                    <ShotSummary
                      current
                      s={prior.shot}
                      i={prior.index}
                      board={board}
                    />
                  ) : (
                    board.shots.length > 0 && (
                      <small>Added · No previous shot</small>
                    )
                  )}
                  <ShotSummary s={s} i={i} board={proposed}>
                    {!s.locked &&
                      (!old
                        ? " · New shot"
                        : changes.length || referencesChanged
                          ? " · Revised"
                          : " · Retained")}
                    {old &&
                      promptChanged &&
                      (s.prompt.trim()
                        ? " · Prompt changed"
                        : " · Prompt cleared")}
                    {prior && i !== prior.index
                      ? ` · previously shot ${prior.index + 1}`
                      : ""}
                  </ShotSummary>
                </div>
                <dl className={old ? "plan-differences" : undefined}>
                  {old && !changes.includes("dialogue") && s.dialogue && (
                    <div>
                      <dt>Shot dialogue · unchanged</dt>
                      <dd>{s.dialogue}</dd>
                    </div>
                  )}
                  {old && !changes.includes("visibleCast") && s.visibleCast && (
                    <div>
                      <dt>Visible cast · unchanged</dt>
                      <dd>{s.visibleCast}</dd>
                    </div>
                  )}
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
                        <dt>
                          {board.fullTakes && k === "duration"
                            ? "Target duration (seconds)"
                            : fields[k]}
                        </dt>
                        <dd className={old ? "plan-values" : undefined}>
                          {old && (
                            <>
                              <span>{fieldValue(old, k)}</span>
                              <span> → </span>
                            </>
                          )}
                          <span>{fieldValue(s, k)}</span>
                        </dd>
                      </div>
                    ))}
                </dl>
                {(s.references.length > 0 ||
                  referencesChanged ||
                  assignmentRoles(s.profile, s, proposed).length > 0) && (
                  <div className="review-references">
                    {old &&
                      referencesChanged &&
                      references("Previous references", old)}
                    <section aria-label="Proposed references">
                      <h4>Proposed references</h4>
                      {!s.references.length &&
                        !s.continuation &&
                        s.profile === openingProfile.id && (
                          <small>
                            {automaticImages(board, assets.images)
                              ? "Opening image generated from prompt at render time."
                              : "Choose an opening image before rendering. Automatic generation is off."}
                          </small>
                        )}
                      <div className="reference-heading">
                        <ShotReferences
                          proposed
                          board={proposed}
                          shot={shots[i]}
                          endpoint={assets.endpoint}
                          name={name}
                          open={(trigger, role) => assign(trigger, i, role)}
                        />
                      </div>
                    </section>
                  </div>
                )}
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => togglePrompt(s.id)}
                >
                  <span aria-hidden="true">{open ? "▾" : "▸"} </span>Shot{" "}
                  {i + 1} render prompt · {words}{" "}
                  {words === 1 ? "word" : "words"}
                </button>
                {open && (
                  <div className="plan-pair">
                    {old && (
                      <PromptValue
                        label="Previous prompt"
                        text={old.renderPrompt}
                      />
                    )}
                    <PromptValue
                      label="Proposed prompt"
                      text={s.renderPrompt}
                    />
                  </div>
                )}
                {!s.locked && (
                  <>
                    <button
                      type="button"
                      onClick={() => setEditing(editing === s.id ? "" : s.id)}
                    >
                      {editing === s.id ? "Finish editing" : "Edit"} shot{" "}
                      {i + 1}
                    </button>
                    {editing === s.id && (
                      <div className="shot-fields">
                        <ShotSetting
                          shot={s}
                          settings={board.filmSettings}
                          update={(changes) => update(s.id, changes)}
                        />
                        {!!members.length && (
                          <ShotCast
                            members={members}
                            shot={s}
                            update={(changes) => update(s.id, changes)}
                            referenceName={name}
                            brief={brief}
                            updateBrief={(next) => revise({ brief: next })}
                          />
                        )}
                        <label>
                          Shot {i + 1}{" "}
                          {board.fullTakes && s.profile === h3Profile.id
                            ? "target duration"
                            : "duration"}{" "}
                          (seconds)
                          <input
                            type="number"
                            step="any"
                            readOnly={
                              board.fullTakes && s.profile !== h3Profile.id
                            }
                            value={s.duration || ""}
                            onChange={(e) =>
                              update(s.id, { duration: Number(e.target.value) })
                            }
                          />
                        </label>
                        <label>
                          Shot {i + 1} prompt
                          <textarea
                            aria-label={`Shot ${i + 1} prompt`}
                            rows={6}
                            maxLength={12000}
                            value={s.prompt}
                            onChange={(e) =>
                              update(s.id, { prompt: e.target.value })
                            }
                          />
                        </label>
                      </div>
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
        {removed.map((s) => {
          const index = board.shots.findIndex((shot) => shot.id === s.id);
          return (
            <div key={s.id} className="plan-pair plan-removed">
              <div>
                <ShotSummary current s={s} i={index} board={board} />
                {s.dialogue && <p>{s.dialogue}</p>}
                {s.visibleCast && <p>{s.visibleCast}</p>}
                <button
                  type="button"
                  aria-expanded={expanded.includes(s.id)}
                  onClick={() => togglePrompt(s.id)}
                >
                  Removed shot {index + 1} render prompt
                </button>
                {expanded.includes(s.id) && (
                  <PromptValue label="Removed prompt" text={s.renderPrompt} />
                )}
              </div>
              <strong>
                Remove shot {index + 1} · {shotTitle(s)}
              </strong>
            </div>
          );
        })}
        {dialogueNotes(shots, brief, board).map((note) => (
          <p key={note} role="alert">
            {note}
          </p>
        ))}
      </section>
    </section>
  );
}
