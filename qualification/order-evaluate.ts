import { inspectFrames } from "../server/local-vision.ts";
import { orderReview } from "../server/order-review.ts";
import { sampleCut } from "../server/visual-review.ts";
import type { Cut } from "../shared/film.ts";
import { h3Profile } from "../shared/h3.ts";
import { blankShot, blankStoryboard } from "../shared/storyboard.ts";
import {
  type VisualAssessment,
  visualVersion,
} from "../shared/visual-review.ts";
import { type Clip, cast, settings } from "./order-trial.ts";

export async function evaluate(left: Clip["left"], files: [string, string]) {
  const board = blankStoryboard();
  board.fullTakes = true;
  // Identity cues for the observer come from the fixed portraits. No position
  // or planned order appears in the observation request.
  board.cast = cast.map((member, i) => ({
    ...member,
    appearance: i
      ? "dark blue hat and teal shirt"
      : "auburn bun and coral shirt",
  }));
  const start: [string, string] =
    left === "Alice" ? ["alice", "bob"] : ["bob", "alice"];
  board.shots = files.map((_, i) => ({
    ...blankShot(),
    profile: h3Profile.id,
    duration: 10,
    blocking: { start, inherited: i === 1 },
    cast: cast.map(({ id }) => ({ memberId: id })),
  }));
  const cut: Cut = {
    id: 1,
    projectId: "order",
    board,
    status: "ready",
    takeIds: board.shots.map((s) => s.id),
    settings: {
      width: settings.width,
      height: settings.height,
      fps: settings.fps,
    },
  };
  const shots = await Promise.all(
    files.map(async (file, i) => {
      const sample = await sampleCut(
        { ...cut, board: { ...board, shots: [board.shots[i]] } },
        file,
        120000,
      );
      return sample.shots[0].map((f) => ({
        ...f,
        frame: f.frame + i * settings.frames,
      }));
    }),
  );
  const order = orderReview(cut, shots);
  const assessments: VisualAssessment[] = shots.map(([{ frame }]) => ({
    shot: {
      frame,
      verdict: "inconclusive",
      status: "uncertain",
      observation: "Screen order only.",
    },
  }));
  const result = await inspectFrames(order.requests, "observation");
  order.apply(assessments, result.assessments);
  return {
    visualVersion,
    shots,
    ...result,
    orders: assessments.map((a) => a.order),
    join: assessments[1].orderJoin,
    verdict: assessments[1].orderJoin?.verdict ?? "inconclusive",
  };
}
