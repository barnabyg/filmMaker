import { ScreenOrderEditor } from "./ScreenOrderEditor.tsx";
import type { Shot, CastMember } from "../shared/storyboard.ts";
import { castIdentityIssue } from "../shared/cast.ts";
import { checkContinuity, withContinuity } from "../shared/continuity.ts";

export function ContinuityEditor({
  shots,
  cast,
  index,
  update,
  changeOrder,
}: {
  shots: Shot[];
  cast?: CastMember[];
  index: number;
  changeOrder: (changes: Partial<Shot>) => void;
  update: (changes: Partial<Shot>) => void;
}) {
  const { blocking, state, prompt: base, manualPrompt } = shots[index];
  const prompt = manualPrompt?.text ?? base;
  const positions = (blocking ||
    shots[index].blockingIssue ||
    shots[index].newScene) && (
    <ScreenOrderEditor
      shots={shots}
      index={index}
      cast={cast}
      changeOrder={changeOrder}
    />
  );
  if (!state) return positions ?? null;
  const { text, message, stale, issue, conditions, entries } =
    checkContinuity(shots)[index];
  const nextPrompt = withContinuity(prompt, text, state.applied);
  const conflict = castIdentityIssue(shots[index], cast ?? [], conditions);
  return (
    <details className="advanced-inputs">
      <summary id="board-continuity">Continuity facts</summary>
      {positions}
      <div className="shot-fields">
        <label>
          <input
            type="checkbox"
            checked={!!state.preserve}
            onChange={(e) =>
              update({ state: { ...state, preserve: e.target.checked } })
            }
          />
          Keep this shot when replanning
        </label>
        {state.facts.length > 0 && (
          <small>
            Leave the start blank to carry a value forward. A blank end keeps
            other facts unchanged but leaves the closing costume open.
          </small>
        )}
        {entries.map((fact, i) => {
          const field = (
            name: "start" | "change" | "end" | "reason",
            label: string,
          ) => (
            <label>
              {label}
              <input
                value={fact[name]}
                maxLength={240}
                placeholder={
                  name === "start" || name === "end"
                    ? conditions[i][name]
                    : undefined
                }
                onChange={(e) => {
                  const facts = [...state.facts];
                  const position = facts.indexOf(fact);
                  facts[position < 0 ? facts.length : position] = {
                    ...fact,
                    [name]: e.target.value,
                  };
                  update({ state: { ...state, preserve: true, facts } });
                }}
              />
            </label>
          );
          return (
            <fieldset
              className="shot-fields"
              key={JSON.stringify([fact.subject, fact.attribute])}
            >
              <legend>
                {fact.subject} · {fact.attribute}
              </legend>
              {field("start", "Starts as")}
              {field("change", "Visible change")}
              {field("end", "Ends as")}
              {field("reason", "Reason for discontinuity")}
            </fieldset>
          );
        })}
        <p>{text}</p>
        {(conflict || message) && <p role="alert">{conflict || message}</p>}
        {stale && !issue && !conflict && (
          <>
            {!prompt.includes(state.applied) && (
              <small>
                The previous text was edited. This will insert the facts and
                keep your edits. Check for duplicate details.
              </small>
            )}
            {nextPrompt.length > 12000 && (
              <small>Shorten the prompt to fit 12,000 characters.</small>
            )}
            <button
              type="button"
              disabled={nextPrompt.length > 12000}
              onClick={() =>
                update({
                  prompt: withContinuity(base, text, state.applied),
                  ...(manualPrompt && {
                    manualPrompt: { ...manualPrompt, text: nextPrompt },
                  }),
                  state: { ...state, applied: text },
                })
              }
            >
              Update continuity in prompt
            </button>
          </>
        )}
      </div>
    </details>
  );
}
