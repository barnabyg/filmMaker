import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import type { Project } from "../shared/types.ts";
import { api } from "./api.ts";
import "./style.css";
import { ShotStudio } from "./ShotStudio.tsx";
import { FilmStudio } from "./FilmStudio.tsx";
import { Storyboard } from "./Storyboard.tsx";
function App() {
  const [projects, setProjects] = useState<Project[]>([]),
    [name, setName] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    api<Project[]>("/api/projects")
      .then(setProjects)
      .catch((e) => setError(e.message));
  }, []);
  const project = projects.find(
    (p) => p.id === new URLSearchParams(location.search).get("project"),
  );
  return (
    <>
      <header>
        <a href="/">filmMaker</a>
      </header>
      <main>
        {project ? (
          <>
            <ShotStudio project={project} />
            <Storyboard
              projectId={project.id}
              renderFooter={(revision, dirty) => (
                <FilmStudio
                  project={project}
                  revision={revision}
                  dirty={dirty}
                />
              )}
            />
          </>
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
            <ul>
              {projects.map((p) => (
                <li key={p.id}>
                  <a href={`?project=${p.id}`}>{p.name}</a>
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
