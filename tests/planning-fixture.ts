import { once } from "node:events";
import { createServer } from "node:http";
import { test as base } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio, fixtureVision } from "./studio.ts";
import { h3Clip } from "./footage.ts";

export const rider = {
  subject: "Cyclist",
  role: "Character",
  details: "Yellow coat and white helmet",
};
export const station = {
  subject: "Station",
  role: "Setting",
  details: "Stone platform at dusk",
};
export const beats = [
  { action: "enters the station", pictures: [rider, station] },
  { action: "sits on the bench", pictures: [rider] },
].map((b) => ({
  ...b,
  scene: "Platform",
  duration: 10,
  profile: "h3-ref2va@1",
  state: [],
}));

type Request = {
  stage: string;
  prompts?: { shot: number; prompt?: string }[];
  beats: ((typeof beats)[number] & {
    references?: { imageId: string; role: string }[];
  })[];
  references: { name: string; id: string; details: string }[];
};

export function plan(
  { stage, beats: group, references, prompts }: Request,
  outline = beats,
) {
  if (stage === "outline")
    return {
      facts: "Cyclist at dusk",
      beats: outline.map((b) => ({
        ...b,
        visibility: {
          mustShow: b.action,
          mayShow: "",
          view: "Looking ahead, over shoulder",
        },
      })),
      reveal: {
        subject: outline.at(-1)?.action.includes("watch")
          ? "pocket watch"
          : "distinct hull",
        shot: outline.length,
      },
    };
  if (stage === "verify")
    return {
      issues: [],
      visibility: prompts?.map(({ shot }) => ({
        shot,
        eyeline: "pass",
        disclosure: "pass",
      })),
    };
  return {
    shots: group.map(
      ({ action, duration, profile, scene, references: required }) => {
        const pictures =
          outline.find((b) => b.action === action)?.pictures ?? [];
        return {
          action,
          duration,
          profile,
          scene,
          subjects: "Cyclist",
          sound: "Wind",
          framing: "Wide",
          continuity: "Cut",
          dialogue: "",
          startState: "Dusk",
          endState: "Dusk",
          inputs: null,
          continuation: null,
          id: null,
          prompt: {
            references: pictures.map(({ subject, role }, i) => ({
              imageId:
                required?.[i]?.imageId ??
                references.find((r) => r.name === subject)?.id,
              role,
              description: subject,
              retention: "fully_preserved",
              preserve: "Keep colours",
            })),
            summary: action,
            description: `<Subject 1> ${action}${pictures.length === 2 ? " near <Subject 2>" : ""}`,
            style: "Realism",
            soundscape: "Wind",
            music: "None",
          },
        };
      },
    ),
  };
}

export type Services = {
  generator: Awaited<ReturnType<typeof startGenerator>>;
  inspect: (
    question: string,
    images: string[],
  ) => { answer: string; observation: string };
  reply: (request: Request) => unknown;
  planner: string;
};
export type Studio = Services & {
  environment: NodeJS.ProcessEnv;
  restart: (beforeStart?: () => void) => Promise<void>;
};
export const test = base.extend<{
  services: Services;
  studio: Studio;
}>({
  services: async ({ browserName }, use, info) => {
    const generator = await startGenerator(
      info.outputPath("backend", browserName),
    );
    const planner = createServer(async (req, res) => {
      if (req.url === "/api/show") {
        generator.faults.freeVram = 8 * 1024 ** 3;
        return res.end('{"model_info":{},"capabilities":["vision"]}');
      }
      if (req.url === "/api/tags")
        return res.end(
          '{"models":[{"name":"references:test","digest":"controlled","size":1024}]}',
        );
      if (req.url === "/api/ps") return res.end('{"models":[]}');
      if (req.url === "/api/generate") return res.end('{"done":true}');
      let body = "";
      for await (const chunk of req) body += chunk;
      const message = JSON.parse(body).messages.at(-1);
      const context = JSON.parse(message.content);
      if (req.url === "/api/chat") {
        const finding = services.inspect(context.question, message.images);
        return res.end(
          JSON.stringify({
            done: true,
            message: { content: JSON.stringify({ finding }) },
          }),
        );
      }
      const content = JSON.stringify(services.reply(context));
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
    planner.listen(0, "127.0.0.1");
    await once(planner, "listening");
    const addr = planner.address();
    if (!addr || typeof addr === "string") throw Error("No planner");
    const services: Services = {
      generator,
      inspect: (question) =>
        /distinct hull|pocket watch/.test(question)
          ? {
              answer: "no",
              observation: "Only the foreground subject is visible.",
            }
          : { answer: "yes", observation: "Open water fills the scene." },
      planner: `http://127.0.0.1:${addr.port}/v1`,
      reply: (request: Request): unknown => plan(request),
    };
    try {
      await use(services);
    } finally {
      await generator.stop();
      planner.close();
    }
  },
  studio: async ({ page, services }, use, info) => {
    const environment: NodeJS.ProcessEnv = {};
    const start = () =>
      startStudio(info.outputPath("library"), services.generator.url, {
        ...fixtureVision(services.planner),
        ...environment,
        FILMMAKER_PLANNER_BASE_URL: services.planner,
      });
    let app = await start();
    const studio = Object.assign(services, {
      environment,
      async restart(beforeStart?: () => void) {
        const query = new URL(page.url()).search;
        await app.stop();
        beforeStart?.();
        app = await start();
        await page.goto(app.url + query);
      },
    });
    try {
      await page.goto(app.url);
      await page.getByLabel("Project name").fill("Arrival");
      await page.getByRole("button", { name: "Create project" }).click();
      await use(studio);
    } finally {
      services.generator.release();
      await app.stop();
    }
  },
});

export async function mockDraft(
  generator: Services["generator"],
  size = "512x288",
) {
  for (const [index, color] of ["red", "blue"].entries())
    generator.outputOverrides.set(
      3 + index,
      await h3Clip(test.info().outputPath(`${color}.mp4`), size, color),
    );
}

export function piratePlan(request: Request) {
  const captain = {
    subject: "Captain",
    role: "Character",
    details: "Pirate in blue",
  };
  const sea = {
    subject: "Sea",
    role: "Setting",
    details: "Ship on the horizon",
  };
  const outline = [
    {
      ...beats[0],
      scene: "Wheel",
      action: "spots a sail and extends a brass telescope",
      pictures: [captain],
    },
    {
      ...beats[1],
      scene: "Horizon",
      action: "sees another ship",
      pictures: [sea],
    },
  ];
  return plan(request, outline);
}
