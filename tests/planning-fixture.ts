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
  cast?: { id: string }[];
  stage: string;
  protectDiscovery?: boolean;
  prompts?: { shot: number; prompt?: string; required?: string }[];
  beats: ((typeof beats)[number] & {
    shot?: number;
    references?: { imageId: string; role: string }[];
  })[];
  references: { name: string; id: string; details: string }[];
};

export function plan(
  { stage, beats: group, references, prompts, protectDiscovery }: Request,
  outline = beats,
) {
  if (stage === "staging")
    return {
      moments: outline.map((b, i) => ({
        action: b.action,
        kind:
          protectDiscovery && i === outline.length - 1 ? "reveal" : "action",
        view: "scene",
      })),
    };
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
      staging: prompts?.map(({ shot }) => ({ shot, status: "pass" })),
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
            description: `<Subject 1> ${action}${pictures
              .slice(1)
              .map((_, i) => ` near <Subject ${i + 2}>`)
              .join("")}`,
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
  picture?: (frames: number[], shot: number) => unknown;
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
      if (req.url === "/v1/models")
        return res.end(
          JSON.stringify({ data: [{ id: "koboldcpp/Qwen4-test" }] }),
        );
      if (req.url === "/api/v1/config/max_context_length")
        return res.end(JSON.stringify({ value: 16384 }));
      if (req.url === "/api/extra/tokencount")
        return res.end(JSON.stringify({ value: 2000 }));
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
        const report = context.currentFrames
          ? (services.picture?.(context.currentFrames, context.current.shot) ??
            {})
          : { finding: services.inspect(context.question, message.images) };
        return res.end(
          JSON.stringify({
            done: true,
            message: { content: JSON.stringify(report) },
          }),
        );
      }
      const content = JSON.stringify(await services.reply(context));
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
        FILMMAKER_PLANNER_BASE_URL: services.planner,
        ...environment,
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
      await page.getByLabel("Full H3 takes").uncheck();
      await page.getByRole("button", { name: "Create project" }).click();
      await page
        .getByRole("button", { name: "Storyboard", exact: true })
        .click();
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

export async function pirateClips(generator: Services["generator"]) {
  await mockDraft(generator);
  for (const n of [3, 4])
    generator.outputOverrides.set(
      n + 2,
      generator.outputOverrides.get(n) as Buffer,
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
    "spots a sail from the wheel",
    "extends a brass telescope below his face",
    "looks through the extended telescope",
    "sees another ship",
  ].map((action, i) => ({
    ...beats[0],
    duration: 5,
    action,
    scene: i === 3 ? "Horizon" : "Wheel",
    pictures: i === 3 ? [sea] : [captain],
  }));
  const reply = plan(request, outline);
  if (reply.moments)
    return {
      moments: reply.moments.map((m, i) => ({
        ...m,
        kind: ["action", "prepare", "use", "reveal"][i],
        view: ["person", "detail", "person", "scene"][i],
      })),
    };
  if (reply.beats)
    return {
      ...reply,
      beats: reply.beats.map((b, i) => ({
        ...b,
        state:
          i === 1 || i === 2
            ? [
                {
                  subject: "Telescope",
                  attribute: "length",
                  start: i === 1 ? "short" : "",
                  change: i === 1 ? "sections slide apart" : "",
                  end: i === 1 ? "long" : "",
                },
              ]
            : [],
      })),
    };
  return reply;
}
