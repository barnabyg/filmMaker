import type { Character, Setting } from "./studio-library.ts";

export type ArchiveEntry = {
  id: string;
  currentRevisionId: string;
} & (
  | { kind: "character"; revisions: Character[] }
  | { kind: "setting"; revisions: Setting[] }
);

export interface StudioManifest {
  version: 1;
  entries: ArchiveEntry[];
}

export const decisions = {
  K: "Keep local",
  A: "Adopt incoming",
  C: "Import separate copy",
} as const;
export type Decision = keyof typeof decisions;

export interface ImportPreview {
  token: string;
  bytes: number;
  media: number;
  changes: {
    id: string;
    kind: ArchiveEntry["kind"];
    name: string;
    action:
      | "Add"
      | "Skip"
      | "Conflict"
      | "Newer descendant"
      | "Older ancestor"
      | "Divergent histories"
      | "Additional history"
      | "Retired locally";
    sameName: boolean;
    local?: {
      name: string;
      revision: string;
      incoming: string;
      fields: string[];
    };
  }[];
}
export function allowedDecisions(
  action: ImportPreview["changes"][number]["action"],
): readonly Decision[] {
  switch (action) {
    case "Add":
    case "Skip":
      return [];
    case "Conflict":
      return ["K", "C"];
    default:
      return ["K", "A", "C"];
  }
}
