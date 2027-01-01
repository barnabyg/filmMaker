import {
  preferredView,
  shotSetting,
  type FilmSetting,
} from "../shared/film-settings.ts";
import { shotMembers } from "../shared/cast.ts";
import { useId } from "react";
import type {
  CastMember,
  Shot,
  ShotCastMember,
  Brief,
} from "../shared/storyboard.ts";

const labels = {
  position: "Position",
  action: "Action",
  costume: "Costume at shot start",
};

export function ShotCast({
  members,
  shot,
  update,
  referenceName,
  brief,
  updateBrief,
}: {
  brief: Brief;
  updateBrief: (brief: Brief) => void;
  members: CastMember[];
  shot: Shot;
  update: (changes: Partial<Shot>) => void;
  referenceName: (id: string) => string | undefined;
}) {
  members = shotMembers(members, shot);
  const cue = useId();
  const cast = shot.cast ?? [];
  const visible = members.filter((m) =>
    cast.some((link) => link.memberId === m.id),
  );
  return (
    <fieldset className="shot-fields" disabled={shot.locked}>
      <legend>Visible cast · {cast.length}</legend>
      <div className="board-actions">
        {members.map(({ id, name, defaultPortraitId }) => {
          const link = cast.find((entry) => entry.memberId === id);
          const portrait = link?.portraitId ?? defaultPortraitId;
          return (
            <label key={id}>
              <input
                type="checkbox"
                aria-label={`Show ${name}`}
                checked={!!link}
                onChange={(e) =>
                  update({
                    cast: e.target.checked
                      ? [...cast, { memberId: id }]
                      : cast.filter((link) => link.memberId !== id),
                  })
                }
              />
              Show {name}
              {link && (
                <small>
                  {" "}
                  ·{" "}
                  {link.textOnly || !portrait
                    ? "Text only"
                    : (referenceName(portrait) ?? "Missing portrait")}
                </small>
              )}
            </label>
          );
        })}
      </div>
      {cast.length > 0 && (
        <label>
          Principal person
          <select
            aria-label="Principal person"
            value={cast.find((link) => link.principal)?.memberId ?? ""}
            onChange={(e) =>
              update({
                cast: cast.map((link) => ({
                  ...link,
                  principal: link.memberId === e.target.value || undefined,
                })),
              })
            }
          >
            <option value="">None</option>
            {visible.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {visible.map((member) => {
        const { name, id, defaultPortraitId } = member;
        const link = cast.find((l) => l.memberId === id);
        if (!link) return null;
        const change = (fields: Partial<ShotCastMember>) =>
          update({
            cast: cast.map((l) => (l === link ? { ...l, ...fields } : l)),
          });
        return (
          <fieldset key={id} className="shot-fields">
            <legend>{name}</legend>
            {member.appearance && (
              <small>Fixed appearance · {member.appearance}</small>
            )}
            {(["position", "action", "costume"] as const).map((field) => (
              <label key={field}>
                {labels[field]}
                <input
                  aria-label={`${name} ${field}`}
                  maxLength={12000}
                  value={link[field] ?? ""}
                  placeholder={field === "costume" ? member.costume : undefined}
                  onChange={(e) =>
                    change({ [field]: e.target.value || undefined })
                  }
                />
              </label>
            ))}
            <label>
              Portrait
              <select
                disabled={link.textOnly}
                aria-label={`${name} portrait`}
                value={link.portraitId ?? ""}
                onChange={(e) =>
                  change({ portraitId: e.target.value || undefined })
                }
              >
                <option value="">
                  Default ·{" "}
                  {defaultPortraitId
                    ? (referenceName(defaultPortraitId) ?? "Missing portrait")
                    : "None"}
                </option>
                {member.portraitIds.map((p) => (
                  <option key={p} value={p}>
                    {referenceName(p) ?? "Missing portrait"}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                aria-label={`${name} text only`}
                checked={!!link.textOnly}
                onChange={(e) =>
                  change({ textOnly: e.target.checked || undefined })
                }
              />
              Text only · omit portrait
            </label>
          </fieldset>
        );
      })}
      {brief.performances?.map(
        (line, i) =>
          line.shotId === shot.id && (
            <div key={JSON.stringify([i, line.text])}>
              <label>
                {line.offScreen ? "Off-screen speaker" : "Speaker"} ·{" "}
                {line.text}
                <select
                  aria-describedby={cue + i}
                  value={line.memberId ?? ""}
                  onChange={(e) =>
                    updateBrief({
                      ...brief,
                      performances: brief.performances?.map((p) =>
                        p === line
                          ? { ...p, memberId: e.target.value || undefined }
                          : p,
                      ),
                    })
                  }
                >
                  <option value="">Unlinked · {line.speaker}</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <small id={cue + i}>
                Planned cue · {line.speaker} (S{line.voice}). Link a person to
                use their H3 voice reference. The prompt keeps this speaker cue.
              </small>
            </div>
          ),
      )}
    </fieldset>
  );
}

export function ShotSetting({
  settings,
  shot,
  update,
}: {
  settings?: FilmSetting[];
  shot: Shot;
  update: (changes: Partial<Shot>) => void;
}) {
  if (!settings?.length) return null;
  const selected = shotSetting(settings, shot);
  const views = selected?.setting.views ?? [];
  return (
    <fieldset className="shot-fields" disabled={shot.locked}>
      <label>
        Shot Setting
        <select
          aria-label="Shot Setting"
          value={shot.settingId ?? ""}
          onChange={(e) =>
            update({
              settingId: e.target.value || undefined,
              viewId: undefined,
            })
          }
        >
          <option value="">None</option>
          {settings.map((item) => (
            <option key={item.id} value={item.id}>
              {item.setting.name}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <>
          <small>
            {[selected.setting.layout, selected.setting.features]
              .filter(Boolean)
              .join(" · ")}
          </small>
          <label>
            Shot view
            <select
              aria-label="Shot view"
              value={shot.viewId === null ? "text" : (shot.viewId ?? "")}
              onChange={(e) =>
                update({
                  viewId:
                    e.target.value === "text"
                      ? null
                      : e.target.value || undefined,
                })
              }
            >
              <option value="">
                Film preference ·{" "}
                {views.find((v) => v.id === preferredView(selected))
                  ?.description ?? "Text only"}
              </option>
              <option value="text">Text only</option>
              {views.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.description}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </fieldset>
  );
}
