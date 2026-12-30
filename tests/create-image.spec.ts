import { expect } from "@playwright/test";
import { test } from "./planning-fixture.ts";

for (const method of ["import", "generate"]) {
  test(`${method} a setting from planning after adding two portraits`, async ({
    page,
    studio,
  }) => {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await button("Create").click();
    await page.getByText("Planning options", { exact: true }).click();
    await button("Choose images").click();
    const library = page.getByRole("dialog", { name: "Reference library" });
    const upload = library.getByLabel("Import reference");
    await upload.setInputFiles([
      "examples/cyclist/rider.jpg",
      "examples/cyclist/approach.jpg",
    ]);
    await expect(button("approach.jpg")).toBeVisible();
    await button("Close library").click();
    const portrait = page.getByLabel("Plan with rider.jpg");
    await portrait.uncheck();
    await portrait.check();
    await expect(button("Add setting")).toBeVisible();
    await button("Add setting").click();
    if (method === "import") {
      await upload.setInputFiles("examples/cyclist/signal-box.jpg");
      await expect(button("signal-box.jpg")).toBeVisible();
    } else {
      await library.getByLabel("Setting image prompt").fill("Empty station");
      await button("Generate 1 image").click();
      await expect(button("Setting reference.png")).toBeVisible();
    }
    await expect(library.getByLabel("Reference category")).toHaveValue(
      "Location",
    );
    await button("Close library").click();
    await expect(
      page.getByText("Selected for planning · 3 of 3 in library"),
    ).toBeVisible();
    expect(studio.generator.submissions).toHaveLength(
      method === "import" ? 0 : 1,
    );
  });
}

test("add one setting beside two portraits and name it for later", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("References").click();
  const library = page.getByRole("dialog", { name: "Reference library" });
  await library
    .getByLabel("Import reference")
    .setInputFiles([
      "examples/cyclist/rider.jpg",
      "examples/cyclist/approach.jpg",
    ]);
  for (const file of ["rider.jpg", "approach.jpg"]) {
    await button(file).click();
    await library.getByLabel("Reference category").selectOption("Character");
  }
  await button("Create an image").click();
  await library.getByLabel("Image role").selectOption("Setting");
  await library
    .getByLabel("Setting image prompt")
    .fill("Empty station in the fog");
  await library.getByLabel("Reference image quality").selectOption("low");
  await button("Generate 1 image").click();
  await expect(library.getByAltText("Setting reference.png")).toBeVisible();
  await expect(library.getByLabel("Reference category")).toHaveValue(
    "Location",
  );
  await library.getByLabel("Reference name").fill("Station");
  await button("Close library").click();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    /Saved revision 1/,
  );
  await page.reload();
  await button("References").click();
  await expect(button("rider.jpg")).toBeVisible();
  await expect(button("approach.jpg")).toBeVisible();
  await button("Station").click();
  await expect(library.getByLabel("Persistent details")).toHaveValue(
    "Empty station in the fog",
  );
  expect(studio.generator.submissions).toHaveLength(1);
  const [graph] = studio.generator.submissions;
  expect(graph["5"].inputs.text).toBe("Empty station in the fog");
  expect(graph["107"].inputs).toMatchObject({
    width: 640,
    height: 368,
    length: 1,
  });
  expect(graph["113"].class_type).toBe("SaveImage");
});

test("draft and retry just a setting without changing the shot portrait", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const requests: unknown[] = [];
  studio.reply = (request) => {
    requests.push(request);
    return { Setting: "Watercolour of an empty station" };
  };
  await button("Create").click();
  await page.getByLabel("Scenario").fill("A rider enters a station.");
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Visual style").fill("Watercolour");
  await button("Storyboard").click();
  await button("Add first shot").click();
  await button("Open library").click();
  const library = page.getByRole("dialog", { name: "Reference library" });
  await library
    .getByLabel("Import reference")
    .setInputFiles("examples/cyclist/rider.jpg");
  await button("rider.jpg").click();
  await button("Create cast member").click();
  await page
    .getByRole("dialog", { name: "Cast", exact: true })
    .getByLabel("Name")
    .fill("Rider");
  await button("Add member").click();
  await button("Close Cast").click();
  await page.getByLabel("Show Rider").check();
  await expect(
    page.getByText("Character · rider.jpg", { exact: true }),
  ).toBeVisible();
  await button("References").click();
  await button("Create an image").click();
  await library.getByLabel("Image role").selectOption("Setting");
  const draft = button("Draft image prompt");
  await expect(draft).toBeVisible();
  await draft.click();
  const prompt = library.getByLabel("Setting image prompt");
  await expect(prompt).toHaveValue("Watercolour of an empty station");
  expect(requests).toEqual([
    { scenario: "A rider enters a station.", style: "Watercolour" },
  ]);
  expect(studio.generator.submissions).toHaveLength(0);
  studio.generator.faults.rejectSubmission = 1;
  await button("Generate 1 image").click();
  await expect(library.getByRole("alert")).toContainText(
    "Reference generation failed for Setting",
  );
  await expect(prompt).toHaveValue("Watercolour of an empty station");
  await expect(button("rider.jpg")).toBeVisible();
  await button("Generate 1 image").click();
  await expect(library.getByAltText("Setting reference.png")).toBeVisible();
  await button("Close library").click();
  await expect(
    page.getByText("Character · rider.jpg", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/Setting · Setting reference/)).toHaveCount(0);
  expect(studio.generator.submissions).toHaveLength(2);
  for (const graph of studio.generator.submissions) {
    expect(graph["5"].inputs.text).toBe("Watercolour of an empty station");
    expect(graph["113"].class_type).toBe("SaveImage");
  }
});

test("offer portrait creation in automatic planning but not a Wan-only project", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel("Project workflow").selectOption("wan-text@1");
  await button("References").click();
  await expect(button("Close library")).toBeVisible();
  await expect(button("Create an image")).toHaveCount(0);
  await button("Close library").click();
  await page.getByLabel("Project workflow").selectOption("");
  await button("References").click();
  await button("Create an image").click();
  await page.getByLabel("Character image prompt").fill("Portrait of a rider");
  await button("Generate 1 image").click();
  await expect(page.getByAltText("Character reference.png")).toBeVisible();
  await expect(page.getByLabel("Reference name")).toBeFocused();
  expect(studio.generator.submissions).toHaveLength(1);
});
