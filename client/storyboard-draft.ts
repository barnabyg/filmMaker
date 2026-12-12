import type { Storyboard } from "../shared/storyboard.ts";

export type StoredDraft = { key: string; content: string };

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

export function readDraft(projectKey: string, saved: Storyboard) {
  const preferred = sessionStorage.getItem(projectKey);
  const prefix = `${projectKey}:`;
  const keys = [
    preferred?.startsWith(prefix) ? preferred : projectKey,
    projectKey, // Drafts created before concurrent editors had separate slots.
    ...Object.keys(localStorage).filter((key) => key.startsWith(prefix)),
  ];
  let savedContent: string | undefined;
  for (const key of new Set(keys)) {
    const content = localStorage.getItem(key);
    if (content === null) continue;
    const board: Storyboard = JSON.parse(content);
    if (
      !Number.isSafeInteger(board.revision) ||
      !board.brief ||
      !Array.isArray(board.shots)
    )
      throw new Error("Invalid storyboard draft");
    const stored = { key, content };
    savedContent ??= boardContent(saved);
    if (boardContent(board) !== savedContent) return { stored, board };
    clearDraft(stored);
  }
  return null;
}

export function writeDraft(
  projectKey: string,
  previous: StoredDraft | null,
  content: string,
): StoredDraft {
  const key =
    previous && localStorage.getItem(previous.key) === previous.content
      ? previous.key
      : `${projectKey}:${crypto.randomUUID()}`;
  if (sessionStorage.getItem(projectKey) !== key)
    sessionStorage.setItem(projectKey, key);
  localStorage.setItem(key, content);
  return { key, content };
}

export function clearDraft(draft: StoredDraft) {
  if (localStorage.getItem(draft.key) === draft.content)
    localStorage.removeItem(draft.key);
}
