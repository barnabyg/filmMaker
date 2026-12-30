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

export interface ImportPreview {
  token: string;
  bytes: number;
  media: number;
  changes: {
    id: string;
    kind: ArchiveEntry["kind"];
    name: string;
    action: "Add" | "Skip" | "Conflict";
  }[];
}
