export function cyclistPrompt(rider: string, location: string) {
  return {
    references: [
      {
        role: "Character",
        imageId: rider,
        description: "the cyclist in yellow",
        retention: "fully_preserved",
        preserve: "Keep the yellow raincoat.",
      },
      {
        role: "Setting",
        imageId: location,
        description: "the station interior",
        retention: "partially_preserved",
        preserve: "Keep the doorway and add the rider.",
      },
    ],
    summary: "<Subject 1> enters <Subject 2>.",
    style: "Warm night photography.",
    description: "A slow pan follows <Subject 1> walking into <Subject 2>.",
    soundscape: "Two footsteps.",
    music: "None.",
  };
}
