import type { Brief } from "./storyboard.ts";

const durationWords: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
};

function scenarioTimes(text: string) {
  // A sequence of timed segments describes a sum, even when durations repeat.
  const parts = text.trim().split(/,?\s+(?:followed by|then|and then|and)\s+/i);
  if (parts.length > 1) {
    const durations = parts.map((part) => {
      const match = /^([a-z]+|\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s) of\b/i.exec(
        part,
      );
      if (!match) return 0;
      return durationWords[match[1].toLowerCase()] ?? Number(match[1]);
    });
    if (durations.every(Boolean))
      return [Number(durations.reduce((a, b) => a + b).toFixed(3))];
  }
  const times = new Set<number>();
  for (const match of text.matchAll(
    /\b(\d+(?:\.\d+)?|one|twenty|thirty|forty|fifty|sixty)[\s-]*(seconds?|secs?|s|minutes?|mins?)\b/gi,
  )) {
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + match[0].length);
    // A pause or a shot length is not a request for the film's running time.
    if (
      !/(?:^|[.:;!?\n]|\b(?:make it|or|film|video|movie|duration|runtime|length)(?:\s+(?:of|is))?)\s*(?:an?\s+)?$/i.test(
        before,
      ) &&
      !/^\s*(?:film|movie|video|short|sequence|total|long|in all)\b/i.test(
        after,
      ) &&
      !/^\s*\)?[.!]?\s*$/.test(after)
    )
      continue;
    if (/\b(?:for|waits?|pauses?|after|within|takes?|lasts?)\s*$/i.test(before))
      continue;
    const n = durationWords[match[1].toLowerCase()] ?? Number(match[1]);
    times.add(n * (/^m/i.test(match[2]) ? 60 : 1));
  }
  return [...times];
}

export function resolveRuntime(brief: Brief) {
  const times = scenarioTimes(brief.scenario);
  const explicit = brief.runtimeEdited ?? brief.runtime !== 20;
  const seconds = explicit ? brief.runtime : times.length === 1 ? times[0] : 20;
  const mentioned = times.map((t) => `${t} s`).join(" and ");
  const explanation = explicit
    ? times.some((t) => t !== seconds)
      ? `your edit overrides ${mentioned} in the scenario`
      : "your edit"
    : times.length === 1
      ? "from scenario"
      : "default";
  const blocker =
    !explicit && times.length > 1
      ? `Scenario mentions ${mentioned}. Enter one target runtime.`
      : !(seconds >= 20 && seconds <= 60)
        ? "Guided planning needs 20–60 seconds. Use Plan shots for other lengths."
        : undefined;
  return { seconds, explanation, blocker };
}
