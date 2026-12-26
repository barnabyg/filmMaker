import { useEffect, useRef, useState } from "react";
import type { FilmState } from "../shared/film.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import { shotTitle } from "./shotTitle.ts";

export function CorrectionPreview({
  plan,
  board,
  draft,
  disabled,
  apply,
}: {
  plan: NonNullable<FilmState["correction"]>;
  board: Storyboard;
  draft: boolean;
  disabled: boolean;
  apply: (seed: "same" | "fresh") => void;
}) {
  const [fresh, setFresh] = useState(false);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.focus();
    panel.current?.scrollIntoView({ block: "center" });
  }, []);
  const replacements = plan.changes.filter((change) => change.render).length;
  const blocked = plan.changes.some(
    (change, i) => change.render && board.shots[i].locked,
  );
  const { width, height, fps } = plan.settings;
  return (
    <section ref={panel} tabIndex={-1} aria-label="Correction preview">
      <h3>
        Update {draft ? "draft" : "film"} · Cut {plan.cutId} · Revision{" "}
        {plan.revision}
      </h3>
      <p>
        {width} × {height} · {fps} fps · {replacements} new{" "}
        {replacements === 1 ? "render" : "renders"}
      </p>
      <ul>
        {plan.changes.map(({ render, reason }, i) => {
          const shot = board.shots[i];
          return (
            <li key={shot.id}>
              <strong>
                Shot {i + 1} · {render ? "Render" : "Reuse"}
              </strong>{" "}
              · {reason}
              {render && shot.locked && (
                <strong> · Locked. Unlock before rendering.</strong>
              )}
              <div className="correction-shot">{shotTitle(shot)}</div>
            </li>
          );
        })}
      </ul>
      <div className="generation-actions">
        {replacements > 0 && (
          <label>
            Correction seed
            <select
              value={fresh ? "fresh" : "same"}
              onChange={(e) => setFresh(e.target.value === "fresh")}
            >
              <option value="same">Same seed</option>
              <option value="fresh">Fresh seed</option>
            </select>
          </label>
        )}
        <button
          type="button"
          disabled={disabled || blocked}
          onClick={() => apply(fresh ? "fresh" : "same")}
        >
          Apply corrections
        </button>
      </div>
    </section>
  );
}
