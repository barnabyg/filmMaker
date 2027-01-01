import type { RefObject } from "react";
import type { Cut } from "../shared/film.ts";
import { checkContinuity } from "../shared/continuity.ts";
import { verdictLabels as labels } from "../shared/review-score.ts";
import {
  visualChecks,
  visualVersion,
  type VisualReview as Report,
  type VisualCheck,
  type OrderFinding,
} from "../shared/visual-review.ts";
import type { CutChecks } from "./useCutChecks.ts";
import "./visual-review.css";

function timecode(frame: number, fps: number) {
  const seconds = Math.floor(frame / fps);
  return [Math.floor(seconds / 60), seconds % 60, frame % fps]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

function expectations(cut: Cut) {
  const states = checkContinuity(cut.board.shots);
  return cut.board.shots.map((shot, i) => ({
    expected: [
      shot.action || shot.prompt,
      shot.startState && `Opening · ${shot.startState}`,
      shot.endState && `Closing · ${shot.endState}`,
      states[i].text,
    ]
      .filter(Boolean)
      .join(" · "),
    continuity: [shot.continuity, ...states[i].conditions.map((f) => f.reason)]
      .filter(Boolean)
      .join(" · "),
  }));
}

function summary(report: Report) {
  const checks = visualChecks(report.assessments);
  const count = (verdict: VisualCheck["verdict"]) =>
    checks.filter((item) => item.verdict === verdict).length;
  return [
    report.status === "needs-attention" && "Needs attention",
    labels[report.score.verdict],
    checks.length > 0 &&
      `${count("pass")} passed, ${count("fail")} failed, ${count("inconclusive")} inconclusive`,
    report.issue,
  ]
    .filter(Boolean)
    .join(" · ");
}

function reportLink(
  cut: Cut,
  { shots, assessments, ...details }: Report,
  plans: ReturnType<typeof expectations>,
) {
  const log = {
    ...details,
    revision: cut.board.revision,
    takeIds: cut.takeIds,
    fps: cut.settings.fps,
    pass: cut.pass ?? "film",
    shots: shots.map((frames, i) => ({
      shot: i + 1,
      ...plans[i],
      id: cut.board.shots[i].id,
      framing: cut.board.shots[i].framing,
      frames: frames.map((image) => image.frame),
      assessment: assessments?.[i],
    })),
  };
  return (
    "data:application/json;charset=utf-8," +
    encodeURIComponent(JSON.stringify(log, null, 2))
  );
}

export function VisualReview({
  blocked,
  cut,
  player,
  checks,
}: {
  blocked: string;
  cut: Cut;
  player: RefObject<HTMLVideoElement | null>;
  checks: CutChecks;
}) {
  const { picture, audio } = checks;
  const { report, pending: busy } = picture;
  const plans = report ? expectations(cut) : [];
  function seek(frame: number) {
    const video = player.current;
    if (video) {
      video.pause();
      video.currentTime = frame / cut.settings.fps;
      video.scrollIntoView({ block: "nearest" });
    }
  }
  function evidence(frame: number) {
    return (
      <button type="button" onClick={() => seek(frame)}>
        {timecode(frame, cut.settings.fps)}
      </button>
    );
  }
  function spatial(label: string, items?: OrderFinding[]) {
    if (!items?.length) return;
    return (
      <fieldset>
        <legend>{label}</legend>
        {items.map((item, index) => (
          <p key={`${item.frame}-${item.expected}`} data-finding={item.status}>
            {items[index - 1]?.expected !== item.expected && (
              <>Expected {item.expected} · </>
            )}
            {item.previousFrame !== undefined && evidence(item.previousFrame)}{" "}
            {evidence(item.frame)} <b>{labels[item.verdict]}</b> ·{" "}
            {item.observed && <>Observed {item.observed} · </>}
            {item.observation}
          </p>
        ))}
      </fieldset>
    );
  }
  function observed(check: VisualCheck | undefined) {
    if (!check) return;
    return (
      <p data-finding={check.status}>
        <b>
          {labels[check.verdict]} · {timecode(check.frame, cut.settings.fps)}
        </b>{" "}
        · {check.observation}
      </p>
    );
  }
  return (
    <section className="visual-review" aria-label="Visual review">
      <button
        type="button"
        disabled={busy || audio.pending || !!blocked}
        onClick={() => {
          void picture.run();
          void audio.run();
        }}
      >
        Score picture and sound
      </button>{" "}
      <button type="button" disabled={busy || !!blocked} onClick={picture.run}>
        {busy ? "Inspecting picture…" : "Inspect picture"}
      </button>
      {blocked && <p>{blocked}</p>}
      {picture.error && (
        <p role="alert">Picture · Inconclusive · {picture.error}</p>
      )}
      {report && audio.report && (
        <p>
          Picture · {labels[report.score.verdict]} / Sound ·{" "}
          {labels[audio.report.score.verdict]}
        </p>
      )}
      {report && (
        <>
          <p role="status" data-verdict={report.score.verdict}>
            {summary(report)}
          </p>
          <p>Advisory picture score · {report.model ?? visualVersion}</p>
          <a
            download={`visual-cut-${cut.id}.json`}
            href={reportLink(cut, report, plans)}
          >
            Download visual report
          </a>
          {report.shots.length > 0 && (
            <p>
              Choose a frame to seek in the cut. Times show minutes, seconds and
              frames.
            </p>
          )}
          {report.shots.map((frames, i) => {
            const shot = cut.board.shots[i];
            const assessment = report.assessments?.[i];
            const { expected, continuity: intent } = plans[i];
            return (
              <article key={shot.id}>
                {i > 0 && (
                  <>
                    <strong>
                      Join {i} → {i + 1}
                    </strong>
                    <p>{intent || "Compare the closing and opening states."}</p>
                    {report.motion?.[i].unchangedJoin && (
                      <p>Almost no brightness change across this cut.</p>
                    )}
                    {observed(assessment?.join)}
                    {assessment?.orderJoin &&
                      spatial(`Screen order · Join ${i} → ${i + 1}`, [
                        assessment.orderJoin,
                      ])}
                  </>
                )}
                <strong>Shot {i + 1}</strong>
                <p>Expected · {expected}</p>
                {report.motion?.[i].still && (
                  <p>
                    Almost no brightness change during this shot. Small
                    movements may be missed.
                  </p>
                )}
                {observed(assessment?.shot)}
                {spatial(`Screen order · Shot ${i + 1}`, assessment?.order)}
                {spatial(`Gaze · Shot ${i + 1}`, assessment?.gaze)}
                {assessment?.identities?.map((item) => (
                  <div
                    key={JSON.stringify([
                      item.subject,
                      item.kind,
                      item.attribute,
                      item.expected,
                    ])}
                  >
                    <strong>
                      {item.subject} ·{" "}
                      {item.kind === "identity" ? "identity" : item.attribute}
                    </strong>
                    <p>Planned · {item.expected}</p>
                    <p>
                      Observed across{" "}
                      {item.frames
                        .map((f) => timecode(f, cut.settings.fps))
                        .join(", ")}
                    </p>
                    {observed(item)}
                  </div>
                ))}
                <div className="evidence-frames">
                  {frames.map(({ frame, jpeg }) => {
                    const time = timecode(frame, cut.settings.fps);
                    return (
                      <button
                        key={frame}
                        type="button"
                        aria-label={`Shot ${i + 1} · ${time}`}
                        onClick={() => seek(frame)}
                      >
                        <img
                          src={`data:image/jpeg;base64,${jpeg}`}
                          alt={`Shot ${i + 1} · ${time}`}
                        />
                        {time}
                      </button>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
