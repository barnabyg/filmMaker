import { promoteCandidate } from "./promote.ts";
import { resolveCast } from "../shared/cast.ts";
import { importLibrary } from "./studio-import.ts";
import { exportLibrary } from "./studio-export.ts";
import { selectCharacter } from "./character-pin.ts";
import { pinSetting } from "./film-settings.ts";
import { voiceHistory } from "./studio-voices.ts";
import { studioMedia } from "./studio-media.ts";
import {
  characters,
  deleteEntry,
  retireEntry,
  studioUsage,
  saveCharacter,
  settings,
  saveSetting,
} from "./studio-library.ts";
import { nativePresets, nativeSize } from "../shared/native.ts";
import { awaitingDecision } from "../shared/film.ts";
import { generatorConnected } from "./generator.ts";
import { connectOnSave } from "./connect-comfyui.ts";
import { configuration, saveConfiguration } from "./configuration.ts";
import { h3Profile, h3SettingsForDuration } from "../shared/h3.ts";
import { prepareShots } from "./film-shot.ts";
import { inventory, installedFiles, checkTake } from "./capabilities.ts";
import { resolveReferences } from "./h3.ts";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { readFile } from "node:fs/promises";
import { createProject, projects, deleteProject } from "./store.ts";
import { pictureAdvice, soundAdvice } from "./delivery.ts";
import { matchesPictureTimeline } from "../shared/visual-review.ts";
import { inspectPicture } from "./visual-review.ts";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import {
  findTake,
  takePath,
  newTake,
  storeTake,
  drain,
  takes,
} from "./takes.ts";
import { editFilm } from "./cut-editor.ts";
import { promoteDraft } from "./promotion.ts";
import { waveform } from "./audio-evaluation.ts";
import { filmPath, previewPath } from "./assemble.ts";
import {
  films,
  projectSummary,
  cutHistory,
  removeCut,
  acceptReview,
  makeFirstCut,
  startRepair,
  undoIntervalRepair,
  generateFilm,
  assembleBoardEdit,
  exportSettings,
  findCut,
  FilmError,
  cancelFilm,
  pauseFilm,
  recheckSubmission,
  recheckReference,
  requireAvailableReferences,
} from "./films.ts";
import { textProfile } from "../shared/types.ts";
import type { RenderSettings } from "../shared/types.ts";
import {
  propose,
  proposeTimed,
  draftReferencePrompts,
  checkProposal,
} from "./planner.ts";
import {
  generateStudioImage,
  createReferences,
  resumeGuidedReference,
} from "./references.ts";
import { koboldConfiguration } from "./kobold.ts";
import { subscribeActivity } from "./activity.ts";
import { plannerConfiguration } from "./planner-provider.ts";
import {
  parseBoard,
  readStoryboard,
  saveStoryboard,
  StoryboardConflict,
  StoryboardError,
} from "./storyboard.ts";
import { InputError, json } from "./http.ts";
import { projectVoice, voicePath, uploadVoice } from "./voices.ts";
import { imagesRoute, serveImages, projectImages } from "./assets.ts";
import { openingProfile } from "../shared/opening.ts";
const voicesRoute = /^\/api\/projects\/([\w-]+)\/voices(?:\/([\w-]+))?$/;
async function body(
  req: IncomingMessage,
  limit = 65536,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new InputError("Request too large");
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString());
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch {}
  throw new InputError("Expected a JSON object");
}
async function serveMedia(
  req: IncomingMessage,
  res: ServerResponse,
  file: string | Uint8Array,
  mime = "video/mp4",
) {
  const size = typeof file === "string" ? (await stat(file)).size : file.length;
  let start = 0,
    end = size - 1;
  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match && (match[1] || match[2])) {
      start = match[1]
        ? Number(match[1])
        : Math.max(0, size - Number(match[2]));
      end = match[1] && match[2] ? Math.min(end, Number(match[2])) : end;
    } else start = size;
    if (start >= size || end < start) {
      res.writeHead(416, { "content-range": `bytes */${size}` });
      res.end();
      return;
    }
  }
  res.writeHead(range ? 206 : 200, {
    "content-type": mime,
    "x-content-type-options": "nosniff",
    "accept-ranges": "bytes",
    "content-length": end - start + 1,
    ...(range ? { "content-range": `bytes ${start}-${end}/${size}` } : {}),
  });
  if (typeof file !== "string") {
    res.end(file.subarray(start, end + 1));
    return;
  }
  await pipeline(createReadStream(file, { start, end }), res);
}
const writes = new Map<string, number>();
async function route(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (req.method === "GET" && url.pathname === "/api/gpu-activity") {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-store",
    });
    const unsubscribe = subscribeActivity((activity) => {
      res.write(`data: ${JSON.stringify(activity)}\n\n`);
    });
    res.once("close", unsubscribe);
    return;
  }
  const images = imagesRoute.exec(url.pathname);
  const allowedType =
    images ||
    voicesRoute.test(url.pathname) ||
    url.pathname === "/api/studio-import"
      ? "application/octet-stream"
      : "application/json";
  if (
    req.method === "POST" &&
    (req.headers["content-type"] !== allowedType ||
      (req.headers.origin &&
        req.headers.origin !== `http://${req.headers.host}`))
  ) {
    json(
      res,
      {
        error: `A local request with content type ${allowedType} is required`,
      },
      403,
    );
    return;
  }
  if (req.method === "POST" && url.pathname === "/api/studio-import")
    return json(res, await importLibrary(req));
  if (req.method === "POST" && url.pathname === "/api/studio-export")
    return exportLibrary(res, await body(req, 1024 * 1024));
  if (req.method === "POST" && url.pathname === "/api/studio-images/generate")
    return json(res, await generateStudioImage(await body(req)));
  const media = /^\/api\/studio-media\/([a-f0-9]{64})$/.exec(url.pathname);
  if (req.method === "GET" && media) {
    const { mediaType, bytes } = studioMedia(media[1]);
    return serveMedia(req, res, bytes, mediaType);
  }
  const voices = /^\/api\/characters\/([\w-]+)\/voices$/.exec(url.pathname);
  if (req.method === "GET" && voices) return json(res, voiceHistory(voices[1]));
  const usage = /^\/api\/studio-usage\/([\w-]+)$/.exec(url.pathname);
  if (usage && req.method === "GET") return json(res, studioUsage(usage[1]));
  const removeLibraryEntry =
    /^\/api\/(character|setting)s\/([\w-]+)\/delete$/.exec(url.pathname);
  if (removeLibraryEntry && req.method === "POST") {
    deleteEntry(
      removeLibraryEntry[1],
      removeLibraryEntry[2],
      (await body(req)).revisionId,
    );
    return json(res, { deleted: true });
  }
  const retireLibraryEntry =
    /^\/api\/(character|setting)s\/([\w-]+)\/retire$/.exec(url.pathname);
  if (retireLibraryEntry && req.method === "POST") {
    retireEntry(
      retireLibraryEntry[1],
      retireLibraryEntry[2],
      (await body(req)).revisionId,
    );
    return json(res, { retired: true });
  }
  if (url.pathname === "/api/settings") {
    if (req.method === "GET") return json(res, settings());
    if (req.method === "POST")
      return json(res, await saveSetting(await body(req, 64 * 1024 * 1024)));
  }
  if (url.pathname === "/api/characters") {
    if (req.method === "GET") return json(res, characters());
    if (req.method === "POST")
      return json(res, await saveCharacter(await body(req, 64 * 1024 * 1024)));
  }
  if (
    url.pathname === "/api/configuration" ||
    url.pathname === "/api/configuration/connection" ||
    url.pathname === "/api/configuration/kobold" ||
    url.pathname === "/api/configuration/planner"
  ) {
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? ""))
      return json(res, { error: "Local access required" }, 403);
    if (url.pathname.endsWith("/connection")) {
      if (req.method !== "GET") return json(res, { error: "Use GET" }, 405);
      return json(res, { connected: await generatorConnected() });
    }
    if (url.pathname.endsWith("/kobold")) {
      if (req.method === "GET") return json(res, await koboldConfiguration());
      if (req.method === "POST")
        return json(res, await koboldConfiguration(await body(req)));
      return json(res, { error: "Use GET or POST" }, 405);
    }
    if (url.pathname.endsWith("/planner")) {
      if (req.method === "GET") return json(res, await plannerConfiguration());
      if (req.method === "POST")
        return json(
          res,
          await plannerConfiguration({ provider: (await body(req)).provider }),
        );
      return json(res, { error: "Use GET or POST" }, 405);
    }
    if (req.method === "GET") return json(res, await configuration());
    if (req.method === "POST") {
      const result = await saveConfiguration((await body(req)).portable);
      try {
        if (await connectOnSave(result.portable)) result.connected = true;
      } catch {
        result.problem =
          "Folder saved, but ComfyUI could not start. Check the launcher window and save again to retry.";
      }
      return json(res, result);
    }
  }
  if (url.pathname === "/api/installed-loras" && req.method === "GET")
    return json(
      res,
      installedFiles(await inventory(), "LoraLoaderModelOnly", "lora_name"),
    );
  const projectPath = /^\/api\/projects\/([\w-]+)\/(.+)$/.exec(url.pathname);
  if (req.method === "POST" && projectPath) {
    const [, id, action] = projectPath;
    if (action === "delete") {
      if ((await body(req)).id !== id)
        throw new InputError("Confirm the project ID");
      const result = writes.has(id) ? "busy" : await deleteProject(id);
      if (result === "missing")
        return json(res, { error: "Project not found" }, 404);
      if (result === "busy")
        return json(
          res,
          {
            error:
              "This project is busy. Let saves and renders finish, resuming any paused film, then try again.",
          },
          409,
        );
      return json(res, { pending: result === "pending" });
    }
    // Cover asynchronous uploads and render preparation before jobs reach SQLite.
    writes.set(id, (writes.get(id) ?? 0) + 1);
    try {
      return await projectRoute(req, res, url, images);
    } finally {
      const remaining = (writes.get(id) ?? 1) - 1;
      if (remaining) writes.set(id, remaining);
      else writes.delete(id);
    }
  }
  return projectRoute(req, res, url, images);
}
async function projectRoute(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  images: RegExpExecArray | null,
) {
  const promotion = /^\/api\/projects\/([\w-]+)\/promote$/.exec(url.pathname);
  if (promotion && req.method === "POST")
    return json(res, await promoteCandidate(promotion[1], await body(req)));
  const cast = /^\/api\/projects\/([\w-]+)\/cast$/.exec(url.pathname);
  if (cast && req.method === "POST") {
    if (!projects().some((p) => p.id === cast[1]))
      return json(res, { error: "Project not found" }, 404);
    return json(res, await selectCharacter(cast[1], await body(req)), 201);
  }
  const selection = /^\/api\/projects\/([\w-]+)\/settings$/.exec(url.pathname);
  if (selection && req.method === "POST") {
    if (!projects().some((p) => p.id === selection[1]))
      return json(res, { error: "Project not found" }, 404);
    return json(res, await pinSetting(selection[1], await body(req)), 201);
  }
  const voices = voicesRoute.exec(url.pathname);
  if (voices) {
    const [, projectId, id] = voices;
    if (req.method === "GET" && id) {
      const voice = projectVoice(projectId, id);
      if (!voice) return json(res, { error: "Recording not found" }, 404);
      res.setHeader("cache-control", "private, no-store");
      res.setHeader("x-content-type-options", "nosniff");
      return serveMedia(req, res, voicePath(projectId, voice), voice.mime);
    }
    if (req.method === "POST" && !id) {
      if (!projects().some((p) => p.id === projectId))
        return json(res, { error: "Project not found" }, 404);
      return json(
        res,
        await uploadVoice(projectId, url.searchParams.get("name")?.trim(), req),
        201,
      );
    }
    return json(res, { error: "Method not supported" }, 405);
  }
  if (images) return serveImages(images, url, req, res);
  if (url.pathname === "/api/projects") {
    if (req.method === "GET") {
      json(res, projects().map(projectSummary));
      return;
    }
    if (req.method === "POST") {
      const { name, fullTakes } = await body(req);
      if (typeof name !== "string" || !name.trim() || name.length > 200)
        throw new InputError("Enter a project name (1–200 characters)");
      json(res, createProject(name.trim(), fullTakes === true), 201);
      return;
    }
  }
  const boardRoute =
    /^\/api\/projects\/([\w-]+)\/storyboard(\/(?:plan|preflight|references|reference-prompts))?$/.exec(
      url.pathname,
    );
  if (boardRoute && (req.method === "GET" || req.method === "POST")) {
    const id = boardRoute[1];
    if (!projects().some((p) => p.id === id)) {
      json(res, { error: "Project not found" }, 404);
      return;
    }
    if (boardRoute[2] === "/reference-prompts" && req.method === "POST")
      return json(
        res,
        await draftReferencePrompts(await body(req, 160 * 1024)),
      );
    if (boardRoute[2] === "/references" && req.method === "POST") {
      const prompts = await body(req, 128 * 1024);
      requireAvailableReferences(id);
      return json(res, await createReferences(id, prompts));
    }
    if (boardRoute[2] === "/preflight" && req.method === "POST") {
      const data = await body(req, 4 * 1024 * 1024);
      const board = parseBoard(data, id);
      const { takes } = await prepareShots(
        { id, name: "" },
        board,
        exportSettings(board, data.settings ?? films(id).latest?.settings),
        typeof data.shotId === "string" ? data.shotId : undefined,
      );
      return json(res, { shots: takes.length });
    }
    if (boardRoute[2]) {
      if (req.method !== "POST") {
        json(res, { error: "Use POST to request a proposal" }, 405);
        return;
      }
      const data = await body(req, 4 * 1024 * 1024);
      const board = parseBoard(data, id);
      const project = { id, name: "" };
      if (data.guided === true && data.prepareReferences === true) {
        await resumeGuidedReference(id);
        requireAvailableReferences(id);
      }
      const images = projectImages(id);
      json(
        res,
        data.guided === true
          ? await proposeTimed(
              project,
              board,
              images,
              exportSettings(board, data.settings).fps,
              { prepareReferences: data.prepareReferences === true },
            )
          : await propose(
              project,
              board,
              images,
              typeof data.progressId === "string" &&
                /^[a-f0-9-]{36}$/.test(data.progressId)
                ? data.progressId
                : undefined,
            ),
      );
    } else if (req.method === "GET") json(res, readStoryboard(id));
    else {
      const data = await body(req, 4 * 1024 * 1024);
      if (data.acceptProposal === true)
        await checkProposal(
          { id, name: "" },
          parseBoard(data, id),
          projectImages(id),
        );
      const board = saveStoryboard(id, data);
      assembleBoardEdit(id, board);
      json(res, board);
    }

    return;
  }
  const projectTakes = /^\/api\/projects\/([\w-]+)\/takes$/.exec(url.pathname);
  if (projectTakes) {
    const project = projects().find((p) => p.id === projectTakes[1]);
    if (!project) {
      json(res, { error: "Project not found" }, 404);
      return;
    }
    if (req.method === "GET") {
      json(res, takes(project.id));
      return;
    }
    if (req.method === "POST") {
      const data = await body(req);
      if (data.action === "recheck") {
        json(res, recheckSubmission(project.id, data.takeId), 202);
        return;
      }
      const {
        prompt,
        seed,
        profile,
        settings,
        openingImageId,
        loraStrength,
        references,
      } = data;
      if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 12000)
        throw new InputError("Enter a shot prompt (1–12000 characters)");
      const workflow = [textProfile, openingProfile, h3Profile].find(
        (p) => p.id === profile,
      );
      if (!workflow) throw new InputError("Select an installed workflow");
      if (typeof seed !== "number" || !Number.isSafeInteger(seed) || seed < 0)
        throw new InputError("Seed must be a non-negative safe integer");
      const s = settings as Partial<RenderSettings> | null;
      const supported =
        workflow.id === h3Profile.id
          ? h3Profile.cutLengths.map(h3SettingsForDuration)
          : [workflow.settings];
      const resolvedSettings = supported
        .flatMap((timing) =>
          nativePresets.map((preset) => ({
            ...timing,
            ...nativeSize(workflow.id, preset),
          })),
        )
        .find(
          (option) =>
            s &&
            Object.entries(option).every(
              ([key, value]) => s[key as keyof RenderSettings] === value,
            ),
        );
      if (!resolvedSettings)
        throw new InputError(
          `Choose the workflow's native resolution preset and frame settings: ${supported.map((option) => option.frames).join(" or ")} frames at ${workflow.settings.fps} fps.`,
        );
      const assigned =
        workflow.id === h3Profile.id
          ? resolveReferences(references, projectImages(project.id), prompt)
          : undefined;
      if (workflow.id !== h3Profile.id && references != null)
        throw new InputError(
          "Choose the H3 workflow for character and setting references",
        );
      if (
        workflow.id === h3Profile.id &&
        (openingImageId != null || loraStrength != null)
      )
        throw new InputError(
          "H3 accepts up to two Character pictures and one Setting. Remove the opening frame or LoRA.",
        );
      const people =
        assigned?.flatMap(({ role }, i) =>
          role === "Character"
            ? [
                {
                  memberId: Array.isArray(references)
                    ? references[i]?.memberId
                    : undefined,
                },
              ]
            : [],
        ) ?? [];
      const resolved =
        assigned &&
        resolveCast(
          readStoryboard(project.id).cast ?? [],
          { cast: people },
          workflow.id,
          assigned.map(({ role, image }) => ({ role, imageId: image.id })),
        );
      if (resolved?.castError) throw new InputError(resolved.castError);
      if (
        resolved?.cast?.some(
          (person, i) =>
            assigned?.filter((r) => r.role === "Character")[i]?.image.id !==
            person.portraitId,
        )
      )
        throw new InputError(
          "Choose the matching Cast portrait for each person.",
        );
      const openingImage =
        workflow.id === openingProfile.id
          ? projectImages(project.id).find((a) => a.id === openingImageId)
          : undefined;
      if (
        workflow.id === openingProfile.id &&
        openingImageId != null &&
        !openingImage
      )
        throw new InputError("Choose a project opening image");
      if (
        workflow.id === textProfile.id &&
        (openingImageId != null || loraStrength != null)
      )
        throw new InputError(
          "The text-only workflow requires zero images and LoRAs",
        );
      if (
        loraStrength != null &&
        (typeof loraStrength !== "number" ||
          !Number.isFinite(loraStrength) ||
          loraStrength < 0 ||
          loraStrength > 2)
      )
        throw new InputError("Choose a LoRA strength between 0 and 2");
      const loras =
        typeof loraStrength === "number"
          ? openingProfile.loras.map((lora) => ({
              ...lora,
              strength: loraStrength,
            }))
          : [];
      const take = newTake(project, prompt, seed, resolvedSettings, {
        profile: workflow.id,
        openingImage,
        loras,
        references: assigned,
        cast: resolved?.cast,
      });
      await checkTake(take, await inventory());
      storeTake(take);
      drain();
      json(res, take, 202);
      return;
    }
  }
  const picture = /^\/api\/projects\/([\w-]+)\/visual-review$/.exec(
    url.pathname,
  );
  if (picture && req.method === "POST") {
    const { cutId, revision } = await body(req);
    const cut = typeof cutId === "number" ? findCut(cutId) : undefined;
    if (cut?.status !== "ready" || cut.projectId !== picture[1])
      throw new InputError("Choose a playable cut in this project.");
    if (revision !== undefined) {
      const board = readStoryboard(cut.projectId);
      if (
        board.revision !== revision ||
        films(cut.projectId).current?.id !== cut.id ||
        !matchesPictureTimeline(cut.board, board)
      )
        throw new InputError(
          "The plan or cut changed. Refresh before inspecting.",
        );
      // Comparing a newer plan must not rewrite the original delivery record.
      if (board.revision !== cut.board.revision)
        return json(res, await inspectPicture({ ...cut, board }));
    }
    return json(res, await pictureAdvice(cut));
  }
  const projectFilms = /^\/api\/projects\/([\w-]+)\/films$/.exec(url.pathname);
  if (projectFilms) {
    const project = projects().find((p) => p.id === projectFilms[1]);
    if (!project) {
      json(res, { error: "Project not found" }, 404);
      return;
    }
    if (req.method === "GET") {
      json(
        res,
        url.searchParams.has("history")
          ? cutHistory(project.id)
          : films(project.id),
      );
      return;
    }
    if (req.method === "POST") {
      const data = await body(req, 4 * 1024 * 1024);
      if (data.action === "remove-cut")
        return json(res, await removeCut(project.id, data.cutId));
      if (data.action === "audio-review") {
        const { current } = films(project.id);
        if (!current || current.id !== data.cutId)
          throw new FilmError("The cut changed. Check the latest audio.");
        return json(res, await soundAdvice(current));
      }
      if (data.action === "undo-interval")
        return json(res, undoIntervalRepair(project.id, data.cutId), 202);
      if (data.action === "repair")
        return json(
          res,
          startRepair(project.id, data.cutId, data.ceiling),
          202,
        );
      if (data.action === "accept-review")
        return json(res, acceptReview(project.id, data.cutId, data.revision));
      if (data.action === "first-cut") {
        // Keep the existing request flags at the API boundary.
        if (
          [data.direct, data.reviewDraft, data.automatic].filter(
            (flag) => flag === true,
          ).length > 1
        )
          throw new FilmError("Choose one first cut mode.");
        const mode =
          data.direct === true
            ? "direct"
            : data.automatic === true
              ? "automatic"
              : data.reviewDraft === true
                ? "review"
                : "draft";
        return json(
          res,
          makeFirstCut(project, parseBoard(data, project.id), data.settings, {
            mode,
            ceiling: data.ceiling,
            review: data.review === true,
          }),
          202,
        );
      }
      if (data.action === "recheck-reference")
        return json(res, recheckReference(project, data.cutId), 202);
      if (data.action === "cancel") {
        json(res, cancelFilm(project.id, data.cutId));
        return;
      }
      if (data.action === "promote")
        return json(
          res,
          await promoteDraft(project, data.cutId, data.revision, data.jobId),
          202,
        );
      if (data.action === "preview-corrections" || data.action === "correct") {
        const preview = data.action === "preview-corrections";
        return json(
          res,
          await generateFilm(project, data.revision, undefined, {
            correct: data.cutId,
            seed: data.seed,
            preview,
          }),
          preview ? 200 : 202,
        );
      }
      if (data.action === "pause" || data.action === "resume") {
        json(res, pauseFilm(project, data.cutId, data.action === "pause"));
        return;
      }
      json(
        res,
        data.action === "retry"
          ? await generateFilm(project, data.revision, data.settings, {
              cutId: data.cutId,
            })
          : data.action === "draft" || data.action === "review-draft"
            ? await generateFilm(project, data.revision, data.settings, {
                draft: true,
                review: data.action === "review-draft",
              })
            : data.action
              ? await editFilm(project, data)
              : await generateFilm(project, data.revision, data.settings),
        202,
      );

      return;
    }
  }
  const exportMedia = /^\/api\/films\/(\d+)\/(media|preview|waveform)$/.exec(
    url.pathname,
  );
  if (exportMedia && req.method === "GET") {
    const cut = findCut(Number(exportMedia[1]));
    if (
      !cut ||
      (exportMedia[2] === "preview"
        ? !awaitingDecision(cut)
        : cut.status !== "ready")
    ) {
      json(res, { error: "Film is not ready" }, 404);
      return;
    }
    if (exportMedia[2] === "waveform")
      return json(res, await waveform(cut, filmPath(cut)));
    await serveMedia(req, res, filmPath(cut));
    return;
  }
  const takeMedia = /^\/api\/takes\/([\w-]+)\/media$/.exec(url.pathname);
  if (takeMedia && req.method === "GET") {
    const take = findTake(takeMedia[1]);
    if (take?.status !== "ready") {
      json(res, { error: "Take is not ready" }, 404);
      return;
    }
    const preview = url.searchParams.get("preview");
    if (preview) {
      const cut = findCut(Number(preview));
      if (
        !cut ||
        cut.projectId !== take.projectId ||
        !cut.board.shots.some((s) => s.id === take.shotId)
      )
        throw new InputError("Choose a cut containing this shot.");
      await serveMedia(req, res, await previewPath(take, cut.settings.fps));
    } else await serveMedia(req, res, takePath(take));
    return;
  }
  const staticFiles: Record<string, [string, string]> = {
    "/settings": ["client/index.html", "text/html"],
    "/characters": ["client/index.html", "text/html"],
    "/configuration": ["client/index.html", "text/html"],
    "/": ["client/index.html", "text/html"],
    "/app.js": ["dist/app.js", "text/javascript"],
    "/app.css": ["dist/app.css", "text/css"],
  };
  const file = Object.hasOwn(staticFiles, url.pathname)
    ? staticFiles[url.pathname]
    : undefined;
  if (req.method === "GET" && file) {
    res.writeHead(200, { "content-type": file[1] });
    res.end(await readFile(file[0]));
    return;
  }
  json(res, { error: "Not found" }, 404);
}
const server = createServer((req, res) => {
  void route(req, res).catch((error: Error) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (error instanceof StoryboardConflict) {
      json(res, { error: error.message }, 409);
      return;
    }
    json(
      res,
      {
        error: error.message,
        target: error instanceof InputError ? error.target : undefined,
      },
      error instanceof InputError ||
        error instanceof StoryboardError ||
        error instanceof FilmError
        ? 400
        : 500,
    );
  });
});
server.listen(Number(process.env.FILMMAKER_PORT ?? 4173), "127.0.0.1", () => {
  const address = server.address();
  if (address && typeof address !== "string") {
    console.log(`filmMaker running at http://127.0.0.1:${address.port}`);
    process.send?.(address.port);
  }
});
