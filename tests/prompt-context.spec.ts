import { expect, test } from "@playwright/test";
import { promptContextIssue } from "../server/prompt-context.ts";
import { castPrompt } from "../shared/cast.ts";
import type { ImageAsset } from "../shared/opening.ts";

const image: ImageAsset = {
  id: "1",
  name: "Maya",
  sha256: "abc",
  mime: "image/png",
};
const portrait = { role: "Character", image } as const;
const setting = { role: "Setting", image } as const;

test("the cast prompt leaves room to remove a hat", () => {
  const prompt = castPrompt("Wide shot.", [
    {
      memberId: "1",
      name: "Maya",
      appearance: "",
      costume: "red hat",
      action: "removes the hat",
    },
  ]);
  expect(prompt).toContain(
    "costume at the start of the shot: red hat, removes the hat",
  );
});

test("a portrait cannot establish the camera location", () => {
  for (const prompt of [
    "From Maya’s perspective, the courier approaches.",
    "Maya's POV, the courier waits at the door.",
    "From the perspective of person X, a courier approaches.",
    "Through Maya’s eyes, a crowd gathers.",
  ]) {
    expect(
      promptContextIssue({ prompt, references: [portrait] }),
      prompt,
    ).toContain("camera position");
  }
  for (const prompt of [
    "Maya stands behind the counter. From Maya's perspective, a courier approaches.",
    "From Maya’s perspective behind the ticket counter, a courier approaches.",
    "Eye-level POV from behind the ticket counter, looking across the lobby.",
  ])
    expect(promptContextIssue({ prompt }), prompt).toBeUndefined();
});

test("pronouns need local subjects and objects, even with a portrait", () => {
  expect(
    promptContextIssue({ prompt: "A woman smiles. She picks it up." }),
  ).toContain("object");
  expect(promptContextIssue({ prompt: "She picks it up." })).toContain("“She”");
  expect(
    promptContextIssue({ prompt: "She picks it up.", references: [portrait] }),
  ).toContain("“picks it up”");
  expect(promptContextIssue({ prompt: "The courier picks it up." })).toContain(
    "object",
  );
  for (const prompt of [
    "A woman sees a parcel. She picks it up.",
    "Maya finds a key. She picks it up.",
    "A baker kneads dough. He smiles.",
    "A courier steps forward. They wave.",
    "It rains.",
    "A door opens. <d>She picks it up in the same room as before.</d>",
  ])
    expect(promptContextIssue({ prompt }), prompt).toBeUndefined();
});

test("count visible cast directions only when sent in the prompt", () => {
  const cast = [
    {
      memberId: "1",
      name: "Maya",
      costume: "blue jacket",
      appearance: "short black hair",
      position: "behind the ticket counter",
    },
  ];
  for (const prompt of [
    "She waves.",
    "From Maya’s perspective, the courier approaches.",
  ]) {
    expect(promptContextIssue({ prompt, cast })).toContain("needs context");
    expect(
      promptContextIssue({ prompt: castPrompt(prompt, cast), cast }),
    ).toBeUndefined();
  }
});

test("use only the current shot's visual inputs", () => {
  const prompt = "She picks up a parcel.";
  expect(promptContextIssue({ prompt, references: [setting] })).toContain(
    "person",
  );
  expect(
    promptContextIssue({ prompt, references: [portrait] }),
  ).toBeUndefined();
  expect(promptContextIssue({ prompt, openingImage: image })).toBeUndefined();
  expect(
    promptContextIssue({
      prompt,
      continuation: { shotId: "one", takeId: "two", frame: 1 },
    }),
  ).toBeUndefined();
  const room = "Pan across the same room.";
  expect(
    promptContextIssue({ prompt: room, references: [portrait] }),
  ).toContain("location");
  expect(
    promptContextIssue({ prompt: room, references: [setting] }),
  ).toBeUndefined();
});

test("explicit references to history need the missing detail", () => {
  for (const phrase of [
    "the same room as before",
    "the previous shot",
    "continues the action",
    "where we left off",
  ]) {
    expect(promptContextIssue({ prompt: `[Shot 1] ${phrase}.` })).toContain(
      `“${phrase}”`,
    );
  }
});
