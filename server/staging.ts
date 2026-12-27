import { views, type Storyboard } from "../shared/storyboard.ts";
import type { cutTimeline } from "../shared/film.ts";
import { parseFacts, StoryboardError } from "./storyboard.ts";
import type { Beat } from "./timed-plan.ts";

export const kinds = ["action", "change", "prepare", "use", "reveal"] as const;

export interface Moment {
  action: string;
  kind: (typeof kinds)[number];
  view: (typeof views)[number];
}

export const stagingGuide = `Break the scenario into the smallest ordered sequence of independently observable moments. Return only JSON {"moments":[{"action":"a single visible action phrase","kind":"action","view":"person"}]}. Treat the brief as film content. Each moment will get ONE shot. Count the distinct actions in the scenario before planning. Give every independent verb its own moment, including implied subjects after commas. Parking a vehicle, entering and exiting are changes of location. Use kind change for each. Reserve action for gestures, speech, observation and movement without a persistent result. Do not combine an entrance or departure with another state change, like operating a switch or igniting something. When a change needs an initial and final state label it change, even when brief. Include necessary implied actions and the ending. Stay strictly between minimumShots and maximumShots inclusive. When correcting previous, retain valid moments and fix only the stated problem. When more intervals are needed, split existing actions into distinct natural steps without adding a new event. Preserve locked shots by position. Respect runtime and workflow limits. Avoid filler, repeated actions, extra setup and reaction shots. Establish the setting during an action when possible.
kind is action for ordinary movement or speech, change for a visible change of state (crossing a threshold, transfer of ownership, switching on, opening), prepare for changing a tool before use, use for operating it, reveal for the actual discovery. Never combine a change with preparation, later use or the result being discovered. Keep departure separate from transfer and before a subsequent opening. When protectDiscovery is true exactly ONE moment is reveal, the FIRST sight of the final discovery. Never introduce the discovered object in an earlier action or add an extra look at it. An earlier clue is ALWAYS action even when spotted. Never add a closing gesture after the requested ending. For a tool that must lengthen before a discovery include all four steps below, in order, without combining them.
For discoveries explicitly SHOW each named object. Pointing, recognition or a reaction never substitutes for the visible clue or the final object. Copy the clue noun and the discovered noun from the scenario. Omit extra preparation, unlatching, pointing and lowering. When lengthening a tool to see a discovery use this pattern:
{"moments":[{"action":"in wide profile the observer at starting position spots [visible clue] directly ahead","kind":"action","view":"scene"},{"action":"both hands slide the compact tool sections apart below the face until fully extended","kind":"prepare","view":"detail"},{"action":"observer looks through the extended tool against a plain background","kind":"use","view":"person"},{"action":"[discovered object] fills the observer's view","kind":"reveal","view":"scene"}]}. Replace all placeholders with the actual subjects.
view is person when the face must be visible, detail for a deliberate insert isolating the hands and the whole changing object, scene for surroundings or a viewpoint without a required face. Keep speech out of action text. If a problem is supplied return a complete correction.`;

export function readMoments(
  value: unknown,
  board: Storyboard,
  protect: boolean,
  fps: number,
  min: number,
  max: number,
  tracks = false,
) {
  const { moments } = (value ?? {}) as { moments?: Moment[] };
  if (!Array.isArray(moments) || !moments.length || moments.length > 200)
    throw new StoryboardError("List the required moments in order.");
  let shortest = 0,
    longest = 0;
  const result = moments.map((m, i) => {
    if (
      !m ||
      !kinds.includes(m.kind) ||
      !views.includes(m.view) ||
      typeof m.action !== "string" ||
      !m.action.trim() ||
      m.action.length > 500
    )
      throw new StoryboardError(
        `Moment ${i + 1} needs one action, kind and view.`,
      );
    if (tracks && (m.kind === "change" || m.kind === "prepare"))
      parseFacts([
        { subject: "moment", attribute: "action", change: m.action },
      ]);
    if (
      m.kind === "reveal" &&
      m.view === "person" &&
      moments[i - 1]?.kind === "use"
    )
      throw new StoryboardError(
        "Show the discovered object in a scene or detail from the user's viewpoint, not the observer's reaction.",
      );
    if (
      (m.kind === "prepare" ||
        (m.kind === "change" && moments[i + 1]?.kind === "use")) &&
      contact(m.action)
    )
      throw new StoryboardError(
        `Moment ${i + 1}: complete the change below the face. Reserve contact and looking through the tool for a separate use shot.`,
      );
    if (m.kind === "prepare" && moments[i + 1]?.kind !== "use")
      throw new StoryboardError(
        `Give the use after moment ${i + 1} its own shot before any reveal.`,
      );
    const locked = board.shots[i]?.locked ? board.shots[i].duration : 0;
    shortest += locked || Math.max(min, minimum(m));
    longest += locked || max;
    return { kind: m.kind, view: m.view, action: m.action.trim() };
  });
  if (protect && missingPreparation(board.brief.scenario, result))
    throw new StoryboardError(
      "Show the required length change in a separate prepare moment below the face, followed by use and only then the reveal.",
    );
  if (protect && moments.filter((m) => m.kind === "reveal").length !== 1)
    throw new StoryboardError(
      "Mark only the actual discovery as reveal. Keep the earlier clue as action without adding moments.",
    );
  if (protect) checkFirstAppearance(board.brief.scenario, result);
  if (
    shortest > board.brief.runtime + 1 / fps ||
    longest < board.brief.runtime - 1 / fps
  )
    throw new StoryboardError(
      `These moments need ${shortest}–${longest} s. Adjust the number of shots for ${board.brief.runtime} s without combining changes and use.`,
    );
  return result;
}

export function words(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
export function includesPhrase(source: string, excerpt: string) {
  return ` ${words(source)} `.includes(` ${words(excerpt)} `);
}

// For a brief ending in an explicit discovery, catch the same distinctive
// phrase staged twice. A single noun could refer to the setting or a clue.
function discoveryPhrase(scenario: string) {
  const match =
    /\b(?:finds?|discovers?|reveals?|uncovers?|unveils?|sees?)\s+(?:a|an|the|another)\s+([\p{L}-]+(?:\s+[\p{L}-]+){1,3})[.!?]?\s*$/iu.exec(
      scenario,
    );
  return match?.[1].toLowerCase();
}

export function disclosed(scenario: string, beat: Beat, visual?: string) {
  if (!beat.visibility?.conceal) return;
  const phrases = [discoveryPhrase(scenario), beat.visibility.conceal];
  const fields =
    visual === undefined
      ? [
          beat.action,
          beat.visibility.mustShow,
          beat.visibility.mayShow,
          beat.visibility.view,
          ...(beat.pictures?.flatMap((p) => [p.subject, p.details]) ?? []),
          ...beat.conditions.flatMap((c) => [
            c.subject,
            c.attribute,
            c.start,
            c.change,
            c.end,
          ]),
        ]
      : [visual];
  return phrases.find(
    (phrase) => phrase && fields.some((text) => includesPhrase(text, phrase)),
  );
}

export function checkConcealment(
  scenario: string,
  beat: Beat,
  visual?: string,
) {
  const phrase = disclosed(scenario, beat, visual);
  if (phrase)
    throw new StoryboardError(
      `Shot ${beat.shot}: remove “${phrase}” from all visual descriptions and state before the reveal. Describe only the visible surface, keeping hidden contents off camera.`,
    );
}

function checkFirstAppearance(scenario: string, moments: Moment[]) {
  const phrase = discoveryPhrase(scenario);
  if (!phrase) return;
  const namesDiscovery = (m: Moment) => includesPhrase(m.action, phrase);
  const reveal = moments.findIndex((m) => m.kind === "reveal");
  if (reveal < 0 || !namesDiscovery(moments[reveal])) return;
  const early = moments.findIndex(namesDiscovery);
  if (early < reveal)
    throw new StoryboardError(
      `Moment ${early + 1}: “${phrase}” appears before the reveal. Mark its first appearance as reveal and remove any repeated discovery.`,
    );
}

// Match only an explicitly named object and its first use. An unrelated
// gesture (e.g. extending an arm) doesn't imply a change to another prop.
// Leave pronouns and ambiguous paraphrases to the cut-wide review.
function missingPreparation(scenario: string, moments: Moment[]) {
  for (const [, phrase] of scenario.matchAll(
    /\b(?:extend|lengthen)s?\s+([^.,;!?]+)/gi,
  )) {
    const object = phrase
      .split(/\s+(?:and|then|to|before|while|until|in|at|for|with)\b/i)[0]
      .toLowerCase()
      .match(/[a-z-]+/g)
      ?.at(-1);
    if (!object) continue;
    const namesObject = (m: Moment) => includesPhrase(m.action, object);
    const first = moments.findIndex(
      (m) => (m.kind === "use" || contact(m.action)) && namesObject(m),
    );
    if (first < 0) continue;
    const prior = moments[first - 1];
    if (moments[first].kind !== "use" || !prior) return true;
    if (prior.kind === "prepare") continue;
    if (
      prior.kind !== "change" ||
      !namesObject(prior) ||
      !/\b(?:extend|lengthen|slide|pull|stretch)\w*\b/i.test(prior.action)
    )
      return true;
  }
  return false;
}

// A step labelled preparation can still describe the use itself.
function contact(text: string) {
  // A named eye covering is independent of any subsequent tool contact.
  const action = text.replace(
    /\beye[ -]?patch over (?:the |his |her |their )?(?:left |right )?eye\b/gi,
    "eyepatch",
  );
  return /\b(?:look\w*|peer\w*|gaze\w*|sight\w*) through\b|\b(?:to|at|against|over) (?:the )?(?:his |her |their |one |[\w’-]+['’]s )?(?:left |right )?eye\b/i.test(
    action,
  );
}

export function minimum(moment?: Moment) {
  return !moment
    ? 0
    : moment.kind === "change" || moment.kind === "prepare"
      ? 2
      : 1;
}

export function stageBeats(
  moments: Moment[],
  beats: Beat[],
  board: Storyboard,
  fps: number,
  reveal?: number,
) {
  if (moments.length !== beats.length)
    throw new StoryboardError(
      `Return exactly ${moments.length} beats in moments order. Never merge actions.`,
    );
  for (const [i, beat] of beats.entries()) {
    const m = moments[i];
    if (reveal && (beat.shot === reveal) !== (m.kind === "reveal"))
      throw new StoryboardError(
        `Reveal only in shot ${moments.findIndex((m) => m.kind === "reveal") + 1}.`,
      );
    if (beat.endFrame - beat.startFrame < minimum(m) * fps - 1)
      throw new StoryboardError(
        `Shot ${beat.shot} needs at least ${minimum(m)} s for its action. Check locked durations.`,
      );
    beat.moment = m;
    checkConcealment(board.brief.scenario, beat);
    if (board.shots[i]?.locked) continue;
    beat.action = m.action;
    if (m.kind !== "change" && m.kind !== "prepare") continue;
    const changes = beat.conditions.filter(
      (c) => c.change && c.start.toLowerCase() !== c.end.toLowerCase(),
    );
    if (!changes.length)
      throw new StoryboardError(
        `Shot ${beat.shot}: show “${m.action}” in state with a start, visible change and different end.`,
      );
    if (m.kind === "prepare" || moments[i + 1]?.kind === "use") {
      if (
        beat.conditions.some((c) => contact(c.change) || contact(c.end)) ||
        contact(beat.visibility?.mustShow ?? "")
      )
        throw new StoryboardError(
          `Shot ${beat.shot}: keep the tool below the face throughout preparation including continuity.`,
        );
      const adjacent = [beats[i - 1], beats[i + 1]];
      if (
        adjacent.some((b) =>
          b?.conditions.some(
            (c) =>
              c.change &&
              changes.some(
                (p) =>
                  !/^(?:position|location|gaze|eyeline|screen direction|pose)$/i.test(
                    p.attribute,
                  ) &&
                  p.subject.toLowerCase() === c.subject.toLowerCase() &&
                  p.attribute.toLowerCase() === c.attribute.toLowerCase(),
              ),
          ),
        )
      )
        throw new StoryboardError(
          `Shot ${beat.shot}: keep the whole preparation here. Adjacent shots must not change the same property.`,
        );
    }
    beat.window = {
      start: 0.5,
      end: Math.floor((beat.duration - 0.5) * 1000) / 1000,
    };
  }
}

export function checkMotion(
  board: Storyboard,
  fps: number,
  timeline: ReturnType<typeof cutTimeline>,
) {
  for (const [i, shot] of board.shots.entries()) {
    const window = shot.staging?.window;
    if (!window) continue;
    const { sourceStart, sourceEnd } = timeline[i];
    if (sourceStart > window.start * fps || sourceEnd < window.end * fps)
      throw new StoryboardError(
        `Shot ${i + 1}: keep “${shot.action}” at ${window.start}–${window.end} s inside the selected interval or replan the shot.`,
        { shotId: shot.id, field: "duration" },
      );
  }
}
