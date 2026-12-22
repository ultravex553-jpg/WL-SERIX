/* Minecraft wire format helpers: varints, strings, positions, framing, zlib. */

const utf8 = new TextDecoder('utf-8');
const utf8enc = new TextEncoder();

export class Reader {
  constructor(buf) {
    this.buf = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    this.dv = new DataView(this.buf.buffer, this.buf.byteOffset, this.buf.byteLength);
    this.pos = 0;
  }

  get left() { return this.buf.length - this.pos; }

  u8() { return this.buf[this.pos++]; }
  i8() { return this.dv.getInt8(this.pos++); }
  bool() { return this.buf[this.pos++] !== 0; }
  u16() { const v = this.dv.getUint16(this.pos); this.pos += 2; return v; }
  i16() { const v = this.dv.getInt16(this.pos); this.pos += 2; return v; }
  u32() { const v = this.dv.getUint32(this.pos); this.pos += 4; return v; }
  i32() { const v = this.dv.getInt32(this.pos); this.pos += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.pos); this.pos += 4; return v; }
  f64() { const v = this.dv.getFloat64(this.pos); this.pos += 8; return v; }

  varint() {
    let value = 0, shift = 0, byte;
    do {
      if (this.pos >= this.buf.length) throw new Error('varint past end of packet');
      byte = this.buf[this.pos++];
      value |= (byte & 0x7f) << shift;
      shift += 7;
    } while (byte & 0x80 && shift < 35);
    return value >>> 0;
  }

  string() {
    const len = this.varint();
    const s = utf8.decode(this.buf.subarray(this.pos, this.pos + len));
    this.pos += len;
    return s;
  }

  /** Block position: 26-bit x, 12-bit y, 26-bit z packed into 64 bits. */
  position() {
    const hi = this.dv.getInt32(this.pos);
    const lo = this.dv.getUint32(this.pos + 4);
    this.pos += 8;
    const v = (BigInt(hi >>> 0) << 32n) | BigInt(lo);
    const x = Number(v >> 38n);
    const y = Number((v >> 26n) & 0xfffn);
    let z = Number(v & 0x3ffffffn);
    if (z >= 0x2000000) z -= 0x4000000;
    return { x, y, z };
  }

  bytes(n) {
    const out = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }

  skip(n) { this.pos += n; }
}

export class Writer {
  constructor(size = 4096) {
    this.buf = new Uint8Array(size);
    this.dv = new DataView(this.buf.buffer);
    this.pos = 0;
  }

  _grow(n) {
    if (this.pos + n <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.pos + n) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
    this.dv = new DataView(next.buffer);
  }

  u8(v) { this._grow(1); this.buf[this.pos++] = v & 0xff; return this; }
  bool(v) { return this.u8(v ? 1 : 0); }
  u16(v) { this._grow(2); this.dv.setUint16(this.pos, v & 0xffff); this.pos += 2; return this; }
  i32(v) { this._grow(4); this.dv.setInt32(this.pos, v | 0); this.pos += 4; return this; }
  u32(v) { this._grow(4); this.dv.setUint32(this.pos, v >>> 0); this.pos += 4; return this; }
  f32(v) { this._grow(4); this.dv.setFloat32(this.pos, v); this.pos += 4; return this; }
  f64(v) { this._grow(8); this.dv.setFloat64(this.pos, v); this.pos += 8; return this; }

  varint(value) {
    let v = value >>> 0;
    this._grow(5);
    do {
      let byte = v & 0x7f;
      v >>>= 7;
      if (v !== 0) byte |= 0x80;
      this.buf[this.pos++] = byte;
    } while (v !== 0);
    return this;
  }

  string(s) {
    const data = utf8enc.encode(s);
    this.varint(data.length);
    this._grow(data.length);
    this.buf.set(data, this.pos);
    this.pos += data.length;
    return this;
  }

  bytes(arr) {
    this._grow(arr.length);
    this.buf.set(arr, this.pos);
    this.pos += arr.length;
    return this;
  }

  /** Prepend a packet id and return the finished frame (length + id + body). */
  packet(id) {
    const body = new Writer(this.pos + 8);
    body.varint(id);
    body.bytes(this.buf.subarray(0, this.pos));
    const frame = new Writer(body.pos + 6);
    frame.varint(body.pos);
    frame.bytes(body.buf.subarray(0, body.pos));
    return frame.buf.subarray(0, frame.pos);
  }
}

/** Minecraft uses zlib streams; the platform inflater handles that natively. */
export async function inflateZlib(data) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot inflate compressed packets (needs DecompressionStream).');
  }
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
  const out = await new Response(stream).arrayBuffer();
  return new Uint8Array(out);
}

/** Strip Minecraft colour codes and turn a chat component into plain text. */
export function chatToText(raw) {
  let text = '';
  try {
    const json = typeof raw === 'string' ? JSON.parse(raw) : raw;
    text = flatten(json);
  } catch {
    text = String(raw);
  }
  return text.replace(/\u00a7[0-9a-fk-orx]/gi, '');
}

function flatten(node) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(flatten).join('');
  let out = '';
  if (node.text != null) out += String(node.text);
  if (node.translate != null && !node.text) out += String(node.translate);
  if (node.with) out += node.with.map(flatten).join(' ');
  if (node.extra) out += node.extra.map(flatten).join('');
  return out;
}
