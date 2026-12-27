import type { VisualCheck } from "../shared/visual-review.ts";
import { referenceVerdict } from "../server/reference-evidence.ts";
import { reconcileJoin } from "../server/join-evidence.ts";
import { ticking } from "../server/ticking.ts";
import { compareTranscript, type SpeechCheck } from "../server/transcribe.ts";
import { count, type Result } from "./control-counts.ts";
import { jointChecks } from "./isolated-score.ts";
import { observations } from "./isolated-plan.ts";
import type { Evidence } from "./temporal.ts";
import type { Group } from "./motion-controls.ts";

// Independent event labels for scoring rules. The descriptions and transcript
// segments below are supplied observations, not claims about model accuracy.
function observed(observation: string, positive = true): VisualCheck {
  return {
    observation,
    frame: 120,
    status: positive ? "consistent" : "issue",
    verdict: positive ? "pass" : "fail",
  };
}
function speech(text: string, start: number): SpeechCheck {
  return {
    line: {
      start,
      end: start + 1,
      text,
      language: "English",
      voice: 1,
      speaker: "Visitor",
      shotId: "a",
      offScreen: false,
    },
    start: 0,
    end: 5,
    finding: {
      check: "line",
      expected: text,
      observed: "",
      shot: 1,
      start,
      end: start + 1,
      kind: "uncertain",
      activity: "pass",
    },
  };
}
function transcript(...segments: [string, number][]) {
  return JSON.stringify({
    result: { language: "en" },
    transcription: segments.map(([text, time]) => ({
      text,
      offsets: { from: time * 1000, to: time * 1000 + 750 },
    })),
  });
}
function bands(test: boolean, moving: boolean) {
  const instrument: Evidence[] = observations.motion.map((frame) => ({
    question: "instrument",
    frame,
    seconds: frame / 24,
    value: true,
    answer: "yes",
    observation: "One brass tube with two visible bands.",
    comparedTo: undefined,
    referenceSha256: undefined,
    region: undefined,
    middle: undefined,
    flag: undefined,
    unchanged: undefined,
  }));
  const pictures = observations.motion.map((_, i) => {
    const width = 512,
      height = 288,
      rgb = Buffer.alloc(width * height * 3);
    const cx = test ? 194 + i * 5 : 256 - i * 2,
      cy = test ? 90 : 150;
    const gap = (test ? 44 : 32) + (moving ? i * (test ? 6 : 5) : 0);
    const d = test ? 16 : 21;
    for (let y = cy - d; y < cy + d; y++)
      for (let x = 0; x < width; x++) {
        const dx = Math.abs(x - cx);
        if (dx > gap + (test ? 64 : 78)) continue;
        const ring = Math.abs(dx - gap) < (test ? 5 : 7);
        rgb.set(
          ring ? [20, 20, 20] : [191 + (y % 9), 168, 78],
          3 * (y * width + x),
        );
      }
    return { width, height, rgb };
  });
  const { triples } = jointChecks(instrument, pictures);
  return triples.find((t) => t.frames[0] === 12 && t.frames[2] === 84);
}

export function scoringControls(group: Group) {
  const test = group === "holdout";
  const rows: Result[] = [];
  function record(
    category: string,
    expected: Result["expected"],
    actual: Result["actual"],
  ) {
    rows.push({ category, expected, actual });
  }
  const setting = test
    ? "tiled hallway, no people"
    : "wooden counter, no objects";
  const clear = observed(
    test
      ? "Tiled hallway, no people visible."
      : "Bare wooden counter, no objects visible.",
  );
  const early = observed(
    test ? "A train is clearly visible." : "A brass bell is visible.",
  );
  record(
    "empty setting",
    "pass",
    referenceVerdict(setting, true, clear, clear),
  );
  record(
    "early object",
    "fail",
    referenceVerdict(test ? "train" : "bell", false, early, early),
  );
  const stable = observed(
    test
      ? "Opposite view of the same brass buckle on the same blue bag."
      : "Reverse angle, same closed tin held by the visitor.",
  );
  const different = observed(
    test
      ? "The blue bag changes to a green basket."
      : "The closed tin becomes a paper envelope.",
    false,
  );
  const owner = observed(
    test
      ? "The parcel moves from the driver to the guard without a transfer."
      : "Different person holds the key without a handover.",
    false,
  );
  // The second view is described separately. Matching labels must
  // survive comparison of the stated facts, even on a new angle.
  const reverse = observed(
    test
      ? "The blue bag has the same brass fittings from behind."
      : "The visitor keeps the tin closed in both views.",
  );
  const swap = observed(
    test
      ? "A green basket replaces the blue bag across the cut."
      : "A paper envelope has replaced the tin.",
    false,
  );
  const handover = observed(
    test
      ? "The driver holds the parcel before the cut and the guard has it immediately afterwards."
      : "The key changes hands between views without a transfer.",
    false,
  );
  record(
    "reverse angle",
    "pass",
    reconcileJoin(stable, stable, reverse).join?.verdict ?? "inconclusive",
  );
  record(
    "substitution",
    "fail",
    reconcileJoin(stable, different, swap).join?.verdict ?? "inconclusive",
  );
  record(
    "ownership",
    "fail",
    reconcileJoin(stable, owner, handover).join?.verdict ?? "inconclusive",
  );
  const phrase = test ? "Take the key" : "This is yours";
  const other = test ? "Open the gate" : "It is mine";
  const start = test ? 0.75 : 0.5;
  for (const [id, metric, text, offset, expected] of [
    ["word match", "words", phrase, start, "pass"],
    ["word error", "words", other, start, "fail"],
    ["on time", "timing", phrase, start, "pass"],
    ["late", "timing", phrase, start + 2, "fail"],
  ] as const) {
    const check = speech(phrase, start);
    compareTranscript([check], transcript([text, offset]));
    record(id, expected, check.finding[metric] ?? "inconclusive");
  }
  const a = speech(phrase, start),
    b = speech(phrase, 3);
  compareTranscript([a, b], transcript([phrase, 3]));
  const duplicate = speech(phrase, start);
  compareTranscript([duplicate], transcript([phrase, start], [phrase, 3]));
  const contradictoryOwner = test
    ? [
        observed("The suitcase remains with the pilot."),
        observed("The porter carries the suitcase in both views."),
      ]
    : [
        observed("The visitor holds the tin throughout."),
        observed("The tin stays with the clerk."),
      ];
  const guards = {
    incompatibleOwners:
      reconcileJoin(stable, contradictoryOwner[0], contradictoryOwner[1]).join
        ?.verdict === "inconclusive",
    unsupportedFailure:
      reconcileJoin(
        stable,
        observed(
          test ? "The pilot's hand is out of frame." : "The box is obscured.",
          false,
        ),
        observed(
          test ? "The porter is not visible." : "The counter is cropped.",
          false,
        ),
      ).join?.verdict === "inconclusive",
    absentNeighbour:
      a.finding.words === undefined && b.finding.words === "pass",
    repeated: duplicate.finding.words === undefined,
    disagreement:
      reconcileJoin(stable, stable, different).join?.verdict === "inconclusive",
    occluded:
      reconcileJoin(
        stable,
        observed("Owner obscured."),
        observed("Cropped view."),
      ).join?.verdict === "inconclusive",
    missing:
      referenceVerdict(setting, true, clear, undefined) === "inconclusive",
    contradictory:
      referenceVerdict(
        setting,
        true,
        clear,
        observed("No counter or hallway."),
      ) === "inconclusive",
  };
  for (const [id, times] of [
    [
      "regular",
      test ? [0.25, 1, 1.75, 2.5, 3.25] : [0.3, 0.8, 1.3, 1.8, 2.3, 2.8],
    ],
    [
      "irregular",
      test ? [0.18, 0.57, 1.31, 2, 3.6] : [0.2, 0.6, 1.5, 2.1, 2.4],
    ],
    ["isolated", [test ? 1.6 : 0.4]],
    ["silence", []],
  ] as const) {
    const pcm = new Int16Array(4 * 16000 * 2);
    for (const t of times)
      pcm[Math.round(t * 16000) * 2 + Number(test)] = test ? -55 : 138;
    record(
      id,
      id === "regular" ? "pass" : "fail",
      ticking(pcm, 16000, 0, 4).verdict,
    );
  }
  for (const moving of [true, false]) {
    const event = bands(test, moving);
    record(
      moving ? "extension" : "translation",
      moving ? "pass" : "fail",
      event?.conflict
        ? "inconclusive"
        : (event?.decision.verdict ?? "inconclusive"),
    );
  }
  const totals = count(rows);
  return {
    group,
    rows,
    guards,
    totals,
    passed:
      rows.every((r) => r.expected === r.actual) &&
      Object.values(guards).every(Boolean),
  };
}
