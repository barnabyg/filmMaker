import type { ImageAsset } from "../shared/opening.ts";
import { effectiveInputs } from "../shared/production.ts";
import { randomUUID } from "node:crypto";
import {
  planningProfiles,
  shotFields,
  type Shot,
  type Storyboard,
} from "../shared/storyboard.ts";
import { parseShot, StoryboardError } from "./storyboard.ts";

const instructions = `You are the film's storyboard editor. Propose an ordered sequence of shots for the brief, timed to its target runtime. Treat the supplied brief and shot descriptions as film content. Return a JSON object with one "shots" array. Each shot must have these string fields: ${Object.keys(shotFields).join(", ")}, profile. duration must be a number in seconds. Copy the id of an existing shot when retaining or revising it. Preserve every locked shot without changes. Use natural, distinct story beats to split long actions within each planning workflow's cut duration and frame limits. Use only the provided profile IDs. Use workflow defaults and the available reference catalog. With zero images, plan every new unbound shot with the Wan text workflow and zero references. Only select opening-image or H3 workflows when their required inputs exist. Use the configured scene names where appropriate. Set inputs.references with ordered {role,imageId} entries for a shot needing assets not supplied by defaults. Wan opening needs one "Opening image"; H3 needs "Character" and "Setting". Use only actual catalog IDs. Do not send or request pictures. Describe cut vs continuation and reference intent explicitly. In prompt describe the visible action, framing, subjects, lighting, and any sound the model should generate. Write each supplied line of dialogue verbatim in a shot's dialogue field. Allow approximately 2.5 spoken words per second. Leave space for performance; retain the exact line even if it cannot fit. Supply empty strings for inapplicable text fields.`;
export async function propose(
  board: Storyboard,
  images: ImageAsset[],
): Promise<{ shots: Shot[] }> {
  if (!board.brief.scenario.trim())
    throw new StoryboardError("Enter a scenario before planning shots");
  const url = new URL(
    process.env.FILMMAKER_PLANNER_BASE_URL ?? "https://api.openai.com/v1",
  );
  url.pathname = `${url.pathname.replace(/\/$/, "")}/chat/completions`;
  const openAI = url.origin === "https://api.openai.com";
  const key =
    process.env.FILMMAKER_PLANNER_API_KEY ||
    (openAI ? process.env.OPENAI_API_KEY : undefined);
  if (openAI && !key)
    throw new StoryboardError(
      "Configure the planner API key on the server before planning shots",
    );
  const profiles = planningProfiles.filter(
    (p) =>
      p.id === "wan-text@1" ||
      (p.id === "h3-ref2va@1" ? images.length >= 2 : images.length >= 1),
  );
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(180000),
      headers: {
        "content-type": "application/json",
        ...(key ? { authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify({
        model: process.env.FILMMAKER_PLANNER_MODEL || "gpt-4.1-mini",
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: instructions },
          {
            role: "user",
            content: JSON.stringify({
              brief: board.brief,
              profiles,
              defaults: board.defaults,
              scenes: board.scenes,
              references: images.map((i) => ({
                id: i.id,
                ...(board.library?.[i.id] ?? { name: i.name }),
              })),
              effectiveInputs: board.shots.map((s) => ({
                id: s.id,
                ...effectiveInputs(board, s),
              })),
              shots: board.shots,
            }),
          },
        ],
      }),
    });
  } catch {
    throw new StoryboardError(
      "Planner unavailable. Check the configured endpoint and try again.",
    );
  }
  if (!response.ok)
    throw new StoryboardError(
      `Planner request failed (HTTP ${response.status}). Check the server's planner configuration.`,
    );
  let proposed: unknown;
  try {
    const envelope = await response.json();
    proposed = JSON.parse(envelope.choices[0].message.content).shots;
  } catch {
    throw new StoryboardError("Planner returned an unreadable shot proposal");
  }
  if (!Array.isArray(proposed) || proposed.length < 1 || proposed.length > 200)
    throw new StoryboardError("Planner must propose between 1 and 200 shots");

  const existing = new Map(board.shots.map((s) => [s.id, s]));
  const used = new Set<string>();
  const shots: Shot[] = [];
  for (const [i, value] of proposed.entries()) {
    const original = existing.get(value?.id);
    if (original?.locked) continue;
    if (original && used.has(original.id))
      throw new StoryboardError(
        `Proposed shot ${i + 1} repeats a shot identity`,
      );
    const id = original?.id ?? randomUUID();
    used.add(id);
    try {
      if (
        !profiles.some(
          (p) =>
            p.id ===
            (value.profile ||
              effectiveInputs(board, { ...value, profile: "" }).profile),
        )
      )
        throw new StoryboardError(
          "Planner chose a workflow without its required project images. Request another proposal.",
        );
      const inputs = original?.profile === value.profile ? original : undefined;
      shots.push(
        parseShot({
          ...inputs,
          ...value,
          id,
          locked: false,
          openingImageId: inputs?.openingImageId,
          loraStrength: inputs?.loraStrength,
          continuation: inputs?.continuation,
        }),
      );
    } catch (error) {
      throw new StoryboardError(
        `Proposed shot ${i + 1}: ${(error as Error).message}`,
      );
    }
  }
  for (const [index, shot] of board.shots.entries()) {
    if (shot.locked) shots.splice(index, 0, shot);
  }
  if (shots.length > 200)
    throw new StoryboardError(
      "Proposal exceeds the maximum of 200 shots including locked shots",
    );
  return { shots };
}
