import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { posix } from "node:path";
import { expect, type Page, type TestInfo } from "@playwright/test";
import type { WorkflowGraph } from "../server/generator.ts";
import { blankShot } from "../shared/storyboard.ts";
import type { Take } from "../shared/types.ts";
import { generateFilm, startStudio } from "../tests/studio.ts";
import { exportCut } from "./first-cut.ts";

const cast = [
  { name: "Hazel", voice: 2 },
  { name: "Zira", voice: 1 },
];
const script =
  "Hazel (S2) off-screen speaks from 0 to 3 seconds: <d>[English] Did you find the missing ticket?</d> Zira (S1) off-screen speaks from 3 to 6 seconds: <d>[English] Yes, it was inside my coat.</d> Hazel (S2) off-screen speaks from 6 to 9 seconds: <d>[English] Good. We can still catch the train.</d>";

async function prepare(page: Page, url: string, files: [Buffer, Buffer]) {
  const { id } = await (
    await page.request.post(`${url}/api/projects`, {
      data: { name: "The missing ticket" },
    })
  ).json();
  const endpoint = `${url}/api/projects/${id}`;
  const image = await page.request.post(`${endpoint}/images?name=station.jpg`, {
    data: await readFile("examples/cyclist/signal-box.jpg"),
  });
  await expect(image).toBeOK();
  const shot = {
    ...blankShot(),
    profile: "h3-ref2va@1",
    duration: 10,
    inputs: {
      references: [{ role: "Setting", imageId: (await image.json()).id }],
    },
    dialogue:
      "Did you find the missing ticket?\nYes, it was inside my coat.\nGood. We can still catch the train.",
    prompt:
      "subject_definitions:\n<Picture 1> shows a railway station.\n\nsummary: [reference generation] Two women speak off screen.\n\nretention_analysis:\nKeep the railway setting.\n\ndetailed_description:\n[Shot 1] A slow push toward the empty station in <Picture 1>. Nobody in frame. " +
      script +
      "\n\noverall_soundscape: Clear alternating female voices, faint wind.\nnon_diegetic_music: None.",
  };
  const performances = shot.dialogue.split("\n").map((text, i) => {
    const { name, voice } = cast[i % 2];
    return {
      text,
      speaker: name,
      voice,
      memberId: name,
      language: "English",
      shotId: shot.id,
      start: i * 3,
      end: i * 3 + 3,
      offScreen: true,
    };
  });
  const board = await (await page.request.get(`${endpoint}/storyboard`)).json();
  await expect(
    await page.request.post(`${endpoint}/storyboard`, {
      data: {
        ...board,
        filmPreset: "wide",
        brief: {
          ...board.brief,
          scenario: performances.map((p) => JSON.stringify(p.text)).join("\n"),
          performances,
        },
        shots: [shot],
        cast: cast
          .map((person) => ({
            ...person,
            id: person.name,
            appearance: "",
            costume: "",
            portraitIds: [],
          }))
          .reverse(),
      },
    }),
  ).toBeOK();
  await page.goto(`${url}?project=${id}`);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Cast").click();
  for (const [i, { name }] of cast.entries()) {
    await button(`Edit ${name}`).click();
    await page.getByLabel(`Upload voice reference for ${name}`).setInputFiles({
      name: `${name}.wav`,
      mimeType: "audio/wav",
      buffer: files[i],
    });
    await expect(page.getByRole("dialog")).toContainText(`${name}.wav`);
    await button("Apply changes").click();
  }
  await button("Close Cast").click();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 2",
  );
  await page.reload();
  await button("Storyboard").click();
  for (const [i, { name, voice }] of cast.entries()) {
    await expect(
      page
        .getByText(`${name} · S${voice} · <Audio ${i + 1}> · ${name}.wav`)
        .first(),
    ).toBeVisible();
  }
  return endpoint;
}

export async function qualifyVoices(
  page: Page,
  info: TestInfo,
  backend: string,
  files: [Buffer, Buffer],
  timeout = 60000,
  portable?: string,
) {
  expect(files[0].equals(files[1])).toBe(false);
  const studio = await startStudio(info.outputPath("library"), backend, {
    FILMMAKER_COMFYUI_PORTABLE: portable,
  });
  try {
    const endpoint = await prepare(page, studio.url, files);
    await generateFilm(page);
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    const player = page.getByLabel("Film player");
    const failure = page.getByRole("alert").first();
    await expect(player.or(failure).first()).toBeVisible({ timeout });
    if (!(await player.isVisible())) throw Error(await failure.innerText());
    const cut = Number((await player.getAttribute("src"))?.split("/")[3]);
    console.log(
      await exportCut(
        page,
        cut,
        "final",
        info.outputPath("ticket.mp4"),
        10,
        512,
        288,
        24,
      ),
    );
    const [take]: Take[] = await (
      await page.request.get(`${endpoint}/takes`)
    ).json();
    expect(take.status).toBe("ready");
    const job = take.submission?.promptId;
    if (!job) throw Error("No accepted job");
    const history = (
      await (await page.request.get(`${backend}/history/${job}`)).json()
    )[job];
    expect(history.status.completed).toBe(true);
    const graph: WorkflowGraph = history.prompt[2];
    const inputs = Object.values(graph).find(
      (n) => n.class_type === "MiniMaxH3ReferenceToVideo",
    )?.inputs;
    if (!inputs) throw Error("No H3 conditioning");
    expect(inputs).toMatchObject({
      width: 512,
      height: 288,
      prompt: take.prompt,
    });
    expect(take.prompt).toContain("[reference generation + audio reference]");
    expect(take.prompt).toContain(script);
    expect(
      Object.values(graph).filter((n) => n.class_type === "LoadAudio"),
    ).toHaveLength(2);
    expect(take.voices).toHaveLength(2);
    for (const [i, { name, voice }] of cast.entries()) {
      expect(inputs.prompt).toContain(
        `<Audio ${i + 1}> is the voice-timbre reference for off-screen ${name} (S${voice})`,
      );
      expect(take.voices?.[i]).toMatchObject({
        memberId: name,
        voice,
        asset: { sha256: createHash("sha256").update(files[i]).digest("hex") },
      });
      const [loader] = inputs[`ref_audios.ref_audio_${i}`] as string[];
      const path = String(graph[loader].inputs.audio);
      const accepted = await page.request.get(`${backend}/view`, {
        params: {
          type: "input",
          filename: posix.basename(path),
          subfolder: posix.dirname(path),
        },
      });
      await expect(accepted).toBeOK();
      expect((await accepted.body()).equals(files[i])).toBe(true);
    }
  } finally {
    await studio.stop();
  }
}
