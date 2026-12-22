/* Block catalogue. Tile ids index the procedurally generated atlas in atlas.js. */

export const TILE = {
  STONE: 0, DIRT: 1, GRASS_TOP: 2, GRASS_SIDE: 3, COBBLE: 4, PLANKS: 5,
  LOG_SIDE: 6, LOG_TOP: 7, LEAVES: 8, SAND: 9, WATER: 10, GLASS: 11,
  BEDROCK: 12, GRAVEL: 13, SNOW: 14, BRICK: 15, STONE_BRICK: 16,
  GLOWSTONE: 17, NETHERRACK: 18, QUARTZ: 19, ICE: 20, OBSIDIAN: 21,
  SANDSTONE_TOP: 22, SANDSTONE_SIDE: 23, WOOL: 24, IRON: 25, GOLD: 26,
  DIAMOND: 27, CLAY: 28, COAL_ORE: 29, IRON_ORE: 30, GOLD_ORE: 31,
};

const def = (id, name, top, side, bottom, opts = {}) => ({
  id, name, tiles: [side, side, top, bottom ?? top, side, side],
  opaque: true, liquid: false, cutout: false, translucent: false, light: 0,
  ...opts,
});

/** Minecraft 1.8-era numeric block ids (state >> 4). */
export const BLOCKS = new Map();

const add = (b) => BLOCKS.set(b.id, b);

add(def(1, 'stone', TILE.STONE, TILE.STONE));
add(def(2, 'grass', TILE.GRASS_TOP, TILE.GRASS_SIDE, TILE.DIRT));
add(def(3, 'dirt', TILE.DIRT, TILE.DIRT));
add(def(4, 'cobblestone', TILE.COBBLE, TILE.COBBLE));
add(def(5, 'planks', TILE.PLANKS, TILE.PLANKS));
add(def(7, 'bedrock', TILE.BEDROCK, TILE.BEDROCK));
add(def(8, 'water', TILE.WATER, TILE.WATER, TILE.WATER, { opaque: false, liquid: true, translucent: true }));
add(def(9, 'water', TILE.WATER, TILE.WATER, TILE.WATER, { opaque: false, liquid: true, translucent: true }));
add(def(12, 'sand', TILE.SAND, TILE.SAND));
add(def(13, 'gravel', TILE.GRAVEL, TILE.GRAVEL));
add(def(14, 'gold_ore', TILE.GOLD_ORE, TILE.GOLD_ORE));
add(def(15, 'iron_ore', TILE.IRON_ORE, TILE.IRON_ORE));
add(def(16, 'coal_ore', TILE.COAL_ORE, TILE.COAL_ORE));
add(def(17, 'log', TILE.LOG_TOP, TILE.LOG_SIDE));
add(def(18, 'leaves', TILE.LEAVES, TILE.LEAVES, TILE.LEAVES, { cutout: true }));
add(def(20, 'glass', TILE.GLASS, TILE.GLASS, TILE.GLASS, { opaque: false, cutout: true, translucent: true }));
add(def(24, 'sandstone', TILE.SANDSTONE_TOP, TILE.SANDSTONE_SIDE));
add(def(35, 'wool', TILE.WOOL, TILE.WOOL));
add(def(41, 'gold_block', TILE.GOLD, TILE.GOLD));
add(def(42, 'iron_block', TILE.IRON, TILE.IRON));
add(def(45, 'bricks', TILE.BRICK, TILE.BRICK));
add(def(49, 'obsidian', TILE.OBSIDIAN, TILE.OBSIDIAN));
add(def(57, 'diamond_block', TILE.DIAMOND, TILE.DIAMOND));
add(def(79, 'ice', TILE.ICE, TILE.ICE, TILE.ICE, { opaque: false, translucent: true }));
add(def(80, 'snow', TILE.SNOW, TILE.SNOW));
add(def(82, 'clay', TILE.CLAY, TILE.CLAY));
add(def(87, 'netherrack', TILE.NETHERRACK, TILE.NETHERRACK));
add(def(89, 'glowstone', TILE.GLOWSTONE, TILE.GLOWSTONE, TILE.GLOWSTONE, { light: 15 }));
add(def(98, 'stone_bricks', TILE.STONE_BRICK, TILE.STONE_BRICK));
add(def(155, 'quartz', TILE.QUARTZ, TILE.QUARTZ));
add(def(159, 'terracotta', TILE.CLAY, TILE.CLAY));
add(def(168, 'prismarine', TILE.QUARTZ, TILE.QUARTZ));
add(def(169, 'sea_lantern', TILE.GLOWSTONE, TILE.GLOWSTONE, TILE.GLOWSTONE, { light: 15 }));
add(def(172, 'hardened_clay', TILE.CLAY, TILE.CLAY));

export const AIR = 0;
const FALLBACK = BLOCKS.get(1);

export function blockDef(id) {
  return BLOCKS.get(id) || FALLBACK;
}

/** Blocks that hide the face of a neighbour behind them. */
export function isOpaque(id) {
  if (id === AIR) return false;
  const b = BLOCKS.get(id);
  return b ? b.opaque : true;
}

export function isSolidForPhysics(id) {
  if (id === AIR) return false;
  const b = BLOCKS.get(id);
  if (!b) return true;
  return !b.liquid;
}

export function isLiquid(id) {
  const b = BLOCKS.get(id);
  return !!(b && b.liquid);
}
