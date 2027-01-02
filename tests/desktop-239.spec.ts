import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { createServer } from "node:http";
import { startStudio } from "./studio.ts";

test("Configuration keeps planner and renderer checks beside their settings", async ({
  page,
}, info) => {
  const secret = "private-fixture-value";
  let online = false;
  const generator = createServer((req, res) => {
    if (req.url === "/v1/models") res.end(JSON.stringify({ data: [] }));
    else if (online && req.url === "/system_stats")
      res.end(JSON.stringify({ devices: [] }));
    else res.writeHead(503).end(secret);
  });
  generator.listen(0, "127.0.0.1");
  await once(generator, "listening");
  const address = generator.address();
  if (!address || typeof address === "string") throw Error("Missing fixture");
  const studio = await startStudio(
    info.outputPath("library"),
    `http://127.0.0.1:${address.port}`,
    {
      KOBOLDCPP_PORT: String(address.port),
      OPENAI_API_KEY: secret,
      FILMMAKER_PLANNER_BASE_URL: undefined,
      FILMMAKER_PLANNER_API_KEY: undefined,
      FILMMAKER_START_COMFYUI: "0",
    },
  );
  try {
    await page.goto(`${studio.url}/configuration`);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const provider = page.getByLabel("LLM provider");
    const check = button("Check connection");
    await expect(provider).toHaveValue("openai");
    for (const field of [
      provider,
      button("Check planner"),
      button("Save KoboldCpp settings"),
      page.getByText(/API key configured/),
      page.getByText(/Connection unchecked/),
      check,
      page.getByLabel("ComfyUI portable folder"),
      button("Save and check models"),
    ])
      await expect(field).toBeInViewport({ ratio: 0.999 });
    const planner = await provider.boundingBox();
    const renderer = await check.boundingBox();
    if (!planner || !renderer) throw Error("Missing service controls");
    expect(planner.x + planner.width).toBeLessThan(renderer.x);
    await check.press("Enter");
    await expect(page.getByText(/Connection failed/)).toBeInViewport();
    await expect(page.getByRole("main")).not.toContainText(secret);
    online = true;
    await check.press("Enter");
    await expect(page.getByText(/ComfyUI is connected/)).toBeInViewport();
    const folder = page.getByLabel("ComfyUI portable folder");
    await folder.fill("relative");
    await folder.press("Enter");
    await expect(page.getByRole("alert")).toContainText("absolute path");

    for (const file of ["ComfyUI/main.py", "python_embeded/python.exe"]) {
      await mkdir(info.outputPath("portable", file.split("/")[0]), {
        recursive: true,
      });
      await writeFile(info.outputPath("portable", file), "fixture");
    }
    await folder.fill(info.outputPath("portable"));
    await folder.press("Enter");
    await expect(
      page.getByText("0 of 12 present · 12 missing"),
    ).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollHeight - innerHeight,
      ),
    ).toBeLessThanOrEqual(1);
    await provider.focus();
    await page.keyboard.press("Home");
    await page.keyboard.press("Tab");
    await expect(button("Save planner")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByText(/Local planner unavailable/)).toBeInViewport();
    await page.reload();
    await expect(folder).toHaveValue(info.outputPath("portable"));
    await expect(provider).toHaveValue("local");
    await expect(page.getByText(/Local planner unavailable/)).toBeInViewport();
    await page.route("**/api/configuration/planner", (route) =>
      route.fulfill({ status: 500, json: { error: secret } }),
    );
    await button("Check planner").press("Enter");
    await expect(page.getByRole("alert")).toContainText("Planner check failed");
    await expect(page.getByText(/Local planner unavailable/)).toHaveCount(0);
    await expect(page.getByRole("main")).not.toContainText(secret);
    await page.unroute("**/api/configuration/planner");
    await button("Check planner").press("Enter");
    await expect(page.getByText(/Local planner unavailable/)).toBeInViewport();
  } finally {
    generator.close();
    await studio.stop();
  }
});
