export interface Configuration {
  portable: string;
  problem: string;
  models: { file: string; present: boolean }[];
}
