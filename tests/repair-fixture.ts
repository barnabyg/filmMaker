import { repairEvaluator, type Assessment } from "../server/repair-review.ts";
const reviews: Assessment[] | Record<"draft" | "final", Assessment[]> =
  JSON.parse(process.env.REVIEWS ?? "[]");
repairEvaluator.evaluate = async ({ run, cut }) => {
  const pass = cut.pass ?? "final";
  const assessment = Array.isArray(reviews)
    ? reviews[run.decisions.length]
    : reviews[pass]?.[run.decisions.filter((d) => d.pass === pass).length];
  return (
    assessment ?? { status: "uncertain", reason: "No fixture assessment." }
  );
};
