import { expect, type Page, type TestInfo } from "@playwright/test";
import { blankShot, type Shot } from "../shared/storyboard.ts";
import type { Cut } from "../shared/film.ts";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";
import { wanClip, h3Shot } from "./footage.ts";
import type { Assessment } from "../server/repair-review.ts";

export async function scenario(
  page: Page,
  info: TestInfo,
  shots: Shot[],
  reviews?: Assessment[],
  numbered = false,
) {
  const generator = await startGenerator(info.outputPath("backend"));
  generator.wanByLength.set(
    17,
    await wanClip(info.outputPath("short.mp4"), "512:288", 17),
  );
  if (shots.some((s) => s.profile === "wan-opening@1"))
    generator.wanByLength.set(
      81,
      await wanClip(info.outputPath("long.mp4"), "512:288"),
    );
  const library = info.outputPath("library");
  const launch = () =>
    startStudio(
      library,
      generator.url,
      reviews
        ? {
            NODE_OPTIONS: "--import ./tests/repair-fixture.ts",
            REVIEWS: JSON.stringify(reviews),
          }
        : {},
    );
  let studio = await launch();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const { id } = await (
    await page.request.post(`${studio.url}/api/projects`, {
      data: { name: "Station" },
    })
  ).json();
  let endpoint = `${studio.url}/api/projects/${id}`;
  const board = await (await page.request.get(`${endpoint}/storyboard`)).json();
  if (shots.some((shot) => shot.cast?.length))
    board.cast = [
      {
        id: "rider",
        name: "Cyclist",
        appearance: "Blue eyes",
        costume: "Yellow coat",
        portraitIds: [],
      },
    ];
  if (numbered)
    shots[0] = {
      ...shots[0],
      ...(await h3Shot(page, endpoint, shots[0].action, 5)),
    };
  const saved = await page.request.post(`${endpoint}/storyboard`, {
    data: { ...board, shots },
  });
  expect(saved.ok()).toBeTruthy();
  await page.goto(`${studio.url}?project=${id}`);
  const open = async (final = false) => {
    await button("Render").click();
    await button(final ? "Render final now" : "Render draft").click();
    await button("Review cut").click({ timeout: 60000 });
    await expect(
      page.getByLabel(final ? "Film player" : "Draft player"),
    ).toBeVisible();
  };
  const current = async (): Promise<Cut> =>
    (await (await page.request.get(`${endpoint}/films`)).json()).current;
  const repairs = page.getByRole("region", { name: "Cut repairs" });
  async function expectSuccessfulRepair() {
    // A new cut opens Export. Reopen the report once the repair finishes.
    await expect(page.getByLabel("Cut repairs")).toContainText(pass.reason, {
      timeout: 60000,
    });
    await page.getByRole("tab", { name: "Repairs" }).click();
    await expect(repairs).toContainText(pass.reason);
  }
  const restart = async () => {
    await studio.stop();
    studio = await launch();
    endpoint = `${studio.url}/api/projects/${id}`;
    await page.goto(`${studio.url}?project=${id}`);
    await button("Review & export").click();
  };
  return {
    open,
    current,
    button,
    repairs,
    expectSuccessfulRepair,
    get endpoint() {
      return endpoint;
    },
    generator,
    restart,
    close: async () => {
      generator.release();
      await studio.stop();
      await generator.stop();
    },
  };
}
export const entrance = {
  ...blankShot(),
  id: "rider",
  profile: "wan-text@1",
  action: "Cyclist enters",
  prompt: "Cyclist enters the station.",
};
export const station = {
  ...entrance,
  id: "station",
  prompt: "The station clock.",
  action: "Clock ticks",
};
export const pass = {
  status: "pass",
  reason: "Picture, dialogue and joins agree.",
} as const;
export const sound: Extract<Assessment, { shot: number }> = {
  status: "performance",
  reason: "Missing sound at join",
  shot: 1,
  alternatives: [],
};
