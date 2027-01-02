import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { frameNumbers, numberedTake } from "./footage.ts";
import { expect, test } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { generateFilm, startStudio } from "./studio.ts";

test("a five-second shot slides with its sound inside a ten-second take without moving the cut", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(info.outputPath("backend"));
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    const numbered = await numberedTake(info.outputPath("n.mp4"));
    generator.outputOverrides.set(1, numbered);
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Count the frames");
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.getByLabel("Full H3 takes").uncheck();
    await button("Create project").click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await button("Add shot").click();
    await page.getByLabel("Render prompt", { exact: true }).fill("Clock ticks");
    await page.getByLabel("Cut duration (seconds)", { exact: true }).fill("5");
    await button("Add shot").click();
    await page.getByLabel("Render prompt", { exact: true }).fill("Red light");
    await button("Save storyboard").click();
    await generateFilm(page);
    await button("Review & export").click();
    const film = page.getByLabel("Film player");
    await expect(film).toBeVisible({ timeout: 60000 });
    const original = await film.getAttribute("src");
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    const offset = page.getByLabel("Source offset (frames)");
    await expect(offset).toHaveAttribute("max", "80");
    await offset.fill("32");
    await expect(page.getByText("Showing 2–7 s of 10 s")).toBeVisible();
    await expect
      .poll(() =>
        page
          .getByLabel("Take comparison player")
          .evaluate((v: HTMLVideoElement) => v.currentTime),
      )
      .toBeCloseTo(2, 3);
    await button("Apply source offset").click();
    await expect(film).not.toHaveAttribute("src", original ?? "", {
      timeout: 60000,
    });
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download film" }).click();
    const file = info.outputPath("cut.mp4");
    await (await download).saveAs(file);
    const frames = frameNumbers(file);
    expect(frames).toHaveLength(96);
    expect(frames.slice(0, 4)).toEqual([48, 50, 51, 53]);
    expect(frames.slice(78, 81)).toEqual([165, 167, 0]);
    const audio = execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-i",
        file,
        "-ac",
        "1",
        "-ar",
        "8000",
        "-f",
        "s16le",
        "pipe:1",
      ],
      { timeout: 60000 },
    );
    const marker = [];
    for (let i = 0; i < audio.length; i += 2)
      if (Math.abs(audio.readInt16LE(i)) > 4000) marker.push(i / 16000);
    expect(marker[0]).toBeCloseTo(0.5, 2);
    expect(marker.at(-1)).toBeCloseTo(0.75, 2);
    await page.goto(studio.url);
    await expect(page.getByRole("listitem")).toContainText(
      "Final cut 2 · Revision 1",
    );
    await page.getByRole("link", { name: "Count the frames" }).click();
    await expect(button("Review & export")).toHaveAttribute(
      "aria-current",
      "step",
    );
    await expect(offset).toHaveValue("32");
    const selected = page.getByRole("region", { name: "Selected cut" });
    await expect(selected).toContainText("Final");
    const report = page.getByRole("tabpanel", { name: "Export" });
    await expect(report).toContainText("96 frames");
    await expect(report).toContainText("No technical report saved");
    await expect(report).toContainText("Optional review history unavailable");
    await expect(report).not.toContainText("Technical checks passed");
    await expect(
      selected.getByRole("link", { name: "Download film" }),
    ).toHaveAttribute("href", "/api/films/2/media");
    await page.getByText("Earlier cuts", { exact: true }).click();
    await page
      .getByLabel("Compare with")
      .selectOption({ label: "Final cut 1 · Revision 1" });
    const earlier = page.getByLabel("Earlier cut player");
    await expect(earlier).toHaveAttribute("src", String(original));
    await expect
      .poll(() => earlier.evaluate((v: HTMLVideoElement) => v.videoWidth))
      .toBe(512);
    await expect(
      page.getByRole("link", { name: "Download cut 1" }),
    ).toHaveAttribute("href", String(original));
    const project = new URL(page.url()).searchParams.get("project");
    if (!project) throw new Error("Missing project URL");
    const endpoint = `${studio.url}/api/projects/${project}/films`;
    const remove = (url: string, cutId: number) =>
      page.request.post(url, { data: { action: "remove-cut", cutId } });
    const other = await (
      await page.request.post(`${studio.url}/api/projects`, {
        data: { name: "Other" },
      })
    ).json();
    expect(
      (
        await remove(`${studio.url}/api/projects/${other.id}/films`, 1)
      ).status(),
    ).toBe(400);
    expect((await remove(endpoint, 2)).status()).toBe(400);
    const exportFile = info.outputPath(
      "library",
      project,
      "exports",
      "cut-1.mp4",
    );
    page.once("dialog", (dialog) => dialog.dismiss());
    await button("Remove cut 1").click();
    await expect(earlier).toBeVisible();
    expect(existsSync(exportFile)).toBe(true);
    page.once("dialog", (dialog) => dialog.accept());
    await button("Remove cut 1").click();
    await expect(page.getByText("Removed cut 1 and its MP4.")).toBeVisible();
    expect(existsSync(exportFile)).toBe(false);
    expect((await page.request.get(studio.url + original)).status()).toBe(404);
    await page.reload();
    await button("Review & export").click();
    await page.getByText("Earlier cuts", { exact: true }).click();
    await expect(page.getByText("No earlier cuts.")).toBeVisible();
    await expect(film).toHaveAttribute("src", "/api/films/2/media");
    expect(
      (await page.request.get(`${studio.url}/api/films/2/media`)).ok(),
    ).toBe(true);
    expect(generator.submissions).toHaveLength(2);
    const preview = page.getByLabel("Take comparison player");
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    const displayedFrame = () =>
      preview.evaluate((v: HTMLVideoElement) => {
        if (v.readyState < 2 || v.seeking) return;
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (!ctx) throw Error("Missing canvas");
        ctx.drawImage(v, 0, 0, 160, 96);
        let frame = 0;
        for (let bit = 0; bit < 8; bit++)
          if (ctx.getImageData(bit * 20 + 10, 48, 1, 1).data[0] > 128)
            frame += 2 ** bit;
        return frame;
      });
    await expect.poll(displayedFrame).toBe(48);
    await film.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 0.07;
    });
    await page.getByRole("tab", { name: "Retakes" }).click();
    await button("Select shot at playhead").click();
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await expect.poll(displayedFrame).toBe(50);
    await button("Storyboard").click();
    await page.getByRole("button", { name: /^1\. Clock ticks/ }).click();
    await expect
      .poll(() =>
        page
          .getByLabel("Selected shot preview")
          .evaluate((v: HTMLVideoElement) => v.currentTime),
      )
      .toBeCloseTo(2, 3);
    await button("Review & export").click();
    await offset.fill("81");
    await expect(button("Apply source offset")).toBeDisabled();
    const { current } = await (await page.request.get(endpoint)).json();
    const bad = await page.request.post(endpoint, {
      data: {
        action: "offset",
        shotId: current.board.shots[0].id,
        cutId: current.id,
        offset: 81,
      },
    });
    expect(bad.status()).toBe(400);
    expect(await bad.text()).toContain("available footage");
    await offset.fill("32");
    // A fragmented MP4 can omit its frame count and have a longer audio track.
    generator.outputOverrides.set(
      3,
      await numberedTake(info.outputPath("fragment.mp4"), true),
    );
    await page.getByRole("tab", { name: "Retakes" }).click();
    await button("Render 1 marked shot").click();
    await expect(page.getByText("Retakes ready to compare")).toBeVisible({
      timeout: 60000,
    });
    const take = page.getByLabel("Review take");
    const originalTake = await take.inputValue();
    await offset.fill("48");
    await expect.poll(displayedFrame).toBe(72);
    await take.selectOption({ index: 1 });
    await expect(offset).toHaveAttribute("max", "80");
    await expect(offset).toHaveValue("32");
    await expect.poll(displayedFrame).toBe(48);
    const switchTake = async () => {
      const previous = await film.getAttribute("src");
      await button("Use this take").click();
      await expect(film).not.toHaveAttribute("src", previous ?? "", {
        timeout: 60000,
      });
      await page.getByRole("tab", { name: "Compare & trim" }).click();
      await expect(offset).toHaveValue("32");
    };
    await switchTake();
    await take.selectOption(originalTake);
    await switchTake();
    await expect.poll(displayedFrame).toBe(48);
    await button("Loop join").click();
    await expect
      .poll(() => preview.evaluate((v: HTMLVideoElement) => v.currentTime), {
        intervals: [50],
      })
      .toBeGreaterThanOrEqual(6.5);
    await expect
      .poll(() => preview.evaluate((v: HTMLVideoElement) => v.currentTime), {
        intervals: [50],
      })
      .toBeLessThan(0.5);
    await button("Stop looping").click();
    const prior = await film.getAttribute("src");
    await page.getByRole("tab", { name: "Retakes" }).click();
    await button("Move down").click();
    await button("Save storyboard").click();
    await expect(film).not.toHaveAttribute("src", prior ?? "", {
      timeout: 60000,
    });
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page.getByLabel("Review shot").selectOption({ index: 1 });
    await expect(offset).toHaveValue("32");
    await expect.poll(displayedFrame).toBe(48);
    expect(generator.submissions).toHaveLength(3);
    await button("Render").click();
    await page.getByRole("button", { name: /^2\. Clock ticks/ }).click();
    await expect
      .poll(() =>
        page
          .getByLabel("Rendered shot 2")
          .evaluate((v: HTMLVideoElement) => v.currentTime),
      )
      .toBeCloseTo(2, 3);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
