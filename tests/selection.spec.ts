import { expect } from "@playwright/test";
import { test, plan, beats } from "./planning-fixture.ts";
import { readFile, rename } from "node:fs/promises";
import { generateFilm, startStudio } from "./studio.ts";
import { playFilm } from "./cyclist.ts";
import { footage } from "./footage.ts";

test("a short text-only plan uses the displayed total and keeps Wan after reopening", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Create").click();
  await page
    .getByLabel("Scenario")
    .fill("One second of rain followed by one second of lightning");
  const requests: unknown[] = [];
  studio.reply = (request) => {
    requests.push(request);
    return {
      shots: ["Rain", "Lightning"].map((action) => ({
        action,
        profile: "wan-text@1",
        duration: 1,
        prompt: action,
        subjects: "Sky",
        framing: "Wide",
        sound: "",
        startState: "",
        endState: "",
        continuity: "Cut",
        dialogue: "",
        inputs: null,
        continuation: null,
      })),
    };
  };
  await button("Plan shots").click();
  await button("Use this plan").click({ timeout: 15000 });
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  expect(requests[0]).toMatchObject({
    brief: { runtime: 2 },
    defaults: { profile: "wan-text@1" },
  });
  await page.reload();
  await button("Storyboard").click();
  await expect(page.getByText("Total cut length · 2 s")).toBeVisible();
  await expect(page.getByLabel("Workflow check")).toContainText(
    "Workflow ready",
  );
  expect(studio.generator.submissions).toHaveLength(0);
});

for (const mobile of [false, true]) {
  test(`Correct a workshop setting by keyboard before rendering offline · ${mobile ? "phone" : "desktop"}`, async ({
    page,
    services,
  }, info) => {
    await page.setViewportSize(
      mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
    );
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const { generator } = services;
    const library = info.outputPath("workshop");
    let app = await startStudio(library, generator.url, {
      FILMMAKER_PLANNER_BASE_URL: services.planner,
    });
    try {
      await page.goto(app.url);
      await page.getByLabel("Project name").fill("Workshop");
      await page.getByLabel("Full H3 takes").uncheck();
      await button("Create project").press("Enter");
      const scenario =
        "Sarah walks towards her workshop and sits inside by the bench.";
      if (!mobile) await page.getByLabel("Scenario").fill(scenario);
      await expect(button("Choose images")).toBeEnabled();
      await expect(button("Choose images")).toBeInViewport({ ratio: 1 });
      await expect(
        page.getByText("Add a shot to the storyboard."),
      ).toBeHidden();
      await button("Choose images").press("Enter");
      const photos = await Promise.all(
        ["rider", "approach", "signal-box"].map(async (file, i) => ({
          name: ["Sarah.jpg", "Exterior.jpg", "Interior.jpg"][i],
          mimeType: "image/jpeg",
          buffer: await readFile(`examples/cyclist/${file}.jpg`),
        })),
      );
      await page
        .getByLabel("Import reference")
        .setInputFiles([...photos, photo("Holiday.png")]);
      await expect(button("Holiday.png")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(button("Choose images")).toBeFocused();
      if (!mobile) {
        await expect(page.getByLabel("Plan with Sarah.jpg")).toBeInViewport({
          ratio: 1,
        });
        await expect(
          page.getByLabel("Allow automatic image generation"),
        ).toBeInViewport({ ratio: 1 });
      }
      if (mobile) await page.getByLabel("Scenario").fill(scenario);
      await page.getByLabel("Target runtime").fill("20");
      await page.getByLabel("Plan with Holiday.png").press("Space");
      await expect(page.getByLabel("Scenario")).toHaveValue(scenario);
      const submitted: string[][] = [];
      services.reply = (req) => {
        submitted.push(req.references.map((r) => r.name).sort());
        const outline = beats.map((beat, i) => ({
          ...beat,
          action: i
            ? "Sarah sits at the bench"
            : "Sarah approaches the workshop",
          pictures: [
            { ...beats[0].pictures[0], subject: "Sarah.jpg" },
            { ...beats[0].pictures[1], subject: "Interior.jpg" },
          ],
        }));
        return plan({ ...req, beats: outline }, outline);
      };
      await button("Plan shots").press("Enter");
      const review = page.getByLabel("Shot changes");
      await expect(review).toBeFocused();
      expect(submitted).toEqual([
        ["Exterior.jpg", "Interior.jpg", "Sarah.jpg"],
      ]);
      await expect(
        review.getByRole("img", { name: "Interior.jpg" }),
      ).toHaveCount(2);
      const assign = button("Assign Exterior.jpg");
      await expect(assign).toBeVisible();
      await page
        .getByLabel("Assign to")
        .selectOption({ label: "Shot 1 · Setting" });
      await assign.press("Enter");
      await button("Use as setting").press("Enter");
      await expect(button("Choose setting for shot 1")).toBeFocused();
      await expect(assign).toHaveCount(0);
      await expect(
        review
          .getByRole("listitem")
          .first()
          .getByRole("img", { name: "Exterior.jpg" }),
      ).toBeVisible();
      expect(await review.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
        true,
      );
      if (mobile) {
        const imageUrl = await review
          .getByRole("img", { name: "Exterior.jpg" })
          .getAttribute("src");
        const source = `${library}/${new URL(page.url()).searchParams.get("project")}/images/${imageUrl?.split("/").at(-1)}.jpg`;
        const moved = info.outputPath("moved.jpg");
        await rename(source, moved);
        await button("Use this plan").press("Enter");
        await expect(page.getByRole("alert")).toContainText(
          /missing.*Exterior.jpg/i,
        );
        await expect(button("Choose setting for shot 1")).toContainText(
          "Exterior.jpg",
        );
        await rename(moved, source);
      }
      await button("Use this plan").press("Enter");
      await expect(page.getByLabel("Storyboard status")).toHaveText(
        "Saved revision 1",
      );
      expect(generator.submissions).toHaveLength(0);
      const query = new URL(page.url()).search;
      await app.stop();
      app = await startStudio(library, generator.url, {
        FILMMAKER_PLANNER_BASE_URL: "http://127.0.0.1:1/v1",
      });
      await page.goto(app.url + query);
      await expect(button("Choose setting for shot 1")).toContainText(
        "Exterior.jpg",
      );
      generator.outputOverrides.set(1, footage("blue", 10, true));
      generator.outputOverrides.set(2, footage("red", 10, true));
      await generateFilm(page);
      await playFilm(page);
      expect(generator.submissions).toHaveLength(2);
      for (const [i, graph] of generator.submissions.entries()) {
        for (const [slot, expected] of [
          ["137", photos[0]],
          ["139", photos[i + 1]],
        ] as const) {
          expect(
            generator.inputs
              .get(String(graph[slot].inputs.image))
              ?.equals(expected.buffer),
          ).toBe(true);
        }
      }
      const downloaded = page.waitForEvent("download");
      await page.getByRole("link", { name: "Download film" }).click();
      const bytes = await readFile(await (await downloaded).path());
      const media = await page
        .getByLabel("Film player")
        .evaluate((v: HTMLVideoElement) => v.currentSrc);
      expect(bytes.equals(await (await page.request.get(media)).body())).toBe(
        true,
      );
    } finally {
      await app.stop();
    }
  });
}

function photo(name: string) {
  return {
    name,
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPSkAAAAASUVORK5CYII=",
      "base64",
    ),
  };
}
test("Create plans the workshop from only the selected photographs after reopening", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Create").click();
  await page
    .getByLabel("Scenario")
    .fill(
      "Sarah approaches the workshop and opens the door. Inside she sits at a bench.",
    );
  await page.getByLabel("Target runtime").fill("20");
  await button("References").click();
  const names = ["Sarah.png", "Holiday.png", "Exterior.png", "Interior.png"];
  await page.getByLabel("Import reference").setInputFiles(names.map(photo));
  await expect(button("Interior.png")).toBeVisible();
  await button("Close library").click();
  const selected = (name: string) =>
    page.getByRole("checkbox", { name: `Plan with ${name}` });
  await expect(selected("Holiday.png")).toBeChecked();
  await selected("Holiday.png").uncheck();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.reload();
  await expect(selected("Holiday.png")).not.toBeChecked();
  for (const name of ["Sarah.png", "Exterior.png", "Interior.png"])
    await expect(selected(name)).toBeChecked();
  const sent: string[][] = [];
  studio.reply = (request) => {
    sent.push(request.references.map((r) => r.name).sort());
    const outline = ["Exterior.png", "Interior.png"].map((name, index) => ({
      ...beats[index],
      action: index ? "Sarah sits down" : "Sarah approaches",
      pictures: [
        { ...beats[0].pictures[0], subject: "Sarah.png" },
        { ...beats[0].pictures[1], subject: name },
      ],
    }));
    const next = request.references.some((r) => r.name === "Exterior.png")
      ? outline
      : outline.slice(1);
    return plan({ ...request, beats: next }, next);
  };
  await button("Plan shots").click();
  const review = page.getByRole("region", { name: "Shot changes" });
  await expect(review.getByRole("img")).toHaveCount(4);
  expect(sent).toEqual([["Exterior.png", "Interior.png", "Sarah.png"]]);
  await expect(review.getByRole("img", { name: "Sarah.png" })).toHaveCount(2);
  for (const name of ["Exterior.png", "Interior.png"])
    await expect(review.getByRole("img", { name })).toBeVisible();
  await button("Use this plan").click();
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await button("Lock shot").click();
  await button("Create").click();
  await selected("Exterior.png").uncheck();
  await expect(page.getByText(/Protected shot 1 keeps/)).toContainText(
    "Exterior.png",
  );
  await page.route("**/storyboard/plan", async (route) => {
    await button("Review & export").click();
    await route.continue();
  });
  await button("Propose changes").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Review the proposed changes",
  );
  await expect(button("Review & export")).toHaveAttribute(
    "aria-current",
    "step",
  );
  await button("Review proposal").click();
  await expect(review).toContainText("Sarah approaches");
  expect(sent.at(-1)).toEqual(["Interior.png", "Sarah.png"]);
  expect(studio.generator.submissions).toHaveLength(0);
});
test("a delayed or unavailable library cannot overwrite a legacy project's photo selection", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Open library").click();
  await page.getByLabel("Import reference").setInputFiles(photo("legacy.png"));
  await expect(button("legacy.png")).toBeVisible();
  await button("Close library").click();
  let fail!: () => void;
  const failure = new Promise<void>((resolve) => {
    fail = resolve;
  });
  await page.route(
    "**/images",
    async (route) => {
      await failure;
      await route.fulfill({ status: 503, json: { error: "Photos offline" } });
    },
    { times: 1 },
  );
  await page.reload();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 0",
  );
  const scenario = page.getByLabel("Scenario");
  await scenario.fill("A rider arrives.");
  await expect(button("Save storyboard")).toBeDisabled();
  await expect(button("Plan shots")).toBeDisabled();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await expect(button("Render draft")).toBeDisabled();
  fail();
  await expect(page.getByRole("alert")).toContainText("Photos offline");
  await expect(button("Save storyboard")).toBeDisabled();
  await expect(button("Render draft")).toBeDisabled();
  await button("Retry loading images").click();
  await expect(page.getByLabel("Plan with legacy.png")).toBeChecked();
  await expect(
    page.getByLabel("Allow automatic image generation"),
  ).not.toBeChecked();
  await expect(scenario).toHaveValue("A rider arrives.");
  await expect(button("Render draft")).toBeEnabled();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.reload();
  await expect(page.getByLabel("Plan with legacy.png")).toBeChecked();
  expect(studio.generator.submissions).toHaveLength(0);
});

test("An empty selection survives reopening and only new Create imports start checked", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Create").click();
  async function add(...names: string[]) {
    await button("Choose images").click();
    await page.getByLabel("Import reference").setInputFiles(names.map(photo));
    await expect(button(names[names.length - 1])).toBeVisible();
    await button("Close library").click();
  }
  await add("old.png");
  const old = page.getByLabel("Plan with old.png");
  await old.uncheck();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.reload();
  await expect(old).toBeVisible();
  await expect(old).not.toBeChecked();
  await page.getByLabel("Scenario").fill("The door swings open.");
  await button("Plan shots").click();
  await expect(page.getByRole("alert")).toContainText("Select");
  await add("new.png", "door.png");
  await expect(page.getByLabel("Plan with new.png")).toBeChecked();
  await expect(page.getByLabel("Plan with door.png")).toBeChecked();
  await expect(old).not.toBeChecked();
  expect(studio.generator.submissions).toHaveLength(0);
});
test("Excluded project defaults cannot enter a new Wan opening shot", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.getByLabel("Project workflow").selectOption("wan-opening@1");
  await button("Open library").click();
  await page.getByLabel("Import reference").setInputFiles(photo("door.png"));
  await expect(button("door.png")).toBeVisible();
  await button("Close library").click();
  await page.getByLabel("Reference overrides").selectOption("custom");
  await page
    .getByLabel("Opening image input")
    .selectOption({ label: "door.png" });
  await button("Create").click();
  await page.getByLabel("Scenario").fill("The door opens");
  await page.getByLabel("Plan with door.png").uncheck();
  const requests: string[] = [];
  studio.reply = (request) => {
    requests.push(JSON.stringify(request));
    return {
      shots: [
        {
          action: "Door opens",
          profile: "wan-opening@1",
          duration: 5,
          prompt: "Door swings open",
          subjects: "Door",
          framing: "Wide",
          sound: "",
          startState: "Closed",
          endState: "Open",
          continuity: "Cut",
          dialogue: "",
          inputs: null,
        },
      ],
    };
  };
  await button("Plan shots").click();
  await expect(page.getByRole("alert")).toContainText("missing or excluded");
  expect(requests.join(" ")).not.toContain("imageId");
  await page.getByLabel("Plan with door.png").check();
  await button("Plan shots").click();
  await expect(
    page
      .getByRole("region", { name: "Shot changes" })
      .getByRole("img", { name: "door.png" }),
  ).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(0);
});
