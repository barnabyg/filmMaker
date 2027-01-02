import type { Cut } from "../shared/film.ts";
import type { ProjectSummary } from "../shared/types.ts";
import { useEffect, useRef, useState } from "react";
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
  const [studioSlot, setStudioSlot] = useState<HTMLDivElement | null>(null);
  const [librarySlot, setLibrarySlot] = useState<HTMLDivElement | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const visit = useRef(0);
  useEffect(() => {
    function restore(event: PopStateEvent) {
      const stage = event.state?.filmStage;
      if (!stages.includes(stage)) return;
      visit.current++;
      select(stage);
      setTesting(!!event.state.testing);
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  function record(next: Stage, test = false) {
    history.replaceState({ filmStage: selected, testing }, "");
    history.pushState({ filmStage: next, testing: test }, "");
  }
  const submittedFrom = visit.current;
  function navigateIfUnchanged(next: Stage) {
    if (submittedFrom === visit.current) navigate(next);
  }
  function navigate(next: Stage) {
    // Reselecting the current stage can skip a render and reuse its callbacks.
    if (testing || next !== selected) {
      record(next);
      visit.current++;
    }
    select(next);
    setTesting(false);
  }
  function toggleTest() {
    record(selected, !testing);
    visit.current++;
    select(selected);
    setTesting(!testing);
    if (testing) trigger.current?.focus();
  }
  return {
    stage: testing ? ("Standalone test render" as const) : selected,
    navigate,
    navigateIfUnchanged,
    cut,
    setCut,
    jobStatus,
    setJobStatus,
    studioSlot,
    setStudioSlot,
    librarySlot,
    header: (
      <>
        <nav aria-label="Project stages">
          {stages.map((name, index) => (
            <button
              key={name}
              type="button"
              aria-label={labels[name]}
              aria-describedby={name === "Generate" ? "film-status" : undefined}
              aria-current={!testing && selected === name ? "step" : undefined}
              onKeyDown={(event) => {
                if (event.altKey || event.ctrlKey || event.metaKey) return;
                const target = {
                  ArrowRight: (index + 1) % stages.length,
                  ArrowLeft: (index + stages.length - 1) % stages.length,
                  Home: 0,
                  End: stages.length - 1,
                }[event.key];
                if (typeof target !== "number") return;
                event.preventDefault();
                event.currentTarget.parentElement
                  ?.querySelectorAll("button")
                  [target]?.focus();
              }}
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
  | "stage"
  | "navigate"
  | "navigateIfUnchanged"
  | "cut"
  | "setCut"
  | "setJobStatus"
  | "studioSlot"
  | "librarySlot"
>;
