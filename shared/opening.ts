export const referencePresets = [
  { quality: "low", label: "Low", width: 640, height: 368 },
  { quality: "medium", label: "Medium", width: 960, height: 544 },
  { quality: "high", label: "High", width: 1280, height: 720 },
] as const;
export const defaultReferenceQuality = "medium";

export interface ImageAsset {
  id: string;
  name: string;
  sha256: string;
  mime: "image/png" | "image/jpeg";
  generatedForTake?: boolean;
  origin?: "setting" | "portrait";
  generated?: {
    role: "Character" | "Setting" | "Opening image";
    details: string;
    profile: "wan-opening-still@1";
    seed: number;
    prompt: string;
    width: number;
    height: number;
  };
}
export interface TakeLora {
  file: string;
  stage: "high" | "low";
  strength: number;
  profile?: string;
  triggers?: string;
  id?: string;
}
export const openingProfile = {
  id: "wan-opening@1",
  name: "Wan 2.2 · Opening image",
  settings: { width: 640, height: 368, frames: 81, fps: 16 },
  cutSeconds: 5,
  loras: [
    {
      stage: "high",
      file: "wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors",
    },
    {
      stage: "low",
      file: "wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors",
    },
  ],
} as const;
