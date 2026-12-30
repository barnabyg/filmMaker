import {
  blankShot,
  blankStoryboard,
  type CastMember,
} from "../shared/storyboard.ts";
import type { FilmSetting } from "../shared/film-settings.ts";
export function stationFilm(
  member: CastMember,
  station: FilmSetting,
  lockSecond = false,
) {
  const shot = {
    ...blankShot(),
    duration: 5,
    portraitFirst: true,
    settingId: station.id,
    profile: "h3-ref2va@1",
    prompt:
      "Hold on Shaw.\n[Shot 1] Shaw (S2) speaks from 1 to 2 seconds: <d>[English] Wait!</d>",
    dialogue: "Wait!",
    cast: [{ memberId: member.id }],
  };
  const brief = {
    scenario: '"Wait!"',
    runtime: 5,
    performances: [
      {
        text: "Wait!",
        memberId: member.id,
        speaker: "Shaw",
        voice: 2,
        shotId: shot.id,
        offScreen: false,
        start: 1,
        end: 2,
        language: "English",
      },
    ],
    style: "",
  };
  const shots = [shot];
  if (lockSecond) {
    const locked = {
      ...shot,
      id: crypto.randomUUID(),
      locked: true,
      prompt: "Pan to Shaw.",
      dialogue: "",
    };
    shots.push(locked);
    brief.runtime = 10;
  }
  return {
    ...blankStoryboard(),
    brief,
    shots,
    cast: [member],
    filmSettings: [station],
  };
}
