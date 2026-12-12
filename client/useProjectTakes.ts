import { useState, useEffect } from "react";
import type { Take } from "../shared/types.ts";
import { api } from "./api.ts";
export function useProjectTakes(
  projectId: string | undefined,
  setError: (s: string) => void,
) {
  const [takes, setTakes] = useState<Take[]>([]);
  const endpoint = projectId ? `/api/projects/${projectId}/takes` : "";
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const latest = await api<Take[]>(endpoint);
        if (active) setTakes(latest);
      } catch (error) {
        if (active) setError(String(error));
      } finally {
        if (active) timer = setTimeout(refresh, 900);
      }
    }
    if (!endpoint) return;
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [endpoint, setError]);

  return { takes, setTakes };
}
