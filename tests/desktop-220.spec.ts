import { expect } from "@playwright/test";
import { shot, test } from "./plan-fixture.ts";

test("Shot cards show a complete accessible title and separate batch marks", async ({
  page,
  propose,
}) => {
  const title = `Evening ${"z".repeat(70)} train departs`;
  await propose([shot(title, "wan-text@1"), shot("Station", "wan-text@1")]);
  await page.getByRole("button", { name: "Use this plan" }).press("Enter");
  const active = page.getByRole("button", {
    pressed: true,
    name: /^1\. Evening/,
  });
  await expect(active).toHaveAccessibleName(
    `1. ${title} 5 s · No take No thumbnail`,
  );
  await expect(
    active.getByRole("img", { name: "No thumbnail" }),
  ).toBeInViewport();
  const long = await active
    .getByText(`1. ${title}`, { exact: true })
    .boundingBox();
  const short = await page
    .getByRole("button", { pressed: false, name: /^2\. Station/ })
    .getByText("2. Station", { exact: true })
    .boundingBox();
  if (!long || !short) throw Error("Missing shot titles");
  expect(Math.abs(long.height - 2 * short.height)).toBeLessThanOrEqual(1);
  const mark = page.getByLabel("Include shot 2 in batch");
  await mark.press("Space");
  await expect(mark).toBeChecked();
  await page
    .getByRole("button", { name: "Lock selected shots", exact: true })
    .press("Enter");
  await expect(
    page.getByRole("button", { name: /^2\. Station.*locked/, pressed: false }),
  ).toBeVisible();
  await expect(active).toBeInViewport({ ratio: 0.999 });
});

test("The last shot stays visible through display changes and reorder without taking edit focus", async ({
  page,
  propose,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await propose(
    Array.from({ length: 20 }, (_, i) =>
      shot(`Platform ${i + 1}`, "wan-text@1"),
    ),
  );
  await button("Use this plan").press("Enter");
  const large = { width: 2560, height: 1440 };
  const small = { width: 1920, height: 900 };
  await page.setViewportSize(large);
  await button("Go to 20. Platform 20").press("Enter");
  const prompt = page.getByLabel("Render prompt", { exact: true });
  const text = "The last train arrives at dusk.";
  await prompt.fill(text);
  const active = page.getByRole("button", {
    pressed: true,
    name: /^\d+\. Platform 20/,
  });
  const current = page.getByRole("button", {
    name: /^Go to \d+\. Platform 20/,
  });
  for (const viewport of [small, large]) {
    await page.setViewportSize(viewport);
    await expect(active).toBeInViewport({ ratio: 0.999 });
    await expect(current).toHaveAttribute("aria-current", "true");
    await expect(current).toBeInViewport({ ratio: 0.999 });
    await expect(prompt).toBeFocused();
    await expect(prompt).toHaveValue(text);
  }
  const first = page.getByLabel("Include shot 1 in batch");
  await first.focus();
  await first.press("Space");
  await expect(first).toBeChecked();
  await expect(first).toBeInViewport({ ratio: 0.999 });
  await expect(active).not.toBeInViewport();
  await button("Move up").press("Enter");
  await expect(active).toHaveAccessibleName(/^19\. Platform 20/);
  await expect(active).toBeInViewport({ ratio: 0.999 });
  await expect(current).toHaveAttribute("aria-current", "true");
  await expect(current).toBeInViewport({ ratio: 0.999 });
});
