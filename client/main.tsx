import { Settings } from "./Settings.tsx";
import { Characters } from "./Characters.tsx";
import { ConfigurationPage } from "./ConfigurationPage.tsx";
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import type { Project, ProjectSummary } from "../shared/types.ts";
import { api } from "./api.ts";
import { clearProjectDrafts } from "./storyboard-draft.ts";
import "./style.css";
import { useProjectTakes } from "./useProjectTakes.ts";
import { useProjectImages } from "./ImagePicker.tsx";
import { ShotStudio } from "./ShotStudio.tsx";
import { Storyboard } from "./Storyboard.tsx";
import { ActivityProvider, StudioStatus } from "./StudioStatus.tsx";
import { useStages } from "./Stages.tsx";
import "./desktop.css";
import "./workspace.css";
function App() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]),
    [name, setName] = useState(""),
    [fullTakes, setFullTakes] = useState(true),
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
    api<ProjectSummary[]>("/api/projects")
      .then(setProjects)
      .catch((e) => setError(e.message));
  }, []);
  const project = projects.find(
    (p) => p.id === new URLSearchParams(location.search).get("project"),
  );
  const inProject = project && location.pathname === "/";
  const takeState = useProjectTakes(project?.id, setError);
  const { header, setStudioSlot, back, jobStatus, ...navigation } = useStages(
    project?.resume,
  );
  const [operation, setOperation] = useState("");
  const [statusBar, setStatusBar] = useState<HTMLElement | null>(null);
  const assets = useProjectImages(project?.id, takeState.takes);
  return (
    <>
      <header>
        <a href="/">
          filmMaker
          {inProject && <span className="projects-link"> · Projects</span>}
        </a>
        {inProject && (
          <div className="film-nav">
            <h1 className="project-title" title={project.name}>
              {project.name}
            </h1>
            {header}
          </div>
        )}
        {inProject ? (
          <div className="studio-links" ref={setStudioSlot} />
        ) : (
          <>
            <a href="/characters">Characters</a>
            <a
              href="/settings"
              aria-label="Settings"
              aria-description="Film places"
            >
              Settings · Places
            </a>
          </>
        )}
        <a className="settings-link" href="/configuration">
          Configuration
        </a>
      </header>
      <main className={inProject ? "project-studio" : undefined}>
        {location.pathname === "/configuration" ? (
          <ConfigurationPage />
        ) : location.pathname === "/characters" ? (
          <Characters />
        ) : location.pathname === "/settings" ? (
          <Settings />
        ) : project ? (
          <Storyboard
            statusBar={statusBar}
            navigation={navigation}
            onOperation={setOperation}
            projectId={project.id}
            projectName={project.name}
            takes={takeState.takes}
            assets={assets}
          >
            {(assets, cast, projectWorkflow) => (
              <section
                hidden={navigation.stage !== "Standalone test render"}
                className="take-workbench"
              >
                {back}
                <p>
                  Try a prompt and save the result as a separate project take.
                </p>
                <ShotStudio
                  cast={cast}
                  projectWorkflow={projectWorkflow}
                  project={project}
                  assets={assets}
                  {...takeState}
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
                  const project = await api<Project>("/api/projects", {
                    name,
                    fullTakes,
                  });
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
              <label>
                <input
                  type="checkbox"
                  checked={fullTakes}
                  onChange={(e) => setFullTakes(e.target.checked)}
                />
                Full H3 takes and 5-second Wan shots
              </label>
              <button type="submit">Create project</button>
            </form>
            <ul className="project-list">
              {projects.map((p) => (
                <li key={p.id}>
                  <div>
                    <a href={`?project=${p.id}`}>{p.name}</a>
                    <div>
                      <small>{p.status}</small>
                    </div>
                  </div>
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
      <StudioStatus
        statusRef={setStatusBar}
        job={jobStatus}
        operation={operation}
        onJob={() => navigation.navigate("Generate")}
      />
    </>
  );
}
const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <ActivityProvider>
      <App />
    </ActivityProvider>,
  );
