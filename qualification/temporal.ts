import { event, type Fact, type Probe, type observe } from "./event-review.ts";

export const pirateVersion = "pirate@4";
export type Evidence = Awaited<ReturnType<typeof observe>>["evidence"][number];
type Shot = {
  startFrame: number;
  endFrame: number;
  portrait?: string;
  view: string;
  action: string;
  motionStart?: number;
  motionEnd?: number;
};

export function sequence(a: number, middle: number, frame: number): Probe[] {
  return [
    { question: "slide", frame, middle, reference: a },
    { question: "rigid", frame, middle, reference: a },
  ];
}
export function panorama(frame: number): Probe[] {
  return [
    { question: "looking", frame },
    { question: "ship", frame },
    { question: "ship", frame, region: "left" },
    { question: "ship", frame, region: "right" },
  ];
}
export function portraitChecks(frame: number, reference: string): Probe[] {
  return [
    { question: "visibleFace", frame },
    { question: "appearance", frame, reference },
    { question: "traits", frame, reference },
  ];
}

function subjects(shot: Shot) {
  return (
    shot.view === "person" ||
    shot.view === "detail" ||
    (shot.portrait && shot.view !== "scene")
  );
}
function samples({ startFrame: a, endFrame: b }: Shot) {
  return [
    ...new Set(
      [0.2, 0.5, 0.8, 0.96, 0.995].map((t) => a + Math.floor((b - a) * t)),
    ),
  ];
}
function changeShot(shots: Shot[]) {
  // A later use of an already extended telescope is not another opportunity
  // to show the change. Older boards did not specify an action interval.
  return (
    shots.find((s) =>
      /\b(?:extend(?:s|ing)?|lengthen(?:s|ing)?|slid\w*.*apart)\b/i.test(
        s.action,
      ),
    ) ?? shots.find((s) => s.view === "detail")
  );
}

export function timelineProbes(shots: Shot[], reference: string) {
  const probes: Probe[] = [];
  const detail = changeShot(shots);
  const anchor = detail && samples(detail)[1];
  for (const shot of shots) {
    const { startFrame: a, endFrame: b } = shot;
    const detailView = shot.view === "detail";
    if (subjects(shot)) {
      for (const frame of samples(shot)) {
        if (!detailView) probes.push(...portraitChecks(frame, reference));
        probes.push({ question: "sleeves", frame, reference });
        if (detailView || detail === shot)
          probes.push({ question: "hands", frame });
        if (
          anchor !== undefined &&
          a > anchor &&
          /telescope|looks? through|eyepiece|spyglass/i.test(shot.action)
        )
          probes.push({ question: "prop", frame, reference: anchor });
      }
    }
    for (let frame = a; frame < b; frame += 12) {
      probes.push(...panorama(frame));
      if (frame + 6 < b) probes.push({ frame: frame + 6, question: "looking" });
      if (frame < 240)
        probes.push(
          { frame, question: "wheel" },
          { frame, question: "sail" },
          { frame, question: "sighting" },
        );
      if (frame >= a + 24 && subjects(shot))
        probes.push(...sequence(frame - 24, frame - 12, frame));
    }
    if ((b - 1 - a) % 6) probes.push({ frame: b - 1, question: "looking" });
  }
  return probes;
}

const comparisonFeatures = {
  appearance:
    /\b(?:hat|headwear|tricorn\w*|coat|jacket|garment|clothes|clothing|outfit|cap|attire|uniform)\b/i,
  traits:
    /\b(?:hair|beard|moustache|mustache|facial|face|eyes?|nose|brows?|sideburns?)\b/i,
  sleeves: /\b(?:sleeves?|cuffs?|gloves?|clothes|clothing|coat|jacket)\b/i,
  prop: /\b(?:telescope|brass|spyglass|tube|barrel|grip|sections?|eyepiece)\b/i,
};

// Keep raw answers for audit. A label is usable only when its own
// observation supports the requested attribute.
function unsupported(e: Evidence) {
  const text = e.observation ?? "";
  if (e.value === null) return false;
  if (
    /\b(?:unknown|cannot tell|cannot determine|unclear|indistinct|too (?:small|blurry)|not discernible|cannot see clearly)\b/i.test(
      text,
    )
  )
    return true;
  const negative =
    /\b(?:no|not|neither|without|absent|hidden|obscured|invisible|cannot see)\b/i.test(
      text,
    );
  switch (e.question) {
    case "visibleFace": {
      const present =
        /\b(?:eyes?|nose|face|facial)\b/i.test(text) &&
        !/\b(?:cropped|only (?:a |the )?(?:torso|hands))\b/i.test(text);
      return e.value ? !present || negative : present && !negative;
    }
    case "looking": {
      const contact =
        /\b(?:eyes?|eyepiece|looking through|peering through)\b/i.test(text) &&
        /\b(?:tube|telescope|eyepiece|scope|spyglass|lens)\b/i.test(text);
      const atEye =
        /\b(?:at|to|against|over|pressed to) (?:the |his |her |their )?(?:right |left )?eye\b|(?:looks?|looking|peers?|peering) through/i.test(
          text,
        );
      return e.value
        ? !contact || negative || !atEye
        : atEye &&
            !/\b(?:no telescope|no (?:visible )?contact|not (?:held |pressed )?(?:at|to|against|over)|away from|nowhere near)\b/i.test(
              text,
            );
    }
    case "ship": {
      const hull = /\bhulls?\b/i.test(text);
      const vessel = /\b(?:sails?|sailboat|ship|vessel|boat|sailing)\b/i.test(
        text,
      );
      const denied = negative || /sail only|only (?:a )?sail\b/i.test(text);
      return e.value ? !hull || !vessel || denied : hull && vessel && !denied;
    }
    case "slide":
      if (!e.value)
        return (
          !negative &&
          /\b(?:slid\w* apart|lengthens?|extends?|separat\w*|increas\w*)\b/i.test(
            text,
          )
        );
      return (
        !/\b(?:joint|section|tube|ring|segment|barrel)s?\b/i.test(text) ||
        !/\b(?:slid\w*|extend\w*|lengthen\w*|separat\w*|apart|increas\w*|elongat\w*|further|farther)\b/i.test(
          text,
        ) ||
        negative ||
        /\b(?:unchanged|same length|only lifts?|remains? fixed)\b/i.test(text)
      );
    case "rigid":
      if (e.value)
        return (
          !/\b(?:unchanged|same|constant|fixed|consistent\w*|stable|uniform|no (?:significant |visible )?change)\b/i.test(
            text,
          ) ||
          /\b(?:not (?:fixed|constant|consistent)|spacing (?:increases|changes|decreases))\b/i.test(
            text,
          )
        );
      return (
        !/\b(?:joints?|spacing|sections?|barrel|tube|rings?|segments?)\b/i.test(
          text,
        ) ||
        (!negative &&
          /\b(?:unchanged|same|constant|fixed|consistent)\b/i.test(text))
      );
    case "appearance":
    case "traits":
    case "prop":
    case "sleeves":
      return (
        !comparisonFeatures[e.question].test(text) ||
        /\b(?:no (?:visible )?(?:face|person|clothing|telescope)|face (?:is )?(?:cropped|hidden|obscured)|cannot (?:confirm|identify))\b/i.test(
          text,
        ) ||
        (e.value
          ? /\b(?:mismatch|different|differs?|inconsistent|not (?:consistent|the same)|does not match)\b/i.test(
              text,
            )
          : !negative &&
            /\b(?:same|consistent|matches|identical)\b/i.test(text))
      );
    case "hands":
      return (
        e.value &&
        (negative ||
          !/\b(?:hand|hands|gloves?|grip\w*)\b/i.test(text) ||
          !/\b(?:telescope|brass|spyglass|tube|barrel|tool|scope)\b/i.test(
            text,
          ))
      );
    case "wheel":
      return e.value && (negative || !/\b(?:wheel|helm)\b/i.test(text));
    case "sail":
    case "sighting":
      return (
        e.value &&
        (negative ||
          !/\b(?:sails?|sailboat)\b/i.test(text) ||
          (e.question === "sighting" &&
            /\bbehind (?:the )?(?:observer|man|captain|person)\b/i.test(text)))
      );
    default:
      return false;
  }
}

export function screen(evidence: Evidence[]) {
  for (const e of evidence) {
    if (unsupported(e)) {
      e.flag = "Observation lacks support or conflicts with answer";
      e.value = null;
    }
  }
  const faces = new Set(
    evidence
      .filter((e) => e.question === "visibleFace" && e.value)
      .map((e) => e.frame),
  );
  for (const e of evidence) {
    if (
      (e.question === "appearance" || e.question === "traits") &&
      !faces.has(e.frame)
    ) {
      e.flag ??= "No usable face for identification";
      e.value = null;
    }
  }
}

export function repeated(facts: Fact[], label: string) {
  const yes = facts.filter((f) => f.value === true);
  const no = facts.filter((f) => f.value === false);
  if (no.length && yes.length)
    return event("inconclusive", no[0], `${label} samples disagree.`);
  if (new Set(no.map((f) => f.frame)).size >= 2)
    return event("fail", no[0], `${label} differs in multiple samples.`);
  if (new Set(yes.map((f) => f.frame)).size >= 2)
    return event("pass", yes[0], `${label} confirmed in multiple samples.`);
  return event(
    "inconclusive",
    facts[0],
    `${label} needs two usable comparisons.`,
  );
}

export function movement(samples: Evidence[]) {
  const slide = samples.find((e) => e.question === "slide"),
    rigid = samples.find((e) => e.question === "rigid");
  if (
    !slide ||
    !rigid ||
    slide.frame !== rigid.frame ||
    slide.middle !== rigid.middle ||
    slide.comparedTo !== rigid.comparedTo ||
    slide.middle === undefined ||
    typeof slide.comparedTo !== "number"
  )
    return event("inconclusive", slide, "Missing ordered comparisons.");
  if (slide.unchanged)
    return event("fail", slide, "Identical images cannot establish extension.");
  if (slide.value === true && rigid.value === false)
    return event("pass", slide, "Joints separate relative to the tube.");
  if (slide.value === false && rigid.value === true)
    return event("fail", slide, "Joint spacing stays fixed.");
  return event(
    "inconclusive",
    slide,
    "Inconclusive or contradictory relative motion.",
  );
}

export function beforeContact(
  change: ReturnType<typeof event>,
  look: Fact | undefined,
  earlyUnknown: boolean,
) {
  if (
    change.verdict !== "pass" ||
    !look?.value ||
    change.frame === undefined ||
    earlyUnknown ||
    change.frame === look.frame
  )
    return event(
      "inconclusive",
      look,
      "Cannot establish extension before contact.",
    );
  return change.frame < look.frame
    ? change
    : event("fail", look, "Contact precedes the observed extension.");
}

function aggregate(checks: ReturnType<typeof event>[], label: string) {
  return (
    checks.find((c) => c.verdict === "fail") ??
    checks.find((c) => c.verdict === "inconclusive") ??
    checks.at(-1) ??
    event("inconclusive", undefined, `No usable ${label} samples.`)
  );
}

// Extra crops supply positive detail, never independent proof that the whole
// frame is clear. A conflict in the same frame needs another observation.
export function vessel(facts: Evidence[]): Fact {
  const full = facts.find((f) => !f.region);
  if (!full) throw Error("Missing full frame.");
  const positive = facts.some((f) => f.value === true);
  return {
    ...full,
    value:
      positive &&
      (full.value === false ||
        !!full.flag ||
        facts.some(
          (e) => e.value === false && /hull/i.test(e.observation ?? ""),
        ))
        ? null
        : positive
          ? true
          : full.value,
  };
}
function corroborated(positive: Fact[], gap: number) {
  return positive.filter((f) =>
    positive.some(
      (other) =>
        other.frame !== f.frame && Math.abs(f.frame - other.frame) <= gap,
    ),
  );
}

export function orderedReveal(views: { eye: Fact; ship?: Fact }[]) {
  const glimpses = views.flatMap((v) => (v.eye.value ? [v.eye] : []));
  const contact = corroborated(glimpses, 12)[0];
  // A lone possible contact prevents claiming an earlier ship as a fault.
  // A later definite contact cannot resolve that ambiguous ordering.
  const possible = views.findIndex((v) => v.eye.value !== false);
  const early = views
    .slice(0, possible < 0 ? undefined : possible)
    .flatMap((v) => (v.ship?.value ? [v.ship] : []));
  const confirmed = corroborated(early, 24);
  if (confirmed.length)
    return {
      check: event(
        "fail",
        confirmed[0],
        "A distinct ship is visible in neighbouring samples before contact.",
      ),
      early,
      contact,
    };
  const index = views.findIndex((v) => v.eye === contact);
  const after = views
    .slice(index + 1)
    .flatMap((v) => (v.ship?.value ? [v.ship] : []));
  const reveal = corroborated(after, 24)[0];
  if (
    contact &&
    reveal &&
    !views.slice(0, index + 1).some((v) => v.ship && v.ship.value !== false)
  )
    return {
      check: event("pass", reveal, "A confirmed hull follows contact."),
      early: [],
      contact,
    };
  return {
    check: event(
      "inconclusive",
      early[0] ?? after[0],
      "First contact and sustained reveal cannot be ordered.",
    ),
    early: [],
    contact,
  };
}

export function assessTimeline(
  shots: Shot[],
  evidence: Evidence[],
  measure?: (triple: Evidence[]) => ReturnType<typeof event>,
) {
  screen(evidence);
  const select = (question: Fact["question"]) =>
    evidence.filter((e) => e.question === question);
  const people = shots.filter((s) => subjects(s) && s.view !== "detail");
  const within = (s: Shot, e: Fact) =>
    s.startFrame <= e.frame && e.frame < s.endFrame;
  const failedFrames = new Set<number>();
  function compare(group: Shot[], question: Fact["question"]) {
    return aggregate(
      group.map((s) => {
        const samples = select(question).filter((e) => within(s, e));
        const check = repeated(samples, question);
        if (check.verdict === "fail")
          for (const e of samples) {
            if (e.value !== false) continue;
            failedFrames.add(e.frame);
            if (typeof e.comparedTo === "number")
              failedFrames.add(e.comparedTo);
          }
        return check;
      }),
      question,
    );
  }
  const looks = select("looking").sort((a, b) => a.frame - b.frame);
  const views = looks.map((eye) => {
    const region = select("ship").filter((f) => f.frame === eye.frame);
    return { eye, ship: region.length ? vessel(region) : undefined };
  });
  const { check: reveal, early, contact: look } = orderedReveal(views);
  const wheel = select("wheel").find((e) => e.value);
  const sail = select("sail").find(
    (e) =>
      e.value && select("sighting").some((f) => f.frame === e.frame && f.value),
  );
  const target = changeShot(shots);
  const changes = select("slide").map((e) => {
    const start = typeof e.comparedTo === "number" ? e.comparedTo : undefined;
    const shot = shots.find((s) => within(s, e));
    // Retain the comparison for diagnostics, but a movement in another
    // shot or outside the selected action interval cannot earn credit.
    const eligible =
      shot !== undefined &&
      shot === target &&
      start !== undefined &&
      start >= (shot.motionStart ?? shot.startFrame) &&
      e.frame < (shot.motionEnd ?? shot.endFrame);
    return {
      ...(measure ?? movement)(
        evidence.filter(
          (r) =>
            ["slide", "rigid", "sections"].includes(r.question) &&
            r.frame === e.frame &&
            r.middle === e.middle &&
            r.comparedTo === e.comparedTo,
        ),
      ),
      start,
      eligible,
    };
  });
  const change = changes.find((c) => c.eligible && c.verdict === "pass");
  const earlyUnknown = looks.some(
    (e) =>
      e.frame <= (change?.frame ?? 0) &&
      (e.value === null || (e.value && (!look || e.frame < look.frame))),
  );
  const extension = beforeContact(
    change ?? event("inconclusive", undefined, "Missing extension."),
    look,
    earlyUnknown,
  );
  const clue =
    wheel &&
    sail &&
    wheel.frame <= sail.frame &&
    look &&
    sail.frame < look.frame &&
    (!measure || change) &&
    (!change || sail.frame < (change.start ?? 0))
      ? event("pass", sail, "Visible sail along the sightline before use.")
      : event(
          "inconclusive",
          sail ?? wheel,
          "Cannot confirm the wheel and sighting in order.",
        );
  const appearance = compare(people, "appearance"),
    traits = compare(people, "traits");
  const continuityChecks = [
    appearance,
    traits,
    compare(shots.filter(subjects), "sleeves"),
  ];
  for (const question of ["hands", "prop"] as const) {
    const applicable = shots.filter((s) =>
      select(question).some((e) => within(s, e)),
    );
    if (applicable.length) continuityChecks.push(compare(applicable, question));
  }
  const continuity = aggregate(continuityChecks, "continuity");
  const events = {
    appearance,
    traits,
    continuity,
    clue,
    extension,
    contact: look
      ? event("pass", look, "Telescope at eye in neighbouring samples.")
      : event("inconclusive", undefined, "Eye contact unconfirmed."),
    reveal,
  };
  return {
    events,
    changes,
    failedFrames: [...failedFrames],
    earlyFrames: early.map((f) => f.frame),
  };
}
