import { useState, type RefObject } from "react";
import type { Cut } from "../shared/film.ts";
import { checkContinuity } from "../shared/continuity.ts";
import type {
  VisualReview as Report,
  VisualCheck,
} from "../shared/visual-review.ts";
import { api } from "./api.ts";
import "./visual-review.css";

function timecode(frame: number, fps: number) {
  const seconds = Math.floor(frame / fps);
  return [Math.floor(seconds / 60), seconds % 60, frame % fps]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

function reportLink(cut: Cut, { shots, assessments, ...details }: Report) {
  const log = {
    ...details,
    revision: cut.board.revision,
    takeIds: cut.takeIds,
    fps: cut.settings.fps,
    pass: cut.pass ?? "film",
    shots: shots.map((frames, i) => ({
      shot: i + 1,
      id: cut.board.shots[i].id,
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
  cut,
  player,
}: {
  cut: Cut;
  player: RefObject<HTMLVideoElement | null>;
}) {
  const [report, setReport] = useState<Report>();
  const [busy, setBusy] = useState(false);
  const states = report && checkContinuity(cut.board.shots);
  function observed(check: VisualCheck | undefined) {
    if (!check) return;
    const label = {
      consistent: "Consistent",
      issue: "Discrepancy",
      uncertain: "Uncertain",
    };
    return (
      <p data-finding={check.status}>
        <b>
          {label[check.status]} · {timecode(check.frame, cut.settings.fps)}
        </b>{" "}
        · {check.observation}
      </p>
    );
  }
  async function inspect() {
    setBusy(true);
    setReport(undefined);
    try {
      setReport(
        await api<Report>(`/api/projects/${cut.projectId}/visual-review`, {
          cutId: cut.id,
        }),
      );
    } catch (error) {
      setReport({
        cutId: cut.id,
        status: "needs-attention",
        shots: [],
        issue: String(error),
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="visual-review" aria-label="Visual review">
      <button type="button" disabled={busy} onClick={inspect}>
        {busy ? "Inspecting picture…" : "Inspect picture"}
      </button>
      {report && (
        <>
          <p role="status">
            Needs attention ·{" "}
            {report.issue ??
              `${report.model} is uncalibrated. Confirm the observations manually.`}
          </p>
          <a
            download={`visual-cut-${cut.id}.json`}
            href={reportLink(cut, report)}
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
            const expected = [
              shot.action || shot.prompt,
              shot.startState && `Opening · ${shot.startState}`,
              shot.endState && `Closing · ${shot.endState}`,
              states?.[i].text,
            ]
              .filter(Boolean)
              .join(" · ");
            const intent = [
              shot.continuity,
              ...(states?.[i].conditions.map((f) => f.reason) ?? []),
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <article key={shot.id}>
                {i > 0 && (
                  <>
                    <strong>
                      Join {i} → {i + 1}
                    </strong>
                    <p>{intent || "Compare the closing and opening states."}</p>
                    {observed(assessment?.join)}
                  </>
                )}
                <strong>Shot {i + 1}</strong>
                <p>Expected · {expected}</p>
                {observed(assessment?.shot)}
                <div className="evidence-frames">
                  {frames.map(({ frame, jpeg }) => {
                    const time = timecode(frame, cut.settings.fps);
                    return (
                      <button
                        key={frame}
                        type="button"
                        aria-label={`Shot ${i + 1} · ${time}`}
                        onClick={() => {
                          const video = player.current;
                          if (video) {
                            video.pause();
                            video.currentTime = frame / cut.settings.fps;
                            video.scrollIntoView({ block: "nearest" });
                          }
                        }}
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
