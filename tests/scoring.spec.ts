import { referenceVerdict } from "../server/reference-evidence.ts";
import { test, expect } from "@playwright/test";
import { scoringControls } from "../qualification/scoring-controls.ts";
import { compareTranscript, type SpeechCheck } from "../server/transcribe.ts";
import { reconcileJoin } from "../server/join-evidence.ts";
import type { VisualCheck } from "../shared/visual-review.ts";

test("development controls require all named events and uncertainty guards", () => {
  const run = scoringControls("development");
  expect(run.totals).toMatchObject({
    cases: 15,
    hits: 9,
    correctPasses: 6,
    unresolved: 0,
    falseAlarms: 0,
    missedCritical: 0,
  });
  expect(run.passed).toBe(true);
});

test("whole-shot words can match even when the delivery is late or timing is unknown", () => {
  const line = {
    start: 0.25,
    end: 1.45,
    text: "Here you are.",
    shotId: "shot",
    voice: 1,
    speaker: "Courier",
    language: "English",
    offScreen: false,
  };
  const check = (offsets?: { from: number; to: number }) => {
    const item: SpeechCheck = {
      line,
      start: 5,
      end: 10,
      finding: {
        kind: "uncertain",
        shot: 2,
        check: "line",
        expected: line.text,
        start: 5.25,
        end: 6.45,
        activity: "pass",
        observed: "",
      },
    };
    compareTranscript(
      [item],
      JSON.stringify({
        result: { language: "en" },
        transcription: [{ text: line.text, offsets }],
      }),
    );
    return item.finding;
  };
  expect(check({ from: 2000, to: 3000 })).toMatchObject({
    words: "pass",
    timing: "fail",
    kind: "problem",
    located: { start: 7, end: 8 },
  });
  expect(check({ from: 0, to: 3000 })).toMatchObject({
    words: "pass",
    timing: "inconclusive",
    kind: "uncertain",
  });
  expect(check()).toMatchObject({
    words: "pass",
    timing: "inconclusive",
    kind: "uncertain",
  });
  expect(() => check({ from: 3000, to: 2000 })).toThrow();
});

test("one missing arm in a new angle cannot prove a bad handover or hide a visible substitution", () => {
  const angle: VisualCheck = {
    status: "issue",
    verdict: "fail",
    frame: 120,
    observation: "The courier's arm is not visible after the jump cut.",
  };
  const change = {
    ...angle,
    observation: "A wooden case replaces the leather pouch.",
  };
  const match: VisualCheck = {
    status: "consistent",
    verdict: "pass",
    frame: 119,
    observation: "The same pouch is held by the customer.",
  };
  const assessment = reconcileJoin(angle, angle, match);
  expect(assessment.shot.verdict).toBe("inconclusive");
  expect(assessment.join?.verdict).toBe("inconclusive");
  expect(assessment.original?.join).toEqual(angle);
  expect(reconcileJoin(change, change, change).join?.verdict).toBe("fail");
  expect(reconcileJoin(match, match).join?.verdict).toBe("inconclusive");
});
test("a matching exclusion does not excuse an incorrect setting", () => {
  const wrong: VisualCheck = {
    status: "consistent",
    verdict: "pass",
    frame: 0,
    observation: "Wooden floor instead of a counter, no objects.",
  };
  for (const observation of [
    wrong.observation,
    "Wooden floor, no objects.",
    "Wooden counter is missing, no objects.",
  ]) {
    const answer = { ...wrong, observation };
    expect(
      referenceVerdict("wooden counter, no objects", true, answer, answer),
    ).toBe("inconclusive");
  }
});

test("a second unrelated line does not mask unique speech or excuse unplanned repetitions", () => {
  const line = (text: string, start: number): SpeechCheck => ({
    line: {
      text,
      start,
      end: start + 1,
      shotId: "a",
      language: "English",
      voice: 1,
      speaker: "Visitor",
      offScreen: false,
    },
    start: 0,
    end: 6,
    finding: {
      kind: "uncertain",
      check: "line",
      start,
      end: start + 1,
      shot: 1,
      observed: "",
      expected: text,
      activity: "pass",
    },
  });
  const hear = (checks: SpeechCheck[], ...parts: [string, number][]) => {
    compareTranscript(
      checks,
      JSON.stringify({
        result: { language: "en" },
        transcription: parts.map(([text, t]) => ({
          text,
          offsets: { from: t * 1000, to: t * 1000 + 750 },
        })),
      }),
    );
    return checks.map((c) => c.finding);
  };
  expect(
    hear([line("Hello", 1)], ["Hello", 1], ["Goodbye", 4])[0],
  ).toMatchObject({ words: "pass", timing: "pass" });
  expect(
    hear(
      [line("Hello", 1), line("Goodbye", 3)],
      ["Hello", 1],
      ["Goodbye", 5],
    )[1],
  ).toMatchObject({ words: "pass", timing: "fail", kind: "problem" });
  expect(
    hear(
      [line("Hello", 1), line("Goodbye", 3)],
      ["Hello", 1],
      ["Goodbye", 3],
      ["Hello", 5],
    )[0].words,
  ).toBeUndefined();
  expect(
    hear([line("Hello", 1), line("Goodbye", 3)], ["Hello", 3])[0].words,
  ).toBeUndefined();
});
