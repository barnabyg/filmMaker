import { shotTitle } from "./shotTitle.ts";
import { checkContinuity } from "../shared/continuity.ts";
import {
  cutTimeline,
  fitsSource,
  type Cut,
  type ExportSettings,
} from "../shared/film.ts";
import { sourceFrame } from "../shared/source-frame.ts";
import type { Take } from "../shared/types.ts";
import { effectiveInputs, filmSize, takePrompt } from "../shared/production.ts";
import { nativeSize } from "../shared/native.ts";
import {
  planningProfiles,
  shotFields,
  type Shot,
  type Storyboard,
} from "../shared/storyboard.ts";

export const fields = {
  ...shotFields,
  visibleCast: "Visible cast",
  linkedSpeakers: "Speakers",
  scene: "Scene",
  visibleChange: "Visible change",
  reason: "Discontinuity reason",
  transition: "Transition",
  profile: "Workflow",
  size: "Render size",
  adapters: "LoRAs",
  duration: "Cut duration (seconds)",
} as const;

export interface ReviewContext {
  referenceName?: (id: string) => string | undefined;
  cut?: Cut;
  output: ExportSettings;
  takes: Take[];
}

export type ReviewShot = Shot & {
  renderPrompt: string;
  transition: string;
  transitionLabel: string;
  visibleCast: string;
  linkedSpeakers: string;
  visibleChange: string;
  reason: string;
  size: string;
  adapters: string;
  references: ReturnType<typeof effectiveInputs>["references"];
};
function changedReferences(before: ReviewShot | undefined, after: ReviewShot) {
  const previous = before?.references ?? [];
  const next = after.references;
  return (
    previous.length !== next.length ||
    previous.some(
      ({ role, imageId }, i) =>
        role !== next[i].role || imageId !== next[i].imageId,
    )
  );
}

function reviewShots(
  board: Storyboard,
  { cut, output, takes, referenceName }: ReviewContext,
  previous?: Map<string, { shot: ReviewShot }>,
) {
  const changedSources = new Set<string>();
  const settings = cut?.settings ?? output;
  const timeline = cutTimeline({
    board,
    settings,
    sourceOffsets: cut?.sourceOffsets,
    trims: cut?.trims,
  });
  const selected = new Map(
    cut?.board.shots.map((s, i) => [s.id, cut.takeIds[i]]),
  );
  const byId = new Map(takes.map((t) => [t.id, t]));
  function transition(link: Shot["continuation"]) {
    if (!link) return { transition: "cut", transitionLabel: "Independent cut" };
    const index = board.shots.findIndex((s) => s.id === link.shotId);
    const source = board.shots[index];
    const currentId = selected.get(link.shotId);
    const current = currentId ? byId.get(currentId) : undefined;
    const tooShort = !!(
      current?.media &&
      timeline[index] &&
      !fitsSource(current.media, settings.fps, timeline[index])
    );
    const followsChange =
      !link.takeId && (changedSources.has(link.shotId) || tooShort);
    const takeId = link.takeId ?? (followsChange ? undefined : currentId);
    const take = takeId ? byId.get(takeId) : undefined;
    const label = source
      ? `Shot ${index + 1} · ${shotTitle(source)}`
      : "Missing source";
    const binding = link.takeId ? "Pinned take" : "Selected take";
    const choice = takeId
      ? `${binding} ${takeId}${take ? ` · seed ${take.seed}` : ""}`
      : followsChange
        ? tooShort
          ? "Selected take · longer footage needed"
          : "Selected take · source inputs changed"
        : binding;
    let frame = `Exact frame ${link.frame}`;
    if (link.frame === "cut-end") {
      const profile = source && effectiveInputs(board, source).profile;
      const fps = planningProfiles.find((p) => p.id === profile)?.fps;
      const end = timeline[index]?.sourceEnd;
      const number =
        fps && end > 0 && settings.fps > 0
          ? sourceFrame(take || { fps }, { frame: end - 1, fps: settings.fps })
          : "unavailable";
      frame = `Last displayed frame ${number}`;
    }
    return {
      transition: JSON.stringify([
        link.shotId,
        link.takeId,
        takeId,
        frame,
        followsChange,
      ]),
      transitionLabel: `Continuation · ${label} · ${choice} · ${frame}`,
    };
  }
  const size = board.filmPreset && filmSize(board, board.filmPreset);
  const states = checkContinuity(board.shots);
  return board.shots.map((shot, i) => {
    function facts(
      key: "start" | "end" | "change" | "reason",
      description = "",
    ) {
      return [
        description,
        ...states[i].conditions
          .filter((f) => f[key])
          .map((f) => `${f.subject} ${f.attribute} · ${f[key]}`),
      ]
        .filter(Boolean)
        .join("\n");
    }
    const inputs = effectiveInputs(board, shot);
    const { profile, nativePreset, references, loras } = inputs;
    const { width, height } = size || nativeSize(profile, nativePreset);
    const resolved = {
      ...shot,
      renderPrompt: takePrompt(shot, inputs),
      linkedSpeakers: (board.brief.performances ?? [])
        .filter((line) => line.shotId === shot.id && line.memberId)
        .map(
          (line) =>
            `Linked speaker · ${board.cast?.find((m) => m.id === line.memberId)?.name} · “${line.text}”`,
        )
        .join("\n"),
      visibleCast: (shot.cast ?? [])
        .map((link) => {
          const member = board.cast?.find((m) => m.id === link.memberId);
          const portrait = link.portraitId ?? member?.defaultPortraitId;
          return [
            member?.name,
            portrait &&
              `Portrait choice · ${referenceName?.(portrait) ?? portrait}`,
            link.textOnly && "Text only",
            link.principal && "Principal",
            link.position,
            link.action,
            link.costume || member?.costume,
          ]
            .filter(Boolean)
            .join(" · ");
        })
        .join("\n"),
      scene: shot.scene ?? "",
      startState: facts("start", shot.startState),
      endState: facts("end", shot.endState),
      visibleChange: facts("change"),
      reason: facts("reason"),
      profile,
      ...transition(shot.continuation),
      size: `${width} × ${height}`,
      references: shot.continuation ? [] : references,
      adapters:
        loras
          .map(({ file, stage, strength, triggers, profile }) =>
            [file, stage, strength, profile, triggers]
              .filter((v) => v !== undefined && v !== "")
              .join(" · "),
          )
          .join("\n") || "None",
    };
    // Continuations follow earlier shots in storyboard order. Pins stop propagation.
    const old = previous?.get(shot.id)?.shot;
    if (
      previous &&
      (!old ||
        changedReferences(old, resolved) ||
        (
          [
            "profile",
            "renderPrompt",
            "size",
            "adapters",
            "transition",
            "visibleCast",
          ] as const
        ).some((key) => old[key] !== resolved[key]))
    )
      changedSources.add(shot.id);
    return resolved;
  });
}
export function fieldValue(shot: ReviewShot, key: keyof typeof fields) {
  if (key === "transition") return shot.transitionLabel;
  if (key === "profile")
    return (
      planningProfiles.find((p) => p.id === shot.profile)?.name || shot.profile
    );
  return String(shot[key]) || "(cleared)";
}

export function comparePlan(
  board: Storyboard,
  proposed: Storyboard,
  context: ReviewContext,
) {
  const { shots } = proposed;
  const original = reviewShots(board, context);
  const previous = new Map(
    original.map((shot, index) => [shot.id, { shot, index }]),
  );
  const proposals = reviewShots(proposed, context, previous).map((s) => {
    const prior = previous.get(s.id);
    const old = prior?.shot;
    const referencesChanged = changedReferences(old, s);
    const changes = (Object.keys(fields) as (keyof typeof fields)[]).filter(
      (key) =>
        !old ||
        (key === "prompt" && (old.manualPrompt || s.manualPrompt)
          ? old.renderPrompt !== s.renderPrompt
          : old[key] !== s[key]),
    );
    return {
      s,
      prior,
      old,
      changes,
      referencesChanged,
      promptChanged: changes.includes("prompt"),
    };
  });
  const promptIds = shots.map((shot) => shot.id);
  const removed = original.filter(
    (prev) => !shots.some((next) => prev.id === next.id),
  );
  return { proposals, promptIds, removed };
}
