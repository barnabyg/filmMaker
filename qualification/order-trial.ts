import { deepStrictEqual } from "node:assert";
import { createHash } from "node:crypto";
import { castPrompt, resolveCast } from "../shared/cast.ts";
import { h3Profile } from "../shared/h3.ts";
import type { Take } from "../shared/types.ts";

export const people = ["Alice", "Bob"] as const;
export const conditions = ["baseline", "candidate"] as const;
export const settings = { ...h3Profile.settings, width: 512, height: 288 };
export const revisions = {
  baseline: "4e901e5d4325fe7f97b57ddfa0f83a18c5dabce7",
  candidate: "9cdeff757b352437cebaa928823840f9230bcffa",
};
export const cast = people.map((name) => ({
  name,
  id: name.toLowerCase(),
  appearance: "",
  costume: "",
  portraitIds: [name],
  defaultPortraitId: name,
}));
export function plan() {
  return [3418, 3419, 3420, 3421, 3422, 3423].flatMap((seed, i) => {
    const left = people[i % 2];
    const start: [string, string] = [cast[i % 2].id, cast[1 - (i % 2)].id];
    return conditions.flatMap((condition) =>
      (["wide", "medium"] as const).map((size) => {
        const dialogue =
          size === "wide"
            ? 'Alice asks, "Ready for the train?"'
            : 'Bob replies, "Yes, it is nearly here."';
        const base = `subject_definitions:
<Subject 1> is Alice in <Picture 1>.
<Subject 2> is Bob in <Picture 2>.

summary: [reference generation] Two friends talk on a station platform.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - retain face and clothing.
<Subject 2> (appears in [Shot 1]): fully_preserved - retain face and clothing.

detailed_description:
Daylight. [Shot 1] Static ${size} two-shot of <Subject 1> and <Subject 2> standing still facing each other. ${dialogue} Both remain visible throughout.

overall_soundscape: Quiet conversation and faint birdsong.

non_diegetic_music: None.`;
        const shot = {
          cast: cast.map(({ id }) => ({
            memberId: id,
            position:
              size === "wide"
                ? id === start[0]
                  ? "screen left"
                  : "screen right"
                : "",
          })),
          faceToFace: true,
          blocking:
            condition === "candidate"
              ? { start, inherited: size === "medium" }
              : undefined,
        };
        const resolved = resolveCast(cast, shot, h3Profile.id, []);
        if (!resolved.cast) throw Error(resolved.castError);
        return {
          seed,
          left,
          condition,
          size,
          dialogue,
          prompt: castPrompt(base, resolved.cast),
        };
      }),
    );
  });
}
export type Clip = ReturnType<typeof plan>[number];
export function validate(clips: Clip[]) {
  if (clips.length !== 24) throw Error("Require exactly six paired seeds.");
  // Freeze the manifest before first submission. A later compiler revision
  // must not silently change either condition when replaying the trial.
  deepStrictEqual(
    createHash("sha256").update(JSON.stringify(clips)).digest("hex"),
    "4d5b4a57a632bab4427b7def7d0bbe08d16397e6562259004333786c293ec246",
  );
}
export function persistentBlack(frames: number[][]) {
  const n = frames.length;
  return (
    n >= 4 &&
    n % 2 === 0 &&
    [n - 4, n - 2].every(
      (i) =>
        frames[i].includes(settings.frames - 1) || frames[i + 1].includes(0),
    )
  );
}

export function validateInputs(
  clip: Clip,
  take: Pick<Take, "profile" | "settings" | "seed" | "prompt"> & {
    references?: { role: string; image: { sha256: string } }[];
  },
  portraits: { sha256: string }[],
) {
  deepStrictEqual(
    [take.profile, take.settings, take.seed, take.prompt],
    [h3Profile.id, settings, clip.seed, clip.prompt],
  );
  deepStrictEqual(
    take.references?.map(({ role, image }) => [role, image.sha256]),
    portraits.map((p) => ["Character", p.sha256]),
  );
}
