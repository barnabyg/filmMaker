import { fork } from "node:child_process";
import { once } from "node:events";
import type { Page } from "@playwright/test";

// Controlled planning and still inspection share one loopback fixture.
export function fixtureVision(planner: string) {
  return {
    FILMMAKER_VISION_MODEL: "references:test",
    FILMMAKER_VISION_PORT: new URL(planner).port,
  };
}

export async function generateFilm(page: Page) {
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await page
    .getByRole("button", { name: "Generate film", exact: true })
    .click();
}

export async function openStandaloneTestRender(page: Page) {
  await page.getByText("Standalone test render", { exact: true }).click();
}

export async function restartInGenerate(
  page: Page,
  studio: Awaited<ReturnType<typeof startStudio>>,
  library: string,
  backend: string,
  query: string,
) {
  await studio.stop();
  const restarted = await startStudio(library, backend);
  try {
    await page.goto(restarted.url + query);
    await page.getByRole("button", { name: "Generate", exact: true }).click();
    return restarted;
  } catch (error) {
    await restarted.stop();
    throw error;
  }
}

export async function startStudio(
  library: string,
  backend?: string,
  env: NodeJS.ProcessEnv = {},
) {
  const child = fork("server/main.ts", [], {
    env: {
      ...process.env,
      FILMMAKER_COMFYUI_PORTABLE: undefined,
      LOCALAPPDATA: library,
      KOBOLDCPP_PORT:
        backend === "http://127.0.0.1:8189" ? process.env.KOBOLDCPP_PORT : "1",
      ...env,
      FILMMAKER_LIBRARY: library,
      FILMMAKER_PORT: "0",
      COMFYUI_URL: backend ?? "http://127.0.0.1:1",
    },
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  const closed = once(child, "exit");
  const startup = AbortSignal.timeout(60000);
  try {
    const address = await Promise.race([
      once(child, "message", { signal: startup }).then(([port]) =>
        Number(port),
      ),
      closed.then(() => {
        throw new Error("Studio exited before listening");
      }),
    ]);
    return {
      pid: child.pid,
      url: `http://127.0.0.1:${address}`,
      stop: async () => {
        child.kill();
        await closed;
      },
    };
  } catch (error) {
    child.kill("SIGKILL");
    await closed;
    if (startup.aborted)
      throw new Error("Studio did not report readiness within 60 seconds");
    throw error;
  }
}
