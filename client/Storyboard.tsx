import "./storyboard-preview.css";
import { PaneControls } from "./PaneControls.tsx";
import { updateOrder } from "../shared/blocking.ts";
import { resolveRuntime } from "../shared/timing.ts";
import { shotTitle } from "./shotTitle.ts";
import { PromptEditor } from "./PromptEditor.tsx";
import { ContinuityEditor } from "./ContinuityEditor.tsx";
import type { Navigation } from "./Stages.tsx";
import { CheckField, FieldIssue } from "./CheckField.tsx";
import { FilmStudio } from "./FilmStudio.tsx";
import {
  cutTimeline,
  shotSeconds,
  minimumCutDuration,
  exportSettingsMessage,
} from "../shared/film.ts";
import { cutPreview } from "./cutPreview.ts";
import {
  type ReactNode,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal, flushSync } from "react-dom";
import {
  blankShot,
  blankStoryboard,
  shotFields,
  planningProfiles,
  shotValidation,
  type CheckTarget,
  type Shot,
  type Brief,
  type Storyboard as Board,
} from "../shared/storyboard.ts";
import { textProfile, type Take } from "../shared/types.ts";
import { OpeningTransition } from "./OpeningTransition.tsx";
import { openingProfile, type ImageAsset } from "../shared/opening.ts";
import { useLibraryImport } from "./LibraryImport.tsx";
import { ShotReferences, assignmentTitle } from "./ShotReferences.tsx";
import { FilmLibrary, type LibraryView } from "./FilmLibrary.tsx";
import { FilmSelections } from "./FilmSelections.tsx";
import { ShotTimeline } from "./ShotTimeline.tsx";
import { CastEditor, CastUpdateNotice } from "./CastEditor.tsx";
import { ShotCast, ShotSetting } from "./ShotCast.tsx";
import { FilmImages } from "./FilmImages.tsx";
import { ReferenceCreator } from "./ReferenceCreator.tsx";
import { h3Profile, swapPictureLabels } from "../shared/h3.ts";
import { InputInspector, type EditorScope } from "./InputInspector.tsx";
import {
  type Binding,
  planningImages,
  automaticImages,
  selectedImageIds,
  libraryImages,
  withWanDurations,
  effectiveInputs,
  isH3Film,
} from "../shared/production.ts";
import { h3Size } from "../shared/native.ts";
import { referenceLabels, type useProjectImages } from "./ImagePicker.tsx";
import { api, ApiError } from "./api.ts";
import {
  clearDraft,
  readDraft,
  projectDraftKey,
  writeDraft,
  type StoredDraft,
} from "./storyboard-draft.ts";
import "./storyboard.css";
import "./production.css";
import "./readiness.css";
import "./shot-editor.css";
import "./shot-rail.css";
import { PlanningImages } from "./PlanningImages.tsx";
import { FilmBrief, PlanReview, dialogueNotes } from "./PlanReview.tsx";
import { useStoryboardChecks } from "./useStoryboardChecks.ts";
const operationLabels = {
  loading: "Loading storyboard…",
  planning: "Planning shots…",
  references: "Preparing reference images…",
  drafting: "Drafting image prompts…",
  checking: "Checking storyboard…",
  reconciling: "Checking the latest saved revision…",
  saving: "Saving storyboard…",
  refreshing: "Opening the latest saved revision…",
  idle: "",
};

export function Storyboard({
  statusBar,
  navigation,
  projectId,
  projectName,
  takes,
  assets: projectAssets,
  children,
  onOperation,
}: {
  statusBar: HTMLElement | null;
  navigation: Navigation;
  children: (
    assets: ReturnType<typeof useProjectImages>,
    cast: Board["cast"],
    projectWorkflow?: string,
  ) => ReactNode;
  onOperation: (label: string) => void;
  projectId: string;
  projectName: string;
  takes: Take[];
  assets: ReturnType<typeof useProjectImages>;
}) {
  const { stage, navigate, cut } = navigation;
  const editing = stage === "Storyboard";
  const endpoint = `/api/projects/${projectId}/storyboard`;
  const [board, setBoard] = useState<Board>(blankStoryboard);
  const assets = {
    ...projectAssets,
    images: libraryImages(board, projectAssets.images),
  };
  const filmImages = {
    ...assets,
    images: assets.images.filter(
      (image) =>
        !image.origin &&
        (!image.generated || image.generated.role === "Opening image"),
    ),
  };
  const [selection, select] = useState("");
  const [marked, setMarked] = useState<string[]>([]);
  function mark(id: string, checked: boolean) {
    setMarked((previous) =>
      checked
        ? [...new Set([...previous, id])]
        : previous.filter((key) => key !== id),
    );
  }
  const selectedShots = board.shots.filter((s) => marked.includes(s.id));
  function lockShot(shot: Shot, locked: boolean) {
    const place = board.filmSettings?.find((p) => p.id === shot.settingId);
    const old = shot.lockedSetting?.setting.views.find(
      (v) => v.id === shot.viewId,
    );
    const current =
      old && place?.setting.views.find((v) => v.studioId === old.studioId);
    return {
      ...shot,
      locked,
      lockedSetting: locked ? (shot.lockedSetting ?? place) : undefined,
      viewId: !locked && current ? current.id : shot.viewId,
      cast: locked
        ? shot.cast
        : shot.cast?.map(({ lockedName, ...link }) => {
            const prior = shot.frozenCast?.find(
              (m) => m.id === link.memberId,
            )?.character;
            const source = prior?.portraits.find(
              (p) => p.id === link.portraitId,
            );
            if (!source) return link;
            const current = board.cast?.find(
              (m) => m.id === link.memberId,
            )?.character;
            return {
              ...link,
              portraitId: current?.portraits.find(
                (p) => p.studioId === source.studioId,
              )?.id,
            };
          }),
      frozenCast: locked ? shot.frozenCast : undefined,
    };
  }
  function lockSelection(locked: boolean) {
    edit({
      ...board,
      shots: board.shots.map((s) =>
        marked.includes(s.id) ? lockShot(s, locked) : s,
      ),
    });
  }
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [scope, setScope] = useState<EditorScope>("shot");
  const {
    output,
    onOutput,
    workflowCheck,
    checked,
    correction,
    timeline,
    invalidExport,
    expanded,
    setExpanded,
    check,
    invalidate,
    report,
  } = useStoryboardChecks(endpoint, board);
  const [pickerRole, setPickerRole] = useState<Binding["role"]>();
  const [studio, setStudio] = useState<LibraryView>();
  const [galleryRevision, refreshGallery] = useState(0);
  const [castOpen, setCastOpen] = useState<
    boolean | "new" | NonNullable<Board["cast"]>[number]
  >(false);
  const filmDialog = useRef<HTMLDialogElement>(null);
  const castTrigger = useRef<HTMLButtonElement>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const libraryTrigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  function closeLibrary() {
    flushSync(() => {
      setPickerRole(undefined);
      setLibraryOpen(false);
    });
    if (libraryTrigger.current?.isConnected)
      libraryTrigger.current.focus({ preventScroll: true });
    else if (pickerRole)
      reviewRef.current
        ?.querySelector<HTMLButtonElement>(
          `[aria-label="${assignmentTitle(pickerRole, proposedIndex)}"]`,
        )
        ?.focus();
  }
  const galleryScroll = useRef(0);
  const [assetId, setAsset] = useState("");
  const imports = useLibraryImport(assets, ({ id }) => {
    setAsset(id);
    if (
      stage === "Brief" &&
      board.planningImageIds &&
      !board.planningImageIds.includes(id)
    )
      flushSync(() =>
        edit({
          ...board,
          planningImageIds: [...(board.planningImageIds ?? []), id],
        }),
      );
  });
  const [failedReference, setFailedReference] = useState("");
  const [retryUrls, setRetryUrls] = useState<Record<string, string>>({});
  const [previewReference, setPreviewReference] = useState("");
  function showReference(id: string) {
    player.current?.pause();
    setFailedReference("");
    setPreviewReference(id);
    setPreview("reference");
  }
  const [operation, setOperation] =
    useState<keyof typeof operationLabels>("loading");
  const busy = operationLabels[operation];
  useEffect(() => onOperation(busy), [busy, onOperation]);
  const [submissionFailure, setSubmissionFailure] = useState("");
  const [saveError, setSaveError] = useState("");
  const [planRequest, setPlanRequest] = useState<{
    id: string;
    started: number;
  }>();
  const [planError, setPlanError] = useState("");
  const [proposal, setProposal] = useState<{
    filmSettings?: Board["filmSettings"];
    cast?: Board["cast"];
    shots: Shot[];
    brief?: Brief;
    defaults?: Board["defaults"];
    base: Board;
    id: string;
  } | null>(null);
  const [proposedIndex, setProposedIndex] = useState(0);
  const proposedBoard = proposal && {
    ...board,
    defaults: proposal.defaults ?? board.defaults,
    filmSettings: proposal.filmSettings ?? board.filmSettings,
    cast: proposal.cast ?? board.cast,
    brief: proposal.brief ?? board.brief,
    shots: proposal.shots,
  };
  const reviewingBoard = editing && proposedBoard;
  const stale = !!proposal && proposal.base !== board;
  function updateProposal(id: string, changes: Partial<Shot>) {
    if (!proposal) return;
    setError("");
    setSaveError("");
    setProposal({
      ...proposal,
      shots: proposal.shots.map((s) =>
        s.id === id && !s.locked
          ? {
              ...s,
              ...changes,
              state: s.state && { ...s.state, preserve: true },
            }
          : s,
      ),
    });
  }
  const [dirty, setDirty] = useState(false);
  const draftKey = projectDraftKey(projectId);
  const [saved, setSaved] = useState<Board>();
  const savedSnapshot = useMemo(() => JSON.stringify(saved), [saved]);
  const replacesRevision = dirty && saved && board.revision !== saved.revision;
  const draftSlot = useRef<string>(undefined);
  const storedDraft = useRef<StoredDraft | null>(null);
  const [draft, setDraft] = useState<Board | null>(null);
  const [unreadableDraft, setUnreadableDraft] = useState(false);
  const [recoveryError, setRecoveryError] = useState(false);
  function clearMatchingDraft() {
    if (storedDraft.current === null) return;
    try {
      clearDraft(storedDraft.current);
      storedDraft.current = null;
    } catch {
      setRecoveryError(true);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    api<Board>(endpoint)
      .then(async (saved) => {
        if (controller.signal.aborted) return;
        setBoard(saved);
        setSaved(saved);
        try {
          const recovered = await readDraft(draftKey, saved, controller.signal);
          if (controller.signal.aborted) return;
          draftSlot.current = recovered.key;
          setUnreadableDraft(recovered.unreadable);
          storedDraft.current = recovered?.stored ?? null;
          setDraft(recovered?.board ?? null);
        } catch {
          setRecoveryError(true);
        }
        setStatus(`Saved revision ${saved.revision}`);
      })
      .catch((e) => setError(String(e)))
      .finally(() => setOperation("idle"));
    return () => controller.abort();
  }, [endpoint, draftKey]);
  const index = Math.max(
    0,
    board.shots.findIndex((s) => s.id === selection),
  );
  const shot = board.shots[index];
  function edit(next: Board) {
    next = withWanDurations(next);
    // An incomplete size cannot be corrected once the H3 controls disappear.
    if (
      next.h3Resolution &&
      next.filmPreset &&
      !h3Size(next.filmPreset, next.h3Resolution) &&
      !isH3Film(next)
    )
      next = { ...next, h3Resolution: undefined };
    invalidate();
    setSaveError("");
    setBoard(next);
    const serialized = JSON.stringify(next);
    const changed = serialized !== savedSnapshot;
    if (changed) persistDraft(serialized);
    else clearMatchingDraft();
    setDirty(changed);
    setPlanError("");
    setStatus(changed ? "Unsaved changes" : `Saved revision ${next.revision}`);
    setError("");
  }
  function persistDraft(serialized: string) {
    try {
      if (!draftSlot.current) throw new Error("Draft storage unavailable");
      storedDraft.current = writeDraft(draftSlot.current, serialized);
      setRecoveryError(false);
    } catch {
      setRecoveryError(true);
    }
  }
  function changePlanningWorkflow(profile: string) {
    const next = { ...board, defaults: { ...board.defaults, profile } };
    const shots = board.shots.map((shot) => {
      if (!shot.locked && !shot.state?.preserve) return shot;
      const previous = effectiveInputs(board, shot).profile;
      return previous === effectiveInputs(next, shot).profile
        ? shot
        : { ...shot, profile: previous };
    });
    edit({ ...next, shots });
  }
  function updateShot(changes: Partial<Shot>) {
    if (
      shot.state &&
      changes.inputs &&
      changes.inputs.references !== shot.inputs?.references
    )
      changes = { ...changes, state: { ...shot.state, preserve: true } };
    edit({
      ...board,
      shots: board.shots.map((s) =>
        s.id === shot.id ? { ...s, ...changes } : s,
      ),
    });
  }
  const optionsRef = useRef<HTMLDialogElement>(null);
  const firstShotRef = useRef<HTMLButtonElement>(null);
  function removeShot() {
    if (shot.locked) return;
    optionsRef.current?.close();
    const shots = board.shots.filter((s) => s.id !== shot.id);
    flushSync(() => {
      mark(shot.id, false);
      select(shots[index]?.id ?? shots.at(-1)?.id ?? "");
      setPreview("shot");
      const performances = board.brief.performances?.map((line) =>
        line.shotId === shot.id && line.memberId
          ? { ...line, memberId: undefined }
          : line,
      );
      edit({ ...board, shots, brief: { ...board.brief, performances } });
    });
    if (!shots.length) firstShotRef.current?.focus();
  }
  const player = useRef<HTMLVideoElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const layout = useRef<HTMLDivElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const scroll = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    // The inspector and cut editor share a scroll container but have independent positions.
    if (tools.current) tools.current.scrollTop = scroll.current.get(stage) ?? 0;
    for (const video of layout.current?.querySelectorAll<HTMLVideoElement>(
      "[hidden] video",
    ) ?? [])
      video.pause();
  }, [stage]);
  const scenarioRef = useRef<HTMLTextAreaElement>(null);
  const reviewRef = useRef<HTMLElement>(null);
  function openBrief() {
    flushSync(() => navigate("Brief"));
    scenarioRef.current?.focus();
  }
  const activeCardRef = useRef<HTMLButtonElement>(null);
  const railRef = useRef<HTMLOListElement>(null);
  const castSection = useRef<HTMLDivElement>(null);
  const referenceSection = useRef<HTMLDivElement>(null);
  const continuitySection = useRef<HTMLFieldSetElement>(null);
  const advancedSection = useRef<HTMLDetailsElement>(null);
  const intentRef = useRef<HTMLTextAreaElement>(null);
  function openAdvanced(intent = false) {
    const section = advancedSection.current;
    if (!section) return;
    section.open = true;
    if (shot?.locked) section.querySelector("summary")?.focus();
    else if (intent) intentRef.current?.focus();
    else jumpTo(section.querySelector(".shot-fields"));
  }
  const shotScroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const pane = shotScroll.current;
    if (!pane || !editing || !shot?.id) return;
    const revealFocused = () => {
      const control = document.activeElement;
      if (
        control instanceof HTMLElement &&
        pane.contains(control) &&
        !control.closest("dialog")
      )
        control.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    pane.addEventListener("focusin", revealFocused);
    const observer = new ResizeObserver(revealFocused);
    observer.observe(pane);
    if (pane.firstElementChild) observer.observe(pane.firstElementChild);
    return () => {
      observer.disconnect();
      pane.removeEventListener("focusin", revealFocused);
    };
  }, [editing, shot?.id]);
  function jumpTo(section: HTMLElement | null) {
    const first = section?.querySelector<HTMLElement>(
      "button:enabled, input:enabled, select:enabled, textarea:enabled, summary",
    );
    if (
      first?.matches("summary") &&
      first.parentElement instanceof HTMLDetailsElement
    )
      first.parentElement.open = true;
    first?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: "start" });
  }
  useLayoutEffect(() => {
    if (!editing || !shot?.id) return;
    const rail = railRef.current;
    const card = rail?.children[index];
    if (!rail || !(card instanceof HTMLElement)) return;
    function reveal(list: HTMLElement, active: HTMLElement) {
      // Leave keyboard and batch navigation alone while browsing other shots.
      if (
        list.contains(document.activeElement) &&
        !active.contains(document.activeElement)
      )
        return;
      const frame = list.getBoundingClientRect();
      const item = active.getBoundingClientRect();
      if (item.top < frame.top + 4) list.scrollTop += item.top - frame.top - 4;
      else if (item.bottom > frame.bottom - 4)
        list.scrollTop += item.bottom - frame.bottom + 4;
    }
    const observer = new ResizeObserver(() => reveal(rail, card));
    observer.observe(rail);
    observer.observe(card);
    reveal(rail, card);
    return () => observer.disconnect();
  }, [index, editing, shot?.id]);
  const backRef = useRef<HTMLButtonElement>(null);
  function focusEditor() {
    const target = promptRef.current?.matches(":enabled")
      ? promptRef.current
      : backRef.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center", inline: "nearest" });
  }
  const restoreRef = useRef<HTMLButtonElement>(null);
  function returnToStoryboard() {
    flushSync(() => navigate("Storyboard"));
    if (draft) restoreRef.current?.focus();
    else if (shot) focusEditor();
    else firstShotRef.current?.focus();
  }
  function openShot(id: string, shots?: Shot[], brief = board.brief) {
    flushSync(() => {
      if (shots) edit({ ...board, shots, brief });
      if (!editing) navigate("Storyboard");
      setLibraryOpen(false);
      setPickerRole(undefined);
      select(id);
      setFailedReference("");
      setPreview("shot");
    });
    const active = shotTakes.get(id);
    if (active && unavailable.has(active.id)) player.current?.load();
    focusEditor();
  }
  function addShot() {
    const added = blankShot();
    const workflow = planningProfiles.find(
      (p) => p.id === board.defaults?.profile,
    );
    if (workflow) added.duration = Math.max(added.duration, workflow.min);
    openShot(added.id, [...board.shots, added]);
  }
  function moveControls(position: number) {
    return (
      <>
        <button
          type="button"
          disabled={position === 0}
          onClick={() => move(position, -1)}
        >
          Move up
        </button>
        <button
          type="button"
          disabled={position === board.shots.length - 1}
          onClick={() => move(position, 1)}
        >
          Move down
        </button>
      </>
    );
  }
  function reorderCut(id: string, cut: Board) {
    if (cut.shots.length < 2) return null;
    const byId = new Map(cut.shots.map((s) => [s.id, s]));
    if (
      proposal ||
      board.shots.length !== cut.shots.length ||
      board.shots.some((s) => {
        const prior = byId.get(s.id);
        return (
          !prior ||
          JSON.stringify({ ...prior, locked: s.locked }) !==
            JSON.stringify(s) ||
          JSON.stringify(effectiveInputs(cut, prior)) !==
            JSON.stringify(effectiveInputs(board, s))
        );
      })
    )
      return (
        <small>Resolve storyboard changes before reordering the cut.</small>
      );
    const position = board.shots.findIndex((s) => s.id === id);
    return (
      <div className="cut-order">
        <strong>Review shot · position {position + 1}</strong>
        {moveControls(position)}
        <small>Save storyboard to apply the order and all other edits.</small>
      </div>
    );
  }
  function move(index: number, offset: number) {
    const shots = [...board.shots];
    const [shot] = shots.splice(index, 1);
    shots.splice(index + offset, 0, shot);
    select(shot.id);
    edit({ ...board, shots });
  }
  function refreshImages() {
    return api<ImageAsset[]>(assets.endpoint)
      .then((images) => images.forEach(assets.onImport))
      .catch((e) => setError(String(e)));
  }
  const planFromText =
    !board.shots.length &&
    board.defaults?.profile === h3Profile.id &&
    !assets.images.length &&
    !board.defaults.references?.length;
  async function plan(guided: boolean) {
    const defaults =
      !guided && planFromText
        ? { ...board.defaults, profile: textProfile.id }
        : board.defaults;
    const brief = {
      ...board.brief,
      runtime: resolveRuntime(board.brief).seconds,
      runtimeEdited: board.brief.runtimeEdited ?? board.brief.runtime !== 20,
    };
    const prepareReferences = guided && automaticImages(board, assets.images);
    const planningImageIds = selectedImageIds(board, assets.images);
    const request = guided
      ? undefined
      : { id: crypto.randomUUID(), started: Date.now() };
    setPlanRequest(request);
    setOperation("planning");
    setPlanError("");
    setError("");
    try {
      const result = await api<{
        shots: Shot[];
        brief?: Brief;
        cast?: Board["cast"];
      }>(`${endpoint}/plan`, {
        ...board,
        progressId: request?.id,
        defaults,
        brief,
        planningImageIds,
        ...(guided && {
          guided,
          prepareReferences,
          allowImageGeneration: prepareReferences,
          settings: output,
        }),
      });
      setProposedIndex(0);
      setProposal({
        ...result,
        brief: result.brief ?? brief,
        defaults,
        base: board,
        id: crypto.randomUUID(),
      });
      navigation.navigateIfUnchanged("Storyboard");
      setStatus("Review the proposed changes");
    } catch (e) {
      // A failed batch may already have added stills. Keep the submitted
      // selection stable so an unchanged retry resumes that batch.
      if (prepareReferences && !board.planningImageIds)
        edit({ ...board, planningImageIds });
      else
        setStatus(
          dirty ? "Unsaved changes" : `Saved revision ${board.revision}`,
        );
      setPlanError(e instanceof Error ? e.message : String(e));
    } finally {
      if (prepareReferences) await refreshImages();
      setOperation("idle");
    }
  }
  async function preflight() {
    setSubmissionFailure("");
    setOperation("checking");
    setError("");
    try {
      const result = await check();
      if (result && "shots" in result)
        setStatus(
          `${result.shots} shots ready · ${dirty ? "Unsaved changes" : `Saved revision ${board.revision}`}`,
        );
      return result;
    } finally {
      setOperation("idle");
    }
  }
  async function checkSavedRevision(localDraft: Board | null) {
    try {
      const latest = await api<Board>(endpoint);
      if (latest.revision === saved?.revision) return true;
      invalidate();
      setSaved(latest);
      setBoard(latest);
      setDraft(localDraft);
      setDirty(false);
      setProposal(null);
      setStatus(
        `Saved revision ${latest.revision} · Review the updated storyboard.`,
      );
      setError("");
    } catch (e) {
      setSaveError(String(e));
      setError(String(e));
    }
    return false;
  }
  async function resolveDraft(restore: boolean) {
    if (!draft) return;
    setOperation("reconciling");
    try {
      if (!(await checkSavedRevision(draft))) return;
      setSaveError("");
      if (restore) {
        invalidate();
        setBoard(draft);
        setDirty(true);
        if (stage === "Review & export" || stage === "Generate")
          navigate(draft.shots.length ? "Storyboard" : "Brief");
        setStatus("Unsaved changes");
      } else clearMatchingDraft();
      setDraft(null);
      setError("");
    } finally {
      setOperation("idle");
    }
  }
  async function save(candidate = board) {
    if (!saved) return;
    if (
      replacesRevision &&
      !window.confirm(
        `Save this draft based on revision ${board.revision} over saved revision ${saved.revision}?`,
      )
    )
      return;
    setSaveError("");
    setOperation("saving");
    try {
      const submitted = {
        ...candidate,
        planningImageIds: selectedImageIds(candidate, assets.images),
        revision: saved.revision,
      };
      // A lost response must still match the explicit image selection saved by the server.
      if (dirty && !proposal && !board.planningImageIds)
        persistDraft(
          JSON.stringify({ ...submitted, revision: board.revision }),
        );
      const result = await api<Board>(
        endpoint,
        proposal ? { ...submitted, acceptProposal: true } : submitted,
      );
      invalidate();
      clearMatchingDraft();
      setSaved(result);
      setDirty(false);
      setBoard(result);
      setStatus(`Saved revision ${result.revision}`);
      setError("");
      return true;
    } catch (e) {
      if (proposal) {
        setError(e instanceof Error ? e.message : String(e));
        return false;
      }
      if (e instanceof ApiError && e.target) {
        setError("");
        report(e);
      } else setError(String(e));
      setSaveError(`${e} Retry saving the storyboard.`);
      if (e instanceof ApiError && e.status === 409) {
        await checkSavedRevision(dirty ? board : null);
      }
    } finally {
      setOperation("idle");
    }
  }
  async function acceptProposal() {
    if (!proposal || !proposedBoard || stale || !(await save(proposedBoard)))
      return;
    flushSync(() => {
      setProposal(null);
      select(
        proposal.shots.some((s) => s.id === selection)
          ? selection
          : proposal.shots[0].id,
      );
      setPreview("shot");
    });
    focusEditor();
  }
  async function continueToRender() {
    const result = await preflight();
    if (!result) return;
    if ("target" in result) {
      setExpanded(false);
      correct(result.target);
      return;
    }
    if (dirty && !(await save())) return;
    flushSync(() => navigate("Generate"));
    document.getElementById("film-generation")?.focus();
  }
  const resolved = shot && effectiveInputs(board, shot);
  const profile = planningProfiles.find((p) => p.id === resolved?.profile);
  const issue =
    shot &&
    shotValidation(
      { ...shot, profile: resolved.profile },
      invalidExport === "fps" ? undefined : timeline[index].frames,
    );
  function correct(target: CheckTarget) {
    flushSync(() => {
      // The failed check must release the disabled editor before focus moves.
      setOperation("idle");
      const localOutput =
        target.field.startsWith("export-") &&
        (stage === "Review & export" || stage === "Generate");
      if (localOutput && stage === "Review & export")
        document.getElementById("review-export")?.click();
      if (target.field === "runtime") navigate("Brief");
      else if (!localOutput && target.field !== "check") navigate("Storyboard");
      setLibraryOpen(!!target.assetId);
      if (target.shotId) {
        select(target.shotId);
        setPreview("shot");
      }
      if (target.scene) setScope(`scene:${target.scene}`);
      else if (target.scope) setScope(target.scope);
      if (target.assetId) {
        setAsset(target.assetId);
      }
    });
    let field =
      document.getElementById(`board-${target.field}`) ??
      document.getElementById("board-check");
    if (target.field === "references" && target.shotId) {
      const selected = board.shots.find((s) => s.id === target.shotId);
      if (selected && !effectiveInputs(board, selected).references.length)
        field =
          layout.current?.querySelector<HTMLButtonElement>(
            ".production-inspector button.shot-reference",
          ) ?? field;
    }
    if (field?.matches(":disabled"))
      field = document.getElementById("board-unlock");
    for (
      let details = field?.closest("details");
      details;
      details = details.parentElement?.closest("details")
    )
      details.open = true;
    field?.focus();
    field?.scrollIntoView({ block: "center", inline: "nearest" });
  }
  function generationBlocker() {
    if (busy) return busy;
    if (!assets.ready) return assets.error || "Loading reference images…";
    if (!savedSnapshot) return error || "Loading storyboard.";
    if (draft) return "Restore or discard the storyboard draft.";
    if (proposal) return "Apply or discard the proposed shots.";
    if (!board.shots.length) return "Add a shot to the storyboard.";
    if (checked) return `${checked.message} Retry with Check storyboard.`;
    if (correction) return correction.message;
    return workflowCheck ? "" : "Checking storyboard workflows…";
  }
  const blocker = generationBlocker();
  const pendingDraft = useRef<Board | null>(null);
  pendingDraft.current = dirty ? board : draft;
  const [preview, setPreview] = useState<"shot" | "reference">("shot");
  const [unavailable, setUnavailable] = useState(new Set<string>());
  function mediaState(id: string, failed: boolean) {
    setUnavailable((previous) => {
      const next = new Set(previous);
      if (failed) next.add(id);
      else next.delete(id);
      return next;
    });
  }
  const { shotTakes, pendingTakes } = useMemo(() => {
    const byShot = new Map<string, Take>();
    const pendingTakes = new Map<string, Take>();
    const selected = new Set(cut?.takeIds);
    for (const take of takes) {
      if (!take.shotId) continue;
      if (
        ["queued", "waiting", "rendering"].includes(take.status) &&
        !pendingTakes.has(take.shotId)
      )
        pendingTakes.set(take.shotId, take);
      const previous = byShot.get(take.shotId);
      if (
        selected.has(take.id) ||
        !previous ||
        (previous.status !== "ready" && take.status === "ready")
      )
        byShot.set(take.shotId, take);
    }
    return { shotTakes: byShot, pendingTakes };
  }, [takes, cut]);
  const take = shot && shotTakes.get(shot.id);
  const readyTake = take?.status === "ready" ? take : undefined;
  const sourceTimes = useMemo(
    () =>
      cut &&
      new Map(
        cutTimeline(cut).map((s, i) => [
          cut.takeIds[i],
          s.sourceStart / cut.settings.fps,
        ]),
      ),
    [cut],
  );
  const previewUrl = useMemo(() => cutPreview(cut), [cut]);
  const pictures = resolved?.references ?? [];
  const pictureIndex =
    preview === "reference"
      ? Math.max(
          0,
          pictures.findIndex((r) => r.imageId === previewReference),
        )
      : 0;
  const picture = pictures[pictureIndex]?.imageId ?? "";
  const pictureUrl = `${assets.endpoint}/${picture}`;
  const referenceName = referenceLabels(board, assets.images);
  const pictureName = referenceName(picture);
  const showingPicture = !!picture && (!readyTake || preview === "reference");
  const fieldIssue =
    !checked && invalidExport === "fps"
      ? { field: `export-${invalidExport}`, message: exportSettingsMessage }
      : checked &&
          (!checked.target.shotId || checked.target.shotId === shot?.id) &&
          (!checked.target.scope ||
            (checked.target.scene
              ? `scene:${checked.target.scene}` === scope
              : checked.target.scope === scope))
        ? { field: checked.target.field, message: checked.message }
        : issue;
  const separateInspector =
    !shot || (shot.locked && scope.startsWith("scene:"));
  const sharedInspector = separateInspector && (
    <InputInspector
      sharedOnly
      scope={scope}
      setScope={setScope}
      board={board}
      edit={edit}
      shot={blankShot()}
      update={updateShot}
      images={filmImages.images}
    />
  );
  const briefDisabled = !!busy || !saved || !!draft;
  const disabled = briefDisabled || !assets.ready;
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  const [createFormat, setCreateFormat] = useState<HTMLDivElement | null>(null);
  const showDetails = correction && !disabled && !proposal;
  function reviewProposal() {
    if (!editing) flushSync(() => navigate("Storyboard"));
    reviewRef.current?.focus();
  }
  const checkSummary =
    proposal && !editing ? (
      <button type="button" onClick={reviewProposal}>
        Review proposal
      </button>
    ) : (
      showDetails && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          Generation details
        </button>
      )
    );
  const checkDisabled = disabled || !board.shots.length || !!proposal;
  const continueButton = (
    <button
      type="button"
      className="primary"
      disabled={checkDisabled}
      onClick={continueToRender}
    >
      {checked?.target.field === "references" && editing
        ? "Fix references"
        : dirty
          ? "Save & continue to render"
          : "Continue to render"}
    </button>
  );
  const checkButton = (
    <button
      type="button"
      id="board-check"
      disabled={checkDisabled}
      aria-describedby={checkDisabled ? "generation-readiness" : undefined}
      onClick={preflight}
    >
      Check storyboard
    </button>
  );
  function openLibrary(trigger: HTMLButtonElement, role?: Binding["role"]) {
    setPickerRole(role);
    libraryTrigger.current = trigger;
    setAsset(
      (editing &&
        resolved?.references.find(
          (r) =>
            (!role || r.role === role) &&
            filmImages.images.some((i) => i.id === r.imageId),
        )?.imageId) ||
        filmImages.images.find((i) => i.id === assetId)?.id ||
        filmImages.images[0]?.id ||
        "",
    );
    setLibraryOpen(true);
  }
  const references = (
    <div className="reference-heading">
      <strong>References</strong>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={(event) => openLibrary(event.currentTarget)}
      >
        Manage images
      </button>
      {shot && (
        <ShotReferences
          board={board}
          shot={shot}
          endpoint={assets.endpoint}
          name={referenceName}
          open={openLibrary}
        />
      )}
    </div>
  );
  function openCast(
    trigger: HTMLButtonElement,
    initial: typeof castOpen = true,
  ) {
    castTrigger.current = trigger;
    setCastOpen(initial);
  }
  const panels = (
    <FilmSelections
      board={board}
      assets={assets}
      edit={edit}
      projectId={projectId}
      imageCount={planningImages(board, filmImages.images).length}
      galleryRevision={galleryRevision}
      setStudio={setStudio}
      openCast={openCast}
    />
  );
  function saveLabel() {
    if (operation === "saving") return "Saving…";
    if (draft) return "Unsaved browser draft";
    if (proposal)
      return (
        <button type="button" onClick={reviewProposal}>
          Unsaved proposal · Review
        </button>
      );
    if (stage !== "Generate")
      return (
        <>
          <span role="status" aria-label="Storyboard status">
            {status}
          </span>
          {(dirty || saveError) && (
            <>
              <span> · Revision {board.revision}</span>
              <button type="button" disabled={disabled} onClick={() => save()}>
                {saveError ? "Save failed · Retry" : "Save changes"}
              </button>
            </>
          )}
        </>
      );
    if (dirty || saveError)
      return (
        <button type="button" disabled={disabled} onClick={() => save()}>
          {saveError ? "Save failed · Retry" : "Unsaved changes · Save"}
        </button>
      );
    return board.revision ? "Saved" : "New storyboard";
  }
  const content = (
    <section className="production storyboard">
      {statusBar &&
        saved &&
        stage !== "Standalone test render" &&
        createPortal(
          <fieldset
            className="save-indicator"
            aria-label="Storyboard save state"
            data-pending={!!(draft || dirty || proposal || saveError)}
          >
            {saveLabel()}
          </fieldset>,
          statusBar,
        )}
      {navigation.studioSlot &&
        createPortal(
          (["Characters", "Settings"] as const).map((kind) => (
            <button
              type="button"
              key={kind}
              aria-label={kind}
              aria-description={kind === "Settings" ? "Film places" : undefined}
              onClick={() => setStudio({ kind, picking: false })}
            >
              {kind === "Settings" ? "Settings · Places" : kind}
            </button>
          )),
          navigation.studioSlot,
        )}
      {studio && (
        <FilmLibrary
          view={studio}
          projectName={projectName}
          projectId={projectId}
          board={board}
          assets={assets}
          edit={edit}
          disabled={disabled || !!proposal}
          close={() => {
            setStudio(undefined);
            refreshGallery((n) => n + 1);
          }}
        />
      )}
      {editing && (
        <dialog
          ref={filmDialog}
          className="film-library"
          aria-label="Cast & settings"
        >
          <button type="button" onClick={() => filmDialog.current?.close()}>
            Return to storyboard
          </button>
          {panels}
        </dialog>
      )}
      {castOpen && (
        <CastEditor
          initial={castOpen === true ? undefined : castOpen}
          projectId={projectId}
          board={board}
          assets={assets}
          imports={imports}
          edit={edit}
          close={() => {
            flushSync(() => setCastOpen(false));
            castTrigger.current?.focus();
          }}
        />
      )}
      {navigation.librarySlot &&
        createPortal(
          <>
            <button
              type="button"
              aria-haspopup="dialog"
              disabled={disabled || !!proposal}
              onClick={(e) => openCast(e.currentTarget)}
              aria-label="Cast"
              aria-describedby="cast-update"
            >
              Cast
              {board.cast?.some(
                (m) => m.character && !m.character.candidate,
              ) && <CastUpdateNotice key={galleryRevision} cast={board.cast} />}
            </button>
            {editing && (
              <button
                type="button"
                disabled={disabled || !!proposal}
                onClick={() => filmDialog.current?.showModal()}
              >
                Cast &amp; settings
              </button>
            )}
            <button
              type="button"
              aria-haspopup="dialog"
              disabled={disabled}
              onClick={(event) => openLibrary(event.currentTarget)}
            >
              Film images
            </button>
          </>,
          navigation.librarySlot,
        )}
      {assets.error && (
        <p role="alert">
          {assets.error}{" "}
          <button type="button" onClick={assets.retry}>
            Retry loading images
          </button>
        </p>
      )}
      {libraryOpen && (
        <FilmImages
          galleryScroll={galleryScroll}
          pickerRole={pickerRole}
          closeButton={closeButton}
          close={closeLibrary}
          board={reviewingBoard || board}
          proposed={!!reviewingBoard}
          edit={
            reviewingBoard
              ? (next) => edit({ ...board, library: next.library })
              : edit
          }
          assets={filmImages}
          generated={assets.images.filter(
            (image) =>
              image.generated && image.generated.role !== "Opening image",
          )}
          selected={assetId}
          select={setAsset}
          selectShot={
            reviewingBoard
              ? (id) => {
                  closeLibrary();
                  document.getElementById(`proposal-${id}`)?.focus();
                }
              : openShot
          }
          imports={imports}
          shot={
            reviewingBoard
              ? reviewingBoard.shots[proposedIndex]
              : editing
                ? shot
                : undefined
          }
          update={(changes) => {
            setScope("shot");
            if (reviewingBoard)
              updateProposal(reviewingBoard.shots[proposedIndex].id, changes);
            else updateShot(changes);
          }}
        />
      )}
      {draft && stage !== "Standalone test render" && (
        <section aria-label="Storyboard draft">
          <p aria-live="polite">
            Unsaved browser draft based on revision {draft.revision}. Saved
            revision {board.revision} is open.
          </p>
          {draft.revision !== board.revision && (
            <p>
              Restore the draft to edit it, or discard it to keep the saved
              storyboard. Saving the restored draft replaces revision{" "}
              {board.revision}.
            </p>
          )}
          <button
            type="button"
            disabled={!!busy}
            ref={restoreRef}
            onClick={() => resolveDraft(true)}
          >
            Restore draft
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => resolveDraft(false)}
          >
            Discard draft
          </button>
        </section>
      )}
      <div ref={layout} className="production-layout" data-stage={stage}>
        <div hidden={stage !== "Brief"} className="planning-stage">
          <fieldset disabled={briefDisabled}>
            <FilmBrief
              settings={!editing && panels}
              planFromText={planFromText}
              generateImages={automaticImages(board, assets.images)}
              imagesReady={assets.ready}
              manual={
                !proposal && !board.shots.length
                  ? returnToStoryboard
                  : undefined
              }
              createFormat={setCreateFormat}
              profile={board.defaults?.profile ?? ""}
              changeProfile={changePlanningWorkflow}
              scenarioRef={scenarioRef}
              existing={!!board.shots.length}
              stale={stale}
              reviewing={!!proposal}
              brief={board.brief}
              change={(brief) => edit({ ...board, brief })}
              plan={plan}
              request={planRequest}
              error={planError}
              planning={operation === "planning"}
              images={
                <PlanningImages
                  board={board}
                  assets={filmImages}
                  available={assets.images}
                  generate={automaticImages(board, assets.images)}
                  edit={edit}
                  openLibrary={openLibrary}
                />
              }
            >
              {assets.ready &&
                board.defaults?.profile === h3Profile.id &&
                !proposal && (
                  <ReferenceCreator
                    key={board.removedImageIds?.length ?? 0}
                    board={board}
                    assets={assets}
                    endpoint={endpoint}
                    edit={edit}
                    creating={operation === "references"}
                    drafting={operation === "drafting"}
                    setOperation={setOperation}
                  />
                )}
            </FilmBrief>
          </fieldset>
        </div>
        {proposal && (
          <fieldset
            hidden={!editing}
            disabled={disabled}
            className="proposal-stage"
          >
            <PlanReview
              key={proposal.id}
              error={error}
              reviewRef={reviewRef}
              shots={proposal.shots}
              members={proposal.cast ?? board.cast ?? []}
              revise={(changes) => setProposal({ ...proposal, ...changes })}
              board={{
                ...board,
                filmSettings: proposal.filmSettings ?? board.filmSettings,
              }}
              assets={assets}
              cut={cut}
              output={output}
              takes={takes}
              brief={proposal.brief ?? board.brief}
              stale={stale}
              assign={(trigger, index, role, imageId) => {
                setProposedIndex(index);
                openLibrary(trigger, role);
                const assigned = effectiveInputs(
                  board,
                  proposal.shots[index],
                ).references.find((r) => r.role === role)?.imageId;
                setAsset(imageId ?? assigned ?? assets.images[0]?.id ?? "");
              }}
              editBrief={openBrief}
              update={updateProposal}
              apply={acceptProposal}
              discard={() => {
                navigate("Brief");
                setError("");
                setProposal(null);
                setStatus(
                  dirty
                    ? "Unsaved changes"
                    : `Saved revision ${board.revision}`,
                );
              }}
            />
          </fieldset>
        )}
        <fieldset
          disabled={disabled}
          hidden={!editing || !!proposal}
          className="storyboard-overview"
        >
          <div className="production-pane preview-pane">
            <div className="monitor-title">
              <h2>Preview</h2>
              {shot && <span>Shot {index + 1}</span>}
              {shot && picture && !readyTake && (
                <span>{take ? `Take ${take.status}` : "No take yet"}</span>
              )}
              {pictures.length > 1 &&
                (!readyTake || preview === "reference") && (
                  <button
                    type="button"
                    onClick={() =>
                      showReference(
                        pictures[(pictureIndex + 1) % pictures.length].imageId,
                      )
                    }
                  >
                    Reference {pictureIndex + 1} of {pictures.length} · Next
                  </button>
                )}
              {readyTake && picture && (
                <button
                  type="button"
                  onClick={() =>
                    preview === "shot"
                      ? showReference(picture)
                      : setPreview("shot")
                  }
                >
                  {preview === "shot" ? "View reference" : "Play selected shot"}
                </button>
              )}
            </div>
            <section
              className="preview-canvas"
              aria-label={
                shot ? `Preview of shot ${index + 1}` : "Start a storyboard"
              }
            >
              {readyTake && (
                <>
                  {!showingPicture && unavailable.has(readyTake.id) && (
                    <div className="preview-message">
                      <strong>Media unavailable</strong>
                      <p>Could not play this take.</p>
                      <button
                        type="button"
                        onClick={() => player.current?.load()}
                      >
                        Retry take
                      </button>
                    </div>
                  )}
                  <video
                    ref={player}
                    hidden={showingPicture || unavailable.has(readyTake.id)}
                    onError={() => mediaState(readyTake.id, true)}
                    onLoadedMetadata={() => mediaState(readyTake.id, false)}
                    aria-label="Selected shot preview"
                    key={readyTake.id}
                    src={previewUrl(readyTake.id)}
                    controls
                    preload="metadata"
                  >
                    <track kind="captions" />
                  </video>
                </>
              )}
              {showingPicture ? (
                <figure key={picture}>
                  {failedReference === picture ? (
                    <div className="reference-error">
                      <p role="status">Reference unavailable</p>
                      <button
                        type="button"
                        onClick={() => {
                          setRetryUrls({
                            ...retryUrls,
                            [pictureUrl]: `${pictureUrl}?retry=${Date.now()}`,
                          });
                          setFailedReference("");
                        }}
                      >
                        Retry reference
                      </button>
                    </div>
                  ) : (
                    <img
                      onError={() => setFailedReference(picture)}
                      src={retryUrls[pictureUrl] ?? pictureUrl}
                      alt={pictureName || "Reference preview"}
                    />
                  )}
                  <figcaption>{pictureName}</figcaption>
                </figure>
              ) : shot && !readyTake ? (
                <div className="planned-preview" key={shot.id}>
                  <div className="planned-heading">
                    <strong>Planned action</strong>
                    <span>{take ? `Take ${take.status}` : "No take yet"}</span>
                  </div>
                  <div className="planned-description">
                    <p>
                      {shot.action.trim() ||
                        (resolved.profile === h3Profile.id
                          ? shot.manualPrompt?.text
                          : undefined
                        )?.trim() ||
                        shot.prompt.trim() ||
                        "Describe the action in the render prompt."}
                    </p>
                  </div>
                  {(issue || checked?.target.shotId === shot.id) && (
                    <div className="planned-warning">
                      {issue?.field === "prompt"
                        ? "Missing render prompt"
                        : (issue?.message ?? checked?.message)}
                    </div>
                  )}
                  <footer>
                    {[-1, 1].map((offset) => {
                      const adjacent = board.shots[index + offset];
                      return (
                        <div key={offset}>
                          <strong>{offset < 0 ? "Previous" : "Next"}</strong>
                          <span>
                            {adjacent
                              ? `${index + offset + 1}. ${shotTitle(adjacent)}`
                              : offset < 0
                                ? "Start of film"
                                : "End of film"}
                          </span>
                        </div>
                      );
                    })}
                  </footer>
                </div>
              ) : null}
              {!shot && (
                <div className="preview-start">
                  <button
                    ref={firstShotRef}
                    className="primary"
                    type="button"
                    onClick={addShot}
                  >
                    Add first shot
                  </button>
                  <button type="button" onClick={openBrief}>
                    Plan from a brief
                  </button>
                </div>
              )}
            </section>
          </div>
          <section className="production-pane shot-rail">
            <div className="rail-heading">
              <h2>Storyboard</h2>
              <p>
                Total cut length ·{" "}
                {Number(
                  board.shots
                    .reduce((total, s) => total + shotSeconds(board, s), 0)
                    .toFixed(3),
                )}{" "}
                s
              </p>
              <button type="button" onClick={addShot}>
                Add shot
              </button>
            </div>
            <ol ref={railRef}>
              {board.shots.map((s, i) => {
                const shotTake = shotTakes.get(s.id);
                const pendingTake = pendingTakes.get(s.id);
                const inputs = effectiveInputs(board, s).references;
                const thumbnailId = inputs[0]?.imageId;
                return (
                  <li key={s.id}>
                    <input
                      type="checkbox"
                      aria-label={`Include shot ${i + 1} in batch`}
                      checked={marked.includes(s.id)}
                      onChange={(e) => mark(s.id, e.target.checked)}
                    />
                    <button
                      type="button"
                      ref={s.id === shot?.id ? activeCardRef : undefined}
                      aria-pressed={s.id === shot?.id}
                      onClick={() => openShot(s.id)}
                    >
                      <span className="rail-copy">
                        <span className="rail-title">
                          {i + 1}. {shotTitle(s, true)}
                        </span>
                        <span className="rail-duration">
                          <span>
                            {Number(shotSeconds(board, s).toFixed(3))} s
                          </span>
                          {s.locked ? " · locked" : ""} ·{" "}
                          {pendingTake
                            ? `Take ${pendingTake.status}`
                            : !shotTake
                              ? "No take"
                              : unavailable.has(shotTake.id)
                                ? "Unavailable"
                                : `Take ${shotTake.status}`}
                          {!shotTake &&
                            inputs.length > 1 &&
                            ` · ${inputs.length} references`}
                        </span>
                      </span>
                      {shotTake?.status === "ready" &&
                      !unavailable.has(shotTake.id) ? (
                        <video
                          muted
                          preload="metadata"
                          src={previewUrl(shotTake.id, true)}
                        >
                          <track kind="captions" />
                        </video>
                      ) : thumbnailId ? (
                        <img
                          alt={referenceName(thumbnailId) || "Shot reference"}
                          src={`${assets.endpoint}/${thumbnailId}`}
                        />
                      ) : (
                        <svg
                          role="img"
                          aria-label="No thumbnail"
                          viewBox="0 0 64 40"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                        >
                          <title>No thumbnail</title>
                          <rect x="20" y="11" width="24" height="18" rx="2" />
                          <circle cx="27" cy="17" r="2" />
                          <path d="M20 26l7-5 4 3 6-7 7 8" />
                        </svg>
                      )}
                    </button>
                  </li>
                );
              })}
            </ol>
            {selectedShots.length > 0 && (
              <div className="board-actions">
                <span>{selectedShots.length} selected</span>
                <button
                  type="button"
                  disabled={selectedShots.every((s) => s.locked)}
                  onClick={() => lockSelection(true)}
                >
                  Lock selected shots
                </button>
                <button
                  type="button"
                  disabled={selectedShots.every((s) => !s.locked)}
                  onClick={() => lockSelection(false)}
                >
                  Unlock selected shots
                </button>
                <button type="button" onClick={() => setMarked([])}>
                  Clear selection
                </button>
              </div>
            )}

            {dialogueNotes(board.shots, board.brief, board).map((note) => (
              <p key={note} role="alert">
                {note}
              </p>
            ))}
          </section>
        </fieldset>
        <div
          hidden={
            (!editing || !!proposal) &&
            stage !== "Review & export" &&
            stage !== "Generate"
          }
          ref={tools}
          onScroll={(event) =>
            scroll.current.set(stage, event.currentTarget.scrollTop)
          }
          className="production-tools"
        >
          <fieldset hidden={!editing} disabled={disabled}>
            <aside
              className="production-pane production-inspector"
              aria-label="Storyboard inspector"
            >
              {!shot && (
                <>
                  <h2>Shot inspector</h2>
                  {references}
                  {sharedInspector}
                </>
              )}

              {shot && (
                <div className="shot-inspector">
                  <div className="shot-heading">
                    <h2
                      className="active-shot-title"
                      title={shotTitle(shot, true)}
                    >
                      Shot {index + 1} · {shotTitle(shot, true)}
                    </h2>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => optionsRef.current?.showModal()}
                    >
                      Shot options
                    </button>
                    <dialog
                      className="shot-options"
                      ref={optionsRef}
                      aria-labelledby="options-heading"
                    >
                      <h2 id="options-heading">Shot {index + 1} options</h2>
                      <p id="remove-warning">
                        {shot.locked
                          ? "Unlock this shot before removing it."
                          : `This removes shot ${index + 1} from the storyboard and discards its inputs.`}
                      </p>
                      <div className="board-actions">
                        <button
                          type="button"
                          onClick={() => optionsRef.current?.close()}
                        >
                          Close
                        </button>
                        <button
                          type="button"
                          disabled={shot.locked}
                          aria-describedby="remove-warning"
                          onClick={removeShot}
                        >
                          Remove shot
                        </button>
                      </div>
                    </dialog>
                  </div>
                  <fieldset disabled={shot.locked}>
                    <div className="shot-duration">
                      <CheckField
                        field="duration"
                        label={
                          board.fullTakes
                            ? profile?.id === h3Profile.id
                              ? "Target duration (seconds)"
                              : "Wan duration (seconds)"
                            : "Cut duration (seconds)"
                        }
                      >
                        <input
                          type="number"
                          step="any"
                          aria-describedby={
                            profile ? "duration-guidance" : undefined
                          }
                          readOnly={
                            board.fullTakes && profile?.id !== h3Profile.id
                          }
                          value={shot.duration || ""}
                          onChange={(e) =>
                            updateShot({ duration: Number(e.target.value) })
                          }
                        />
                      </CheckField>
                      {profile && (
                        <small id="duration-guidance">
                          {board.fullTakes ? (
                            profile.id === h3Profile.id ? (
                              `Target 4–15 s. Full H3 take ${Number(shotSeconds(board, shot).toFixed(3))} s.`
                            ) : (
                              "Wan shots last 5 seconds."
                            )
                          ) : (
                            <>
                              {minimumCutDuration(
                                profile,
                                timeline[index].startSeconds,
                                output.fps,
                              )}
                              –{profile.max} s in 1/{profile.fps} s increments.
                              At {output.fps} fps the shot must occupy at least
                              one export frame.
                            </>
                          )}
                        </small>
                      )}
                    </div>
                  </fieldset>
                  <nav aria-label="Shot sections" className="inspector-links">
                    <button type="button" onClick={focusEditor}>
                      Shot
                    </button>
                    {!!board.cast?.length && (
                      <button
                        type="button"
                        onClick={() => jumpTo(castSection.current)}
                      >
                        Shot cast
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => jumpTo(referenceSection.current)}
                    >
                      References
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (document.getElementById("board-continuity"))
                          jumpTo(continuitySection.current);
                        else openAdvanced(true);
                      }}
                    >
                      Continuity
                    </button>
                    <button type="button" onClick={() => openAdvanced()}>
                      Advanced
                    </button>
                  </nav>
                  <div className="shot-scroll" ref={shotScroll}>
                    <div>
                      {sharedInspector}
                      <fieldset className="shot-fields" disabled={shot.locked}>
                        <PromptEditor
                          ref={promptRef}
                          number={index + 1}
                          shot={shot}
                          inputs={resolved}
                          update={(changes) =>
                            updateShot({
                              ...changes,
                              ...(shot.state && {
                                state: { ...shot.state, preserve: true },
                              }),
                            })
                          }
                        />
                      </fieldset>
                      <div className="board-actions">
                        <button
                          type="button"
                          ref={backRef}
                          onClick={() => activeCardRef.current?.focus()}
                        >
                          Back to shot {index + 1}
                        </button>
                        {moveControls(index)}
                        <button
                          type="button"
                          id="board-unlock"
                          onClick={() =>
                            updateShot(lockShot(shot, !shot.locked))
                          }
                        >
                          {shot.locked ? "Unlock shot" : "Lock shot"}
                        </button>
                      </div>
                      <div>
                        <ShotSetting
                          shot={shot}
                          settings={board.filmSettings}
                          update={updateShot}
                        />
                      </div>
                      <div ref={castSection}>
                        {!!board.cast?.length && (
                          <ShotCast
                            members={board.cast}
                            shot={shot}
                            update={updateShot}
                            referenceName={referenceName}
                            brief={board.brief}
                            updateBrief={(brief) => edit({ ...board, brief })}
                          />
                        )}
                      </div>
                      <div ref={referenceSection}>{references}</div>
                      {resolved.profile === h3Profile.id &&
                        !resolved.references.length &&
                        !shot.cast?.length &&
                        !shot.locked &&
                        !shot.continuation && (
                          <button
                            type="button"
                            onClick={() =>
                              updateShot({ profile: textProfile.id })
                            }
                          >
                            Use Wan text without images for this shot
                          </button>
                        )}
                      {resolved?.derivedPortrait &&
                        resolved.references.length >= 2 && (
                          <button
                            type="button"
                            disabled={shot.locked}
                            onClick={() =>
                              updateShot({
                                cast: shot.cast?.slice().reverse(),
                                portraitFirst: !shot.portraitFirst,
                                settingIndex: resolved.references.some(
                                  (r) => r.role === "Setting",
                                )
                                  ? resolved.references
                                      .slice()
                                      .reverse()
                                      .findIndex((r) => r.role === "Setting")
                                  : undefined,
                                prompt: swapPictureLabels(
                                  shot.prompt,
                                  resolved.references.length,
                                ),
                              })
                            }
                          >
                            Reverse input order
                          </button>
                        )}
                      <fieldset
                        ref={continuitySection}
                        className="shot-fields"
                        disabled={shot.locked}
                      >
                        {(shot.state ||
                          shot.blocking ||
                          shot.blockingIssue ||
                          shot.newScene) && (
                          <ContinuityEditor
                            key={shot.id}
                            changeOrder={(changes) =>
                              edit({
                                ...board,
                                shots: updateOrder(board.shots, index, changes),
                              })
                            }
                            cast={board.cast}
                            shots={board.shots}
                            index={index}
                            update={updateShot}
                          />
                        )}
                        <details
                          ref={advancedSection}
                          className="advanced-inputs"
                        >
                          <summary>Advanced shot inputs</summary>
                          <div className="shot-fields">
                            {!separateInspector && (
                              <InputInspector
                                scope={scope}
                                setScope={setScope}
                                board={board}
                                edit={edit}
                                shot={shot}
                                update={updateShot}
                                images={filmImages.images}
                              />
                            )}
                            {resolved?.profile === openingProfile.id && (
                              <OpeningTransition
                                key={shot.id}
                                projectId={projectId}
                                shot={shot}
                                earlier={board.shots.slice(0, index)}
                                update={updateShot}
                                onError={setError}
                              />
                            )}
                            {Object.entries(shotFields)
                              .filter(([key]) => key !== "prompt")
                              .map(([key, label]) => (
                                <label key={key}>
                                  {label}
                                  <textarea
                                    ref={
                                      key === "continuity"
                                        ? intentRef
                                        : undefined
                                    }
                                    aria-label={label}
                                    rows={2}
                                    maxLength={12000}
                                    value={shot[key as keyof typeof shotFields]}
                                    onChange={(e) =>
                                      updateShot({ [key]: e.target.value })
                                    }
                                  />
                                </label>
                              ))}
                          </div>
                        </details>
                      </fieldset>
                    </div>
                  </div>
                </div>
              )}
            </aside>
          </fieldset>
          <fieldset disabled={disabled && stage !== "Generate"}>
            <section className="production-pane project-settings">
              <FilmStudio
                board={board}
                imageEndpoint={assets.endpoint}
                referenceName={referenceName}
                createFormat={createFormat}
                automaticImages={
                  assets.ready
                    ? automaticImages(board, assets.images)
                    : undefined
                }
                onImages={refreshImages}
                onFirstCut={(next) => {
                  if (disabled || dirty || proposal || draft) return;
                  invalidate();
                  setBoard(next);
                  setSaved(next);
                  setStatus(`Saved revision ${next.revision}`);
                  setError("");
                }}
                setPreset={(filmPreset, h3Resolution) =>
                  edit({ ...board, filmPreset, h3Resolution })
                }
                reorderCut={reorderCut}
                bar={bar}
                disabled={disabled || !!proposal}
                workflow={workflowCheck}
                navigation={navigation}
                returnToStoryboard={returnToStoryboard}
                checkSummary={checkSummary}
                fixTarget={showDetails ? correction.target : undefined}
                correct={correct}
                onOutput={onOutput}
                marked={marked}
                mark={mark}
                projectId={projectId}
                projectName={projectName}
                revision={saved?.revision ?? 0}
                dirty={dirty}
                generationBlocker={blocker}
                onGenerationStart={() => setSubmissionFailure("")}
                onGenerationFailure={async (error) => {
                  if (error instanceof ApiError && error.status === 409) {
                    setOperation("refreshing");
                    try {
                      await checkSavedRevision(pendingDraft.current);
                    } finally {
                      setOperation("idle");
                    }
                  } else if (!report(error)) {
                    setSubmissionFailure(
                      `Generation failed for revision ${board.revision} · ${error instanceof Error ? error.message : String(error)}. Run Check storyboard on your current edits before retrying.`,
                    );
                  }
                }}
                saveMessage={
                  saveError ||
                  (replacesRevision
                    ? `Saving this restored draft replaces saved revision ${saved.revision}.`
                    : "")
                }
                continueButton={continueButton}
                check={checkButton}
              />
            </section>
          </fieldset>
        </div>
        {editing && !proposal && <PaneControls workspace="storyboard" />}
        {editing && !proposal && shot && !invalidExport && (
          <ShotTimeline
            board={board}
            spans={timeline}
            fps={output.fps}
            selected={index}
            player={player}
            previewTakeId={readyTake?.id}
            sourceTime={take && sourceTimes?.get(take.id)}
            select={(i, seconds) => {
              flushSync(() => {
                select(board.shots[i].id);
                setPreview("shot");
              });
              const take = shotTakes.get(board.shots[i].id);
              if (player.current && take)
                player.current.currentTime =
                  (sourceTimes?.get(take.id) ?? 0) + seconds;
            }}
            thumbnail={(i) => {
              const shot = board.shots[i];
              const take = shotTakes.get(shot.id);
              if (take?.status === "ready" && !unavailable.has(take.id))
                return (
                  <video
                    muted
                    preload="metadata"
                    src={previewUrl(take.id, true)}
                  >
                    <track kind="captions" />
                  </video>
                );
              const image = effectiveInputs(board, shot).references[0]?.imageId;
              return (
                image && <img alt="" src={`${assets.endpoint}/${image}`} />
              );
            }}
          />
        )}
        {children(assets, board.cast, board.defaults?.profile)}
      </div>
      <section className="board-save" aria-label="Storyboard controls">
        {(stage === "Standalone test render" ||
          (stage !== "Generate" && (draft || proposal))) && (
          <div className="revision-state">
            <span>Storyboard</span>
            <p role="status" aria-label="Storyboard status">
              {status}
            </p>
          </div>
        )}
        {((editing && !proposal) ||
          stage === "Brief" ||
          stage === "Review & export") && (
          <>
            {(stage !== "Brief" || board.shots.length > 0 || !!proposal) && (
              <div className="generation-state" data-blocked={!!blocker}>
                <span>Storyboard check</span>
                <div
                  role="status"
                  id="generation-readiness"
                  aria-label="Workflow check"
                >
                  {blocker || workflowCheck}
                </div>
                {checkSummary}
              </div>
            )}
            <div className="generation-actions">
              <button
                type="button"
                disabled={disabled || !!proposal}
                className={
                  dirty && !editing && stage !== "Brief" ? "primary" : undefined
                }
                onClick={() => save()}
              >
                Save storyboard
              </button>
              {(stage !== "Brief" || board.shots.length > 0) && checkButton}
              {(editing || (stage === "Brief" && board.shots.length > 0)) &&
                continueButton}
            </div>
          </>
        )}
        <div ref={setBar} className="generation-controls" />
        {unreadableDraft && (
          <p role="status">An unreadable draft was kept in browser storage.</p>
        )}
        {recoveryError && (
          <p role="alert">
            Local draft recovery is unavailable in this browser.
          </p>
        )}

        {correction && showDetails && expanded && (
          <p role="alert">
            <a
              href={`#board-${correction.target.field}`}
              onClick={(event) => {
                event.preventDefault();
                setExpanded(false);
                correct(correction.target);
              }}
            >
              {correction.message}
              {board.shots.find((s) => s.id === correction.target.shotId)
                ?.locked
                ? " · Unlock shot to correct"
                : correction.target.field === "check"
                  ? " · Resolve the problem and check again"
                  : ""}
            </a>
          </p>
        )}
        {submissionFailure && <p role="alert">{submissionFailure}</p>}
        {error && !reviewingBoard && <p role="alert">{error}</p>}
      </section>
    </section>
  );
  return (
    <FieldIssue.Provider value={fieldIssue}>{content}</FieldIssue.Provider>
  );
}
