import { useState } from "react";
import { eyeline } from "../shared/eyeline.ts";
import {
  reversed,
  previousOrder,
  blockingConflict,
  type Blocking,
} from "../shared/blocking.ts";
import type { Shot, CastMember } from "../shared/storyboard.ts";

export function ScreenOrderEditor({
  shots,
  index,
  cast,
  changeOrder,
}: {
  shots: Shot[];
  index: number;
  cast?: CastMember[];
  changeOrder: (changes: Partial<Shot>) => void;
}) {
  const { blocking, prompt: base, manualPrompt } = shots[index];
  const shot = shots[index];
  const [reason, setReason] = useState(blocking?.reverse?.reason ?? "");
  const prior = previousOrder(shots, index)?.order;
  const visible = shot.cast?.map((l) => l.memberId) ?? [];
  const pair =
    blocking?.start ??
    (visible.length === 2
      ? ([visible[0], visible[1]] as Blocking["start"])
      : prior);
  const inherited =
    prior && pair?.every((id) => prior.includes(id)) ? prior : undefined;
  const problem = blockingConflict(shots, index, cast ?? []);
  const name = (id: string) => cast?.find((m) => m.id === id)?.name ?? id;
  const prose = [
    shot.action,
    base,
    ...(shot.cast ?? []).flatMap((l) => [l.position, l.action]),
    manualPrompt?.text.replace(manualPrompt.managedCast ?? "", ""),
  ].join(" ");
  const boundary = (
    <label>
      <input
        type="checkbox"
        checked={!!shot.newScene}
        onChange={(e) => {
          const newScene = e.target.checked;
          const previous = previousOrder(shots, index, newScene)?.order;
          const carry =
            !newScene &&
            previous &&
            (!pair || pair.every((id) => previous.includes(id)));
          const start = carry ? previous : pair;
          changeOrder({
            newScene,
            blocking: start
              ? {
                  start,
                  inherited: !!carry,
                  end: blocking?.end ? reversed(start) : undefined,
                }
              : undefined,
          });
        }}
      />
      Start a new scene
    </label>
  );
  if (!pair)
    return (
      <>
        {boundary}
        {shot.blockingIssue && (
          <button
            type="button"
            onClick={() => changeOrder({ blocking: undefined })}
          >
            Discard invalid screen transition
          </button>
        )}
      </>
    );
  return (
    <div className="shot-fields">
      {blocking && (
        <p>
          {blocking.reverse
            ? "Camera reversal"
            : blocking.inherited
              ? "Inherited"
              : "Established"}{" "}
          screen order · {name(pair[0])} left · {name(pair[1])} right
          {blocking.end && " · Exchange of places"}
          {pair.map(
            (id) =>
              eyeline(shot, id) && (
                <span key={id}>
                  {" "}
                  · {name(id)} looks {eyeline(shot, id)}
                </span>
              ),
          )}
        </p>
      )}
      {problem && <p role="alert">{problem}</p>}
      {/\b(left|right|switch sides|change places)\b/i.test(prose) && (
        <small>
          Review the wording for possible conflicts with screen directions.
        </small>
      )}
      {boundary}
      <label>
        Screen left
        <select
          aria-label="Screen left"
          value={blocking ? pair[0] : ""}
          onChange={(e) => {
            const start = e.target.value === pair[0] ? pair : reversed(pair);
            changeOrder({
              blocking: {
                start,
                inherited: false,
                end: blocking?.end ? reversed(start) : undefined,
              },
            });
          }}
        >
          {!blocking && (
            <option value="" disabled>
              Choose a side
            </option>
          )}
          {pair.map((id) => (
            <option key={id} value={id}>
              {name(id)}
            </option>
          ))}
        </select>
      </label>
      {inherited && (
        <button
          type="button"
          onClick={() =>
            changeOrder({ blocking: { start: inherited, inherited: true } })
          }
        >
          Use previous screen order
        </button>
      )}
      {!blocking?.reverse && pair.every((id) => visible.includes(id)) && (
        <label>
          <input
            type="checkbox"
            checked={!!blocking?.end}
            onChange={(e) =>
              changeOrder({
                blocking: {
                  start: pair,
                  inherited: blocking?.inherited ?? false,
                  end: e.target.checked ? reversed(pair) : undefined,
                },
              })
            }
          />
          Exchange places in view
        </label>
      )}
      {inherited && (
        <>
          <label>
            Reason for camera reversal
            <input
              maxLength={240}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {(["shot", "scene"] as const).map((scope) => (
            <button
              key={scope}
              type="button"
              disabled={!reason.trim()}
              onClick={() =>
                changeOrder({
                  blocking: {
                    start: reversed(inherited),
                    inherited: false,
                    reverse: { scope, reason: reason.trim() },
                  },
                })
              }
            >
              Reverse camera for{" "}
              {scope === "shot" ? "one shot" : "the rest of the scene"}
            </button>
          ))}
          {blocking?.reverse && (
            <small>
              Applied for{" "}
              {blocking.reverse.scope === "shot"
                ? "one shot"
                : "the rest of the scene"}{" "}
              · {blocking.reverse.reason}
            </small>
          )}
        </>
      )}
    </div>
  );
}
