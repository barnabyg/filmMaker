import type { Performance, UntimedPerformance } from "./storyboard.ts";

export function cue(
  line: Omit<Performance, "shotId"> | Omit<UntimedPerformance, "shotId">,
) {
  const delivery =
    "untimed" in line
      ? "says"
      : `speaks from ${line.start} to ${line.end} seconds:`;
  return `${line.speaker} (S${line.voice})${line.offScreen ? " off-screen" : ""} ${delivery} <d>[${line.language}] ${line.text}</d>`;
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
