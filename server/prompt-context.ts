import type { Take } from "../shared/types.ts";

// Dialogue can refer to events outside the frame. A voice isn't a visible actor.
function visualText(prompt: string) {
  return prompt
    .split(/\n\s*overall_soundscape:/i, 1)[0]
    .replace(/^<Audio \d+>.*$/gim, " ")
    .replace(/<d>[\s\S]*?<\/d>|“[^”]*”|"[^"]*"/gi, " ")
    .replace(/\[Shot \d+\]|detailed_description:/gi, " ")
    .trim();
}

const viewpoint =
  /\b(?:from\s+)?(?:(?:([\w-]+)['’]s|his|her|their)\s+(?:perspective|pov|point of view)|(?:the\s+)?(?:perspective|pov|point of view)\s+of\s+(?:(?:the|a|person)\s+)?([\w-]+)|through\s+([\w-]+)['’]s\s+eyes)\b/gi;
const position =
  /\b(?:behind|beside|inside|outside|under|above|beneath|near|at|on|in|next to|across from)\s+\w/i;

function located(text: string, view: RegExpMatchArray) {
  const after = text.slice((view.index ?? 0) + view[0].length);
  // A location attached to the courier in "Maya's POV, the courier
  // waits at the door" doesn't locate the observer.
  const direction = after.replace(/^[\s,:-]+/, "").split(/[,.!?\n]/, 1)[0];
  const placement = direction.replace(
    /^(?:from |standing |seated |sitting |positioned )+/i,
    "",
  );
  if (placement.search(position) === 0) return true;
  const observer = (view[1] ?? view[2] ?? view[3])?.toLowerCase();
  return text
    .replace(view[0], "")
    .split(/[,.!?\n]/)
    .some(
      (line) =>
        position.test(line) &&
        (/\bcamera\b/i.test(line) ||
          (observer && line.toLowerCase().split(/\W+/).includes(observer))),
    );
}

const earlierShot =
  /\b(?:the\s+)?(?:(?:previous|preceding|prior|earlier)\s+(?:shot|scene|clip|frame)|last\s+(?:shot|scene|clip))\b/i;
const comparison =
  /\b(?:(?:(?:the\s+)?same\s+[\w-]+(?:\s+[\w-]+){0,2}\s+)?(?:as|like)\s+(?:before|earlier)|where\s+(?:we|they|he|she)\s+left\s+off)\b/i;
const unspecifiedAction =
  /\b(?:continues?|resumes?|repeats?)\s+(?:(?:the|his|her|their|same)\s+){0,2}(?:action|movement|task|gesture)\b/i;

const person =
  /\b(?:woman|man|girl|boy|person|child|people|couple|crowd|courier|driver|rider|cyclist|worker|clerk|student|teacher)s?\b/i;

// Match introductions such as "A baker kneads dough" or "Maya waits",
// without treating a camera move or a style heading as an actor.
function hasActor(before: string) {
  const prose = before.replace(
    /\b(?:the\s+)?(?:camera|frame|shot|view|pov|lens)\b/gi,
    " ",
  );
  return (
    person.test(prose) ||
    /\b[A-Z][a-z]+\s+(?:is|has|in|with|wearing|[a-z]+s)\b/.test(prose) ||
    /\b(?:a|an|the)\s+(?:[\w-]+\s+){1,3}[a-z]+s\b/i.test(prose)
  );
}
const handling =
  /\b(?:picks?|puts?|holds?|opens?|closes?|drops?|grabs?|takes?|lifts?|hands?|passes?|carries|moves?|throws?|turns?|places?|sets?)\s+(?:up\s+)?it\b(?:\s+(?:up|down|over|away))?/i;

function hasObject(before: string) {
  // A preceding actor or camera direction alone isn't an object.
  const nouns = before.matchAll(
    /\b(?:a|an|the|his|her|their|this)\s+([\w-]+)/gi,
  );
  for (const [, noun] of nouns) {
    if (!person.test(noun) && !/^(?:camera|shot|view|frame)$/i.test(noun))
      return true;
  }
  return false;
}

function missing(phrase: string, fix: string) {
  return `“${phrase}” needs context. ${fix}`;
}

export function promptContextIssue(
  take: Pick<
    Take,
    "prompt" | "references" | "openingImage" | "continuation" | "cast"
  >,
) {
  const text = visualText(take.prompt);
  const history = text.match(earlierShot) ?? text.match(comparison);
  if (history)
    return missing(
      history[0],
      "Describe the setting, subject or action without referring to earlier shots.",
    );
  const movement = text.match(unspecifiedAction);
  if (
    movement &&
    !/\b[a-z]+(?:ing|s)\b[^.?!\n]*[.?!]/i.test(text.slice(0, movement.index))
  )
    return missing(movement[0], "Describe the movement to perform.");

  // A supplied frame establishes the starting composition, but cannot
  // describe a past event or an unspecified movement.
  if (take.openingImage || take.continuation) return;

  // Text-only Visible cast directions are appended after the action.
  const staged = take.cast?.filter(
    (p) => text.includes(p.name) && p.appearance && text.includes(p.appearance),
  );
  for (const view of text.matchAll(viewpoint)) {
    const observer = view[1] ?? view[2] ?? view[3];
    const placed = staged?.some(
      (p) => p.name === observer && p.position && text.includes(p.position),
    );
    if (!placed && !located(text, view))
      return missing(view[0], "Specify the camera position and what it faces.");
  }

  const place = text.match(
    /\b(?:the same (?:room|place|location|setting)|back there|returns? there)\b/i,
  );
  if (
    place &&
    !take.references?.some((r) => r.role === "Setting") &&
    !position.test(text.slice(0, place.index))
  )
    return missing(
      place[0],
      "Describe the location or supply a setting image.",
    );

  const actor = text.match(/\b(?:she|he|they|his|her|their|him|them)\b/i);
  if (
    actor &&
    !staged?.length &&
    !take.references?.some((r) => r.role === "Character")
  ) {
    const before = text.slice(0, actor.index);
    if (!hasActor(before))
      return missing(
        actor[0],
        "Identify the person in this shot or supply a character reference.",
      );
  }
  const action = text.match(handling);
  if (action && !hasObject(text.slice(0, action.index)))
    return missing(action[0], "Describe the object that “it” refers to.");
}
