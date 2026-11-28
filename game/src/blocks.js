// Rewind Isle's blocks: one table, one job — what each block is, what it
// looks like, and what it is worth. Block ids are small numbers in a
// Uint8Array voxel grid; 0 is air. Nothing here names or copies another
// game's blocks: grass is "meadowtop", stone is "isle stone", and the goal
// ore is a starshard crystal, not a gem from any existing game.

export const AIR = 0;
export const GRASS = 1; // meadowtop: green cap over soil
export const DIRT = 2; // soil
export const STONE = 3; // isle stone
export const SAND = 4; // pale beach sand
export const WOOD = 5; // trunk of a sky-pine
export const LEAVES = 6; // sky-pine crown
export const SHARD = 7; // starshard crystal ore: the goal, 8 in the isle
export const EMBER = 8; // emberstone: warm flecks in deep stone, decoration

// The blocks a player can place, in hotbar order. Starshards and emberstone
// are found, never placed.
export const HOTBAR = [GRASS, DIRT, STONE, SAND, WOOD, LEAVES];

// Flat colours per face: [top, bottom, side]. Faces are shaded again at
// mesh time, so one colour per face is enough for a clean voxel look.
export const BLOCKS = {
  [GRASS]: { name: 'Meadowtop', colors: [0x58b368, 0x7a5230, 0x4da35e], solid: true },
  [DIRT]: { name: 'Soil', colors: [0x7a5230, 0x7a5230, 0x7a5230], solid: true },
  [STONE]: { name: 'Isle Stone', colors: [0x8d8f99, 0x8d8f99, 0x7e808c], solid: true },
  [SAND]: { name: 'Beach Sand', colors: [0xe8d8a0, 0xe8d8a0, 0xdcc98e], solid: true },
  [WOOD]: { name: 'Sky-pine Trunk', colors: [0x9a6b3f, 0x9a6b3f, 0x7d5530], solid: true },
  [LEAVES]: { name: 'Sky-pine Crown', colors: [0x2f7d4f, 0x2f7d4f, 0x2a6e46], solid: true },
  [SHARD]: { name: 'Starshard', colors: [0x7df3ff, 0x7df3ff, 0x46d8f0], solid: true, glow: true },
  [EMBER]: { name: 'Emberstone', colors: [0xff9a3d, 0xff9a3d, 0xe07b28], solid: true, glow: true },
};

/** Whether a block id is solid ground a player can stand on. */
export function isSolid(id) {
  return id !== AIR;
}

/** The hotbar label and swatch colour for a block id. */
export function blockLabel(id) {
  return BLOCKS[id]?.name ?? 'Air';
}
