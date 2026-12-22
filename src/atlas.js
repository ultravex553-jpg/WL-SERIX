/* Procedural texture atlas — no Mojang assets are shipped, every tile is drawn
 * here with a seeded RNG so the look is stable between reloads. */

import { TILE } from './blocks.js';

export const TILE_SIZE = 16;
export const ATLAS_COLS = 16;
export const ATLAS_PX = TILE_SIZE * ATLAS_COLS;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const hex = (h) => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];

function shade(rgb, amount) {
  return [
    Math.max(0, Math.min(255, rgb[0] + amount)),
    Math.max(0, Math.min(255, rgb[1] + amount)),
    Math.max(0, Math.min(255, rgb[2] + amount)),
  ];
}

/** Per-tile painter: receives a function to set a pixel in tile-local coords. */
const PAINTERS = {};

function painter(tile, fn) { PAINTERS[tile] = fn; }

function noiseTile(tile, color, spread, seed, alpha = 255) {
  const base = hex(color);
  const rand = rng(seed);
  painter(tile, (px) => {
    for (let y = 0; y < TILE_SIZE; y++) {
      for (let x = 0; x < TILE_SIZE; x++) {
        const n = (rand() - 0.5) * 2 * spread;
        const c = shade(base, n);
        px(x, y, c[0], c[1], c[2], alpha);
      }
    }
  });
}


/* ---------------------------------- tiles --------------------------------- */

noiseTile(TILE.STONE, '#7d7d7d', 16, 11);
noiseTile(TILE.DIRT, '#8a6242', 14, 23);
noiseTile(TILE.GRASS_TOP, '#5f9e46', 16, 37);
noiseTile(TILE.SAND, '#dfd6a4', 12, 41);
noiseTile(TILE.GRAVEL, '#8b8b8b', 26, 53);
noiseTile(TILE.SNOW, '#f2f6f8', 6, 61);
noiseTile(TILE.NETHERRACK, '#6b2b2b', 18, 67);
noiseTile(TILE.OBSIDIAN, '#1d1626', 12, 71);
noiseTile(TILE.CLAY, '#9ba7b4', 10, 79);
noiseTile(TILE.WOOL, '#eceff1', 8, 83);
noiseTile(TILE.QUARTZ, '#e8e4dc', 8, 89);
noiseTile(TILE.SANDSTONE_TOP, '#ded5a6', 8, 97);

painter(TILE.GRASS_SIDE, (px) => {
  const rand = rng(101);
  const dirt = hex('#8a6242');
  const grass = hex('#5f9e46');
  const edge = [];
  for (let x = 0; x < TILE_SIZE; x++) edge.push(2 + Math.floor(rand() * 3));
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const isGrass = y < edge[x];
      const base = isGrass ? grass : dirt;
      const c = shade(base, (rand() - 0.5) * 18);
      px(x, y, c[0], c[1], c[2], 255);
    }
  }
});

painter(TILE.COBBLE, (px) => {
  const rand = rng(113);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const mortar = (x + y) % 7 === 0 || (x - y + 32) % 9 === 0;
      const base = mortar ? hex('#4f4f4f') : hex('#7c7c7c');
      const c = shade(base, (rand() - 0.5) * 16);
      px(x, y, c[0], c[1], c[2], 255);
    }
  }
});

painter(TILE.PLANKS, (px) => {
  const rand = rng(127);
  for (let y = 0; y < TILE_SIZE; y++) {
    const band = Math.floor(y / 4);
    for (let x = 0; x < TILE_SIZE; x++) {
      const line = y % 4 === 3 || (x + band * 5) % 16 === 0;
      const base = line ? hex('#7d5b34') : hex('#a87f4d');
      const c = shade(base, (rand() - 0.5) * 14);
      px(x, y, c[0], c[1], c[2], 255);
    }
  }
});

painter(TILE.LOG_SIDE, (px) => {
  const rand = rng(131);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const stripe = (x * 3 + Math.floor(rand() * 3)) % 7 === 0;
      const base = stripe ? hex('#5d4426') : hex('#7d5c33');
      const c = shade(base, (rand() - 0.5) * 12);
      px(x, y, c[0], c[1], c[2], 255);
    }
  }
});

painter(TILE.LOG_TOP, (px) => {
  const rand = rng(137);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      const ring = Math.floor(d) % 2 === 0;
      const base = ring ? hex('#9a7442') : hex('#7d5c33');
      const c = shade(base, (rand() - 0.5) * 10);
      px(x, y, c[0], c[1], c[2], 255);
    }
  }
});

painter(TILE.LEAVES, (px) => {
  const rand = rng(139);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const hole = rand() < 0.16;
      const base = hole ? hex('#2f5c26') : hex('#3f7a30');
      const c = shade(base, (rand() - 0.5) * 26);
      px(x, y, c[0], c[1], c[2], hole ? 0 : 255);
    }
  }
});

painter(TILE.WATER, (px) => {
  const rand = rng(149);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const wave = Math.sin((x + y * 0.6) * 0.7) * 8;
      const c = shade(hex('#3f6fd8'), wave + (rand() - 0.5) * 8);
      px(x, y, c[0], c[1], c[2], 205);
    }
  }
});

painter(TILE.GLASS, (px) => {
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const border = x === 0 || y === 0 || x === TILE_SIZE - 1 || y === TILE_SIZE - 1;
      const glint = (x + y) % 13 === 0;
      if (border) px(x, y, 214, 240, 246, 210);
      else if (glint) px(x, y, 230, 248, 252, 120);
      else px(x, y, 200, 230, 240, 26);
    }
  }
});

painter(TILE.BEDROCK, (px) => {
  const rand = rng(151);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const v = rand();
      const base = v < 0.4 ? hex('#3a3a3a') : v < 0.75 ? hex('#575757') : hex('#242424');
      const c = shade(base, (rand() - 0.5) * 14);
      px(x, y, c[0], c[1], c[2], 255);
    }
  }
});

painter(TILE.BRICK, (px) => {
  const rand = rng(157);
  for (let y = 0; y < TILE_SIZE; y++) {
    const row = Math.floor(y / 4);
    for (let x = 0; x < TILE_SIZE; x++) {
      const offset = row % 2 === 0 ? 0 : 4;
      const mortar = y % 4 === 3 || (x + offset) % 8 === 0;
      const base = mortar ? hex('#b9b1a7') : hex('#9c4b3b');
      const c = shade(base, (rand() - 0.5) * 14);
      px(x, y, c[0], c[1], c[2], 255);
    }
  }
});

painter(TILE.STONE_BRICK, (px) => {
  const rand = rng(163);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const mortar = y % 8 === 7 || (x + (Math.floor(y / 8) % 2) * 8) % 8 === 7;
      const base = mortar ? hex('#5a5a5a') : hex('#8b8b8b');
      const c = shade(base, (rand() - 0.5) * 14);
      px(x, y, c[0], c[1], c[2], 255);
    }
  }
});

painter(TILE.GLOWSTONE, (px) => {
  const rand = rng(167);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const base = rand() < 0.45 ? hex('#ffe08a') : hex('#c99a3d');
      const c = shade(base, (rand() - 0.5) * 30);
      px(x, y, c[0], c[1], c[2], 255);
    }
  }
});

painter(TILE.ICE, (px) => {
  const rand = rng(173);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const streak = (x * 2 + y) % 11 === 0;
      const base = streak ? hex('#d8f0ff') : hex('#93c6ee');
      const c = shade(base, (rand() - 0.5) * 10);
      px(x, y, c[0], c[1], c[2], 190);
    }
  }
});

painter(TILE.SANDSTONE_SIDE, (px) => {
  const rand = rng(179);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const band = y < 3 || y > 12;
      const base = band ? hex('#d6c99a') : hex('#e2d8ad');
      const c = shade(base, (rand() - 0.5) * 10);
      px(x, y, c[0], c[1], c[2], 255);
    }
  }
});

function metal(tile, color, seed) {
  const rand = rng(seed);
  const base = hex(color);
  painter(tile, (px) => {
    for (let y = 0; y < TILE_SIZE; y++) {
      for (let x = 0; x < TILE_SIZE; x++) {
        const bevel = x < 2 || y < 2 ? 26 : x > 13 || y > 13 ? -26 : 0;
        const c = shade(base, bevel + (rand() - 0.5) * 10);
        px(x, y, c[0], c[1], c[2], 255);
      }
    }
  });
}

metal(TILE.IRON, '#c8c8c8', 191);
metal(TILE.GOLD, '#f0c93a', 193);
metal(TILE.DIAMOND, '#5fe3d0', 197);

function ore(tile, color, seed) {
  const rand = rng(seed);
  painter(tile, (px) => {
    for (let y = 0; y < TILE_SIZE; y++) {
      for (let x = 0; x < TILE_SIZE; x++) {
        const c = shade(hex('#7d7d7d'), (rand() - 0.5) * 16);
        px(x, y, c[0], c[1], c[2], 255);
      }
    }
    const spec = hex(color);
    for (let i = 0; i < 7; i++) {
      const cx = Math.floor(rand() * TILE_SIZE);
      const cy = Math.floor(rand() * TILE_SIZE);
      for (let y = -1; y <= 1; y++) {
        for (let x = -1; x <= 1; x++) {
          if (rand() < 0.35) continue;
          const c = shade(spec, (rand() - 0.5) * 20);
          px((cx + x + TILE_SIZE) % TILE_SIZE, (cy + y + TILE_SIZE) % TILE_SIZE, c[0], c[1], c[2], 255);
        }
      }
    }
  });
}

ore(TILE.COAL_ORE, '#2b2b2b', 199);
ore(TILE.IRON_ORE, '#d8a889', 211);
ore(TILE.GOLD_ORE, '#f6d34a', 223);

/* --------------------------------- builder -------------------------------- */

export function buildAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_PX;
  canvas.height = ATLAS_PX;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(ATLAS_PX, ATLAS_PX);
  const data = image.data;

  for (const [tileKey, paint] of Object.entries(PAINTERS)) {
    const tile = Number(tileKey);
    const ox = (tile % ATLAS_COLS) * TILE_SIZE;
    const oy = Math.floor(tile / ATLAS_COLS) * TILE_SIZE;
    const put = (x, y, r, g, b, a) => {
      const px = ox + (x & (TILE_SIZE - 1));
      const py = oy + (y & (TILE_SIZE - 1));
      const i = (py * ATLAS_PX + px) * 4;
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a;
    };
    paint(put);
  }

  // Fill any unpainted tile with a magenta/black checker so gaps are obvious.
  for (let tile = 0; tile < ATLAS_COLS * ATLAS_COLS; tile++) {
    if (PAINTERS[tile]) continue;
    const ox = (tile % ATLAS_COLS) * TILE_SIZE;
    const oy = Math.floor(tile / ATLAS_COLS) * TILE_SIZE;
    for (let y = 0; y < TILE_SIZE; y++) {
      for (let x = 0; x < TILE_SIZE; x++) {
        const on = ((x >> 2) + (y >> 2)) % 2 === 0;
        const i = ((oy + y) * ATLAS_PX + ox + x) * 4;
        data[i] = on ? 200 : 30; data[i + 1] = 20; data[i + 2] = on ? 200 : 30; data[i + 3] = 255;
      }
    }
  }

  ctx.putImageData(image, 0, 0);
  return canvas;
}
