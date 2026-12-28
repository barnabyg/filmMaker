import type { Cut } from "../shared/film.ts";
import { useRef, useState } from "react";
import "./stages.css";

const stages = ["Brief", "Storyboard", "Generate", "Review & export"] as const;
type Stage = (typeof stages)[number];
export function useStages() {
  const [selected, select] = useState<Stage>("Storyboard");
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
              aria-label={name}
              aria-describedby={name === "Generate" ? "film-status" : undefined}
              aria-current={!testing && selected === name ? "step" : undefined}
              onClick={() => navigate(name)}
            >
              {name}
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
          Standalone test render
        </button>
      </>
    ),
    back: (
      <button type="button" onClick={toggleTest}>
        Back to {selected}
      </button>
    ),
  };
}
export type Navigation = Pick<
  ReturnType<typeof useStages>,
  "stage" | "navigate" | "cut" | "setCut" | "setJobStatus" | "librarySlot"
>;
