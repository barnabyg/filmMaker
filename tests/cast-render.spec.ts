import { readFile, rename } from "node:fs/promises";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { blankShot } from "../shared/storyboard.ts";
import { startGenerator } from "./generator.ts";
import {
  startStudio,
  generateFilm,
  openStandaloneTestRender,
} from "./studio.ts";
import { footage } from "./footage.ts";

async function setup(page: Page, info: TestInfo, names = ["Alice", "Bob"]) {
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const stop = async () => {
    await studio.stop();
    await generator.stop();
  };
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Conversation");
    await button("Create project").click();
    await button("Storyboard").click();
    const endpoint =
      studio.url +
      "/api/projects/" +
      new URL(page.url()).searchParams.get("project");
    const images = await Promise.all(
      ["rider.jpg", "approach.jpg", "signal-box.jpg"].map(async (name) => {
        const data = await readFile(`examples/cyclist/${name}`);
        const image = await page.request.post(
          `${endpoint}/images?name=${name}`,
          { data },
        );
        await expect(image).toBeOK();
        return { ...(await image.json()), data };
      }),
    );
    const cast = names.map((name, i) => ({
      id: name,
      name,
      appearance: i ? "Grey hair" : "Brown eyes",
      costume: "Coat",
      portraitIds: [images[i].id],
      defaultPortraitId: images[i].id,
    }));
    const board = await (
      await page.request.get(`${endpoint}/storyboard`)
    ).json();
    async function open(shots: object[]) {
      await expect(
        await page.request.post(`${endpoint}/storyboard`, {
          data: { ...board, cast, shots },
        }),
      ).toBeOK();
      await page.reload();
      await button("Storyboard").click();
    }
    return { generator, images, button, open, endpoint, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

test("renaming a member keeps a locked shot's submitted name until unlocked", async ({
  page,
}, info) => {
  const { generator, open, button, stop } = await setup(page, info);
  try {
    const clip = footage("blue", 5, true);
    for (const i of [1, 2]) generator.outputOverrides.set(i, clip);
    await open(
      [true, false].map((locked) => ({
        ...blankShot(),
        locked,
        duration: 5,
        profile: "h3-ref2va@1",
        prompt: "Waves.",
        cast: [{ memberId: "Alice" }],
      })),
    );
    await button("Cast").click();
    await button("Edit Alice").click();
    await page.getByRole("dialog").getByLabel("Name").fill("Ally");
    await button("Apply changes").click();
    await button("Close Cast").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await page.reload();
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(2);
    expect(generator.submissions.map((g) => g["136"].inputs.prompt)).toEqual([
      expect.stringContaining("Alice,"),
      expect.stringContaining("Ally,"),
    ]);
  } finally {
    await stop();
  }
});

test("H3 close-ups submit the correct Cast portrait and keep the mapping on each take", async ({
  page,
}, info) => {
  const { generator, images, open, endpoint, button, stop } = await setup(
    page,
    info,
  );
  try {
    const clip = footage("blue", 5, true);
    for (const i of [1, 2]) generator.outputOverrides.set(i, clip);
    const shots = ["Alice", "Bob"].map((memberId) => ({
      ...blankShot(),
      duration: 5,
      profile: "h3-ref2va@1",
      prompt: "Slow push in.",
      cast: [{ memberId, position: "Left", action: "Waves" }],
    }));
    await open(shots);
    await expect(
      page.getByText("Alice · Character · <Picture 1> · rider.jpg"),
    ).toBeVisible();
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(2);
    const takes = await (await page.request.get(`${endpoint}/takes`)).json();
    for (const [i, graph] of generator.submissions.entries()) {
      const [node] = graph["136"].inputs["ref_images.ref_image_0"] as string[];
      expect(
        generator.inputs
          .get(String(graph[node].inputs.image))
          ?.equals(images[i].data),
      ).toBe(true);
      const memberId = shots[i].cast[0].memberId;
      const prompt = String(graph["136"].inputs.prompt);
      for (const word of [
        memberId,
        "<Picture 1>",
        "Left",
        "Waves",
        "Slow push in.",
      ])
        expect(prompt).toContain(word);
      expect(takes).toContainEqual(
        expect.objectContaining({
          shotId: shots[i].id,
          cast: [
            expect.objectContaining({ memberId, portraitId: images[i].id }),
          ],
          references: [
            expect.objectContaining({
              image: expect.objectContaining({ sha256: images[i].sha256 }),
            }),
          ],
        }),
      );
    }
    await button("Review & export").click();
    await expect(page.getByLabel("Film player")).toBeVisible({
      timeout: 60000,
    });
    await openStandaloneTestRender(page);
    await button("Take 1 · ready").click();
    await expect(page.getByLabel("Take monitor")).toContainText(
      "Alice · Character · rider.jpg",
    );
  } finally {
    await stop();
  }
});
test("a third visible person needs text guidance before H3 can render", async ({
  page,
}, info) => {
  const names = ["Alice", "Bob", "Carla"];
  const { generator, open, button, stop } = await setup(page, info, names);
  try {
    await open([
      {
        ...blankShot(),
        duration: 5,
        profile: "h3-ref2va@1",
        prompt: "Three friends meet.",
        cast: names.map((memberId) => ({ memberId })),
      },
    ]);
    await expect(
      page.getByText(/H3 accepts up to two portraits/).first(),
    ).toBeVisible();
    await page.getByLabel("Carla text only").check();
    await expect(
      page.getByText("Carla · Text only", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Bob · Character · <Picture 2> · approach.jpg"),
    ).toBeVisible();
    await button("Reverse input order").click();
    await expect(
      page.getByText("Bob · Character · <Picture 1> · approach.jpg"),
    ).toBeVisible();
    expect(generator.submissions).toHaveLength(0);
  } finally {
    await stop();
  }
});

test("Shared H3 reverses both portraits and the prop without changing the handover", async ({
  page,
}, info) => {
  const { generator, images, open, button, stop } = await setup(page, info);
  try {
    generator.outputOverrides.set(1, footage("red", 5, true));
    await open([
      {
        ...blankShot(),
        duration: 5,
        profile: "h3-ref2va@1",
        prompt:
          "<Subject 1> is the box in <Picture 1>. Pan as Bob says (S1) <d>[English] Here.</d>",
        inputs: { references: [{ role: "Setting", imageId: images[2].id }] },
        cast: [
          { memberId: "Alice", position: "Left", action: "Takes box" },
          { memberId: "Bob", principal: true, action: "Gives box" },
        ],
      },
    ]);
    await expect(
      page.getByText("Alice · Character · <Picture 2> · rider.jpg"),
    ).toBeVisible();
    await expect(
      page.getByText("Bob · Character · <Picture 3> · approach.jpg"),
    ).toBeVisible();
    await page.getByLabel("Alice text only").check();
    await expect(
      page.getByText("Alice · Text only", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Bob · Character · <Picture 2> · approach.jpg"),
    ).toBeVisible();
    await page.getByLabel("Alice text only").uncheck();
    await button("Reverse input order").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await page.reload();
    await button("Storyboard").click();
    await expect(
      page.getByText("Bob · Character · <Picture 1> · approach.jpg"),
    ).toBeVisible();
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(1);
    const graph = generator.submissions[0];
    for (const [i, image] of [images[1], images[0], images[2]].entries()) {
      const [node] = graph["136"].inputs[
        `ref_images.ref_image_${i}`
      ] as string[];
      expect(
        generator.inputs
          .get(String(graph[node].inputs.image))
          ?.equals(image.data),
      ).toBe(true);
    }
    const prompt = String(graph["136"].inputs.prompt);
    for (const word of [
      "<Subject 3> is the box in <Picture 3>",
      "Bob, <Subject 1> in <Picture 1>",
      "Alice, <Subject 2> in <Picture 2>",
      "Bob",
      "<Picture 1>",
      "Alice",
      "Takes box",
      "Gives box",
      "Pan as Bob says (S1) <d>[English] Here.</d>",
    ])
      expect(prompt).toContain(word);
  } finally {
    await stop();
  }
});

test("Wan requires explicit portrait omission and tracks a shared opening through its continuation", async ({
  page,
}, info) => {
  const { generator, images, open, button, endpoint, stop } = await setup(
    page,
    info,
  );
  try {
    const clip = footage("red", 5, false);
    for (const i of [1, 2, 3]) generator.outputOverrides.set(i, clip);
    const shot = {
      ...blankShot(),
      profile: "h3-ref2va@1",
      duration: 5,
      prompt: "Wide pan.",
      cast: [{ memberId: "Alice", principal: true }, { memberId: "Bob" }],
    };
    await open([
      shot,
      {
        ...blankShot(),
        profile: "wan-opening@1",
        duration: 5,
        prompt: "Follow them.",
        cast: [{ memberId: "Bob", textOnly: true }],
        continuation: { shotId: shot.id, frame: "cut-end" },
      },
      { ...blankShot(), profile: "wan-text@1", prompt: "Clouds." },
    ]);
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("Planned workflow").selectOption("wan-opening@1");
    await expect(page.getByText(/Wan cannot use Alice/)).toBeVisible();
    await expect(
      page.getByText(
        /cannot combine portraits.*opening image.*H3.*two portraits.*text only/i,
      ),
    ).toBeVisible();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await button("Render").click();
    await expect(
      page.getByLabel("Workflow check", { exact: true }),
    ).toContainText("Shot 1: Wan cannot use Alice");
    await expect(button("Render final now")).toBeDisabled();
    expect(generator.submissions).toHaveLength(0);
    await button("Storyboard").click();
    await page.getByLabel("Alice text only").check();
    await page.getByLabel("Bob text only").check();
    await button("Choose opening image for shot 1").click();
    await button("signal-box.jpg").click();
    await button("Use as opening image").click();
    await expect(
      page.getByText("Alice · Opening image · signal-box.jpg"),
    ).toBeVisible();
    await expect(
      page.getByText("Bob · Opening image · signal-box.jpg"),
    ).toBeVisible();
    expect(generator.submissions).toHaveLength(0);
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 3",
    );
    await generateFilm(page);
    await button("Review & export").click();
    await expect(page.getByLabel("Film player")).toBeVisible({
      timeout: 60000,
    });
    const [first, second, last] = generator.submissions;
    expect(
      generator.inputs
        .get(String(first["15"].inputs.image))
        ?.equals(images[2].data),
    ).toBe(true);
    expect(
      generator.inputs
        .get(String(second["15"].inputs.image))
        ?.equals(images[2].data),
    ).toBe(false);
    expect(first["5"].inputs.text).toMatch(/Wide pan.*Alice.*Bob/s);
    expect(second["5"].inputs.text).toMatch(/Follow them.*Bob/s);
    expect(last["5"].inputs.text).toBe("Clouds.");
    const current = async () =>
      (await (await page.request.get(`${endpoint}/films`)).json()).current
        .takeIds;
    const previous = await current();
    await button("Storyboard").click();
    await page.getByLabel("Alice action").fill("Nods");
    await button("Save storyboard").click();
    await button("Render").click();
    await button("Preview corrections").click();
    await expect(
      page
        .getByRole("region", { name: "Correction preview" })
        .getByRole("listitem"),
    ).toHaveText([
      /Shot 1.*Render.*Cast/,
      /Shot 2.*Render.*Follows shot 1/,
      /Shot 3.*Reuse/,
    ]);
    expect(await current()).toEqual(previous);
    expect(generator.submissions).toHaveLength(3);
  } finally {
    await stop();
  }
});

test("A missing Cast portrait blocks the entire film before any submission", async ({
  page,
}, info) => {
  const { generator, images, open, button, stop } = await setup(page, info);
  try {
    await open([
      { ...blankShot(), profile: "wan-text@1", prompt: "Clouds." },
      {
        ...blankShot(),
        duration: 5,
        profile: "h3-ref2va@1",
        prompt: "Close up.",
        cast: [{ memberId: "Alice" }],
      },
    ]);
    const project = new URL(page.url()).searchParams.get("project");
    if (!project) throw Error("Missing project");
    const file = info.outputPath(
      "library",
      project,
      "images",
      `${images[0].id}.jpg`,
    );
    await rename(file, `${file}.missing`);
    await button("Check storyboard").click();
    await expect(
      page.getByLabel("Workflow check", { exact: true }),
    ).toContainText("Missing or changed reference file: rider.jpg");
    await button("Render").click();
    await expect(button("Render final now")).toBeDisabled();
    expect(generator.submissions).toHaveLength(0);
  } finally {
    await stop();
  }
});
