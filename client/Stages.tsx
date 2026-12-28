import type { Cut } from "../shared/film.ts";
import type { ProjectSummary } from "../shared/types.ts";
import { useRef, useState } from "react";
import "./stages.css";

const stages = ["Brief", "Storyboard", "Generate", "Review & export"] as const;
const labels = {
  Brief: "Create",
  Storyboard: "Storyboard",
  Generate: "Render",
  "Review & export": "Review & export",
};
type Stage = (typeof stages)[number];
const destinations: Record<ProjectSummary["resume"], Stage> = {
  setup: "Brief",
  storyboard: "Storyboard",
  render: "Generate",
  review: "Review & export",
};
export function useStages(resume: ProjectSummary["resume"] = "setup") {
  const [selected = destinations[resume], select] = useState<Stage>();
  const [testing, setTesting] = useState(false);
  const [cut, setCut] = useState<Cut>();
  const [jobStatus, setJobStatus] = useState("");
  const [librarySlot, setLibrarySlot] = useState<HTMLDivElement | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  function navigate(next: Stage) {
    select(next);
    setTesting(false);
  }
  function toggleTest() {
    select(selected);
    setTesting(!testing);
    if (testing) trigger.current?.focus();
  }
  return {
    stage: testing ? ("Standalone test render" as const) : selected,
    navigate,
    cut,
    setCut,
    jobStatus,
    setJobStatus,
    librarySlot,
    header: (
      <>
        <nav aria-label="Project stages">
          {stages.map((name) => (
            <button
              key={name}
              type="button"
              aria-label={labels[name]}
              aria-describedby={name === "Generate" ? "film-status" : undefined}
              aria-current={!testing && selected === name ? "step" : undefined}
              onClick={() => navigate(name)}
            >
              {labels[name]}
              {name === "Review & export" && cut && !jobStatus && (
                <small aria-hidden="true">Cut ready</small>
              )}
            </button>
          ))}
        </nav>
        <div className="library-slot" ref={setLibrarySlot} />
        <button
          type="button"
          ref={trigger}
          aria-pressed={testing}
          onClick={toggleTest}
        >
          Test render
        </button>
      </>
    ),
    back: (
      <button type="button" onClick={toggleTest}>
        Back to {labels[selected]}
      </button>
    ),
  };
}
export type Navigation = Pick<
  ReturnType<typeof useStages>,
  "stage" | "navigate" | "cut" | "setCut" | "setJobStatus" | "librarySlot"
>;
