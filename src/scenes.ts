export const SCENES: Record<number, string> = {
  1: "Ocean",
  2: "Romance",
  3: "Sunset",
  4: "Party",
  5: "Fireplace",
  6: "Cozy",
  7: "Forest",
  8: "Pastel Colors",
  9: "Wake Up",
  10: "Bedtime",
  11: "Warm White",
  12: "Daylight",
  13: "Cool White",
  14: "Night Light",
  15: "Focus",
  16: "Relax",
  17: "True Colors",
  18: "TV Time",
  19: "Plant Growth",
  20: "Spring",
  21: "Summer",
  22: "Fall",
  23: "Deep Dive",
  24: "Jungle",
  25: "Mojito",
  26: "Club",
  27: "Christmas",
  28: "Halloween",
  29: "Candlelight",
  30: "Golden White",
  31: "Pulse",
  32: "Steampunk",
};

// Reverse lookup: name (lowercase) → ID
const SCENE_BY_NAME: Record<string, number> = {};
for (const [id, name] of Object.entries(SCENES)) {
  SCENE_BY_NAME[name.toLowerCase()] = Number(id);
}

export function resolveSceneId(scene: string | number): number | undefined {
  if (typeof scene === "number") {
    return SCENES[scene] ? scene : undefined;
  }
  return SCENE_BY_NAME[scene.toLowerCase()];
}

export function listScenes(): Array<{ id: number; name: string }> {
  return Object.entries(SCENES).map(([id, name]) => ({
    id: Number(id),
    name,
  }));
}
