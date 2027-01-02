import type { Shot } from "../shared/storyboard.ts";
import { expect, test } from "@playwright/test";
import { scenario, pass, entrance, sound } from "./repair-studio.ts";

test.describe.configure({ timeout: 360000 });

test("review existing footage and authorise reuse only by keyboard", async ({
  page,
}, info) => {
  const run = await scenario(
    page,
    info,
    [{ ...entrance, duration: 0.5 }],
    [{ ...sound, alternatives: [{ offset: 4 }] }, pass],
  );
  try {
    await run.open();
    await page.getByRole("tab", { name: "Export" }).press("End");
    const shots = run.repairs.getByRole("list", { name: "Shots to check" });
    await expect(shots).toContainText("Shot 1 · Cyclist enters");
    await expect(shots).toContainText("1 take");
    await expect(run.repairs).toContainText("Affected shots unknown");
    const limit = page.getByLabel("Extra video render limit");
    const start = run.button("Check and repair");
    for (const control of [limit, start, shots])
      await expect(control).toBeInViewport({ ratio: 0.999 });
    await limit.fill("-1");
    await expect(start).toBeDisabled();
    await limit.fill("0");
    await expect(run.repairs).toContainText("Reuse only");
    await limit.press("Tab");
    await expect(start).toBeFocused();
    expect(run.generator.submissions).toHaveLength(1);
    await page.keyboard.press("Enter");
    await run.expectSuccessfulRepair();
    await expect(run.repairs).toContainText(
      "Source offset 4 frames · 0 renders",
    );
    expect(run.generator.submissions).toHaveLength(1);
  } finally {
    await run.close();
  }
});

for (const outcome of ["failure", "cancellation", "budget exhaustion"])
  test(`a limited repair keeps the earlier cut playable on ${outcome}`, async ({
    page,
  }, info) => {
    const cancel = outcome === "cancellation";
    const shots: Shot[] = [entrance];
    if (cancel)
      shots.push({
        ...entrance,
        id: "next",
        profile: "wan-opening@1",
        prompt: "She dismounts",
        continuation: { shotId: "rider", frame: "cut-end" },
      });
    const run = await scenario(page, info, shots, [sound, sound]);
    try {
      await run.open();
      const player = page.getByLabel("Draft player");
      const original = await player.getAttribute("src");
      if (!original) throw Error("Missing draft");
      if (cancel) run.generator.faults.holdHistory = 3;
      else if (outcome === "failure") run.generator.faults.rejectSubmission = 2;
      await page.getByRole("tab", { name: "Repairs" }).press("Enter");
      if (cancel) await expect(run.repairs).toContainText("Continues shot 1");
      await page
        .getByLabel("Extra video render limit")
        .fill(String(shots.length));
      await expect(run.repairs).toContainText(`Up to ${shots.length} total`);
      await run.button("Check and repair").press("Enter");
      if (cancel) {
        await expect
          .poll(() => run.generator.submissions.length, { timeout: 60000 })
          .toBe(3);
        await run.button("Render").click();
        page.once("dialog", (dialog) => dialog.accept());
        await run.button("Cancel remaining shots").click();
        await expect(
          page.getByRole("region", { name: "Film job" }),
        ).toContainText("Cancelling after the active shot");
        run.generator.release();
        await expect(
          page.getByRole("region", { name: "Film job" }),
        ).toContainText("Film cancelled", { timeout: 60000 });
        await run.button("Review & export").click();
        await page.getByRole("tab", { name: "Repairs" }).press("Enter");
      }
      await expect(run.repairs).toContainText(
        cancel ? "Repairs cancelled" : "Needs attention",
        { timeout: 60000 },
      );
      await expect(run.repairs).toContainText(
        `0 of ${shots.length} renders left`,
      );
      if (outcome === "budget exhaustion")
        await expect(run.repairs).toContainText("Render budget exhausted");
      await expect(run.repairs).toContainText("Reserved");
      await expect(player).toHaveAttribute("src", original);
      await player.evaluate((v: HTMLVideoElement) => v.play());
      await expect
        .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
        .toBeGreaterThan(0);
      expect(run.generator.submissions).toHaveLength(shots.length + 1);
    } finally {
      await run.close();
    }
  });
