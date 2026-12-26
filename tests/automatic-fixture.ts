import "./repair-fixture.ts";
import { results } from "../server/automatic.ts";
import { repairEvaluator } from "../server/repair-review.ts";
const invalid = process.env.INVALID;
repairEvaluator.id = "fixture@1";
results.push({
  id: "synthetic",
  qualified: true,
  evaluator: invalid === "evaluator" ? "old" : repairEvaluator.id,
  profile: "h3-ref2va@1",
  draft: { width: 512, height: 288, fps: 24 },
  final: { width: 1024, height: 576, fps: 24 },
  report: "Synthetic test data",
  limitations: "Solid colours and tones only",
  feasibility: {
    pairedShots: invalid === "feasibility" ? 0 : 5,
    recommended: true,
  },
  cost: {
    directSeconds: invalid === "slower" ? 60 : 120,
    twoPassSeconds: invalid === "cost" ? 0 : 90,
  },
  promptOnly: {
    reviewer: "fixture",
    passed: invalid !== "human",
    interventions: 0,
  },
  wrongCases: {
    picture: {
      cases: 3,
      missedCritical: invalid === "critical" ? 1 : 0,
      unresolved: 0,
    },
    sound: { cases: 2, missedCritical: 0, unresolved: 0 },
  },
});
