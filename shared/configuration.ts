export type GpuActivity =
  | { phase: "idle" }
  | { phase: "releasing" | "loading" }
  | { phase: "unloading"; takeId: string };

export type PlannerProvider = "local" | "openai" | "custom";
export interface PlannerConfiguration {
  provider: PlannerProvider;
  customAvailable: boolean;
  openAIReady: boolean;
  openAIModel: string;
  customModel?: string;
  qwenState: "loaded" | "unloaded" | "unknown";
  localPort: number;
  managedQwen: boolean;
  localModel?: string;
}

export interface KoboldSettings {
  directory: string;
  preset: string;
  port: number;
  manage: boolean;
}

export interface KoboldConfiguration {
  settings: KoboldSettings;
  restart: boolean;
  limitation: string;
}

export interface Configuration {
  portable: string;
  connected?: boolean;
  environmentOverride?: boolean;
  problem: string;
  models: { file: string; present: boolean }[];
}

export interface PlanProgress {
  id: string;
  stage: string;
  characters: number;
  updated: number;
}

export interface StudioTask {
  plan?: PlanProgress;
  id: number;
  activity: string;
  model?: string;
}

export interface StudioActivity {
  handoff: GpuActivity;
  tasks: StudioTask[];
}
