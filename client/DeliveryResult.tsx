import type { Advice, Cut } from "../shared/film.ts";
import { verdictLabels } from "../shared/review-score.ts";

export function DeliveryResult({
  cut,
  retained = false,
}: {
  cut: Pick<Cut, "delivery" | "status" | "media">;
  retained?: boolean;
}) {
  const delivery = cut.delivery;
  if (!delivery)
    return cut.status === "ready" ? (
      <p className="readout">
        {cut.media?.frames ? `${cut.media.frames} frames · ` : ""}
        No technical report saved · Optional review history unavailable
      </p>
    ) : null;
  const { references, picture, sound, review } = delivery;
  const ready = cut.status === "ready" && cut.media;
  const failed = cut.status === "failed";
  if (!ready && !failed && !references) return null;
  const warnings = [references, picture, sound].some(
    (a) => a && a.verdict !== "pass",
  );
  function channel(advice?: Advice, requested = review) {
    return advice
      ? verdictLabels[advice.verdict]
      : requested
        ? "pending"
        : "skipped";
  }
  const notes = [
    ...new Set([references, picture, sound].flatMap((a) => a?.notes ?? [])),
  ];
  return (
    <section aria-label={retained ? "Retained cut checks" : "Delivery result"}>
      {failed && (
        <p>
          Failed · No verified export for this job. Picture and sound review
          skipped.
        </p>
      )}
      {ready && (
        <>
          <strong data-failed={warnings}>
            {warnings ? "Completed with warnings" : "Verified"}
          </strong>
          <p>
            Technical checks passed · MP4 decode, video and audio streams,
            dimensions, frame rate and duration ({ready.frames} frames). Story
            accuracy is not certified.
          </p>
        </>
      )}
      <p>
        Reference review · {channel(references, false)}
        {ready && (
          <>
            {" "}
            / Picture · {channel(picture)} / Sound · {channel(sound)}
          </>
        )}
      </p>
      {notes.length > 0 && (
        <details>
          <summary>Review findings ({notes.length})</summary>
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </details>
      )}
    </section>
  );
}
