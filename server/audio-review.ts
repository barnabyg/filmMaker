import type { Cut } from "../shared/film.ts";
import { filmPath } from "./assemble.ts";
import { assessAudio } from "./audio-evaluation.ts";

export function reviewAudio(cut: Cut) {
  return assessAudio(cut, filmPath(cut));
}
