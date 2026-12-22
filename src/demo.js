/* Offline world: a small procedural overworld so the launcher is playable
 * without any server or relay running. */

export const WATER_LEVEL = 62;

const BLOCK = {
  STONE: 1, GRASS: 2, DIRT: 3, BEDROCK: 7, WATER: 9, SAND: 12,
  GRAVEL: 13, LOG: 17, LEAVES: 18, SNOW: 80,
};

const state = (id, meta = 0) => (id << 4) | meta;

function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

function noise2(x, y, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = smooth(x - xi);
  const v = smooth(y - yi);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

function fbm(x, y, seed, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(x * freq, y * freq, seed + i * 131) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

export class DemoWorld {
  constructor(seed = 2024) {
    this.seed = seed;
  }

  heightAt(wx, wz) {
    const base = fbm(wx / 96, wz / 96, this.seed, 4);
    const detail = fbm(wx / 17, wz / 17, this.seed + 7, 2);
    return Math.floor(58 + base * 26 + (detail - 0.5) * 7);
  }

  generateColumn(world, cx, cz) {
    const sections = new Array(16).fill(null);
    const lights = new Array(16).fill(null);

    const ensure = (y) => {
      const sy = y >> 4;
      if (!sections[sy]) {
        sections[sy] = new Uint16Array(4096);
        lights[sy] = new Uint8Array(4096);
      }
      return sy;
    };

    const put = (x, y, z, value, light) => {
      if (y < 0 || y > 255) return;
      const sy = ensure(y);
      const idx = ((y & 15) << 8) | ((z & 15) << 4) | (x & 15);
      sections[sy][idx] = value;
      lights[sy][idx] = light;
    };

    const heights = new Int16Array(256);

    for (let lx = 0; lx < 16; lx++) {
      for (let lz = 0; lz < 16; lz++) {
        const wx = (cx << 4) + lx;
        const wz = (cz << 4) + lz;
        const h = Math.max(6, Math.min(120, this.heightAt(wx, wz)));
        heights[(lz << 4) | lx] = h;

        const beach = h <= WATER_LEVEL + 1;
        const alpine = h > 96;

        for (let y = 0; y <= h; y++) {
          let id;
          if (y <= 2) id = BLOCK.BEDROCK;
          else if (y === h) id = alpine ? BLOCK.SNOW : beach ? BLOCK.SAND : BLOCK.GRASS;
          else if (y > h - 4) id = beach ? BLOCK.SAND : BLOCK.DIRT;
          else id = BLOCK.STONE;
          const light = Math.max(3, 15 - (h - y) * 2);
          put(lx, y, lz, state(id), light);
        }

        for (let y = h + 1; y <= WATER_LEVEL; y++) {
          put(lx, y, lz, state(BLOCK.WATER), 13);
        }
      }
    }

    // trees
    const rand = (a, b) => hash2((cx << 4) + a, (cz << 4) + b, this.seed + 977);
    for (let i = 0; i < 5; i++) {
      const lx = 2 + Math.floor(rand(i, 11) * 12);
      const lz = 2 + Math.floor(rand(i, 23) * 12);
      const h = heights[(lz << 4) | lx];
      if (h <= WATER_LEVEL + 1 || h > 96) continue;
      if (rand(i, 31) > 0.55) continue;
      const trunk = 4 + Math.floor(rand(i, 41) * 3);
      for (let y = 1; y <= trunk; y++) put(lx, h + y, lz, state(BLOCK.LOG), 12);
      for (let dy = trunk - 2; dy <= trunk + 1; dy++) {
        const radius = dy >= trunk ? 1 : 2;
        for (let dx = -radius; dx <= radius; dx++) {
          for (let dz = -radius; dz <= radius; dz++) {
            if (Math.abs(dx) === radius && Math.abs(dz) === radius) continue;
            const x = lx + dx;
            const z = lz + dz;
            if (x < 0 || x > 15 || z < 0 || z > 15) continue;
            const yy = h + dy;
            const idx = ((yy & 15) << 8) | ((z & 15) << 4) | (x & 15);
            const sy = yy >> 4;
            if (sections[sy] && sections[sy][idx] !== 0) continue;
            put(x, yy, z, state(BLOCK.LEAVES), 12);
          }
        }
      }
    }

    for (let sy = 0; sy < 16; sy++) {
      if (sections[sy]) world.setSection(cx, sy, cz, sections[sy], lights[sy]);
    }
    return heights;
  }

  /** Fill a square of columns around the player, a few per frame. */
  spawnArea(world, centerX, centerZ, radius) {
    const ccx = Math.floor(centerX / 16);
    const ccz = Math.floor(centerZ / 16);
    const queue = [];
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        queue.push([ccx + dx, ccz + dz]);
      }
    }
    queue.sort((a, b) => (Math.abs(a[0] - ccx) + Math.abs(a[1] - ccz)) - (Math.abs(b[0] - ccx) + Math.abs(b[1] - ccz)));
    return queue;
  }
}
