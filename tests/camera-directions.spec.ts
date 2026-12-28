import { expect } from "@playwright/test";
import { beats, plan, test, mockDraft } from "./planning-fixture.ts";
import { frameNumbers, h3Clip, wanClip } from "./footage.ts";

test("H3 retains the planned two-shot and angle change through restart and an approved final", async ({
  page,
  studio,
}, info) => {
  test.setTimeout(300000);
  const { generator } = studio;
  const watchmaker = {
    role: "Character",
    subject: "Watchmaker",
    details: "Brown apron",
  };
  const counter = {
    role: "Setting",
    subject: "Counter",
    details: "Wooden counter",
  };
  const outline = [
    "takes the parcel from the courier",
    "sets the parcel down",
  ].map((action) => ({
    ...beats[0],
    action,
    scene: "Workshop",
    pictures: [watchmaker, counter],
  }));
  studio.reply = (request) => {
    const result = plan(request, outline);
    if (!result.shots) return result;
    for (const shot of result.shots) {
      const transfer = shot.action === outline[0].action;
      shot.framing = transfer
        ? "Medium two-shot in profile, courier left and <Subject 1> right"
        : "High-angle close-up of both hands";
      shot.subjects = "Watchmaker";
      shot.prompt.description = `${transfer ? "From the side, " : ""}<Subject 1> ${shot.action} at <Subject 2>.`;
    }
    return result;
  };
  await mockDraft(generator);
  const final = await h3Clip(info.outputPath("final.mp4"), "1024x576", "green");
  for (const n of [5, 6]) generator.outputOverrides.set(n, final);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Create").click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page
    .getByLabel("Scenario")
    .fill(
      "Medium two-shot in profile. The watchmaker takes a parcel from a courier. Cut to a high-angle close-up as the watchmaker sets it down.",
    );
  await page
    .getByLabel("First cut mode")
    .selectOption({ label: "Draft for approval" });
  await button("Render draft for approval").click();
  await expect(page.getByLabel("Film job", { exact: true })).toContainText(
    "Ready for review",
    { timeout: 60000 },
  );
  await studio.restart();
  await button("Storyboard").click();
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await expect(page.getByLabel("Framing", { exact: true })).toHaveValue(
    /medium two-shot.*profile/i,
  );
  const prompt = page.getByLabel("Render prompt", { exact: true });
  const transfer = await prompt.inputValue();
  const detail = transfer
    .split("detailed_description:")[1]
    .split("overall_soundscape:")[0];
  expect(detail).toMatch(
    /medium two-shot.*profile.*courier left.*watchmaker right/i,
  );
  expect(detail).toMatch(/<Subject 1> takes the parcel.*<Subject 2>/);
  await page
    .getByRole("button", { name: /2\. Workshop · sets the parcel/ })
    .click();
  const close = await prompt.inputValue();
  expect(close).toMatch(/high-angle close-up.*hands/i);
  expect(close).not.toMatch(/two-shot/i);
  await button("Review & export").click();
  await button("Render final").click();
  await expect(page.getByLabel("Film player")).toBeVisible({ timeout: 60000 });
  expect(
    generator.submissions.slice(2).map((graph) => graph["136"].inputs.prompt),
  ).toEqual([transfer, close, transfer, close]);
});

test("Wan takes the view from the opening still and continuation, then composes a fresh text cut", async ({
  page,
  studio,
}, info) => {
  const { generator } = studio;
  const opening = {
    subject: "Lighthouse",
    role: "Opening image",
    details: "Low angle from the pier, lighthouse on the right.",
  };
  const outline = [
    "The beam turns",
    "The beam sweeps past",
    "Waves strike the rocks",
    "Foam subsides",
  ].map((action, index) => ({
    ...beats[0],
    action,
    scene: "Coast",
    duration: 5,
    profile: index < 2 ? "wan-opening@1" : "wan-text@1",
    pictures: index === 0 ? [opening] : [],
    continuePrevious: index === 1,
  }));
  studio.reply = (request) => {
    const result = plan(request, outline);
    if (!result.shots) return result;
    return {
      shots: result.shots.map((shot, i) => ({
        ...shot,
        framing:
          shot.profile === "wan-opening@1"
            ? opening.details
            : shot.action === "Foam subsides"
              ? ""
              : "Overhead wide shot, rocks centred",
        prompt: `Camera holds still. ${shot.action}.`,
        inputs: { references: request.beats[i].references },
      })),
    };
  };
  const video = await wanClip(info.outputPath("draft.mp4"), "512:288");
  for (const n of [2, 3, 4, 5]) generator.outputOverrides.set(n, video);
  await page.getByLabel("Project workflow").selectOption("");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page
    .getByLabel("Scenario")
    .fill(
      "From low on a pier a lighthouse beam turns and sweeps past. Cut overhead as waves strike the rocks. Foam subsides.",
    );
  await page.getByRole("button", { name: "Render draft" }).click();
  await expect
    .poll(() => generator.submissions.length, { timeout: 60000 })
    .toBe(5);
  const [still, start, continued, cut, last] = generator.submissions;
  expect(still["5"].inputs.text).toMatch(/low angle.*lighthouse on the right/i);
  for (const graph of [start, continued]) {
    expect(graph["15"]).toBeDefined();
    expect(graph["5"].inputs.text).toMatch(/camera holds still.*beam/i);
    expect(graph["5"].inputs.text).not.toMatch(/low angle/i);
  }
  const source = generator.inputs.get(String(continued["15"].inputs.image));
  expect(frameNumbers(source ?? Buffer.alloc(0))).toEqual([79]);
  expect(cut["5"].inputs.text).toMatch(
    /overhead wide shot.*rocks centred.*waves strike/is,
  );
  expect(last["5"].inputs.text).toBe("Camera holds still. Foam subsides.");
});
