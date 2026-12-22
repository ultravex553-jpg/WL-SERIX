/* Turns a chunk column into triangles. Faces are culled against their neighbour
 * and lit with the server's sky light, so a column only costs what you can see. */

import { blockDef, isOpaque } from './blocks.js';
import { ATLAS_COLS } from './atlas.js';

const FACES = [
  { n: [1, 0, 0], shade: 0.74, c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { n: [-1, 0, 0], shade: 0.74, c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { n: [0, 1, 0], shade: 1.0, c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { n: [0, -1, 0], shade: 0.48, c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, 1], shade: 0.87, c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], shade: 0.87, c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

const TRIS = [0, 1, 2, 0, 2, 3];
const EPS = 0.5 / (ATLAS_COLS * 16);

class FloatBuf {
  constructor(capacity = 1 << 15) {
    this.arr = new Float32Array(capacity);
    this.n = 0;
  }

  ensure(extra) {
    if (this.n + extra <= this.arr.length) return;
    let cap = this.arr.length * 2;
    while (cap < this.n + extra) cap *= 2;
    const next = new Float32Array(cap);
    next.set(this.arr.subarray(0, this.n));
    this.arr = next;
  }

  push6(a, b, c, d, e, f) {
    this.ensure(6);
    const A = this.arr;
    let i = this.n;
    A[i] = a; A[i + 1] = b; A[i + 2] = c; A[i + 3] = d; A[i + 4] = e; A[i + 5] = f;
    this.n = i + 6;
  }

  view() { return this.arr.subarray(0, this.n); }
}

function tileUV(tile) {
  const col = tile % ATLAS_COLS;
  const row = Math.floor(tile / ATLAS_COLS);
  return {
    u0: col / ATLAS_COLS + EPS,
    u1: (col + 1) / ATLAS_COLS - EPS,
    v1: 1 - row / ATLAS_COLS - EPS,
    v0: 1 - (row + 1) / ATLAS_COLS + EPS,
  };
}

const UV_CACHE = new Map();
function uvFor(tile) {
  let uv = UV_CACHE.get(tile);
  if (!uv) { uv = tileUV(tile); UV_CACHE.set(tile, uv); }
  return uv;
}

export function buildColumnMesh(world, col, opts = {}) {
  const fastLight = !!opts.fastLight;
  const opaque = new FloatBuf(1 << 15);
  const water = new FloatBuf(1 << 12);
  let faces = 0;

  for (let sy = 0; sy < 16; sy++) {
    const sec = col.sections[sy];
    if (!sec) continue;
    const baseY = sy << 4;
    for (let i = 0; i < 4096; i++) {
      const state = sec[i];
      if (state === 0) continue;
      const id = world.decode(state);
      const def = blockDef(id);
      if (!def) continue;

      const lx = i & 15;
      const lz = (i >> 4) & 15;
      const ly = i >> 8;
      const x = (col.cx << 4) + lx;
      const y = baseY + ly;
      const z = (col.cz << 4) + lz;
      const target = def.liquid || def.translucent ? water : opaque;

      for (let f = 0; f < 6; f++) {
        const face = FACES[f];
        const ns = world.getState(x + face.n[0], y + face.n[1], z + face.n[2]);
        if (ns === -1) continue;
        const nid = ns === 0 ? 0 : world.decode(ns);
        if (def.liquid) {
          if (nid === id) continue;
        } else if (def.translucent) {
          if (nid === id || isOpaque(nid)) continue;
        } else if (isOpaque(nid)) {
          continue;
        }

        const light = fastLight ? 15 : world.getLight(x + face.n[0], y + face.n[1], z + face.n[2]);
        let shade = face.shade * (0.46 + 0.54 * (light / 15));
        if (def.light > 0) shade = Math.max(shade, 0.92);

        const uv = uvFor(def.tiles[f]);
        const corners = face.c;
        const us = [uv.u0, uv.u1, uv.u1, uv.u0];
        const vs = [uv.v0, uv.v0, uv.v1, uv.v1];

        for (let t = 0; t < 6; t++) {
          const ci = TRIS[t];
          const c = corners[ci];
          target.push6(
            x + c[0], y + c[1], z + c[2],
            us[ci], vs[ci], shade,
          );
        }
        faces++;
      }
    }
  }

  return { opaque: opaque.view(), water: water.view(), faces };
}
