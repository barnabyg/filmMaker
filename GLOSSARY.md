# filmMaker glossary

- **Scenario** — the filmmaker's description of the sequence, including dialogue quoted where it occurs.
- **Story beat** — an action or reveal that needs a visible interval in the cut. Guided planning assigns one beat to each shot.
- **Visibility constraint** — what a shot must show, what may appear and what the audience must not see until a later reveal. A prop can be present in the story while remaining hidden from the camera.
- **Continuity fact** — a named subject's attribute, such as a lamp's power or a prop's owner. Its closing value carries forward until a visible change or an explained discontinuity.
- **Persistent identity** — a [continuity fact](docs/persistent-identities.md) describing the stable visible features of one named person, setting or prop. State, location and ownership can change independently.
- **Storyboard** — an ordered, editable plan of shots. A saved revision can be rendered after the planner disconnects.
- **Shot** — one planned action or camera view, with a duration target and instructions for generating its footage. In full-take projects the H3 take sets the actual shot length and Wan contributes five seconds, before manual trims.
- **Take** — one render of a shot, with its media and the settings and reference inputs used to produce it. A shot can have several takes.
- **Cut** — an ordered selection of takes, source offsets and trims with a common export size and frame rate. A finished cut has a playable MP4.
- **Observed action interval** — the source frames that show a planned action in a particular take. [Interval repair](docs/action-intervals.md) keeps this evidence separate from the planned timing.
- **Source offset** — the number of export frames to skip in a take before applying the shot’s trims. Moving this offset moves the visible interval without changing the cut’s duration.
- **Cast** — the roster of people in a project, saved with the storyboard.
- **Cast member** — one person with a stable ID, a name, fixed appearance, default costume, optional voice number, optional Voice reference and zero or more linked portraits. A Character reference is an image in a workflow input role. Assigning that role does not create a person.
- **Voice reference** — an optional project recording linked to a Cast member. It guides the sound of that person's linked H3 dialogue independently of the speaker number or portrait.
- **Reference** — a project asset supplied to a shot in a specific role, such as an opening frame, a character, or a setting.
- **Continuation** — a shot that consumes media from a particular earlier take. Replacing that take can affect the continuation.
- **Workflow profile** — a versioned filmMaker graph and its supported inputs, outputs, and render settings for a generator installation.
