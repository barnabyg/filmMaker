import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { expect, type Page } from "@playwright/test";
import { openStandaloneTestRender } from "../tests/studio.ts";

export async function selectCyclist(
  page: Page,
  portrait: string,
  setting: string,
) {
  await page.waitForURL(/project=/);
  const url = new URL(page.url());
  const project = `${url.origin}/api/projects/${url.searchParams.get("project")}`;
  const image = await page.request.post(`${project}/images`, {
    params: { name: basename(portrait) },
    data: await readFile(portrait),
    failOnStatusCode: true,
  });
  const { id } = await image.json();
  const storyboard = `${project}/storyboard`;
  const board = await (await page.request.get(storyboard)).json();
  const cyclist = {
    id: "cyclist",
    name: "Cyclist",
    appearance: "",
    costume: "",
    portraitIds: [id],
    defaultPortraitId: id,
  };
  await page.request.post(storyboard, {
    data: { ...board, cast: [cyclist] },
    failOnStatusCode: true,
  });
  await page.reload();
  await openStandaloneTestRender(page);
  await page
    .getByLabel("Workflow", { exact: true })
    .selectOption("h3-ref2va@1");
  await page
    .getByLabel("Cast member", { exact: true })
    .selectOption(cyclist.id);
  await page.getByLabel("Import setting image").setInputFiles(setting);
  await expect(
    page.getByRole("img", { name: "Selected setting image" }),
  ).toBeVisible();
}
