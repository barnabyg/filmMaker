import { changedPortraits } from "../shared/character-pin.ts";
import { useRef, useState } from "react";
import { api } from "./api.ts";
import type { Character, Setting } from "../shared/studio-library.ts";
import type { CastMember, Storyboard } from "../shared/storyboard.ts";
import type { PinnedImage } from "../shared/film-media.ts";
import type { FilmSetting } from "../shared/film-settings.ts";
import type { useProjectImages } from "./ImagePicker.tsx";
import { castIssue, freezeCast } from "../shared/cast.ts";

function replacement(
  previous: PinnedImage[],
  next: PinnedImage[],
  id?: string,
) {
  const source = previous.find((p) => p.id === id);
  return next.find((p) => p.studioId === source?.studioId)?.id ?? id;
}

function changes(
  previous: PinnedImage[],
  defaultId: string | undefined,
  latest: Character | Setting,
) {
  const oldDefault = previous.find((p) => p.id === defaultId);
  const nextDefault = latest.images.items.find(
    (p) => p.id === latest.images.defaultId,
  );
  const notes: string[] = [];
  if (oldDefault?.studioId !== nextDefault?.id)
    notes.push(
      "Default · " +
        (oldDefault?.description ?? "None") +
        " → " +
        (nextDefault?.description ?? "None"),
    );
  for (const item of latest.images.items) {
    const before = previous.find((p) => p.studioId === item.id);
    if (item.removed) {
      if (before)
        notes.push(
          `${before.description} removed · assigned copies stay pinned`,
        );
    } else if (!before) notes.push(`Added ${item.description}`);
    else if (before.revisionId !== item.versions.at(-1)?.revisionId)
      notes.push(`${before.description} → ${item.description} (new version)`);
  }
  return notes;
}

type Props = {
  board: Storyboard;
  projectId: string;
  edit: (board: Storyboard) => void;
  assets: ReturnType<typeof useProjectImages>;
} & (
  | { member: CastMember; latest: Character }
  | { selection: FilmSetting; latest: Setting }
);

export function StudioUpdate(props: Props) {
  const { board, projectId, edit, assets, latest } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [replace, setReplace] = useState(false);
  const member = "member" in props ? props.member : undefined;
  const selection = "selection" in props ? props.selection : undefined;
  const pin = member?.character ?? selection?.setting;
  if (!pin) return null;
  const voice = "voice" in latest ? latest.voice : undefined;
  const audio = member?.character?.voice?.revisionId !== voice?.revisionId;
  const visuals =
    pin.revisionId !== latest.revisionId &&
    (!audio ||
      ("portraits" in pin &&
        "appearance" in latest &&
        changedPortraits(pin, latest)));
  if (!visuals && !audio) return null;
  const notes = changes(
    "portraits" in pin ? pin.portraits : pin.views,
    "portraits" in pin ? pin.defaultPortraitId : pin.defaultViewId,
    latest,
  );
  for (const [key, label] of Object.entries({
    name: "Name",
    appearance: "Appearance",
    costume: "Costume",
    layout: "Layout",
    features: "Features",
    notes: "Notes",
  })) {
    const before = Reflect.get(pin, key),
      after = Reflect.get(latest, key);
    if (before !== after)
      notes.push(`${label} · ${before || "None"} → ${after || "None"}`);
  }
  if (audio)
    notes.push(
      "Voice · " +
        (member?.character?.voice?.recording?.filename ?? "None") +
        " → " +
        (voice?.recording?.filename ?? "None") +
        " (new version)",
    );
  const overrides: string[] = [];
  if (member?.character) {
    for (const field of ["name", "appearance", "costume"] as const)
      if (member[field] !== member.character[field]) overrides.push(field);
    if (
      member.portraitOverride ||
      member.defaultPortraitId !== member.character.defaultPortraitId
    )
      overrides.push("portrait");
    if (
      member.voiceOverride ||
      member.voiceReference?.id !== member.character.voiceReference?.id
    )
      overrides.push("voice");
  }
  if (selection?.preferredViewId !== undefined)
    overrides.push("preferred view");
  const uses = board.shots.flatMap((shot, i) => {
    const roles = [];
    if (member && shot.cast?.some((l) => l.memberId === member.id))
      roles.push("visible");
    if (
      member &&
      board.brief.performances?.some(
        (p) => p.memberId === member.id && p.shotId === shot.id,
      )
    )
      roles.push("dialogue");
    if (selection && shot.settingId === selection.id) roles.push("Setting");
    if (!roles.length) return [];
    const link = shot.cast?.find((l) => l.memberId === member?.id);
    if (link?.textOnly || (selection && shot.viewId === null))
      roles.push("text only");
    if (link?.costume) roles.push("shot costume");
    if (link?.portraitId) roles.push("shot portrait");
    if (selection && shot.viewId) roles.push("shot view");
    return [
      "Shot " +
        (i + 1) +
        " · " +
        roles.join(", ") +
        (shot.locked ? " · locked, unchanged" : ""),
    ];
  });

  async function apply(update: "voice" | "portraits" | "both" | "setting") {
    setBusy(true);
    setError("");
    try {
      const current = { id: latest.id, revisionId: latest.revisionId };
      if (member?.character) {
        const old = member.character;
        const retain = [
          member.defaultPortraitId,
          ...board.shots.flatMap(
            (s) =>
              s.cast
                ?.filter((l) => l.memberId === member.id)
                .map((l) => l.portraitId) ?? [],
          ),
        ];
        const result = await api<CastMember>(
          `/api/projects/${projectId}/cast`,
          { ...current, pinId: old.pinId, update, retain },
        );
        const next = result.character;
        if (!next) throw new Error("Choose a Character.");
        const portrait = (id?: string) =>
          replacement(old.portraits, next.portraits, id);
        const keepPortrait =
          update === "voice" ||
          (!replace &&
            (member.portraitOverride ||
              member.defaultPortraitId !== old.defaultPortraitId ||
              !!old.portraits.find(
                (p) =>
                  p.id === member.defaultPortraitId &&
                  latest.images.items.some(
                    (v) => v.id === p.studioId && v.removed,
                  ),
              )));
        const keepVoice =
          update === "portraits" ||
          (!replace &&
            (member.voiceOverride ||
              member.voiceReference?.id !== old.voiceReference?.id));
        const detail = (field: "name" | "appearance" | "costume") =>
          update === "voice" || (!replace && member[field] !== old[field])
            ? member[field]
            : next[field];
        const updated: CastMember = {
          ...member,
          character: next,
          name: detail("name"),
          appearance: detail("appearance"),
          costume: detail("costume"),
          portraitIds: result.portraitIds,
          defaultPortraitId: keepPortrait
            ? portrait(member.defaultPortraitId)
            : next.defaultPortraitId,
          portraitOverride: keepPortrait ? member.portraitOverride : undefined,
          voiceReference: keepVoice
            ? member.voiceReference
            : next.voiceReference,
          voiceOverride: keepVoice ? member.voiceOverride : undefined,
        };
        const cast = board.cast?.map((m) => (m.id === member.id ? updated : m));
        const issue = castIssue(cast ?? []);
        if (issue) throw new Error(issue);
        next.portraits.forEach(assets.onImport);
        edit({
          ...board,
          cast,
          shots: board.shots.map((s) =>
            s.locked
              ? { ...s, frozenCast: freezeCast(board, s, cast ?? []) }
              : {
                  ...s,
                  cast: s.cast?.map((l) =>
                    l.memberId === member.id
                      ? { ...l, portraitId: portrait(l.portraitId) }
                      : l,
                  ),
                },
          ),
        });
      }
      if (selection) {
        const { setting: old, preferredViewId } = selection;
        const assigned = board.shots.filter(
          (s) => s.settingId === selection.id,
        );
        const retain = [
          preferredViewId,
          old.defaultViewId,
          ...assigned.map((s) => s.viewId),
        ];
        const result = await api<FilmSetting>(
          `/api/projects/${projectId}/settings`,
          {
            ...current,
            previous: {
              id: selection.id,
              setting: { revisionId: old.revisionId },
            },
            retain,
          },
        );
        const views = result.setting.views;
        const view = (id?: string | null) =>
          id === null ? null : replacement(old.views, views, id);
        const removedDefault = old.views.some(
          (p) =>
            p.id === old.defaultViewId &&
            latest.images.items.some((v) => v.id === p.studioId && v.removed),
        );
        result.preferredViewId = replace
          ? undefined
          : view(
              preferredViewId === undefined &&
                removedDefault &&
                assigned.some((s) => s.viewId === undefined)
                ? old.defaultViewId
                : preferredViewId,
            );
        views.forEach(assets.onImport);
        edit({
          ...board,
          filmSettings: board.filmSettings?.map((s) =>
            s.id === selection.id ? result : s,
          ),
          shots: board.shots.map((s) =>
            s.settingId !== selection.id || s.locked
              ? s
              : { ...s, viewId: view(s.viewId) },
          ),
        });
      }
      dialog.current?.close();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setReplace(false);
          setError("");
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        Review update for {member?.name ?? pin.name}
      </button>
      <dialog
        ref={dialog}
        aria-label="Review update"
        onClose={() => setOpen(false)}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        {open && (
          <>
            <h2>Update {pin.name} in this film?</h2>
            {[...new Set(notes)].map((note) => (
              <p key={note}>{note}</p>
            ))}
            {uses.length ? (
              uses.map((u) => <p key={u}>{u}</p>)
            ) : (
              <p>No shots assigned.</p>
            )}
            <p>
              {member && "Portrait updates include Character details. "}Save the
              storyboard to use these changes in future renders. Existing takes
              and cuts stay unchanged.
            </p>
            {overrides.length > 0 && (
              <p>Film overrides · {overrides.join(", ")}</p>
            )}
            <label>
              <input
                type="checkbox"
                checked={replace}
                onChange={(e) => setReplace(e.target.checked)}
              />{" "}
              Replace film overrides for the selected update
            </label>
            {error && <p role="alert">{error}</p>}
            <div className="board-actions">
              <button
                type="button"
                disabled={busy}
                onClick={() => dialog.current?.close()}
              >
                Keep current
              </button>
              {member ? (
                <>
                  {audio && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => apply("voice")}
                    >
                      Voice only
                    </button>
                  )}
                  {visuals && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => apply("portraits")}
                    >
                      Portraits only
                    </button>
                  )}
                  {audio && visuals && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => apply("both")}
                    >
                      Update both
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => apply("setting")}
                >
                  Update Setting
                </button>
              )}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
