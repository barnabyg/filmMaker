export const promptViewports = [
  { width: 390, height: 844 },
  { width: 683, height: 384 },
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
];

export const longDescription = `${"The cyclist waits under the red light in steady rain. ".repeat(39)}<Subject 1> (S1) whispers <d>[English] Ready now?</d> beside sign ${"X".repeat(600)}`;

export const longPrompt = [
  "subject_definitions:\n<Subject 1> a cyclist wearing a yellow jacket",
  "summary: [reference generation] <Subject 1> waits by a red light.",
  "retention_analysis:\n<Subject 1> (appears in [Shot 1]): fully_preserved - Keep the jacket.",
  `detailed_description:\nNatural light.\n[Shot 1] ${longDescription}`,
  "overall_soundscape: Rain falls.",
  "non_diegetic_music: None.",
].join("\n\n");
