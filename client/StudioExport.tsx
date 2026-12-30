import { useState } from "react";
import { api } from "./api.ts";
import type { Character, Setting } from "../shared/studio-library.ts";
import { GalleryImage } from "./ImageEditor.tsx";

export function StudioExport() {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState("all");
  const [ids, setIds] = useState<string[]>([]);
  const [items, setItems] = useState<(Character | Setting)[]>([]);
  async function choose(value: string) {
    setScope(value);
    setError("");
    if (value !== "selection") return;
    setItems([]);
    setIds([]);
    setBusy(true);
    try {
      const [people, places] = await Promise.all([
        api<Character[]>("/api/characters"),
        api<Setting[]>("/api/settings"),
      ]);
      setItems([...people, ...places]);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function download() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/studio-export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope,
          ids: scope === "selection" ? ids : undefined,
        }),
      });
      if (!response.ok) throw Error((await response.json()).error);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = "studio-library.zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        Export library
      </button>
      {open && (
        <fieldset disabled={busy}>
          <legend>Library backup</legend>
          <label>
            Export scope
            <select value={scope} onChange={(e) => choose(e.target.value)}>
              <option value="all">Entire collection</option>
              <option value="characters">Characters only</option>
              <option value="settings">Settings only</option>
              <option value="selection">Choose individual entries</option>
            </select>
          </label>
          {scope === "selection" && (
            <div className="archive-selection">
              {items.map((item) => (
                <label key={item.id}>
                  <input
                    type="checkbox"
                    checked={ids.includes(item.id)}
                    onChange={(e) =>
                      setIds(
                        e.target.checked
                          ? [...ids, item.id]
                          : ids.filter((id) => id !== item.id),
                      )
                    }
                  />
                  <GalleryImage images={item.images} name={item.name} />
                  <span>
                    {item.name}
                    <small>
                      {"appearance" in item ? "Character" : "Setting"} ·{" "}
                      {item.id.slice(0, 8)}
                    </small>
                  </span>
                </label>
              ))}
              {!busy && !items.length && !error && <p>No entries available.</p>}
            </div>
          )}
          <p>
            Includes all saved versions, even removed images and recordings.
            Films stay private.
          </p>
          <button
            type="button"
            disabled={scope === "selection" && !ids.length}
            onClick={download}
          >
            {busy ? "Preparing…" : "Download ZIP"}
          </button>
          {error && <p role="alert">{error}</p>}
        </fieldset>
      )}
    </>
  );
}
