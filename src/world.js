/* Chunk storage. Sections are 16x16x16 arrays of raw block states (Uint16Array)
 * plus a matching light array (0..15 per block, Uint8Array). */

export const SECTIONS_PER_COLUMN = 16;
const SECTION_VOLUME = 4096;

export class Column {
  constructor(cx, cz) {
    this.cx = cx;
    this.cz = cz;
    this.sections = new Array(SECTIONS_PER_COLUMN).fill(null);
    this.light = new Array(SECTIONS_PER_COLUMN).fill(null);
    this.mesh = null;
    this.dirty = true;
    this.revision = 0;
  }
}

export const columnKey = (cx, cz) => (cx & 0xffff) * 65536 + (cz & 0xffff);

export class World {
  constructor() {
    this.columns = new Map();
    /** state -> block id, supplied by the protocol profile. */
    this.decode = (state) => (state >> 4) & 0xfff;
  }

  column(cx, cz, create = false) {
    const key = columnKey(cx, cz);
    let col = this.columns.get(key);
    if (!col && create) {
      col = new Column(cx, cz);
      this.columns.set(key, col);
    }
    return col || null;
  }

  clear() {
    this.columns.clear();
  }

  setSection(cx, cy, cz, blocks, light) {
    if (cy < 0 || cy >= SECTIONS_PER_COLUMN) return;
    const col = this.column(cx, cz, true);
    col.sections[cy] = blocks;
    col.light[cy] = light || null;
    col.dirty = true;
    col.revision++;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = this.column(cx + dx, cz + dz);
      if (n) n.dirty = true;
    }
  }

  getState(x, y, z) {
    if (y < 0 || y > 255) return 0;
    const col = this.columns.get(columnKey(x >> 4, z >> 4));
    if (!col) return -1;
    const sec = col.sections[y >> 4];
    if (!sec) return 0;
    return sec[((y & 15) << 8) | ((z & 15) << 4) | (x & 15)];
  }

  setState(x, y, z, state) {
    if (y < 0 || y > 255) return false;
    const col = this.columns.get(columnKey(x >> 4, z >> 4));
    if (!col) return false;
    const sy = y >> 4;
    const sec = col.sections[sy];
    if (!sec) return false;
    sec[((y & 15) << 8) | ((z & 15) << 4) | (x & 15)] = state;
    col.dirty = true;
    col.revision++;
    if ((y & 15) === 0 || (y & 15) === 15) {
      const above = this.column(x >> 4, z >> 4);
      if (above) above.dirty = true;
    }
    return true;
  }

  getLight(x, y, z) {
    if (y < 0 || y > 255) return 15;
    const col = this.columns.get(columnKey(x >> 4, z >> 4));
    if (!col) return 15;
    const light = col.light[y >> 4];
    if (!light) return 15;
    return light[((y & 15) << 8) | ((z & 15) << 4) | (x & 15)];
  }

  forEachColumn(fn) {
    for (const col of this.columns.values()) fn(col);
  }

  /** Drop columns outside the view distance so memory stays flat. */
  unloadOutside(centerX, centerZ, radius) {
    const limit = (radius + 2) * 16;
    for (const [key, col] of this.columns) {
      const dx = (col.cx << 4) + 8 - centerX;
      const dz = (col.cz << 4) + 8 - centerZ;
      if (Math.abs(dx) > limit || Math.abs(dz) > limit) this.columns.delete(key);
    }
  }
}
