import type { Storyboard } from "./storyboard.ts";
import type { Media } from "./types.ts";
export interface ExportSettings {
  width: number;
  height: number;
  fps: number;
}
export const defaultExport: ExportSettings = {
  width: 480,
  height: 320,
  fps: 16,
};
export interface Cut {
  id: number;
  projectId: string;
  board: Storyboard;
  takeIds: string[];
  settings: ExportSettings;
  status: "rendering" | "assembling" | "ready" | "failed";
  error?: string;
  media?: Media;
}
export interface FilmState {
  latest?: Cut;
  current?: Cut;
}
