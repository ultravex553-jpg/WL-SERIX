#!/usr/bin/env node
/* Tiny Minecraft 1.8 (protocol 47) server used to test the launcher without a
 * real world. It speaks just enough: status ping, offline login, flat terrain,
 * keep-alives and chat echo. Not a Minecraft replacement.
 *
 *   node tools/mock-server.js [port]
 */

const net = require('node:net');

const PORT = Number(process.argv[2] || 25565);
const PROTOCOL = 47;

const writeVarInt = (value) => {
  const bytes = [];
  let v = value >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v) b |= 0x80;
    bytes.push(b);
  } while (v);
  return Buffer.from(bytes);
};

const readVarInt = (buf, offset) => {
  let value = 0;
  let shift = 0;
  let pos = offset;
  for (;;) {
    const b = buf[pos++];
    value |= (b & 0x7f) << shift;
    shift += 7;
    if (!(b & 0x80)) break;
  }
  return { value: value >>> 0, size: pos - offset };
};

const str = (s) => {
  const b = Buffer.from(s, 'utf8');
  return Buffer.concat([writeVarInt(b.length), b]);
};

const i32 = (v) => {
  const b = Buffer.alloc(4);
  b.writeInt32BE(v | 0);
  return b;
};

const f32 = (v) => {
  const b = Buffer.alloc(4);
  b.writeFloatBE(v);
  return b;
};

const f64 = (v) => {
  const b = Buffer.alloc(8);
  b.writeDoubleBE(v);
  return b;
};

const position = (x, y, z) => {
  const v = (BigInt(x & 0x3ffffff) << 38n) | (BigInt(y & 0xfff) << 26n) | BigInt(z & 0x3ffffff);
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(v);
  return b;
};

const packet = (id, body = Buffer.alloc(0)) => {
  const payload = Buffer.concat([writeVarInt(id), body]);
  return Buffer.concat([writeVarInt(payload.length), payload]);
};

function chunkData(cx, cz) {
  const blocks = Buffer.alloc(8192);
  for (let y = 0; y <= 5; y++) {
    for (let z = 0; z < 16; z++) {
      for (let x = 0; x < 16; x++) {
        let id = 0;
        if (y === 0) id = 7;
        else if (y <= 3) id = 1;
        else if (y === 4) id = 3;
        else if (y === 5) id = 2;
        if (id === 0) continue;
        const idx = ((y << 8) | (z << 4) | x) * 2;
        blocks.writeUInt16BE((id << 4) & 0xffff, idx);
      }
    }
  }
  const blockLight = Buffer.alloc(2048);
  const skyLight = Buffer.alloc(2048, 0xff);
  const biomes = Buffer.alloc(256, 1);
  const data = Buffer.concat([blocks, blockLight, skyLight, biomes]);
  const head = Buffer.concat([
    i32(cx),
    i32(cz),
    Buffer.from([1]),
    Buffer.from([0x00, 0x01]),
    writeVarInt(data.length),
  ]);
  return packet(0x21, Buffer.concat([head, data]));
}

function chunkBulk(coords) {
  const parts = [];
  for (const [cx, cz] of coords) {
    const blocks = Buffer.alloc(8192);
    for (let y = 0; y <= 5; y++) {
      for (let z = 0; z < 16; z++) {
        for (let x = 0; x < 16; x++) {
          let id = 0;
          if (y === 0) id = 7;
          else if (y <= 3) id = 1;
          else if (y === 4) id = 3;
          else if (y === 5) id = 2;
          if (id === 0) continue;
          blocks.writeUInt16BE((id << 4) & 0xffff, ((y << 8) | (z << 4) | x) * 2);
        }
      }
    }
    parts.push(blocks, Buffer.alloc(2048), Buffer.alloc(2048, 0xff));
  }
  const data = Buffer.concat([...parts, Buffer.alloc(256, 1)]);
  const countBuf = Buffer.alloc(2);
  countBuf.writeInt16BE(coords.length);
  const head = Buffer.concat([
    countBuf,
    ...coords.map(([cx]) => i32(cx)),
    ...coords.map(([, cz]) => i32(cz)),
    ...coords.map(() => Buffer.from([0x00, 0x01])),
    writeVarInt(data.length),
  ]);
  return packet(0x26, Buffer.concat([head, data]));
}

const statusJson = () => JSON.stringify({
  version: { name: '1.8.9', protocol: PROTOCOL },
  players: { max: 20, online: 1, sample: [{ name: 'ULTRAVEX', id: '00000000-0000-0000-0000-000000000000' }] },
  description: { text: 'ULTRAVEX mock server — Made By ULTRAVEX & MRSERAJ_YT' },
});

net.createServer((socket) => {
  socket.setNoDelay(true);
  let buffer = Buffer.alloc(0);
  let state = 'handshake';
  let username = 'Player';
  let keepAliveTimer = null;

  const send = (buf) => {
    if (!socket.destroyed) socket.write(buf);
  };

  const chat = (text) => send(packet(0x02, Buffer.concat([str(JSON.stringify({ text })), Buffer.from([0])])));

  const enterPlay = () => {
    state = 'play';
    send(packet(0x02, Buffer.concat([str('00000000000000000000000000000000'), str(username)])));
    send(packet(0x01, Buffer.concat([
      i32(1),
      Buffer.from([1, 0, 1, 20]),
      str('flat'),
      Buffer.from([0]),
    ])));
    send(packet(0x05, position(0, 6, 0)));
    send(packet(0x08, Buffer.concat([f64(0.5), f64(6), f64(0.5), f32(0), f32(0), Buffer.from([0])])));
    const coords = [];
    for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) coords.push([cx, cz]);
    send(chunkBulk(coords));
    chat('Welcome to the ULTRAVEX mock server.');
    chat('Made By ULTRAVEX & MRSERAJ_YT');
    let id = 1;
    keepAliveTimer = setInterval(() => send(packet(0x00, writeVarInt(id++))), 8000);
  };

  socket.on('data', (data) => {
    buffer = Buffer.concat([buffer, data]);
    for (;;) {
      if (buffer.length === 0) return;
      const len = readVarInt(buffer, 0);
      if (buffer.length < len.size + len.value) return;
      const payload = buffer.subarray(len.size, len.size + len.value);
      buffer = buffer.subarray(len.size + len.value);

      const id = readVarInt(payload, 0);
      let offset = id.size;

      if (state === 'handshake') {
        const protocol = readVarInt(payload, offset); offset += protocol.size;
        const hostLen = readVarInt(payload, offset); offset += hostLen.size;
        offset += hostLen.value;
        offset += 2;
        const next = readVarInt(payload, offset);
        if (next.value === 1) state = 'status';
        else state = 'login';
      } else if (state === 'status') {
        if (id.value === 0x00) {
          send(packet(0x00, str(statusJson())));
        } else if (id.value === 0x01) {
          send(packet(0x01, payload.subarray(offset)));
          socket.end();
        }
      } else if (state === 'login') {
        if (id.value === 0x00) {
          const nameLen = readVarInt(payload, offset);
          username = payload.subarray(offset + nameLen.size, offset + nameLen.size + nameLen.value).toString('utf8');
          console.log(`[mock] login: ${username}`);
          enterPlay();
        }
      } else if (state === 'play') {
        if (id.value === 0x01) {
          const lenStr = readVarInt(payload, offset);
          const text = payload.subarray(offset + lenStr.size, offset + lenStr.size + lenStr.value).toString('utf8');
          console.log(`[mock] chat: ${text}`);
          chat(`<${username}> ${text}`);
        }
      }
    }
  });

  socket.on('close', () => {
    if (keepAliveTimer) clearInterval(keepAliveTimer);
    console.log(`[mock] ${username} disconnected`);
  });
  socket.on('error', () => {});
}).listen(PORT, '127.0.0.1', () => {
  console.log(`[mock] 1.8.9 test server on 127.0.0.1:${PORT}`);
});
