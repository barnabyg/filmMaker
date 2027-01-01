import type { CastInput } from "./cast.ts";
import type { Performance, UntimedPerformance } from "./storyboard.ts";

type Line = Omit<Performance, "shotId"> | Omit<UntimedPerformance, "shotId">;

export function cue(line: Line) {
  return `${line.speaker} (S${line.voice})${line.offScreen ? " off-screen" : ""} says <d>[${line.language}] ${line.text}</d>`;
}

// Old storyboards persisted the planned interval inside the cue. Only
// recognize the exact original wording for this performance.
export function findCue(
  prompt: string,
  line: Line,
  start: number,
  cast?: CastInput[],
) {
  const current = cue(line);
  const options = [current];
  if ("start" in line)
    options.push(
      current.replace(
        " says <d>",
        ` speaks from ${line.start} to ${line.end} seconds: <d>`,
      ),
    );
  if (cast) options.push(renderCue(line, cast));
  return options
    .map((text) => ({ text, index: prompt.indexOf(text, start) }))
    .filter((match) => match.index >= 0)
    .sort((a, b) => a.index - b.index)[0];
}

function renderCue(line: Line, cast?: CastInput[]) {
  const picture =
    !line.offScreen && line.memberId
      ? cast?.find((p) => p.memberId === line.memberId)?.picture
      : undefined;
  return cue(
    picture === undefined
      ? line
      : { ...line, speaker: `<Subject ${picture + 1}>` },
  );
}

export function renderSpeech(
  prompt: string,
  lines: Line[],
  cast?: CastInput[],
) {
  let cursor = prompt.search(/^\[Shot 1\]\s/m);
  if (cursor < 0) return prompt;
  for (const line of lines) {
    const hit = findCue(prompt, line, cursor);
    if (!hit) continue;
    const rendered = renderCue(line, cast);
    prompt =
      prompt.slice(0, hit.index) +
      rendered +
      prompt.slice(hit.index + hit.text.length);
    cursor = hit.index + rendered.length;
  }
  return prompt;
}

// Allow two former 12,000-character fields plus quotation marks and escaping.
export const scenarioLimit = 36000;

export function migrateBrief<T extends { scenario: string; dialogue?: string }>(
  brief: T,
) {
  const { dialogue, ...rest } = brief;
  if (!dialogue?.trim()) return rest;
  const lines = dialogue
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((raw) => {
      const label = raw.match(/^([^:[\]]+?)(\s+\[[^\]]+\])?:\s+(.+)$/);
      // Bracket names so prose like 'The courier says:' stays free text.
      const prefix = label ? `[${label[1]}]${label[2] ?? ""}: ` : "";
      const text = label?.[3] ?? raw;
      return `${prefix}“${text.replaceAll("”", "””")}”`;
    });
  return {
    ...rest,
    scenario: [brief.scenario, ...lines].filter(Boolean).join("\n"),
  };
}

export function scenarioLines({ scenario }: { scenario: string }) {
  const matches = scenario.matchAll(
    /“((?:””|[^”])+)”|"([^"]+)"|‘(.+?)’(?!\p{L})|(?<!\p{L})'(.+?)'(?!\p{L})/gu,
  );
  return Array.from(matches, (match) => {
    const text = (
      match[1]?.replaceAll("””", "”") ??
      match[2] ??
      match[3] ??
      match[4]
    ).trim();
    const start = scenario.lastIndexOf("\n", match.index - 1) + 1;
    const label = scenario
      .slice(start, match.index)
      .match(/^\[([^\]]+)\](?:\s+\[([^\]]+)\])?:\s+$/);
    return { text, speaker: label?.[1].trim(), language: label?.[2] };
  })
    .filter(({ text }) => text)
    .map((entry, i) => ({ line: i + 1, ...entry }));
}
