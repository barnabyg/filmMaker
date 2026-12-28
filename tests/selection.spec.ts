import { expect } from "@playwright/test";
import { test, plan, beats } from "./planning-fixture.ts";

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
  await button("Apply proposal").click();
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await button("Lock shot").click();
  await button("Create").click();
  await selected("Exterior.png").uncheck();
  await expect(page.getByText(/Protected shot 1 keeps/)).toContainText(
    "Exterior.png",
  );
  await button("Plan shots").click();
  await expect(review).toContainText("Sarah approaches");
  expect(sent.at(-1)).toEqual(["Interior.png", "Sarah.png"]);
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
