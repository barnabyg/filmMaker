import { test, expect } from "@playwright/test";
import { compileH3, h3Guide } from "../server/video-prompts.ts";
import { cyclistPrompt } from "./h3-draft.ts";
import { automaticPrompt } from "../shared/production.ts";

const catalog = new Map(
  ["station", "rider"].map((id, i) => [
    `ref${i + 1}`,
    { id, name: id, sha256: id, mime: "image/jpeg" as const },
  ]),
);

test("H3 guidance keeps staging concise across silent and speaking plans", () => {
  for (const [timed, deliveries] of [
    [false, false],
    [true, false],
    [false, true],
  ]) {
    const guide = h3Guide(timed, deliveries);
    expect(guide).toContain("Keep prompt.description under 100 words");
    expect(guide).toContain("relative to the camera and each other");
    expect(guide).toContain("taking the weight before the giver releases it");
    expect(guide.includes("[Speech]")).toBe(timed || deliveries);
    const example = JSON.parse(guide.split("\n")[1]);
    expect(example.deliveries).toEqual(deliveries ? [] : undefined);
    const draft = example.shots[0].prompt;
    expect(draft.description.split(/\s+/).length).toBeLessThan(100);
    expect(compileH3(draft, catalog, "").prompt).toContain(draft.description);
  }
});

test("H3 framing stays visual, distinct from speech and reference syntax", () => {
  const draft = cyclistPrompt("ref2", "ref1");
  draft.description += " <Subject 1> (S1) says <d>[English] Low</d>";
  const framed = (view: string) =>
    compileH3(draft, catalog, "Low", undefined, view).prompt;
  // Neither ‘follows’ nor the spoken line specifies the camera angle.
  expect(framed("Low")).toMatch(/\[Shot 1\] Low\.\s+A slow pan/);
  expect(framed("Slow pan").match(/slow pan/gi)).toHaveLength(1);
  draft.description += " The cyclist opens the door wide.";
  expect(framed("Wide")).toMatch(/\[Shot 1\] Wide\.\s+A slow pan/);
  for (const marker of ["<Subject 3>", "[Shot 2]", "<d>"])
    expect(() => framed(marker)).toThrow(/framing/i);
});

test("H3 resolves framing labels from visible bindings before renumbering", () => {
  const draft = cyclistPrompt("ref2", "ref1");
  draft.summary = draft.description = "Light fills <Subject 2>.";
  const framed = (view: string) =>
    compileH3(draft, catalog, "", undefined, view);
  const shot = framed("High angle on <Subject 2>");
  expect(shot.framing).toBe("High angle on the station interior");
  expect(shot.prompt).toContain(
    "[Shot 1] High angle on the station interior.\nLight fills <Subject 1>.",
  );
  expect(shot.references).toEqual([{ role: "Setting", imageId: "station" }]);
  for (const marker of ["<Subject 1>", "<Picture 2>", "(S1)"])
    expect(() => framed(marker)).toThrow(/framing/i);
});

test("H3 numbers pictures by shot order and preserves spoken language", () => {
  const draft = cyclistPrompt("ref2", "ref1");
  draft.description += " <Subject 1> (S1) whispers <d>[French] Où es-tu ?</d>";
  const { prompt, references } = compileH3(draft, catalog, "Où es-tu ?");
  expect(references).toEqual([
    { role: "Character", imageId: "rider" },
    { role: "Setting", imageId: "station" },
  ]);
  expect(prompt).toContain(
    "<Subject 1> is the cyclist in yellow in <Picture 1>.",
  );
  expect(prompt).toContain(
    "<Subject 2> is the station interior in <Picture 2>.",
  );
  expect(prompt).toContain(draft.description);
  expect(() => compileH3(draft, catalog, "Bonjour")).toThrow(/verbatim/);
});

test("H3 allows a setting to first appear in the detailed action", () => {
  const draft = cyclistPrompt("ref2", "ref1");
  draft.summary = "<Subject 1> arrives.";
  const { prompt, references } = compileH3(draft, catalog, "");
  expect(references).toHaveLength(2);
  expect(prompt).toContain(`[Shot 1] ${draft.description}`);
  expect(prompt.split("retention_analysis:")[0]).toContain(
    "The shot features <Subject 2>.",
  );
});

test("H3 establishes a summary-only setting without repeating the action", () => {
  const draft = cyclistPrompt("ref2", "ref1");
  draft.description = "A slow pan follows <Subject 1> through the door.";
  const { prompt, references } = compileH3(draft, catalog, "");
  expect(references).toHaveLength(2);
  expect(prompt).toContain(
    `[Shot 1] The shot shows <Subject 2>. ${draft.description}`,
  );
});

test("H3 drops an unmentioned portrait and renumbers the remaining setting", () => {
  const draft = cyclistPrompt("ref2", "ref1");
  draft.summary = "Sunrise at <Subject 2>.";
  draft.description = "Morning light fills <Subject 2>.";
  const { prompt, references } = compileH3(draft, catalog, "");
  expect(references).toEqual([{ role: "Setting", imageId: "station" }]);
  expect(prompt).toContain(
    "<Subject 1> is the station interior in <Picture 1>.",
  );
  expect(prompt).toContain("Morning light fills <Subject 1>.");
  expect(prompt).not.toMatch(/Subject 2|Picture 2|cyclist|raincoat/);
  draft.summary = "Sunrise.";
  draft.description = "Light fills the room.";
  expect(() => compileH3(draft, catalog, "")).toThrow(/reference/i);
});

test("H3 rejects unknown and misnumbered references before review", () => {
  const draft = cyclistPrompt("ref2", "ref1");
  for (const description of [
    "<Subject 3> enters <Subject 2>.",
    "<Picture 1> enters <Subject 2>.",
    `${draft.description} [Shot 2] Cut.`,
  ]) {
    expect(() => compileH3({ ...draft, description }, catalog, "")).toThrow();
  }
  expect(() => compileH3(cyclistPrompt("ref3", "ref1"), catalog, "")).toThrow(
    /catalog/,
  );
  draft.references[0].retention = "keep";
  expect(() => compileH3(draft, catalog, "")).toThrow(/retention/);
});

test("H3 introduces an automatic setting before the action and includes it in the summary", () => {
  const draft = cyclistPrompt("ref2", "ref1");
  draft.references.pop();
  draft.summary = draft.description = "<Subject 1> stops.";
  const { prompt } = compileH3(draft, catalog, "", undefined, "", "", {
    id: "station",
    setting: {
      id: "station",
      parentId: null,
      notes: "",
      name: "Station",
      defaultViewId: "station",
      views: [],
      revisionId: "v1",
      viewRevisionId: null,
      layout: "",
      features: "",
    },
  });
  expect(prompt).toContain(
    "[Shot 1] The scene opens in <Subject 2>. <Subject 1> stops.",
  );
  expect(prompt).toContain(
    "summary: [reference generation] <Subject 1> stops. The shot features <Subject 2>.",
  );
  const rendered = automaticPrompt(prompt, {
    setting: {
      id: "station",
      revisionId: "v1",
      description: "Station, brass clock.",
    },
  });
  expect(rendered).toMatch(
    /\[Shot 1\] The scene opens in <Subject 2> \(Station, brass clock\)\./,
  );
});
