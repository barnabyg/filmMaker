import { expect } from "@playwright/test";
import { shot, test } from "./plan-fixture.ts";

test("Compare and correct shots before accepting the revision", async ({
  page,
  propose,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const changes = page.getByLabel("Shot changes");
  const accept = button("Use this plan");
  const first = {
    ...shot("Guard waves", "wan-text@1"),
    cast: [{ memberId: "guard", position: "Left" }],
  };
  await propose(
    [
      first,
      shot("Cyclist waits", "wan-text@1"),
      shot("Train leaves", "wan-text@1"),
    ],
    [{ id: "guard", name: "Guard", appearance: "Tall", costume: "Uniform" }],
  );
  await expect(changes).toContainText("No current shots");
  await accept.press("Enter");
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await button("Lock shot").click();
  await propose([
    shot("Replace guard", "wan-text@1"),
    {
      ...shot("Cyclist boards", "wan-text@1"),
      duration: 4,
      dialogue: "All aboard!",
    },
  ]);
  const current = changes.getByRole("region", { name: "Current shot 2" });
  const proposed = changes.getByRole("region", { name: "Proposed shot 2" });
  await expect(current).toContainText("Cyclist waits");
  await expect(proposed).toContainText("Cyclist boards");
  const a = await current.boundingBox(),
    b = await proposed.boundingBox();
  if (!a || !b) throw Error("Missing shot comparison");
  expect(b.x).toBeGreaterThanOrEqual(a.x + a.width - 1);
  expect(Math.abs(b.y - a.y)).toBeLessThan(1);
  await expect(changes).toContainText("Remove shot 3 · Train leaves");
  await expect(changes).toContainText("All aboard!");
  await button("Expand all prompts").press("Enter");
  await expect(changes.getByLabel("Removed prompt")).toBeVisible();
  await button("Collapse all prompts").press("Enter");
  await expect(changes.getByLabel("Removed prompt")).toBeHidden();
  await button("Edit shot 2").press("Enter");
  const prompt = page.getByLabel("Shot 2 prompt", { exact: true });
  const text = "Wind ".repeat(250) + "x".repeat(600);
  await prompt.fill(text);
  await button("Edit brief").press("Enter");
  await expect(page.getByLabel("Scenario")).toBeFocused();
  await page.getByRole("button", { name: /Unsaved proposal/ }).press("Enter");
  await expect(prompt).toHaveValue(text);
  await changes
    .getByRole("button", { name: /Shot 2 render prompt/ })
    .press("Space");
  await expect(changes.getByLabel("Proposed prompt")).toContainText(text);
  await expect(accept).toBeInViewport({ ratio: 1 });
  expect(
    await changes.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await accept.press("Enter");
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 2",
  );
  await page.reload();
  await button("Storyboard").click();
  await expect(
    page.getByRole("button", { name: /^1\. Guard waves.*locked/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^2\. Cyclist boards/ }),
  ).toBeVisible();
  await button("Cast").click();
  await expect(button("Edit Guard")).toBeVisible();
});
