import { SaveCandidate } from "./SaveCandidate.tsx";
import { StudioUpdate } from "./StudioUpdate.tsx";
import { api } from "./api.ts";
import { GalleryImage } from "./ImageEditor.tsx";
import type { Character } from "../shared/studio-library.ts";
import { CharacterEditor } from "./Characters.tsx";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LibraryImport, type useLibraryImport } from "./LibraryImport.tsx";
import { castIssue, castDetails } from "../shared/cast.ts";
import { h3Profile } from "../shared/h3.ts";
import { shotProfile, maxReferenceDetails } from "../shared/production.ts";
import type { CastMember, Storyboard } from "../shared/storyboard.ts";
import { referenceLabels, type useProjectImages } from "./ImagePicker.tsx";
import { maxVoiceSeconds, maxVoiceMiB } from "../shared/voice-reference.ts";

function VoicePreview({
  member,
  endpoint,
}: {
  member: CastMember;
  endpoint: string;
}) {
  const voice = member.voiceReference;
  if (!voice) return <small>No voice reference assigned</small>;
  return (
    <>
      <span>
        Assigned · {voice.name} · {voice.duration.toFixed(1)} s
      </span>
      <audio
        aria-label={`Voice preview for ${member.name.trim() || "new member"}`}
        controls
        preload="none"
        src={`${endpoint}/${voice.id}`}
      >
        <track kind="captions" />
      </audio>
    </>
  );
}

export function CastUpdateNotice({ cast }: { cast: CastMember[] }) {
  const [characters, setCharacters] = useState<Character[]>([]);
  useEffect(() => {
    let request = 0;
    function refresh() {
      const id = ++request;
      api<Character[]>("/api/characters")
        .then((latest) => {
          if (id === request) setCharacters(latest);
        })
        .catch(() => {
          // Cast reports library errors when opened. Keep the film usable offline.
          if (id === request) setCharacters([]);
        });
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      request++;
      window.removeEventListener("focus", refresh);
    };
  }, []);
  const names = cast.flatMap(({ name, character: pin }) => {
    if (!pin || pin.candidate) return [];
    const latest = characters.find((c) => c.id === pin.id);
    return latest &&
      (pin.revisionId !== latest.revisionId ||
        pin.voice?.revisionId !== latest.voice?.revisionId)
      ? [name]
      : [];
  });
  return names.length ? (
    <small
      id="cast-update"
      title={`Review changes for ${names.join(", ")}. This film still uses its saved versions.`}
    >
      Update available
    </small>
  ) : null;
}

export function CastEditor({
  initial,
  projectId,
  board,
  assets,

  imports,
  edit,
  close,
}: {
  initial?: CastMember | "new";
  projectId: string;
  board: Storyboard;
  assets: ReturnType<typeof useProjectImages>;

  imports: ReturnType<typeof useLibraryImport>;
  edit: (board: Storyboard) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const newMember = useRef<HTMLButtonElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const cast = board.cast ?? [];
  const images = new Map(assets.images.map((i) => [i.id, i]));
  const referenceName = referenceLabels(board, assets.images);
  function label(id: string, owner = member) {
    return (
      owner?.character?.portraits.find((p) => p.id === id)?.description ||
      referenceName(id) ||
      id
    );
  }
  const [member, setMember] = useState<CastMember | undefined>(
    initial === "new" ? undefined : initial,
  );
  const [creating, setCreating] = useState(initial === "new");
  const [characters, setCharacters] = useState<Character[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [selectionError, setSelectionError] = useState("");
  useEffect(() => {
    api<Character[]>("/api/characters")
      .then(setCharacters)
      .catch((e) => setSelectionError(e.message));
  }, []);
  async function select({ id, revisionId }: Character) {
    setSelecting(true);
    setSelectionError("");
    try {
      const next = await api<CastMember>(`/api/projects/${projectId}/cast`, {
        id,
        revisionId,
      });
      for (const image of next.character?.portraits ?? [])
        assets.onImport(image);
      add(next);
    } catch (error) {
      setSelectionError(String(error));
    } finally {
      setSelecting(false);
    }
  }
  function add(next: CastMember) {
    if (castIssue([...cast, next])) setMember(next);
    else {
      edit({ ...board, cast: [...cast, next] });
      if (initial) close();
    }
  }
  const [explicitNone, setExplicitNone] = useState<string>();
  const [missing, setMissing] = useState(new Set<string>());
  const unavailable = (id: string) =>
    missing.has(id) || (assets.ready && !images.has(id));
  function uses(id: string, portraitId?: string) {
    return board.shots.flatMap((shot, i) => {
      const visible = shot.cast?.some(
        (link) =>
          link.memberId === id &&
          (!portraitId || link.portraitId === portraitId),
      );
      const speaking =
        !portraitId &&
        board.brief.performances?.some(
          (p) => p.shotId === shot.id && p.memberId === id,
        );
      return visible || speaking ? [`Shot ${i + 1}`] : [];
    });
  }
  const [uploading, setUploading] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const upload = useRef<AbortController | null>(null);
  const editing = cast.some((m) => m.id === member?.id);
  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);
  useLayoutEffect(() => {
    setVoiceError("");
    if (member?.id) nameField.current?.select();
    else newMember.current?.focus();
    setUploading(false);
    return () => upload.current?.abort();
  }, [member?.id]);
  function update(changes: Partial<CastMember>) {
    if (member) setMember({ ...member, ...changes });
  }
  const voiceEndpoint = `/api/projects/${projectId}/voices`;
  async function uploadVoice(id: string, file: File) {
    setVoiceError("");
    const controller = new AbortController();
    upload.current = controller;
    setUploading(true);
    try {
      const response = await fetch(
        `${voiceEndpoint}?name=${encodeURIComponent(file.name)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: file,
          signal: controller.signal,
        },
      );
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(result.error);
      setMember((current) =>
        current?.id === id
          ? { ...current, voiceReference: result, voiceOverride: true }
          : current,
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      setVoiceError(
        error instanceof Error
          ? error.message
          : "Could not upload the recording.",
      );
    } finally {
      if (!controller.signal.aborted) setUploading(false);
    }
  }
  const original = cast.find((m) => m.id === member?.id);
  const affected =
    member &&
    original &&
    (member.voiceReference?.sha256 !== original.voiceReference?.sha256 ||
      (original.voiceReference && member.name.trim() !== original.name))
      ? board.shots.flatMap((shot, i) =>
          shotProfile(board, shot) === h3Profile.id &&
          board.brief.performances?.some(
            (line) => line.shotId === shot.id && line.memberId === member.id,
          )
            ? [i + 1]
            : [],
        )
      : [];
  const locked =
    member && original
      ? board.shots.findIndex(
          (s, i) =>
            s.locked &&
            (affected.includes(i + 1) ||
              s.cast?.some(
                (link) =>
                  link.memberId === member.id &&
                  JSON.stringify(castDetails(original, link)) !==
                    JSON.stringify(castDetails(member, link)),
              )),
        )
      : -1;
  const issue =
    locked >= 0
      ? `Unlock shot ${locked + 1} before changing its cast.`
      : member?.name.trim() &&
        castIssue([...cast.filter((m) => m.id !== member.id), member]);
  function apply() {
    if (!member) return;
    const next = { ...member, name: member.name.trim() };
    edit({
      ...board,
      shots:
        original && original.name !== next.name
          ? board.shots.map((shot) =>
              shot.locked
                ? {
                    ...shot,
                    cast: shot.cast?.map((link) =>
                      link.memberId === next.id
                        ? {
                            ...link,
                            lockedName: link.lockedName ?? original.name,
                          }
                        : link,
                    ),
                  }
                : shot,
            )
          : board.shots,
      cast: editing
        ? cast.map((m) => (m.id === next.id ? next : m))
        : [...cast, next],
    });
    if (initial) close();
    else setMember(undefined);
  }
  return (
    <dialog
      className="production-pane reference-library"
      aria-label="Cast"
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault();
        if (selecting) return;
        if (initial) close();
        else if (creating) setCreating(false);
        else if (member) setMember(undefined);
        else close();
      }}
    >
      {creating && (
        <CharacterEditor
          onCancel={() => (initial ? close() : setCreating(false))}
          onSave={(saved) => {
            setCreating(false);
            setCharacters((items) => [...items, saved]);
            void select(saved);
          }}
        />
      )}
      {!creating && (
        <div className="reference-heading">
          <h2>Cast</h2>
          <button
            type="button"
            disabled={selecting}
            onClick={() =>
              member && !initial ? setMember(undefined) : close()
            }
          >
            {member ? "Cancel" : "Close Cast"}
          </button>
        </div>
      )}
      {creating ? null : member ? (
        <div className="card-fields">
          {member.character && (
            <small>
              From Characters · {member.character.name}. Changes here apply to
              this film only.
            </small>
          )}
          <label>
            Name
            <input
              ref={nameField}
              maxLength={255}
              value={member.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <label>
            Fixed appearance
            <textarea
              maxLength={maxReferenceDetails}
              value={member.appearance}
              onChange={(e) => update({ appearance: e.target.value })}
            />
          </label>
          <label>
            Default costume
            <textarea
              maxLength={maxReferenceDetails}
              value={member.costume}
              onChange={(e) => update({ costume: e.target.value })}
            />
          </label>
          <label>
            Voice number
            <input
              type="number"
              min={1}
              step={1}
              value={member.voice ?? ""}
              onChange={(e) =>
                update({
                  voice: e.target.value ? Number(e.target.value) : undefined,
                })
              }
            />
          </label>
          <small>
            Optional dialogue cue. A voice number cannot guarantee the same
            voice across takes.
          </small>
          <label>
            {member.voiceReference ? "Replace" : "Upload"} voice reference for{" "}
            {member.name.trim() || "new member"}
            <input
              type="file"
              accept=".wav,.mp3"
              disabled={uploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void uploadVoice(member.id, file);
              }}
            />
          </label>
          <small>
            Optional PCM WAV or MP3 up to {maxVoiceSeconds} seconds and{" "}
            {maxVoiceMiB} MiB. H3 can use up to {h3Profile.maxVoices} voices per
            shot, including off-screen speakers. Link their lines in Storyboard.
            Other speakers can stay unassigned. Changes apply to new renders.
            Saved takes keep their original voices.
          </small>
          {affected.length > 0 && (
            <small role="status">
              Voice changes affect {affected.length === 1 ? "shot" : "shots"}{" "}
              {affected.join(", ")}.
            </small>
          )}
          {uploading && <p role="status">Checking recording…</p>}
          {voiceError && <p role="alert">{voiceError}</p>}
          {member.character?.voiceReference &&
            member.character.voiceReference.id !==
              member.voiceReference?.id && (
              <button
                type="button"
                disabled={uploading}
                onClick={() =>
                  update({
                    voiceReference: member.character?.voiceReference,
                    voiceOverride: undefined,
                  })
                }
              >
                Use pinned voice
              </button>
            )}
          <VoicePreview member={member} endpoint={voiceEndpoint} />
          {member.voiceReference && (
            <button
              type="button"
              disabled={uploading}
              onClick={() => {
                update({ voiceReference: undefined, voiceOverride: true });
                setVoiceError("");
              }}
            >
              Remove voice reference for {member.name.trim() || "new member"}
            </button>
          )}
          <section aria-label="Portraits">
            <h3>Portraits</h3>
            <p>
              {member.character
                ? "Choose this film’s default below. Select None for text only."
                : "Select a portrait below to link it. The first one becomes the default for a new member."}
            </p>
            {!member.character && <LibraryImport {...imports} />}
            <div className="library-grid">
              {(member.character
                ? member.portraitIds
                : [...new Set([...images.keys(), ...member.portraitIds])]
              ).map((id) => {
                const linked = member.portraitIds.includes(id);
                const required = uses(member.id, id);
                return (
                  <button
                    type="button"
                    key={id}
                    disabled={
                      member.character
                        ? unavailable(id)
                        : required.length > 0 || (!linked && unavailable(id))
                    }
                    aria-pressed={
                      member.character
                        ? member.defaultPortraitId === id
                        : linked
                    }
                    aria-label={label(id)}
                    onClick={() =>
                      update(
                        member.character
                          ? { defaultPortraitId: id, portraitOverride: true }
                          : {
                              portraitIds: linked
                                ? member.portraitIds.filter((p) => p !== id)
                                : [...member.portraitIds, id],
                              defaultPortraitId:
                                !editing &&
                                !member.portraitIds.length &&
                                explicitNone !== member.id
                                  ? id
                                  : member.defaultPortraitId === id
                                    ? undefined
                                    : member.defaultPortraitId,
                            },
                      )
                    }
                  >
                    {unavailable(id) ? (
                      <span>Missing portrait</span>
                    ) : (
                      <img
                        src={`${assets.endpoint}/${id}`}
                        alt=""
                        onError={() =>
                          setMissing((prev) => new Set(prev).add(id))
                        }
                      />
                    )}
                    <strong>{label(id)}</strong>
                    <small>
                      {member.character
                        ? member.defaultPortraitId === id
                          ? "Film default"
                          : "Use as default"
                        : required.length
                          ? required.join(", ")
                          : linked
                            ? "Linked"
                            : "Link portrait"}
                    </small>
                  </button>
                );
              })}
            </div>
            <label>
              Default portrait
              <select
                value={member.defaultPortraitId ?? ""}
                onChange={(e) => {
                  setExplicitNone(e.target.value ? undefined : member.id);
                  update({
                    defaultPortraitId: e.target.value || undefined,
                    portraitOverride: member.character ? true : undefined,
                  });
                }}
              >
                <option value="">None</option>
                {member.portraitIds.map((id) => (
                  <option key={id} value={id}>
                    {label(id)}
                  </option>
                ))}
              </select>
            </label>
          </section>
          {!member.defaultPortraitId && images.size > 0 && (
            <small role="status">
              {member.portraitIds.length
                ? "Text only by default. Select a default portrait to use it in shots."
                : "No portrait linked. Select an image above or continue with text only."}
            </small>
          )}
          {member.portraitIds.some(unavailable) && (
            <p role="alert">
              {member.character
                ? "Restore missing project portraits to continue."
                : "Unlink missing portraits to continue."}
            </p>
          )}
          {issue && <p role="alert">{issue}</p>}
          <button
            type="button"
            className="primary"
            disabled={
              uploading ||
              imports.uploading ||
              !member.name.trim() ||
              !!issue ||
              member.portraitIds.some(unavailable)
            }
            onClick={apply}
          >
            {editing ? "Apply changes" : "Add member"}
          </button>
        </div>
      ) : (
        <>
          <p>
            Define people for this project. Save the storyboard to keep your
            changes.
          </p>
          {selectionError && <p role="alert">{selectionError}</p>}
          {selecting && <p role="status">Adding Character…</p>}
          <button
            type="button"
            disabled={selecting}
            ref={newMember}
            onClick={() =>
              setMember({
                id: crypto.randomUUID(),
                name: "",
                appearance: "",
                costume: "",
                portraitIds: [],
              })
            }
          >
            Create film-only character
          </button>
          <button
            type="button"
            disabled={selecting}
            onClick={() => setCreating(true)}
          >
            New Character
          </button>
          <ul className="studio-gallery">
            {characters.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  aria-label={`Add ${c.name} to Cast`}
                  disabled={selecting}
                  onClick={() => void select(c)}
                >
                  <GalleryImage name={c.name} images={c.images} />
                  <strong>{c.name}</strong>
                  <small>{c.appearance}</small>
                </button>
              </li>
            ))}
          </ul>
          {!cast.length && <p>No cast members yet.</p>}
          {cast.map((m) => {
            const shots = uses(m.id);
            const latest = characters.find((c) => c.id === m.character?.id);
            return (
              <div key={m.id} className="board-actions">
                <button
                  type="button"
                  disabled={selecting}
                  onClick={() => setMember(m)}
                >
                  Edit {m.name}
                </button>
                <span>
                  {m.portraitIds.length === 1
                    ? "1 portrait"
                    : m.portraitIds.length
                      ? `${m.portraitIds.length} portraits`
                      : "No portraits"}
                  {m.portraitIds.length > 0 &&
                    (m.defaultPortraitId
                      ? ` · Default · ${label(m.defaultPortraitId, m)}`
                      : " · Text only")}
                </span>
                {m.character?.candidate && (
                  <SaveCandidate
                    projectId={projectId}
                    name={m.name}
                    data={{ pinId: m.character.pinId }}
                    onSaved={(
                      character: NonNullable<CastMember["character"]>,
                    ) =>
                      edit({
                        ...board,
                        cast: cast.map((person) =>
                          person === m ? { ...person, character } : person,
                        ),
                      })
                    }
                  />
                )}
                {latest && (
                  <StudioUpdate
                    board={board}
                    projectId={projectId}
                    member={m}
                    latest={latest}
                    assets={assets}
                    edit={edit}
                  />
                )}
                <VoicePreview member={m} endpoint={voiceEndpoint} />
                {m.voiceReference && (
                  <button
                    type="button"
                    disabled={selecting}
                    onClick={() =>
                      setMember({
                        ...m,
                        voiceReference: undefined,
                        voiceOverride: true,
                      })
                    }
                  >
                    Remove voice reference for {m.name}
                  </button>
                )}
                {shots.length > 0 && (
                  <small>{shots.join(", ")} · Remove assignments first.</small>
                )}
                <RemoveCastMember
                  board={board}
                  member={m}
                  disabled={selecting}
                  edit={(next) => {
                    edit(next);
                    newMember.current?.focus();
                  }}
                />
              </div>
            );
          })}
        </>
      )}
    </dialog>
  );
}

export function RemoveCastMember({
  board,
  member,
  edit,
  disabled,
  compact,
}: {
  board: Storyboard;
  member: CastMember;
  edit: (next: Storyboard) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const assigned =
    board.shots.some((shot) =>
      shot.cast?.some((link) => link.memberId === member.id),
    ) || board.brief.performances?.some((p) => p.memberId === member.id);
  const label = compact
    ? `Remove ${member.name} from cast`
    : `Remove ${member.name}`;
  return (
    <button
      type="button"
      disabled={disabled || assigned}
      aria-label={label}
      title={assigned ? "Unlink shots and dialogue first" : label}
      onClick={() => {
        if (
          window.confirm(
            `Remove ${member.name} from Cast? ${member.character && !member.character.candidate ? "The Character stays in the studio." : "This removes the role from this film."}`,
          )
        ) {
          edit({
            ...board,
            cast: board.cast?.filter((item) => item.id !== member.id),
          });
        }
      }}
    >
      {compact ? "×" : label}
    </button>
  );
}
