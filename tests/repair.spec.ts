import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { blankShot, type Shot } from "../shared/storyboard.ts";
import type { Cut } from "../shared/film.ts";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";
import { frameNumbers, numberedTake, wanClip, h3Shot } from "./footage.ts";
import type { Assessment } from "../server/repair-review.ts";

async function scenario(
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
const entrance = {
  ...blankShot(),
  id: "rider",
  profile: "wan-text@1",
  action: "Cyclist enters",
  prompt: "Cyclist enters the station.",
};
const station = {
  ...entrance,
  id: "station",
  prompt: "The station clock.",
  action: "Clock ticks",
};
const pass = {
  status: "pass",
  reason: "Picture, dialogue and joins agree.",
} as const;
const sound: Assessment = {
  status: "performance",
  reason: "Missing sound at join",
  shot: 1,
  alternatives: [],
};
test("protect an intentional offset against unattended repairs", async ({
  page,
}, info) => {
  const run = await scenario(
    page,
    info,
    [{ ...entrance, duration: 0.5 }],
    [sound],
  );
  try {
    await run.open();
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page.getByLabel("Source offset (frames)").fill("4");
    const player = page.getByLabel("Draft player");
    const original = await player.getAttribute("src");
    await run.button("Apply source offset").click();
    await expect(player).not.toHaveAttribute("src", original ?? "", {
      timeout: 60000,
    });
    await expect
      .poll(async () => (await run.current()).sourceOffsets?.rider, {
        timeout: 60000,
      })
      .toBe(4);
    await page.getByRole("tab", { name: "Repairs" }).click();
    await run.button("Check and repair").click();
    await expect(run.repairs).toContainText("Needs attention", {
      timeout: 30000,
    });
    await expect(run.repairs).toContainText(/manual edit/i);
    expect(run.generator.submissions).toHaveLength(1);
  } finally {
    await run.close();
  }
});
test("an unsuccessful interval is never tried twice when no renders remain", async ({
  page,
}, info) => {
  const run = await scenario(
    page,
    info,
    [{ ...entrance, duration: 0.5 }],
    [
      { ...sound, alternatives: [{ offset: 4 }] },
      { ...sound, alternatives: [{ offset: 0 }] },
      pass,
    ],
  );
  try {
    await run.open();
    const old = await run.current();
    await page.getByRole("tab", { name: "Repairs" }).click();
    await page.getByLabel("Extra video render limit").fill("0");
    await run.button("Check and repair").click();
    await expect(run.repairs).toContainText(/budget exhausted/i, {
      timeout: 60000,
    });
    expect((await run.current()).id).toBe(old.id);
    expect(run.generator.submissions).toHaveLength(1);
  } finally {
    await run.close();
  }
});
test("select an available take with no inference, then explicitly restore the original", async ({
  page,
}, info) => {
  const reviews: Assessment[] = [];
  const run = await scenario(page, info, [entrance], reviews);
  try {
    await run.open();
    const old = await run.current();
    await page.getByRole("tab", { name: "Retakes" }).click();
    await page.getByLabel("Retake shot 1").check();
    await run.button("Render 1 marked shot").click();
    await expect(page.getByText("Retakes ready to compare")).toBeVisible({
      timeout: 60000,
    });
    const alternate = await page
      .getByLabel("Review take")
      .locator("option")
      .nth(1)
      .getAttribute("value");
    if (!alternate) throw Error("Missing comparison take.");
    reviews.push(
      { ...sound, alternatives: [{ offset: 0, takeId: alternate }] },
      pass,
    );
    await run.restart();
    await page.getByRole("tab", { name: "Repairs" }).click();
    await run.button("Check and repair").click();
    await run.expectSuccessfulRepair();
    expect((await run.current()).takeIds).toEqual([alternate]);
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page.getByLabel("Review take").selectOption(old.takeIds[0]);
    await run.button("Use this take").click();
    await expect
      .poll(async () => (await run.current()).takeIds, { timeout: 60000 })
      .toEqual(old.takeIds);
    expect(run.generator.submissions).toHaveLength(2);
  } finally {
    await run.close();
  }
});
for (const mode of ["draft", "final"] as const)
  test(`${mode} retake allowance stops an unresolved sound failure before the run limit`, async ({
    page,
  }, info) => {
    const run = await scenario(page, info, [entrance], [sound, sound, sound]);
    try {
      await run.open(mode === "final");
      const old = await run.current();
      await page.getByRole("tab", { name: "Repairs" }).click();
      await run.button("Check and repair").click();
      await expect(run.repairs).toContainText("Needs attention", {
        timeout: 60000,
      });
      await expect(run.repairs).toContainText(
        `Shot 1 · ${mode} retake limit reached`,
      );
      expect(run.generator.submissions).toHaveLength(mode === "draft" ? 3 : 2);
      expect((await run.current()).id).toBe(old.id);
    } finally {
      await run.close();
    }
  });
const chain = [
  entrance,
  {
    ...entrance,
    id: "pedal",
    profile: "wan-opening@1",
    prompt: "She dismounts",
    continuation: { shotId: "rider", frame: "cut-end" as const },
  },
  station,
  {
    ...entrance,
    id: "light",
    profile: "wan-opening@1",
    prompt: "Lights a lamp",
    continuation: { shotId: "pedal", frame: "cut-end" as const },
  },
];
test("a better interval preserves the source and only charges the affected continuation", async ({
  page,
}, info) => {
  const run = await scenario(
    page,
    info,
    [{ ...entrance, duration: 0.5 }, chain[1]],
    [{ ...sound, alternatives: [{ offset: 4 }] }, pass],
  );
  try {
    await run.open();
    const old = await run.current();
    await page.getByRole("tab", { name: "Repairs" }).click();
    await run.button("Check and repair").click();
    await run.expectSuccessfulRepair();
    expect(
      run.generator.submissions.slice(2).map((job) => job["5"].inputs.text),
    ).toEqual(["She dismounts"]);
    const now = await run.current();
    expect(now.takeIds[0]).toBe(old.takeIds[0]);
    const taken: import("../shared/types.ts").Take[] = await (
      await page.request.get(`${run.endpoint}/takes`)
    ).json();
    expect(
      taken.find((t) => t.id === now.takeIds[1])?.continuation?.frame,
    ).toBe(11);
  } finally {
    await run.close();
  }
});
test("repair follows and charges the entire continuation chain while keeping an independent take", async ({
  page,
}, info) => {
  const run = await scenario(page, info, chain, [sound, pass]);
  try {
    await run.open();
    const old = await run.current();
    await page.getByRole("tab", { name: "Repairs" }).click();
    await run.button("Check and repair").click();
    await run.expectSuccessfulRepair();
    expect(
      run.generator.submissions.slice(4).map((job) => job["5"].inputs.text),
    ).toEqual([entrance.prompt, "She dismounts", "Lights a lamp"]);
    const now = await run.current();
    expect(now.takeIds[2]).toBe(old.takeIds[2]);
    const takes: import("../shared/types.ts").Take[] = await (
      await page.request.get(`${run.endpoint}/takes`)
    ).json();
    expect(
      takes.find((t) => t.id === now.takeIds[3])?.continuation?.takeId,
    ).toBe(now.takeIds[1]);
    expect(
      takes.find((t) => t.id === now.takeIds[1])?.continuation?.takeId,
    ).toBe(now.takeIds[0]);
    await expect(run.repairs).toContainText("3 of 6 renders left");
  } finally {
    await run.close();
  }
});
test("a locked downstream shot blocks every render in a repair", async ({
  page,
}, info) => {
  const run = await scenario(
    page,
    info,
    chain.map((shot, i) => ({ ...shot, locked: i === 3 })),
    [sound],
  );
  try {
    await run.open();
    await page.getByRole("tab", { name: "Repairs" }).click();
    await run.button("Check and repair").click();
    await expect(run.repairs).toContainText("Needs attention", {
      timeout: 30000,
    });
    await expect(run.repairs).toContainText(/Shot 4 is locked/i);
    expect(run.generator.submissions).toHaveLength(4);
  } finally {
    await run.close();
  }
});
test("sound repair reserves its last render before restart and keeps the prior cut on exhaustion", async ({
  page,
}, info) => {
  const run = await scenario(page, info, [entrance], [sound, sound]);
  try {
    await run.open();
    const old = await run.current();
    run.generator.faults.holdSecond = true;
    await page.getByRole("tab", { name: "Repairs" }).click();
    await page.getByLabel("Extra video render limit").fill("1");
    await run.button("Check and repair").click();
    await expect
      .poll(() => run.generator.submissions.length, { timeout: 30000 })
      .toBe(2);
    await run.restart();
    run.generator.release();
    await expect(run.repairs).toContainText("Needs attention", {
      timeout: 30000,
    });
    await expect(run.repairs).toContainText(
      /Missing sound at join.*budget exhausted/i,
    );
    await expect(run.repairs).toContainText("0 of 1 renders left");
    expect((await run.current()).id).toBe(old.id);
    expect(run.generator.submissions).toHaveLength(2);
  } finally {
    await run.close();
  }
});
test("repair an omitted action in a new draft revision and use a fresh seed only after a bad performance", async ({
  page,
}, info) => {
  const run = await scenario(
    page,
    info,
    [
      {
        ...entrance,
        prompt: "Cyclist stops.",
        cast: [{ memberId: "rider", textOnly: true }],
      },
      station,
    ],
    [
      {
        status: "omission",
        shot: 1,
        reason: "Action missing from prompt",
        alternatives: [],
      },
      {
        status: "performance",
        shot: 1,
        reason: "Rider exits",
        alternatives: [],
      },
      pass,
    ],
  );
  try {
    await run.open();
    const old = await run.current();
    await page.getByRole("tab", { name: "Repairs" }).click();
    await run.button("Check and repair").click();
    await run.expectSuccessfulRepair();
    const fixed = await run.current();
    expect(fixed.pass).toBe("draft");
    expect(fixed.board.revision).toBe(old.board.revision + 1);
    expect(fixed.takeIds[1]).toBe(old.takeIds[1]);
    expect(fixed.board.shots[0].prompt).toBe("Cyclist stops. Cyclist enters");
    const jobs = run.generator.submissions;
    const direction =
      "\nCyclist, Blue eyes, costume at the start of the shot: Yellow coat.";
    expect(jobs.map((g) => g["5"].inputs.text)).toEqual([
      `Cyclist stops.${direction}`,
      station.prompt,
      fixed.board.shots[0].prompt + direction,
      fixed.board.shots[0].prompt + direction,
    ]);
    expect(jobs[2]["10"].inputs.noise_seed).toBe(
      jobs[0]["10"].inputs.noise_seed,
    );
    expect(jobs[3]["10"].inputs.noise_seed).not.toBe(
      jobs[2]["10"].inputs.noise_seed,
    );
    await expect(run.repairs).toContainText("4 of 6 renders left");
    await expect(
      page.getByRole("link", { name: "Play previous cut" }),
    ).toHaveAttribute("href", `/api/films/${old.id}/media`);
  } finally {
    await run.close();
  }
});
test("recover a late entrance in existing footage and check the new sound and join without rendering", async ({
  page,
}, info) => {
  const run = await scenario(
    page,
    info,
    [{ ...entrance, duration: 5 }, station],
    [
      {
        status: "performance",
        shot: 1,
        reason: "Entrance happens late",
        alternatives: [{ offset: 32 }],
      },
      pass,
    ],
    true,
  );
  try {
    run.generator.outputOverrides.set(
      1,
      await numberedTake(info.outputPath("clock.mp4"), false, true),
    );
    await run.open();
    const original = await run.current();
    await page.getByRole("tab", { name: "Repairs" }).click();
    await page.getByLabel("Extra video render limit").fill("0");
    await run.button("Check and repair").click();
    await run.expectSuccessfulRepair();
    await expect(run.repairs).toContainText(/Entrance happens late.*0 renders/);
    expect((await run.current()).takeIds).toEqual(original.takeIds);
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download draft" }).click();
    const file = info.outputPath("cut.mp4");
    await (await download).saveAs(file);
    const frames = frameNumbers(file);
    expect(frames).toHaveLength(96);
    expect(frames.slice(0, 4)).toEqual([48, 50, 51, 53]);
    expect(run.generator.submissions).toHaveLength(2);
  } finally {
    await run.close();
  }
});

test("unqualified reviews keep the original cut and ignore client verdicts", async ({
  page,
}, info) => {
  const run = await scenario(page, info, [
    { ...entrance, sound: "Bell rings" },
  ]);
  try {
    await run.open();
    const original = await run.current();
    await page.getByRole("tab", { name: "Repairs" }).click();
    await run.button("Check and repair").click();
    await expect(run.repairs).toContainText(/Needs attention.*unqualified/i, {
      timeout: 30000,
    });
    await expect(run.repairs).toContainText(/Shot 1.*silent/i);
    expect((await run.current()).id).toBe(original.id);
    const replay = await page.request.post(`${run.endpoint}/films`, {
      data: {
        action: "repair",
        cutId: original.id,
        ceiling: 100,
        verdict: "pass",
      },
    });
    expect(replay.ok()).toBeFalsy();
    expect(run.generator.submissions).toHaveLength(1);
  } finally {
    await run.close();
  }
});
