import { once } from "node:events";
import { createServer } from "node:http";
import { expect, test as base } from "@playwright/test";
import { startStudio } from "./studio.ts";
import { startGenerator } from "./generator.ts";

export function shot(action: string, profile = "wan-opening@1") {
  return {
    action,
    profile,
    prompt: action,
    duration: 5,
    subjects: "",
    framing: "",
    sound: "",
    dialogue: "",
    startState: "",
    endState: "",
    continuity: "",
    continuation: null,
    scene: null,
    inputs: null,
  };
}

export const test = base.extend<{
  propose: (
    shots: object[],
    additions?: object[],
    failure?: RegExp,
  ) => Promise<void>;
}>({
  propose: async ({ page }, use, info) => {
    let plan: object[] = [],
      additions: object[] = [];
    const planner = createServer(async (req, res) => {
      let body = "";
      for await (const part of req) body += part;
      const { shots: current, cast } = JSON.parse(
        JSON.parse(body).messages.at(-1).content,
      );
      const shots = plan.map((s, i) => ({ ...s, id: current[i]?.id ?? null }));
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({ shots, additions }, (_, value) =>
                  value === "$courier" ? (cast?.[0]?.id ?? "missing") : value,
                ),
              },
            },
          ],
        }),
      );
    });
    planner.listen(0, "127.0.0.1");
    await once(planner, "listening");
    const address = planner.address();
    if (!address || typeof address === "string") throw Error("Missing port");
    const generator = await startGenerator(info.outputPath("g"));
    const studio = await startStudio(info.outputPath("p"), generator.url, {
      FILMMAKER_PLANNER_BASE_URL: `http://127.0.0.1:${address.port}/v1`,
    });
    try {
      await page.goto(studio.url);
      await page.getByLabel("Project name").fill("Cyclist");
      await page.getByLabel("Full H3 takes").uncheck();
      await page.getByRole("button", { name: "Create project" }).click();
      await page
        .getByRole("button", { name: "Storyboard", exact: true })
        .click();
      await page.getByLabel("Project workflow").selectOption("");
      await use(async (shots, people = [], failure) => {
        additions = people;
        plan = shots;
        await page.getByRole("button", { name: "Create", exact: true }).click();
        await page
          .getByLabel("Scenario")
          .fill("A cyclist arrives at the station.");
        await page
          .getByRole("button", { name: /^(Plan shots|Propose changes)$/ })
          .press("Enter");
        if (failure)
          await expect(
            page.getByRole("alert").filter({ hasText: failure }),
          ).toBeVisible();
        else await expect(page.getByLabel("Shot changes")).toBeFocused();
      });
    } finally {
      await studio.stop();
      await generator.stop();
      planner.close();
    }
  },
});
