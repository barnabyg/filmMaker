import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { stationFilm } from "./studio-film.ts";
import { blankStoryboard } from "../shared/storyboard.ts";
import { recording } from "./recording.ts";
import { footage } from "./footage.ts";
import { startGenerator } from "./generator.ts";
import { generateFilm, startStudio } from "./studio.ts";

test("saved films show their pinned revisions before retirement", async ({
  page,
}, info) => {
  const library = info.outputPath("library");
  let studio = await startStudio(library);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Arrival");
    await button("Create project").click();
    await button("Cast").click();
    await button("New Character").click();
    await page.getByLabel("Character name").fill("Shaw");
    await button("Save Character").click();
    await expect(button("Edit Shaw")).toBeVisible();
    await button("Close Cast").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await studio.stop();
    studio = await startStudio(library);
    await page.goto(`${studio.url}/characters`);
    await page.getByRole("button", { name: /Shaw/ }).click();
    await expect(page.getByRole("link", { name: "Arrival" })).toBeVisible();
    await expect(button("Delete Character")).toBeDisabled();
    const url = `${studio.url}/api/characters`;
    const [shaw] = await (await page.request.get(url)).json();
    const updated = await (
      await page.request.post(url, { data: { ...shaw, notes: "New revision" } })
    ).json();
    const blocked = await page.request.post(`${url}/${shaw.id}/delete`, {
      data: updated,
    });
    expect(blocked.status()).toBe(400);
    expect(await blocked.text()).toContain("A saved film uses");
    await page.reload();
    await page.getByRole("button", { name: /Shaw/ }).click();
    await expect(page.getByRole("link", { name: "Arrival" })).toBeVisible();
    await expect(button("Delete Character")).toBeDisabled();
    page.once("dialog", (d) => d.accept());
    await button("Retire Character").click();
    await expect(button("New Character")).toBeVisible();
    await page.goto(studio.url);
    await page.getByRole("link", { name: "Arrival" }).click();
    await button("Cast").click();
    await expect(button("Edit Shaw")).toBeVisible();
    await expect(button("Add Shaw to Cast")).toHaveCount(0);
  } finally {
    await studio.stop();
  }
});

test("update a sequel independently and keep the first film playable", async ({
  page,
}, info) => {
  const library = info.outputPath("library");
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  generator.release();
  const clip = footage("blue", 5, true);
  for (let i = 1; i <= 8; i++) generator.outputOverrides.set(i, clip);
  let studio = await startStudio(library, generator.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(`${studio.url}/api/${path}`, {
      data,
    });
    await expect(response).toBeOK();
    return response.json();
  };
  const image = (filename: string) => ({
    filename,
    src:
      "data:image/png;base64," +
      readFileSync(`examples/cast/${filename}`).toString("base64"),
  });
  const voice = (frequency: number) => ({
    filename: "voice.wav",
    base64: recording("wav", 1, frequency).buffer.toString("base64"),
  });
  const original = voice(440),
    replacement = voice(880);
  try {
    const shaw = await post("characters", {
      name: "Shaw",
      costume: "Green coat",
      voiceChange: original,
      images: {
        items: ["alice.png", "alice-right.png"].map((id) => ({
          id,
          description: id,
          removed: false,
          upload: image(id),
        })),
        defaultId: "alice.png",
      },
    });
    const view = (filename: string) => ({
      filename,
      src:
        "data:image/jpeg;base64," +
        readFileSync(`examples/cyclist/${filename}`).toString("base64"),
    });
    const station = await post("settings", {
      name: "Station",
      images: {
        items: ["approach.jpg", "signal-box.jpg", "rider.jpg"].map((id) => ({
          id,
          description: id,
          removed: false,
          upload: view(id),
        })),
        defaultId: "approach.jpg",
      },
    });
    const films = [];
    for (const name of ["Arrival", "Departure"]) {
      const { id } = await post("projects", { name });
      films.push(id);
      const member = await post(`projects/${id}/cast`, shaw);
      if (name === "Departure") member.costume = "Gold cloak";
      const place = await post(`projects/${id}/settings`, station);
      if (name === "Departure")
        place.preferredViewId = place.setting.views[1].id;
      await post(
        `projects/${id}/storyboard`,
        stationFilm(member, place, name === "Departure"),
      );
    }
    const [a, b] = films;
    async function render(
      id: string,
      portrait: string,
      recording: typeof original,
      viewFile: string,
    ) {
      await page.goto(`${studio.url}/?project=${id}`);
      const count = generator.submissions.length;
      await generateFilm(page);
      await expect
        .poll(() => generator.submissions.length, { timeout: 60000 })
        .toBeGreaterThan(count);
      await expect
        .poll(
          async () =>
            (
              await (
                await page.request.get(`${studio.url}/api/projects/${id}/films`)
              ).json()
            ).latest?.status,
          { timeout: 60000 },
        )
        .toBe("ready");
      const graph = generator.submissions[count];
      const inputs = graph["136"].inputs;
      const [audio] = inputs["ref_audios.ref_audio_0"] as string[];
      const [picture] = inputs["ref_images.ref_image_0"] as string[];
      expect(
        generator.inputs
          .get(String(graph[audio].inputs.audio))
          ?.toString("base64") === recording.base64,
      ).toBe(true);
      expect(
        generator.inputs
          .get(String(graph[picture].inputs.image))
          ?.equals(readFileSync(`examples/cast/${portrait}`)),
      ).toBe(true);
      function checkView(submission: typeof graph, file: string) {
        const [node] = submission["136"].inputs[
          "ref_images.ref_image_1"
        ] as string[];
        expect(
          generator.inputs
            .get(String(submission[node].inputs.image))
            ?.equals(readFileSync(`examples/${file}`)),
        ).toBe(true);
      }
      checkView(graph, viewFile);
      expect(inputs.prompt).toContain("Wait!");
      expect(inputs.prompt).toContain(id === a ? "Green coat" : "Gold cloak");
      if (id === b) {
        const locked = generator.submissions[count + 1];
        checkView(locked, "cyclist/signal-box.jpg");
        const [old] = locked["136"].inputs[
          "ref_images.ref_image_0"
        ] as string[];
        expect(
          generator.inputs
            .get(String(locked[old].inputs.image))
            ?.equals(readFileSync("examples/cast/alice.png")),
        ).toBe(true);
      }
    }
    await render(a, "alice.png", original, "cyclist/approach.jpg");
    async function firstTakes() {
      return (
        await page.request.get(`${studio.url}/api/projects/${a}/takes`)
      ).json();
    }
    const originalTakes = await firstTakes();
    expect(originalTakes).toHaveLength(1);
    station.images.items[1].upload = image("wide.png");
    await post("settings", station);
    shaw.images.items[0].upload = image("bob.png");
    await post("characters", {
      ...shaw,
      costume: "Red coat",
      voiceChange: replacement,
    });
    await page.goto(`${studio.url}/?project=${b}`);
    for (const [i, choice] of ["Voice only", "Portraits only"].entries()) {
      await button("Storyboard").click();
      await button("Cast").click();
      await expect(button("Review update for Shaw")).toBeVisible();
      await button("Review update for Shaw").click();
      await expect(page.getByText(/Green coat → Red coat/)).toBeVisible();
      await expect(page.getByText(/Shot 1 · visible/)).toBeVisible();
      await button(choice).click();
      await button("Close Cast").click();
      if (i) {
        await button("Create").click();
        await button("Review update for Station").click();
        await button("Update Setting").click();
      }
      await button("Save storyboard").click();
      await expect(page.getByLabel("Storyboard status")).toHaveText(
        `Saved revision ${i + 2}`,
      );
      await render(
        b,
        i ? "bob.png" : "alice.png",
        replacement,
        i ? "cast/wide.png" : "cyclist/signal-box.jpg",
      );
    }
    await studio.stop();
    studio = await startStudio(library, generator.url);
    await page.goto(studio.url);
    page.once("dialog", (d) => d.accept());
    await button("Project menu Departure").click();
    await button("Delete project Departure").click();
    await expect(button("Project menu Departure")).toHaveCount(0);
    await page.goto(`${studio.url}/characters`);
    await page.getByRole("button", { name: /Shaw/ }).click();
    await expect(page.getByRole("link", { name: "Arrival" })).toBeVisible();
    await expect(page.getByText("Departure")).toHaveCount(0);
    page.once("dialog", (d) => d.accept());
    await button("Retire Character").click();
    await expect(button("New Character")).toBeVisible();
    expect(await firstTakes()).toEqual(originalTakes);
    await page.goto(`${studio.url}/?project=${a}`);
    await button("Review & export").click();
    const player = page.getByLabel("Film player");
    await player.evaluate(async (v: HTMLVideoElement) => v.play());
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
test("a removed film view stays pinned after a Setting update", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    const post = async (path: string, data: unknown) => {
      const response = await page.request.post(`${studio.url}/api/${path}`, {
        data,
      });
      await expect(response).toBeOK();
      return response.json();
    };
    const { id } = await post("projects", { name: "Morning" });
    const station = await post("settings", {
      name: "Station",
      layout: "North",
      images: {
        items: ["Office", "Platform"].map((id) => ({
          id,
          description: id,
          removed: false,
          upload: {
            filename: "station.jpg",
            src:
              "data:image/jpeg;base64," +
              readFileSync("examples/cyclist/approach.jpg").toString("base64"),
          },
        })),
        defaultId: "Office",
      },
    });
    const selected = await post(`projects/${id}/settings`, station);
    selected.preferredViewId = selected.setting.views[1].id;
    await post(`projects/${id}/storyboard`, {
      ...blankStoryboard(),
      filmSettings: [selected],
    });
    station.images.items[1].removed = true;
    await post("settings", { ...station, layout: "South" });
    await page.goto(`${studio.url}/?project=${id}`);
    await button("Create").click();
    await expect(button("Review update for Station")).toBeVisible();
    await button("Review update for Station").click();
    await expect(page.getByText(/North → South/)).toBeVisible();
    await expect(page.getByText(/Platform removed/)).toBeVisible();
    await button("Keep current").click();
    await expect(page.getByText("North", { exact: true })).toBeVisible();
    await button("Review update for Station").click();
    await button("Update Setting").click();
    await expect(page.getByText("South", { exact: true })).toBeVisible();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await page.reload();
    await button("Create").click();
    await expect(page.getByRole("img", { name: "Platform" })).toBeVisible();
    await expect(page.getByText("South", { exact: true })).toBeVisible();
  } finally {
    await studio.stop();
  }
});
test("adopting an older archive keeps assigned defaults absent from its history", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(`${studio.url}/api/${path}`, {
      data,
    });
    await expect(response).toBeOK();
    return response.json();
  };
  try {
    const shaw = await post("characters", { name: "Shaw" });
    const station = await post("settings", { name: "Station" });
    const backup = await (
      await page.request.post(`${studio.url}/api/studio-export`, {
        data: { scope: "all" },
      })
    ).body();
    const images = (description: string) => ({
      defaultId: "draft",
      items: [
        {
          id: "draft",
          description,
          removed: false,
          upload: {
            filename: "photo.png",
            src:
              "data:image/png;base64," +
              readFileSync("examples/cast/alice.png").toString("base64"),
          },
        },
      ],
    });
    const { id } = await post("projects", { name: "Arrival" });
    const member = await post(
      `projects/${id}/cast`,
      await post("characters", { ...shaw, images: images("Profile") }),
    );
    const place = await post(
      `projects/${id}/settings`,
      await post("settings", { ...station, images: images("Platform") }),
    );
    await post(`projects/${id}/storyboard`, stationFilm(member, place));
    await page.goto(`${studio.url}/settings`);
    await button("Import library").click();
    await page.getByLabel("Studio ZIP").setInputFiles({
      name: "before.zip",
      mimeType: "application/zip",
      buffer: backup,
    });
    for (const name of ["Shaw", "Station"])
      await page
        .getByLabel(`Decision for ${name}`)
        .selectOption({ label: "Adopt incoming" });
    await button("Confirm import").click();
    await expect(button("Import library")).toBeVisible();
    await page.goto(`${studio.url}/?project=${id}`);
    await button("Create").click();
    await button("Review update for Station").click();
    await expect(page.getByText(/Platform removed/)).toBeVisible();
    await button("Update Setting").click();
    await button("Cast").click();
    await button("Review update for Shaw").click();
    await expect(page.getByText(/Profile removed/)).toBeVisible();
    await button("Portraits only").click();
    await button("Close Cast").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    const saved = await (
      await page.request.get(`${studio.url}/api/projects/${id}/storyboard`)
    ).json();
    expect(saved.cast[0].defaultPortraitId).toBe(member.defaultPortraitId);
    expect(saved.filmSettings[0].preferredViewId).toBe(
      place.setting.defaultViewId,
    );
  } finally {
    await studio.stop();
  }
});
test("a lock and library updates in a single save preserve the original shot", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const post = async (path: string, data: unknown) => {
    const res = await page.request.post(`${studio.url}/api/${path}`, { data });
    await expect(res).toBeOK();
    return res.json();
  };
  try {
    const shaw = await post("characters", {
      name: "Shaw",
      costume: "Green coat",
    });
    const station = await post("settings", {
      name: "Station",
      layout: "North",
    });
    const { id } = await post("projects", { name: "Arrival" });
    const member = await post(`projects/${id}/cast`, shaw);
    const place = await post(`projects/${id}/settings`, station);
    await post(`projects/${id}/storyboard`, stationFilm(member, place));
    await post("characters", { ...shaw, costume: "Red coat" });
    await post("settings", { ...station, layout: "South" });
    await page.goto(`${studio.url}/?project=${id}`);
    await button("Storyboard").click();
    await button("Lock shot").click();
    await button("Cast").click();
    await button("Review update for Shaw").click();
    await button("Portraits only").click();
    await button("Close Cast").click();
    await button("Create").click();
    await button("Review update for Station").click();
    await button("Update Setting").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await page.reload();
    const board = await (
      await page.request.get(`${studio.url}/api/projects/${id}/storyboard`)
    ).json();
    expect(board.cast[0].costume).toBe("Red coat");
    expect(board.filmSettings[0].setting.layout).toBe("South");
    expect(board.shots[0].frozenCast?.[0].costume).toBe("Green coat");
    expect(board.shots[0].lockedSetting.setting.layout).toBe("North");
  } finally {
    await studio.stop();
  }
});
test("queued shots and retries submit pinned originals after library replacements", async ({
  page,
}, info) => {
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  const studio = await startStudio(info.outputPath("library"), generator.url);
  const post = async (path: string, data: unknown) => {
    const res = await page.request.post(`${studio.url}/api/${path}`, { data });
    await expect(res).toBeOK();
    return res.json();
  };
  const upload = (filename: string) => ({
    filename,
    src:
      "data:image/png;base64," +
      readFileSync(`examples/cast/${filename}`).toString("base64"),
  });
  const images = (filename: string) => ({
    defaultId: "one",
    items: [
      {
        id: "one",
        description: filename,
        removed: false,
        upload: upload(filename),
      },
    ],
  });
  const voice = (hz: number) => ({
    filename: "voice.wav",
    base64: recording("wav", 1, hz).buffer.toString("base64"),
  });
  try {
    const original = voice(440);
    const shaw = await post("characters", {
      name: "Shaw",
      images: images("alice.png"),
      voiceChange: original,
    });
    const station = await post("settings", {
      name: "Station",
      images: images("wide.png"),
    });
    const { id } = await post("projects", { name: "Arrival" });
    const member = await post(`projects/${id}/cast`, shaw);
    const place = await post(`projects/${id}/settings`, station);
    const board = stationFilm(member, place, true);
    board.shots.reverse();
    board.shots[0].locked = false;
    await post(`projects/${id}/storyboard`, board);
    const clip = footage("blue", 5, true);
    generator.outputOverrides.set(1, clip);
    generator.outputOverrides.set(2, Buffer.from("invalid footage"));
    generator.outputOverrides.set(3, clip);
    await page.goto(`${studio.url}/?project=${id}`);
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(1);
    shaw.images.items[0].upload = upload("bob.png");
    station.images.items[0].upload = upload("alice-right.png");
    await post("characters", { ...shaw, voiceChange: voice(880) });
    await post("settings", station);
    generator.release();
    const retry = page.getByRole("button", { name: "Retry film", exact: true });
    await expect(retry).toBeEnabled({ timeout: 60000 });
    await retry.click();
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(3);
    for (const graph of generator.submissions.slice(1)) {
      const inputs = graph["136"].inputs;
      for (const [i, filename] of ["alice.png", "wide.png"].entries()) {
        const [node] = inputs[`ref_images.ref_image_${i}`] as string[];
        expect(
          generator.inputs
            .get(String(graph[node].inputs.image))
            ?.equals(readFileSync(`examples/cast/${filename}`)),
        ).toBe(true);
      }
      const [node] = inputs["ref_audios.ref_audio_0"] as string[];
      expect(
        generator.inputs
          .get(String(graph[node].inputs.audio))
          ?.toString("base64") === original.base64,
      ).toBe(true);
    }
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});

for (const choice of ["Voice only", "Portraits only"]) {
  test(`first Character reference triggers corrections after adoption: ${choice}`, async ({
    page,
  }, info) => {
    const generator = await startGenerator(
      info.outputPath("backend"),
      false,
      true,
    );
    generator.release();
    generator.outputOverrides.set(1, footage("blue", 5, true));
    const studio = await startStudio(info.outputPath("library"), generator.url);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const post = async (path: string, data: unknown) => {
      const response = await page.request.post(`${studio.url}/api/${path}`, {
        data,
      });
      await expect(response).toBeOK();
      return response.json();
    };
    try {
      const shaw = await post("characters", { name: "Shaw" });
      const images = (filename: string) => ({
        defaultId: filename,
        items: [
          {
            id: filename,
            description: filename,
            removed: false,
            upload: {
              filename,
              src:
                "data:image/png;base64," +
                readFileSync(`examples/cast/${filename}`).toString("base64"),
            },
          },
        ],
      });
      const station = await post("settings", {
        name: "Station",
        images: images("wide.png"),
      });
      const { id } = await post("projects", { name: "Arrival" });
      const path = `projects/${id}`;
      const member = await post(`${path}/cast`, shaw);
      const place = await post(`${path}/settings`, station);
      await post(`${path}/storyboard`, stationFilm(member, place));
      await page.goto(`${studio.url}/?project=${id}`);
      await generateFilm(page);
      await expect
        .poll(
          async () =>
            (
              await (
                await page.request.get(`${studio.url}/api/${path}/films`)
              ).json()
            ).latest?.status,
          { timeout: 60000 },
        )
        .toBe("ready");
      const update =
        choice === "Voice only"
          ? {
              voiceChange: {
                filename: "voice.wav",
                base64: recording("wav", 1, 440).buffer.toString("base64"),
              },
            }
          : { images: images("alice.png") };
      await post("characters", { ...shaw, ...update });
      await page.reload();
      await expect(button("Cast")).toContainText("Update available");
      await button("Storyboard").click();
      await button("Cast").click();
      await button("Review update for Shaw").click();
      await button(choice).click();
      await button("Close Cast").click();
      await expect(button("Cast")).not.toContainText("Update available");
      await button("Save storyboard").click();
      await expect(page.getByLabel("Storyboard status")).toHaveText(
        "Saved revision 2",
      );
      await button("Render").click();
      await button("Preview corrections").click();
      await expect(
        page
          .getByRole("region", { name: "Correction preview" })
          .getByRole("listitem"),
      ).toHaveText([/Shot 1.*Render/]);
    } finally {
      await studio.stop();
      await generator.stop();
    }
  });
}
