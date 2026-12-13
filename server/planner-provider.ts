import { request } from "node:http";
import { text } from "node:stream/consumers";
import type {
  PlannerConfiguration,
  PlannerProvider,
} from "../shared/configuration.ts";
import { managedQwen } from "./qwen.ts";
import { plannerProvider, savePlanner } from "./configuration.ts";
import { InputError } from "./http.ts";

const openAIBase = "https://api.openai.com/v1";
const configured = new URL(
  process.env.FILMMAKER_PLANNER_BASE_URL ?? openAIBase,
);
const custom = configured.origin !== new URL(openAIBase).origin;
const model = process.env.FILMMAKER_PLANNER_MODEL || "gpt-4.1-mini";
const openAIModel = custom ? "gpt-4.1-mini" : model;
const openAIKey =
  (!custom && process.env.FILMMAKER_PLANNER_API_KEY) ||
  process.env.OPENAI_API_KEY;
const localPort = Number(process.env.KOBOLDCPP_PORT ?? 5001);
const localOrigin = `http://127.0.0.1:${localPort}`;
const localBase = `${localOrigin}/v1`;

async function koboldCount(path: string, data?: unknown): Promise<number> {
  const response = await fetch(localOrigin + path, {
    redirect: "error",
    signal: AbortSignal.timeout(30000),
    ...(data
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(data),
        }
      : {}),
  });
  const count = response.ok && (await response.json()).value;
  if (!Number.isSafeInteger(count) || count <= 0)
    throw new Error("Invalid token count");
  return count;
}

export async function localReplyLimit(
  messages: { role: string; content: string }[],
) {
  const [context, used] = await Promise.all([
    koboldCount("/api/v1/config/max_context_length"),
    koboldCount("/api/extra/tokencount", {
      messages,
      chat_template_kwargs: { enable_thinking: false },
    }),
  ]).catch(() => {
    throw new InputError(
      "Could not check the local context size. Check KoboldCpp and try again.",
    );
  });
  // Leave room for template differences and the end-of-sequence marker.
  const remaining = context - used - 32;
  if (remaining < 1)
    throw new InputError(
      `The storyboard uses about ${used} tokens of KoboldCpp's ${context}-token context. Shorten the brief or storyboard to leave room for the proposal.`,
    );
  return Math.min(4096, remaining);
}

async function probeModel(
  timeout: number,
): Promise<Pick<PlannerConfiguration, "localModel" | "qwenState">> {
  if (!Number.isInteger(localPort) || localPort < 1 || localPort > 65535)
    return { qwenState: "unknown" };
  try {
    const response = await fetch(`${localBase}/models`, {
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
    });
    if (response.ok) {
      const { data } = await response.json();
      if (Array.isArray(data) && !data.length) return { qwenState: "unloaded" };
      const entry = data[0];
      if (entry.status?.value === "unloaded") return { qwenState: "unloaded" };
      const id = entry.id;
      if (typeof id === "string" && id.trim())
        return {
          localModel: id,
          qwenState: /(?:^|\/)qwen4(?:$|[-_. ])/i.test(id)
            ? "loaded"
            : "unloaded",
        };
    }
  } catch (error) {
    if (
      (error as { cause?: NodeJS.ErrnoException }).cause?.code ===
      "ECONNREFUSED"
    )
      return { qwenState: "unloaded" };
  }
  return { qwenState: "unknown" };
}

async function localModel(): Promise<string> {
  if (!Number.isInteger(localPort) || localPort < 1 || localPort > 65535)
    throw new InputError("Set KOBOLDCPP_PORT to a port between 1 and 65535.");
  const { localModel } = await probeModel(15000);
  if (localModel) return localModel;
  throw new InputError(
    `Start KoboldCpp with a model loaded on 127.0.0.1:${localPort} and try again.`,
  );
}

export function selectedPlanner() {
  return plannerProvider(custom ? "custom" : "openai");
}

export async function plannerConfiguration(update?: {
  provider: unknown;
}): Promise<PlannerConfiguration> {
  if (update) {
    if (update.provider === "custom" && !custom)
      throw new InputError("No custom planner configured.");
    await savePlanner(update.provider);
  }
  const provider = await selectedPlanner();
  return {
    provider,
    customAvailable: custom,
    openAIReady: Boolean(openAIKey),
    openAIModel,
    customModel: custom ? model : undefined,
    localPort,
    managedQwen,
    ...(await probeModel(2500)),
  };
}

export async function plannerTarget(provider: PlannerProvider) {
  if (provider === "local")
    return {
      provider,
      base: localBase,
      model: await localModel(),
      key: undefined,
    };
  if (provider === "custom") {
    if (!custom)
      throw new InputError(
        "Custom planner unavailable. Choose a planner in Configuration.",
      );
    return {
      provider,
      base: configured.href,
      model,
      key: process.env.FILMMAKER_PLANNER_API_KEY,
    };
  }
  if (!openAIKey)
    throw new InputError(
      "Set OPENAI_API_KEY on the server or choose a local planner in Configuration.",
    );
  return {
    provider,
    base: custom ? openAIBase : configured.href,
    model: openAIModel,
    key: openAIKey,
  };
}

// Node fetch can time out waiting for headers after five minutes even with
// a longer abort signal. KoboldCpp may send headers only after generation.
export function localCompletion(url: URL, body: string): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
        },
        signal: AbortSignal.timeout(30 * 60 * 1000),
      },
      (res) => {
        text(res)
          .then((content) =>
            resolve(new Response(content || null, { status: res.statusCode })),
          )
          .catch(reject);
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}
