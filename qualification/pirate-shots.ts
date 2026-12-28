import { cutTimeline } from "../shared/film.ts";
import type { savedPirate } from "./saved-footage.ts";

export const pirateScenario =
  "A pirate captain at the wheel spots a sail, extends a brass telescope and sees another ship.";

export function isPirateScenario(text: string) {
  return (
    text === pirateScenario || text === `A 20-second film. ${pirateScenario}`
  );
}

export function pirateShots({
  cut,
  takes,
  frames,
}: Awaited<ReturnType<typeof savedPirate>>) {
  return cutTimeline(cut).map(({ startFrame, endFrame, sourceStart }, i) => {
    const window = cut.board.shots[i].staging?.window;
    const take = takes.find((t) => t.id === cut.takeIds[i]);
    return {
      shot: i + 1,
      action: cut.board.shots[i].action,
      view:
        cut.board.shots[i].staging?.view ??
        (/\b(?:detail|insert|hands and torso)\b/i.test(
          cut.board.shots[i].framing,
        )
          ? "detail"
          : "legacy"),
      startFrame,
      ...(window && {
        motionStart: startFrame + Math.floor(window.start * 24) - sourceStart,
        motionEnd: startFrame + Math.ceil(window.end * 24) - sourceStart,
      }),
      endFrame: Math.min(frames, endFrame),
      takeId: take?.id,
      seed: take?.seed,
      portrait: take?.references?.find((r) => r.role === "Character")?.image
        .sha256,
    };
  });
}
