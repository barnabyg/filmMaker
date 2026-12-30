import { shotSetting, shotViewId } from "../shared/film-settings.ts";
import { voiceLabel, voiceIssue } from "../shared/voice-reference.ts";
import { h3Profile, pictureLabel } from "../shared/h3.ts";
import { openingProfile } from "../shared/opening.ts";
import type { Shot, Storyboard } from "../shared/storyboard.ts";
import { effectiveInputs, type Binding } from "../shared/production.ts";
import { referenceSource } from "./referenceUsage.ts";

type Role = Binding["role"];
export function assignmentTitle(role: Role, index: number) {
  return `Choose ${role.toLowerCase()} for shot ${index + 1}`;
}
export function assignmentRoles(
  profile: string,
  shot: Shot,
  board: Storyboard,
): readonly Role[] {
  if (shot.continuation) return [];
  if (profile === openingProfile.id) return ["Opening image"];
  return profile === h3Profile.id &&
    !shotViewId(shotSetting(board.filmSettings, shot), shot)
    ? ["Setting"]
    : [];
}

export function ShotReferences({
  board,
  shot,
  endpoint,
  name,
  open,
  proposed = false,
}: {
  board: Storyboard;
  proposed?: boolean;
  shot: Shot;
  endpoint: string;
  name: (id: string) => string | undefined;
  open: (trigger: HTMLButtonElement, role: Role) => void;
}) {
  const index = board.shots.indexOf(shot);
  const { profile, references, cast, castError, voices } = effectiveInputs(
    board,
    shot,
  );
  const voiceError = voiceIssue(board, shot, voices);
  const link = shot.continuation;
  const source = board.shots.findIndex((s) => s.id === link?.shotId);
  const take = link?.takeId
    ? `take ${link.takeId}`
    : "take selected for this cut";
  const frame =
    link?.frame === "cut-end"
      ? "last frame of source cut"
      : `frame ${link?.frame}`;
  const opening = references.find((r) => r.role === "Opening image");
  const guidance = link
    ? `Continuation from shot ${source + 1}`
    : profile === openingProfile.id
      ? opening
        ? `Opening image · ${name(opening.imageId) ?? "Missing image"}`
        : "Opening image from prompt or library"
      : "Text only";
  const roles = assignmentRoles(profile, shot, board);
  const order = [
    ...references.map((r) => r.role),
    ...roles.filter((role) => !references.some((r) => r.role === role)),
  ];
  return (
    <>
      <small>
        {link
          ? source < 0
            ? "Choose an earlier source for this Wan continuation."
            : `Wan continuation from shot ${source + 1} · ${take} · ${frame}. Changing the source changes the opening frame.`
          : profile === openingProfile.id
            ? opening
              ? "Wan starts on this exact opening image."
              : "Choose a shared opening image showing everyone, or allow a still from the prompt without portraits."
            : profile === h3Profile.id
              ? proposed
                ? "H3 uses images as visual guides. Check that each visible person has the right portrait and that the setting matches the shot."
                : "H3 needs an image. Choose up to two portraits in Visible cast and one setting."
              : "Wan text starts from the prompt alone. Change workflow in Advanced shot inputs to use an image."}
      </small>
      {castError && <small role="alert">{castError}</small>}
      {profile === h3Profile.id &&
        board.brief.performances?.map(
          (line, i) =>
            line.shotId === shot.id &&
            !line.memberId && (
              <small key={JSON.stringify([i, line.text])}>
                Unlinked · S{line.voice} · {line.text}
              </small>
            ),
        )}
      {profile === h3Profile.id &&
        board.cast?.map((member) => {
          if (member.voiceReference) return null;
          const line = board.brief.performances?.find(
            (p) => p.shotId === shot.id && p.memberId === member.id,
          );
          return (
            line && (
              <small key={member.id}>
                {member.name} · S{line.voice} · No voice reference
              </small>
            )
          );
        })}
      {voiceError ? (
        <small role="alert">{voiceError}</small>
      ) : (
        voices?.map((v, i) => (
          <small key={v.memberId}>{voiceLabel(v, i)}</small>
        ))
      )}
      {cast?.map((p) => (
        <small key={p.memberId}>
          {p.name} ·{" "}
          {p.picture !== undefined && p.portraitId
            ? `Character · ${pictureLabel(p.picture)} · ${name(p.portraitId) ?? "Missing portrait"}`
            : guidance}
        </small>
      ))}
      {references.length > 0 && (
        <small>
          {referenceSource(board, shot)}
          {shot.locked && " · Locked"}
        </small>
      )}
      {order.map((role, slot) => {
        const id = references[slot]?.imageId;
        const label = id
          ? `${role} · ${name(id) || "Reference unavailable"}`
          : `Choose ${role.toLowerCase()}`;
        if (role === "Character")
          return id ? (
            <span key={id} className="shot-reference">
              <img
                src={`${endpoint}/${id}`}
                alt={proposed ? name(id) : label}
              />
              <span>
                {proposed && `${slot + 1} · `}
                {label}
              </span>
              <small>Change portrait in Visible cast</small>
            </span>
          ) : null;
        if (role === "Setting" && !roles.includes(role) && shot.settingId && id)
          return (
            <span key={id} className="shot-reference">
              <img
                src={`${endpoint}/${id}`}
                alt={proposed ? name(id) : label}
              />
              <span>
                {proposed && `${slot + 1} · `}
                {label}
              </span>
              <small>{pictureLabel(slot)}</small>
            </span>
          );
        if (!roles.includes(role))
          return (
            <span key={role}>
              {label} · Remove this incompatible input in Advanced shot inputs.
            </span>
          );
        return (
          <button
            key={role}
            type="button"
            className="shot-reference"
            aria-label={assignmentTitle(role, index)}
            aria-description={
              id
                ? `${profile === h3Profile.id ? pictureLabel(slot) : ""} ${label}`
                : undefined
            }
            aria-haspopup="dialog"
            disabled={shot.locked}
            onClick={(e) => open(e.currentTarget, role)}
          >
            {id && (
              <img src={`${endpoint}/${id}`} alt={proposed ? name(id) : ""} />
            )}
            {id && profile === h3Profile.id && (
              <small>{pictureLabel(slot)}</small>
            )}
            <span>
              {proposed && id && `${slot + 1} · `}
              {label}
            </span>
          </button>
        );
      })}
    </>
  );
}
