import {
  type AutomaticPair,
  type Availability,
  unqualified,
} from "../shared/automatic.ts";
import { repairEvaluator } from "./repair-review.ts";

interface Calibration {
  cases: number;
  missedCritical: number;
  unresolved: number;
}
interface Evidence extends AutomaticPair {
  qualified: boolean;
  evaluator: string;
  report: string;
  limitations: string;
  feasibility: { pairedShots: number; recommended: boolean };
  cost: { directSeconds: number; twoPassSeconds: number };
  promptOnly: { reviewer: string; passed: boolean; interventions: number };
  wrongCases: { picture: Calibration; sound: Calibration };
}

// Reviewed records belong here, alongside their reports in source control.
// No real combination has passed qualification.
export const results: Evidence[] = [];

function calibrated({ cases, missedCritical, unresolved }: Calibration) {
  return (
    Number.isSafeInteger(cases) &&
    cases > 0 &&
    missedCritical === 0 &&
    unresolved === 0
  );
}
function eligible(e: Evidence) {
  return (
    e.qualified &&
    e.id.trim() &&
    e.evaluator &&
    e.evaluator === repairEvaluator.id &&
    e.report.trim() &&
    e.limitations.trim() &&
    Number.isSafeInteger(e.feasibility.pairedShots) &&
    e.feasibility.pairedShots >= 5 &&
    e.feasibility.recommended &&
    [e.cost.directSeconds, e.cost.twoPassSeconds].every(
      (s) => Number.isFinite(s) && s > 0,
    ) &&
    e.cost.twoPassSeconds < e.cost.directSeconds &&
    e.promptOnly.reviewer.trim() &&
    e.promptOnly.passed &&
    e.promptOnly.interventions === 0 &&
    calibrated(e.wrongCases.picture) &&
    calibrated(e.wrongCases.sound)
  );
}
export function availability(): Availability {
  const qualified = results
    .filter(eligible)
    .map(({ id, profile, draft, final }) => ({ id, profile, draft, final }));
  return { qualified, reason: qualified.length ? undefined : unqualified };
}
