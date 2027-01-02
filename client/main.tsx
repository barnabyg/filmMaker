import { Settings } from "./Settings.tsx";
import { Characters } from "./Characters.tsx";
import { ConfigurationPage } from "./ConfigurationPage.tsx";
import { createRoot } from "react-dom/client";
import { useEffect, useState, useRef } from "react";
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
import "./projects.css";

function ProjectStill({ project }: { project: ProjectSummary }) {
  const [failedTake, setFailedTake] = useState(false);
  const [failedImage, setFailedImage] = useState(false);
  const label = `Still from ${project.name}`;
  if (project.takeId && !failedTake)
    return (
      <video
        aria-label={label}
        muted
        playsInline
        preload="metadata"
        src={`/api/takes/${project.takeId}/media#t=0.01`}
        onError={() => setFailedTake(true)}
      />
    );
  if (project.imageId && !failedImage)
    return (
      <img
        loading="lazy"
        alt={label}
        src={`/api/projects/${project.id}/images/${project.imageId}`}
        onError={() => setFailedImage(true)}
      />
    );
  return <span>No preview</span>;
}
function ProjectMenu({
  name,
  disabled,
  remove,
}: {
  name: string;
  disabled: boolean;
  remove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  function leaveMenu(e: React.FocusEvent<HTMLButtonElement>) {
    if (!e.currentTarget.parentElement?.contains(e.relatedTarget))
      setOpen(false);
  }
  function escapeMenu(e: React.KeyboardEvent) {
    if (e.key === "Escape" && open) close();
  }
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  return (
    <div className="project-menu">
      <button
        type="button"
        ref={trigger}
        onKeyDown={escapeMenu}
        onBlur={leaveMenu}
        aria-label={`Project menu ${name}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Menu ▾
      </button>
      {open && (
        <button
          type="button"
          disabled={disabled}
          onKeyDown={escapeMenu}
          onBlur={leaveMenu}
          aria-label={`Delete project ${name}`}
          onClick={() => {
            close();
            remove();
          }}
        >
          Delete project
        </button>
      )}
    </div>
  );
}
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
            <div className="projects-dashboard">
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
                <h2>New project</h2>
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
                {error && <p role="alert">{error}</p>}
              </form>
              <section aria-labelledby="recent">
                <h2 id="recent">Recent films</h2>
                {projects.length === 0 && (
                  <p>No films yet. Create your first project to get started.</p>
                )}
                <ul>
                  {projects.map((p) => (
                    <li key={p.id}>
                      <a
                        href={`?project=${p.id}`}
                        aria-label={`Resume ${p.name}`}
                      >
                        <div className="project-still">
                          <ProjectStill project={p} />
                        </div>
                        <strong>{p.name}</strong>
                        <small>{p.status}</small>
                        <span>Resume →</span>
                      </a>
                      <ProjectMenu
                        name={p.name}
                        disabled={deleting}
                        remove={() => removeProject(p)}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </>
        )}
        {error && (project || location.pathname !== "/") && (
          <p role="alert">{error}</p>
        )}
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
