import { migrateBrief } from "../shared/dialogue.ts";
import type { Storyboard } from "../shared/storyboard.ts";

export type StoredDraft = { key: string; content: string };

export const projectDraftKey = (id: string) =>
  `filmMaker.storyboard.draft:${id}`;

export function clearProjectDrafts(id: string) {
  const prefix = projectDraftKey(id);
  sessionStorage.removeItem(prefix);
  for (const key of Object.keys(localStorage))
    if (key === prefix || key.startsWith(`${prefix}:`))
      localStorage.removeItem(key);
}

// Save validation rebuilds JSON objects in schema order. Shot order and other
// arrays stay significant, while property order and the revision do not.
function boardContent(board: Storyboard) {
  return JSON.stringify({ ...board, revision: 0 }, (_, value) => {
    if (!value || typeof value !== "object" || Array.isArray(value))
      return value;
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, value[key]]),
    );
  });
}

// Hold the slot while this editor is open. Closing the tab releases its lock,
// leaving the persisted draft available to the next editor that reopens it.
function claimSlot(key: string, signal: AbortSignal) {
  return new Promise<(() => void) | undefined>((claim, reject) => {
    void navigator.locks
      .request(key, { ifAvailable: true }, (lock) => {
        if (!lock || signal.aborted) {
          claim(undefined);
          return;
        }
        return new Promise<void>((resolve) => {
          function release() {
            signal.removeEventListener("abort", release);
            resolve();
          }
          signal.addEventListener("abort", release, { once: true });
          claim(release);
        });
      })
      .catch(reject);
  });
}

function parseDraft(content: string): Storyboard | undefined {
  try {
    const board = JSON.parse(content);
    if (
      Number.isSafeInteger(board?.revision) &&
      board.brief &&
      Array.isArray(board.shots)
    )
      return { ...board, brief: migrateBrief(board.brief) };
  } catch {
    // Partial and malformed records stay available for manual recovery.
  }
}

export async function readDraft(
  projectKey: string,
  saved: Storyboard,
  signal: AbortSignal,
) {
  const preferred = sessionStorage.getItem(projectKey);
  const prefix = `${projectKey}:`;
  const fresh = `${prefix}${crypto.randomUUID()}`;
  const keys = [
    ...(preferred?.startsWith(prefix) ? [preferred] : []),
    projectKey, // Drafts created before concurrent editors had separate slots.
    ...Object.keys(localStorage).filter((key) => key.startsWith(prefix)),
    fresh,
  ];
  let unreadable = false;
  let savedContent: string | undefined;
  for (const key of new Set(keys)) {
    if (key !== fresh && localStorage.getItem(key) === null) continue;
    const release = await claimSlot(key, signal);
    if (!release) continue;
    const content = localStorage.getItem(key);
    if (content !== null) {
      const board = parseDraft(content);
      if (!board) {
        unreadable = true;
        release();
        continue;
      }
      savedContent ??= boardContent(saved);
      if (boardContent(board) !== savedContent) {
        sessionStorage.setItem(projectKey, key);
        return { key, stored: { key, content }, board, unreadable };
      }
      clearDraft({ key, content });
      release();
      continue;
    }
    sessionStorage.setItem(projectKey, key);
    return { key, stored: null, board: null, unreadable };
  }
  throw new Error("No available storyboard draft slot");
}

export function writeDraft(key: string, content: string): StoredDraft {
  localStorage.setItem(key, content);
  return { key, content };
}

export function clearDraft(draft: StoredDraft) {
  if (localStorage.getItem(draft.key) === draft.content)
    localStorage.removeItem(draft.key);
}
