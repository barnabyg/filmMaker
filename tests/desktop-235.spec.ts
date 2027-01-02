import { expect } from "@playwright/test";
import { test } from "./audio-studio.ts";

test.describe.configure({ timeout: 240000 });

// Leave a silent tail before the 4 s edit so AAC overlap cannot put the
// last tone into the second shot's first peak bin on different encoders.
test.use({ toneSeconds: 3.75 });

test("levels and silence at zoom", async ({ page, studio }) => {
  const audio = page.getByRole("tab", { name: "Audio" });
  await audio.press("Enter");
  const track = page.getByRole("region", { name: "Cut timeline" });
  const waveform = track.getByRole("img", { name: /Shot 1 waveform .*dBFS/ });
  const silence = track.getByRole("img", {
    name: /Shot 2 waveform .*(?:Near silence|Silent)/,
  });
  await expect(waveform).toBeInViewport({ ratio: 1 });
  await expect(silence).toBeInViewport({ ratio: 1 });
  const player = page.getByLabel("Draft player");
  const gain = page.getByLabel("Gain (dB)");
  await expect(player).toBeInViewport({ ratio: 1 });
  await expect(gain).toBeInViewport({ ratio: 1 });
  const first = track.getByRole("button", { name: /Go to 1\./ });
  const second = track.getByRole("button", { name: /Go to 2\./ });
  async function aligned() {
    for (const [wave, shot] of [
      [waveform, first],
      [silence, second],
    ]) {
      const a = await wave.boundingBox(),
        b = await shot.boundingBox();
      if (!a || !b) throw Error("Waveform or shot missing");
      expect(Math.abs(a.x - b.x)).toBeLessThan(1);
      expect(Math.abs(a.width - b.width)).toBeLessThan(1);
    }
  }
  await aligned();
  await second.press("Enter");
  await expect
    .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeCloseTo(4, 1);
  const boundary = () => silence.evaluate((el) => el.getBoundingClientRect().x);
  const before = await boundary();
  await track.getByRole("button", { name: "Zoom in" }).press("Enter");
  await expect
    .poll(async () => Math.abs((await boundary()) - before))
    .toBeLessThan(1);
  await aligned();
  await gain.fill("-6");
  const peak = await waveform.getAttribute("aria-label");
  await page.getByRole("button", { name: "Apply sound" }).press("Enter");
  await expect(page.getByRole("tab", { name: "Export" })).toHaveAttribute(
    "aria-selected",
    "true",
    { timeout: 60000 },
  );
  await audio.press("Enter");
  await expect(waveform).toBeVisible();
  await expect(waveform).not.toHaveAttribute("aria-label", String(peak));
  await expect(gain).toHaveValue("-6");
  expect(studio.submissions).toHaveLength(2);
});

test.describe("silent film", () => {
  test.use({ silent: true });
  test("trim and offline analysis", async ({ page, studio }) => {
    const audio = page.getByRole("tab", { name: "Audio" });
    const player = page.getByLabel("Draft player");
    await audio.press("Enter");
    const first = page.getByRole("img", { name: "Shot 1 waveform · Silent" });
    await expect(first).toBeVisible();
    await expect(
      page.getByText("Silent", { exact: true }).first(),
    ).toBeInViewport();
    await page.getByRole("tab", { name: "Compare & trim" }).press("Enter");
    const original = await player.getAttribute("src");
    await page.getByLabel("Trim end (frames)").fill("12");
    await page.getByRole("button", { name: "Apply trims" }).press("Enter");
    await expect(player).not.toHaveAttribute("src", String(original), {
      timeout: 60000,
    });
    await page.route("**/waveform", (route) => route.abort());
    await audio.press("Enter");
    await expect(first).toHaveCount(0);
    await expect(
      page.getByText(/Waveform unavailable.*playback/i),
    ).toBeInViewport();
    await page.getByRole("button", { name: /Go to 2\./ }).press("Enter");
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeCloseTo(3.25, 1);
    const gain = page.getByLabel("Gain (dB)");
    await gain.press("ArrowDown");
    await expect(gain).toHaveValue("-1");
    await page.getByText("Fades and ambience").press("Enter");
    await expect(page.getByLabel("Short fade")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Apply sound" }),
    ).toBeEnabled();
    await page.unroute("**/waveform");
    await page.getByRole("tab", { name: "Export" }).press("Enter");
    await audio.press("Enter");
    await expect(first).toBeVisible();
    await expect(gain).toHaveValue("-1");
    const width = await first.evaluate(
      (el) => el.getBoundingClientRect().width,
    );
    const next = await page
      .getByRole("img", { name: "Shot 2 waveform · Silent" })
      .evaluate((el) => el.getBoundingClientRect().width);
    expect(width / next).toBeCloseTo(3.25, 1);
    expect(studio.submissions).toHaveLength(2);
  });
});
