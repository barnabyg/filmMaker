import { useState, useEffect, useCallback } from "react";
import type { Shot } from "../shared/storyboard.ts";
import type { Take } from "../shared/types.ts";
import { OpeningControls, LoraControls } from "./OpeningControls.tsx";
import { api } from "./api.ts";

export function OpeningTransition({
  projectId,
  shot,
  earlier,
  update,
  onError,
}: {
  projectId: string;
  shot: Shot;
  earlier: Shot[];
  update: (changes: Partial<Shot>) => void;
  onError: (error: string) => void;
}) {
  const link = shot.continuation;
  const [takes, setTakes] = useState<Take[]>([]);
  const sourceShotId = link?.shotId;
  const refreshTakes = useCallback(() => {
    void api<Take[]>(`/api/projects/${projectId}/takes`)
      .then(setTakes)
      .catch((e) => onError(String(e)));
  }, [projectId, onError]);
  useEffect(() => {
    if (sourceShotId) refreshTakes();
  }, [sourceShotId, refreshTakes]);
  const strength = shot.loraStrength === undefined ? 1 : shot.loraStrength;
  return (
    <>
      <label>
        Transition
        <select
          value={link ? "continue" : "cut"}
          onChange={(e) =>
            update({
              continuation:
                e.target.value === "cut"
                  ? undefined
                  : {
                      shotId: earlier[earlier.length - 1].id,
                      frame: "cut-end",
                    },
            })
          }
        >
          <option value="cut">Cut</option>
          {(earlier.length > 0 || link) && (
            <option value="continue">Continue from a frame</option>
          )}
        </select>
      </label>
      {link ? (
        <>
          <label>
            Source shot
            <select
              value={link.shotId}
              onChange={(e) =>
                update({
                  continuation: { shotId: e.target.value, frame: "cut-end" },
                })
              }
            >
              {!earlier.some((s) => s.id === link.shotId) && (
                <option value={link.shotId}>
                  Source shot must appear earlier
                </option>
              )}
              {earlier.map((s, i) => (
                <option key={s.id} value={s.id}>
                  {i + 1}. {s.action || s.prompt || "Untitled shot"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Source take
            <select
              value={link.takeId ?? ""}
              onFocus={refreshTakes}
              onChange={(e) =>
                update({
                  continuation: {
                    ...link,
                    takeId: e.target.value || undefined,
                  },
                })
              }
            >
              <option value="">Take selected for this cut</option>
              {takes
                .filter((t) => t.status === "ready" && t.shotId === link.shotId)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.id} · seed {t.seed}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Source frame
            <select
              value={link.frame === "cut-end" ? "cut-end" : "exact"}
              onChange={(e) =>
                update({
                  continuation: {
                    ...link,
                    frame: e.target.value === "cut-end" ? "cut-end" : 0,
                  },
                })
              }
            >
              <option value="cut-end">Last frame of source cut</option>
              <option value="exact">Exact source frame</option>
            </select>
          </label>
          {typeof link.frame === "number" && (
            <label>
              Source frame number (from 0)
              <input
                type="number"
                min={0}
                step={1}
                value={link.frame}
                onChange={(e) =>
                  update({
                    continuation: { ...link, frame: Number(e.target.value) },
                  })
                }
              />
            </label>
          )}
          <LoraControls
            strength={strength}
            onStrength={(value) => update({ loraStrength: value })}
          />
        </>
      ) : (
        <OpeningControls
          projectId={projectId}
          selected={shot.openingImageId ?? ""}
          onSelect={(id) => update({ openingImageId: id || undefined })}
          strength={strength}
          onStrength={(value) => update({ loraStrength: value })}
          onError={onError}
        />
      )}
    </>
  );
}
