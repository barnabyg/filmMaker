import { ConfigurationPage } from "./ConfigurationPage.tsx";
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import type { Project } from "../shared/types.ts";
import { api } from "./api.ts";
import { clearProjectDrafts } from "./storyboard-draft.ts";
import "./style.css";
import { useProjectTakes } from "./useProjectTakes.ts";
import { useProjectImages } from "./ImagePicker.tsx";
import { ShotStudio } from "./ShotStudio.tsx";
import { Storyboard } from "./Storyboard.tsx";
import { GpuNotice, useGpuActivity } from "./GpuActivity.tsx";
import { PlannerStatus } from "./PlannerStatus.tsx";
import { useStages } from "./Stages.tsx";
function App() {
  const [projects, setProjects] = useState<Project[]>([]),
    [name, setName] = useState(""),
    [deleting, setDeleting] = useState(false),
    [error, setError] = useState("");
  async function removeProject({ id, name }: Project) {
    if (
      !window.confirm(
        `Permanently delete “${name}” and its storyboard, images, takes and exported films from this library? This cannot be undone.`,
      )
    )
      return;
    setDeleting(true);
    setError("");
    try {
      const { pending } = await api<{ pending: boolean }>(
        `/api/projects/${id}/delete`,
        { id },
      );
      setProjects((current) => current.filter((p) => p.id !== id));
      if (pending)
        setError(
          "Project deleted. Close any open media files and restart the studio to retry removing the remaining files.",
        );
      clearProjectDrafts(id);
    } catch (e) {
      setError(String(e));
    } finally {
      setDeleting(false);
    }
  }
  useEffect(() => {
    api<Project[]>("/api/projects")
      .then(setProjects)
      .catch((e) => setError(e.message));
  }, []);
  const project = projects.find(
    (p) => p.id === new URLSearchParams(location.search).get("project"),
  );
  const inProject = project && location.pathname !== "/configuration";
  const takeState = useProjectTakes(project?.id, setError);
  const { header, back, ...navigation } = useStages();
  const activity = useGpuActivity();
  const assets = useProjectImages(project?.id, setError, takeState.takes);
  return (
    <>
      <header>
        <a href="/">filmMaker</a>
        {inProject && (
          <h1 className="project-title" title={project.name}>
            {project.name}
          </h1>
        )}
        {inProject && header}
        {!inProject && location.pathname !== "/configuration" && (
          <PlannerStatus phase={activity.phase} />
        )}
        <a className="settings-link" href="/configuration">
          Configuration
        </a>
      </header>
      <main className={inProject ? "project-studio" : undefined}>
        {location.pathname === "/configuration" ? (
          <ConfigurationPage />
        ) : project ? (
          <Storyboard
            navigation={navigation}
            gpu={
              <>
                <GpuNotice activity={activity} />
                {navigation.stage !== "Generate" && (
                  <PlannerStatus phase={activity.phase} />
                )}
              </>
            }
            projectId={project.id}
            projectName={project.name}
            takes={takeState.takes}
            assets={assets}
          >
            {(projectWorkflow) => (
              <section
                hidden={navigation.stage !== "Standalone test render"}
                className="take-workbench"
              >
                {back}
                <p>
                  Try a prompt and save the result as a separate project take.
                </p>
                <ShotStudio
                  projectWorkflow={projectWorkflow}
                  project={project}
                  assets={assets}
                  {...takeState}
                  unloadingTake={
                    activity.phase === "unloading" ? activity.takeId : undefined
                  }
                />
              </section>
            )}
          </Storyboard>
        ) : (
          <>
            <h1>Projects</h1>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const project = await api<Project>("/api/projects", { name });
                  location.assign(`?project=${project.id}`);
                } catch (e) {
                  setError(String(e));
                }
              }}
            >
              <label>
                Project name
                <input
                  required
                  maxLength={200}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <button type="submit">Create project</button>
            </form>
            <ul className="project-list">
              {projects.map((p) => (
                <li key={p.id}>
                  <a href={`?project=${p.id}`}>{p.name}</a>
                  <button
                    type="button"
                    aria-label={`Delete project ${p.name}`}
                    disabled={deleting}
                    onClick={() => removeProject(p)}
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </main>
    </>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
