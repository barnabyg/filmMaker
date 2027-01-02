import { expect } from "@playwright/test";
import { test } from "./audio-studio.ts";

test.describe.configure({ timeout: 240000 });

test("advisory findings seek in the selected draft", async ({
  page,
  studio,
}) => {
  const player = page.getByLabel("Draft player");
  const original = await player.getAttribute("src");
  await page.route("**/visual-review", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({
      json: {
        ...data,
        issue: undefined,
        score: { verdict: "fail", evaluator: "fixture" },
        motion: [{ still: true }, {}],
        assessments: [
          {
            shot: {
              frame: 32,
              status: "issue",
              verdict: "fail",
              observation: "Rain is missing.",
            },
          },
          {
            shot: {
              frame: 64,
              status: "uncertain",
              verdict: "inconclusive",
              observation: "Mist obscures the boat.",
            },
          },
        ],
      },
    });
  });
  await page.getByRole("tab", { name: "Picture" }).press("Enter");
  const review = page.getByRole("region", { name: "Visual review" });
  await expect(
    review.getByText(/scans the soundtrack/i).first(),
  ).toBeInViewport({ ratio: 1 });
  await review.getByRole("button", { name: "Inspect picture" }).press("Enter");
  const finding = review
    .getByRole("listitem")
    .filter({ hasText: "Rain is missing." });
  await expect(finding).toBeVisible({ timeout: 30000 });
  await expect(review.getByText(/Untimed.*brightness/)).toBeVisible();
  await finding.getByRole("button", { name: /00:02:00/ }).press("Enter");
  await expect
    .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeCloseTo(2, 2);
  const track = page.getByRole("region", { name: "Cut timeline" });
  const marker = track.getByRole("button", { name: /Inconclusive.*00:04:00/ });
  await expect(marker).toBeInViewport({ ratio: 1 });
  const boundary = await track
    .getByRole("button", { name: /Go to 2\./ })
    .boundingBox();
  const pin = await marker.boundingBox();
  if (!boundary || !pin) throw Error("Picture marker or shot missing");
  expect(Math.abs(pin.x + pin.width / 2 - boundary.x)).toBeLessThan(1);
  await marker.click();
  await expect
    .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeCloseTo(4, 2);
  await expect(track.getByRole("slider")).toHaveValue("64");
  await expect(player).toBeInViewport({ ratio: 1 });
  await page.getByRole("tab", { name: "Export" }).press("Enter");
  await expect(marker).toHaveCount(0);
  await expect(player).toHaveAttribute("src", String(original));
  await expect(
    page.getByRole("region", { name: "Draft approval" }),
  ).toBeVisible();
  expect(studio.submissions).toHaveLength(2);
});

test("unavailable observations leave sample frames for manual inspection", async ({
  page,
  studio,
}) => {
  await page.getByRole("tab", { name: "Picture" }).press("Enter");
  const review = page.getByRole("region", { name: "Visual review" });
  await review.getByRole("button", { name: "Inspect picture" }).press("Enter");
  await expect(review.getByRole("status")).toContainText("Inconclusive", {
    timeout: 30000,
  });
  await expect(review.getByRole("listitem").first()).toContainText(
    "Unavailable",
  );
  await expect(
    review.getByRole("listitem").first().getByRole("button"),
  ).toHaveCount(0);
  await expect(
    page.getByRole("group", { name: "Picture markers" }),
  ).toHaveCount(0);
  await expect(review.getByRole("img").first()).toBeVisible();
  expect(studio.submissions).toHaveLength(2);
});
