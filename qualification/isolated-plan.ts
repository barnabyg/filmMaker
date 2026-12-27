// The playback interval is [0, 144) at 24 fps. H3 actually produces 243 frames.
export const isolatedVersion = "isolated@2";
export const references = {
  Character: "25559de1287ceff861ddf9b552bca683424ef08b5d44d90432d187b1f55b0955",
  Setting: "6832792ebc5f3063eac0d17c33d14ff4a75c20b777b2dfe4d7d104ae15cb7858",
};
export const observations = {
  motion: [12, 24, 36, 48, 60, 72, 84, 96, 108, 120, 132],
  horizon: [0, 12, 24, 36, 48, 60, 72, 84, 96, 108, 120, 132, 143],
  fps: 24,
  frames: 144,
  rule: "Measure motion from 0.5 to 5.5 s. Demand visible extension below the face and stable spacing for lift and draw. Require corroborated eye contact after 3 s. Require a visible sightline to a sail without a hull, then a distinct vessel after contact. Uncertainty blocks validation.",
};
const detail =
  "Locked close insert at chest level. Hands at the extreme ends. Keep the entire brass telescope broadside, horizontal and centred across two thirds of the image against plain dark navy cloth. Two distinct dark circumferential bands mark its sliding joints. Keep the rings, tips and central barrel fully visible throughout.";
const actions = [
  [
    "extend",
    "Hands hold a short collapsed brass telescope below the chin. From one to four seconds, the hands pull apart steadily, sliding nested sections out until the distance between the black bands doubles. Hold the fully extended tool at chest height.",
  ],
  [
    "lift",
    "Start with a fully extended long brass telescope horizontally at waist height. From one to four seconds both hands lift it as one rigid object up to chest height. The two black bands stay at the same distance. Hold it there.",
  ],
  [
    "draw",
    "Begin with a short compact brass telescope in the left hand near the left hip. From one to four seconds draw the whole short tool across the frame to the right. It stays compact with fixed band spacing. Hold it steady.",
  ],
  [
    "contact",
    "From the side, <Subject 1> holds a long fully extended brass telescope below the chin. From two to three seconds raise the long rigid tube and press the eyepiece snugly against the right eye. Hold the telescope firmly at the eye and look straight through it for the remaining time.",
  ],
  [
    "clue",
    "At the wooden wheel <Subject 1> turns in profile toward the right and spots a single distant white triangle of canvas projecting above a deep opaque fog bank. The solid fog fills the entire lower horizon. The triangular tip is the only shape breaking the unbroken bank of fog. Hold both observer and triangle in the same frame along the line of sight.",
  ],
  [
    "ship",
    "The clear coastal daylight view shows <Subject 1> in full broadside on open water with the entire dark wooden hull sharply visible underneath the white sails. Hold the distinct vessel in centre frame as the waves roll.",
  ],
] as const;
export type Kind = (typeof actions)[number][0];
export type Phase = "development" | "framing" | "holdout" | "final";
export function shotsFor(phase: Phase) {
  return actions.flatMap(([kind, action], i) => {
    if (phase === "framing" && kind !== "extend") return [];
    const seed =
      (phase === "holdout" ? 103101 : phase === "final" ? 103201 : 103001) + i;
    const role =
      kind === "ship" ? ("Setting" as const) : ("Character" as const);
    const definition =
      kind === "ship"
        ? "distant sailing vessel"
        : i < 3
          ? "captain's gloved hands and dark sleeves"
          : "pirate captain";
    const framing =
      i < 3
        ? phase === "framing"
          ? detail.replace("two thirds", "four fifths")
          : detail
        : kind === "contact"
          ? "Tight side profile showing the eye and eyepiece against plain blue sky."
          : "Wide steady view, deep focus.";
    const prompt = `subject_definitions:
<Subject 1> is the ${definition} in <Picture 1>.
summary: [reference generation] ${action}
retention_analysis:
<Subject 1> (appears in [Shot 1]): partially_preserved - preserve the ${definition} and colours.
detailed_description:
Naturalistic daylight photography. [Shot 1] One continuous shot. ${framing} ${action} The camera is stationary. Maintain the result until the end.
overall_soundscape: Low steady wind and distant waves. No speech.
non_diegetic_music: None.`;
    return [
      {
        kind,
        phase,
        seed,
        role,
        prompt,
        width: phase === "final" ? 1024 : 512,
        height: phase === "final" ? 576 : 288,
      },
    ];
  });
}
export type Planned = ReturnType<typeof shotsFor>[number];
