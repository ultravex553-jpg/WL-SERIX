/* Minecraft Java protocol client.
 *
 * The browser cannot open TCP sockets, so every byte goes through the relay in
 * relay/server.js, which forwards it verbatim to the real server. The packets
 * below are the genuine Java Edition packets — nothing is translated. */

import { Reader, Writer, inflateZlib, chatToText } from './protocol.js';
import { profileFor } from './versions.js';

const PACKET_LOGIN_DISCONNECT = 0x00;
const PACKET_LOGIN_ENCRYPTION = 0x01;
const PACKET_LOGIN_SUCCESS = 0x02;
const PACKET_LOGIN_COMPRESSION = 0x03;

function concat(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

export class MCClient {
  constructor({ relay, host, port, username, protocol, world }) {
    this.relay = relay;
    this.host = host;
    this.port = port | 0;
    this.username = username;
    this.protocol = protocol | 0;
    this.profile = profileFor(this.protocol);
    this.world = world;

    this.ws = null;
    this.state = 'idle';
    this.compression = -1;
    this.acc = new Uint8Array(0);
    this.queue = [];
    this.pumping = false;
    this.dimension = 0;
    this.teleportId = 0;
    this.entityId = 0;
    this.closed = false;
    this.handlers = new Map();
  }

  on(event, fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, []);
    this.handlers.get(event).push(fn);
    return this;
  }

  emit(event, ...args) {
    const list = this.handlers.get(event);
    if (list) for (const fn of list) fn(...args);
  }

  connect() {
    const base = this.relay.replace(/\/$/, '');
    const url = `${base}?host=${encodeURIComponent(this.host)}&port=${this.port}`;
    let ws;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      this.emit('error', 'Bad relay URL: ' + err.message);
      return this;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.state = 'handshake';

    ws.onopen = () => {
      this.emit('status', 'Handshaking…');
      const hs = new Writer();
      hs.varint(this.protocol);
      hs.string(this.host);
      hs.u16(this.port);
      hs.varint(2);
      ws.send(hs.packet(0x00));

      const login = new Writer();
      login.string(this.username);
      ws.send(login.packet(0x00));
      this.state = 'login';
    };

    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') return;
      this.acc = concat(this.acc, new Uint8Array(ev.data));
      this._drain();
    };

    ws.onerror = () => {
      if (!this.closed) this.emit('error', `Could not reach the relay at ${base}. Is it running?`);
    };

    ws.onclose = (ev) => {
      if (this.closed) return;
      this.closed = true;
      this.state = 'closed';
      this.emit('close', ev.reason || 'Connection closed');
    };

    return this;
  }

  close(reason = 'Disconnected') {
    this.closed = true;
    if (this.ws && this.ws.readyState <= 1) this.ws.close(1000, reason.slice(0, 100));
    this.state = 'closed';
  }

  send(id, body) {
    if (!this.ws || this.ws.readyState !== 1) return;
    this.ws.send(body.packet(id));
  }

  /* --------------------------- framing --------------------------- */

  _drain() {
    let offset = 0;
    while (offset < this.acc.length) {
      const r = new Reader(this.acc.subarray(offset));
      let length;
      try {
        length = r.varint();
      } catch {
        break;
      }
      const headerLen = r.pos;
      if (this.acc.length - offset - headerLen < length) break;
      const raw = this.acc.subarray(offset + headerLen, offset + headerLen + length);
      this.queue.push(raw.slice());
      offset += headerLen + length;
    }
    this.acc = this.acc.subarray(offset).slice();
    this._pump();
  }

  async _pump() {
    if (this.pumping) return;
    this.pumping = true;
    while (this.queue.length) {
      const raw = this.queue.shift();
      let packet = raw;
      if (this.compression >= 0) {
        try {
          const r = new Reader(raw);
          const dataLength = r.varint();
          if (dataLength === 0) packet = raw.subarray(r.pos);
          else packet = await inflateZlib(raw.subarray(r.pos));
        } catch (err) {
          this.emit('error', 'Packet inflate failed: ' + err.message);
          continue;
        }
      }
      try {
        this._handle(packet);
      } catch (err) {
        console.warn('packet parse error', err);
        this.emit('parseError', err.message);
      }
    }
    this.pumping = false;
  }

  _handle(buf) {
    const r = new Reader(buf);
    const id = r.varint();
    if (this.state === 'login') this._handleLogin(id, r);
    else if (this.state === 'play') this._handlePlay(id, r);
  }

  _handleLogin(id, r) {
    if (id === PACKET_LOGIN_DISCONNECT) {
      this.emit('error', 'Login rejected: ' + chatToText(r.string()));
      this.close();
    } else if (id === PACKET_LOGIN_ENCRYPTION) {
      this.emit('error',
        'This server is in online-mode (Mojang auth). Browser clients cannot complete ' +
        'encryption + session auth — use an offline-mode server, or let the relay do auth.');
      this.close();
    } else if (id === PACKET_LOGIN_COMPRESSION) {
      this.compression = r.varint();
    } else if (id === PACKET_LOGIN_SUCCESS) {
      r.string();
      r.string();
      this.state = 'play';
      this.emit('login', { username: this.username });
    }
  }

  _handlePlay(id, r) {
    const cb = this.profile.cb;
    switch (id) {
      case cb.keepAlive: {
        const body = new Writer();
        if (this.profile.keepAliveLong) body.f64(r.f64());
        else body.varint(r.varint());
        this.send(this.profile.sb.keepAlive, body);
        break;
      }
      case cb.joinGame: {
        this.entityId = r.i32();
        r.u8();
        this.dimension = this.profile.joinGame === 'modern' ? r.i32() : r.i8();
        r.u8();
        r.u8();
        r.string();
        if (this.profile.joinGame === 'modern') r.varint();
        r.bool();
        this.emit('joined', { entityId: this.entityId, dimension: this.dimension });
        break;
      }
      case cb.posLook: {
        const x = r.f64();
        const y = r.f64();
        const z = r.f64();
        const yaw = r.f32();
        const pitch = r.f32();
        const flags = r.u8();
        if (this.profile.teleportConfirm) {
          this.teleportId = r.varint();
          const body = new Writer();
          body.varint(this.teleportId);
          this.send(this.profile.sb.teleportConfirm, body);
        }
        this.emit('teleport', { x, y, z, yaw, pitch, flags });
        break;
      }
      case cb.chat: {
        const text = chatToText(r.string());
        const position = r.u8();
        this.emit('chat', { text, position });
        break;
      }
      case cb.chunkData:
        this._parseChunk(r);
        break;
      case cb.chunkBulk:
        this._parseChunkBulk(r);
        break;
      case cb.blockChange: {
        const pos = r.position();
        const state = r.varint();
        if (this.world && this.world.setState(pos.x, pos.y, pos.z, state)) {
          this.emit('block', pos);
        }
        break;
      }
      case cb.disconnect:
        this.emit('kicked', chatToText(r.string()));
        this.close();
        break;
      case cb.spawnPos: {
        const pos = r.position();
        this.emit('spawnPos', pos);
        break;
      }
      default:
        break;
    }
  }

  /* ------------------------- chunk formats ------------------------ */

  _parseChunk(r) {
    if (!this.profile.terrain) {
      this.emit('noterrain');
      return;
    }
    if (this.profile.chunkFormat === 'legacy') {
      const cx = r.i32();
      const cz = r.i32();
      const groundUp = r.bool();
      const mask = r.u16();
      const size = r.varint();
      const data = r.bytes(size);
      if (!groundUp) return;
      this._readLegacySections(new Reader(data), cx, cz, mask);
      this.emit('chunk', { cx, cz });
    } else {
      this._parsePalettedChunk(r);
    }
  }

  _parseChunkBulk(r) {
    if (!this.profile.terrain) return;
    const count = r.i16();
    const xs = new Array(count);
    const zs = new Array(count);
    const masks = new Array(count);
    for (let i = 0; i < count; i++) xs[i] = r.i32();
    for (let i = 0; i < count; i++) zs[i] = r.i32();
    for (let i = 0; i < count; i++) masks[i] = r.u16();
    const size = r.varint();
    const data = r.bytes(size);
    const dr = new Reader(data);
    for (let i = 0; i < count; i++) {
      this._readLegacySections(dr, xs[i], zs[i], masks[i]);
    }
    for (let i = 0; i < count; i++) this.emit('chunk', { cx: xs[i], cz: zs[i] });
  }

  _readLegacySections(dr, cx, cz, mask) {
    const hasSky = this.dimension === 0;
    for (let sy = 15; sy >= 0; sy--) {
      if (!(mask & (1 << sy))) continue;
      const blocks = new Uint16Array(4096);
      const raw = dr.bytes(8192);
      for (let i = 0; i < 4096; i++) blocks[i] = (raw[i * 2] << 8) | raw[i * 2 + 1];
      const blockLight = dr.bytes(2048);
      const skyLight = hasSky ? dr.bytes(2048) : null;
      const light = new Uint8Array(4096);
      for (let i = 0; i < 4096; i++) {
        const b = blockLight[i >> 1];
        const bl = i & 1 ? b >> 4 : b & 15;
        let sl = 0;
        if (skyLight) {
          const s = skyLight[i >> 1];
          sl = i & 1 ? s >> 4 : s & 15;
        }
        light[i] = Math.max(bl, sl);
      }
      this.world.setSection(cx, sy, cz, blocks, light);
    }
  }

  _parsePalettedChunk(r) {
    const cx = r.i32();
    const cz = r.i32();
    const full = r.bool();
    const mask = r.varint();
    const size = r.varint();
    const data = r.bytes(size);
    const dr = new Reader(data);
    const hasSky = this.dimension === 0;
    for (let sy = 0; sy < 16; sy++) {
      if (!(mask & (1 << sy))) continue;
      const blocks = new Uint16Array(4096);
      const bits = Math.max(4, dr.u8());
      const paletteLen = dr.varint();
      const palette = new Uint16Array(paletteLen);
      for (let i = 0; i < paletteLen; i++) palette[i] = dr.varint();
      const longCount = dr.varint();
      const perLong = Math.floor(64 / bits);
      const valueMask = (1n << BigInt(bits)) - 1n;
      let index = 0;
      for (let l = 0; l < longCount && index < 4096; l++) {
        const hi = dr.u32();
        const lo = dr.u32();
        const value = (BigInt(hi) << 32n) | BigInt(lo);
        for (let j = 0; j < perLong && index < 4096; j++) {
          const entry = Number((value >> BigInt(j * bits)) & valueMask);
          blocks[index++] = palette[entry] ?? 0;
        }
      }
      const blockLight = dr.bytes(2048);
      const skyLight = hasSky ? dr.bytes(2048) : null;
      const light = new Uint8Array(4096);
      for (let i = 0; i < 4096; i++) {
        const b = blockLight[i >> 1];
        const bl = i & 1 ? b >> 4 : b & 15;
        let sl = 0;
        if (skyLight) {
          const s = skyLight[i >> 1];
          sl = i & 1 ? s >> 4 : s & 15;
        }
        light[i] = Math.max(bl, sl);
      }
      this.world.setSection(cx, sy, cz, blocks, light);
    }
    if (full && dr.left >= 256) dr.skip(256);
    this.emit('chunk', { cx, cz });
  }

  /* ------------------------- serverbound ------------------------- */

  sendChat(text) {
    const body = new Writer();
    body.string(text);
    this.send(this.profile.sb.chat, body);
  }

  sendPosition(x, y, z, yaw, pitch, onGround) {
    if (this.state !== 'play') return;
    const sb = this.profile.sb;
    const body = new Writer();
    body.f64(x);
    body.f64(y);
    body.f64(z);
    body.f32(yaw);
    body.f32(pitch);
    body.bool(onGround);
    this.send(sb.posLook, body);
  }

  sendClientSettings(viewDistance = 8) {
    const sb = this.profile.sb;
    if (sb.clientSettings == null) return;
    const body = new Writer();
    body.string('en_US');
    body.u8(viewDistance);
    if (this.profile.family === 'v1_8') {
      body.u8(0);
      body.bool(true);
      body.u8(0x7f);
    } else {
      body.varint(0);
      body.bool(true);
      body.u8(0x7f);
      body.varint(1);
    }
    this.send(sb.clientSettings, body);
  }
}

/* ----------------------------- status ping ---------------------------- */

export function pingServer({ relay, host, port, protocol }, timeout = 6000) {
  return new Promise((resolve, reject) => {
    const base = relay.replace(/\/$/, '');
    const ws = new WebSocket(`${base}?host=${encodeURIComponent(host)}&port=${port}`);
    ws.binaryType = 'arraybuffer';
    let acc = new Uint8Array(0);
    let settled = false;
    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch { /* ignore */ }
      fn(value);
    };
    const timer = setTimeout(() => done(reject, new Error('Timed out after ' + timeout + 'ms')), timeout);

    ws.onopen = () => {
      const hs = new Writer();
      hs.varint(protocol);
      hs.string(host);
      hs.u16(port);
      hs.varint(1);
      ws.send(hs.packet(0x00));
      ws.send(new Writer().packet(0x00));
    };

    ws.onerror = () => done(reject, new Error('Relay unreachable: ' + base));

    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') return;
      acc = concat(acc, new Uint8Array(ev.data));
      const r = new Reader(acc);
      try {
        const length = r.varint();
        if (acc.length - r.pos < length) return;
        const packet = new Reader(acc.subarray(r.pos, r.pos + length));
        const id = packet.varint();
        if (id !== 0x00) return;
        const json = JSON.parse(packet.string());
        done(resolve, {
          version: json.version?.name ?? '?',
          protocol: json.version?.protocol ?? 0,
          players: json.players?.online ?? 0,
          max: json.players?.max ?? 0,
          motd: chatToText(json.description ?? ''),
          icon: json.favicon ?? null,
        });
      } catch (err) {
        done(reject, err);
      }
    };

    ws.onclose = () => done(reject, new Error('Relay closed the connection'));
  });
}
