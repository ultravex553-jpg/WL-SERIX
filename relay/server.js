#!/usr/bin/env node
/* ULTRAVEX relay — WebSocket <-> TCP pipe.
 *
 * Browsers are not allowed to open raw TCP sockets, so this process does the
 * one thing the browser cannot: it dials the real Minecraft server and forwards
 * bytes in both directions. Nothing is parsed or rewritten, so any normal Java
 * Edition server (vanilla, Paper, Spigot, Aternos, your own box) works.
 *
 *   node relay/server.js                 # ws://127.0.0.1:8081
 *   PORT=9000 node relay/server.js       # different port
 *   HOST=0.0.0.0 node relay/server.js    # expose on the LAN (read the warning)
 *   ALLOWED_HOSTS=mc.hypixel.net,localhost node relay/server.js
 */

const http = require('node:http');
const net = require('node:net');

let WebSocketServer;
try {
  ({ WebSocketServer } = require('ws'));
} catch {
  console.error('\n[relay] Missing dependency. Run:\n  cd relay && npm install\n');
  process.exit(1);
}

const PORT = Number(process.env.PORT || 8081);
const BIND = process.env.HOST || '127.0.0.1';
const ALLOWED = (process.env.ALLOWED_HOSTS || '')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

function hostAllowed(host) {
  if (ALLOWED.length === 0) return true;
  const target = host.toLowerCase();
  return ALLOWED.some((rule) => target === rule || target.endsWith(rule));
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end('ULTRAVEX relay is running. Point the launcher at ws://host:' + PORT + '\n');
});

const wss = new WebSocketServer({ server, maxPayload: 8 * 1024 * 1024 });

wss.on('connection', (ws, req) => {
  let url;
  try {
    url = new URL(req.url, 'http://relay.local');
  } catch {
    ws.close(1008, 'bad url');
    return;
  }

  const host = (url.searchParams.get('host') || '').trim();
  const port = Number(url.searchParams.get('port') || 25565);

  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    ws.close(1008, 'bad host/port');
    return;
  }
  if (!hostAllowed(host)) {
    console.log(`[relay] blocked ${host} (not in ALLOWED_HOSTS)`);
    ws.close(1008, 'host not allowed');
    return;
  }

  console.log(`[relay] ${req.socket.remoteAddress} -> ${host}:${port}`);

  const socket = net.connect({ host, port });
  socket.setNoDelay(true);
  let open = true;

  const shutdown = (reason) => {
    if (!open) return;
    open = false;
    try { socket.destroy(); } catch { /* already gone */ }
    try { ws.close(1000, String(reason).slice(0, 100)); } catch { /* already gone */ }
  };

  socket.on('connect', () => {
    // Nothing is written to the socket stream: the client must see only the
    // server's own bytes.
    console.log(`[relay] connected ${host}:${port}`);
  });

  socket.on('data', (buf) => {
    if (ws.readyState === ws.OPEN) ws.send(buf);
  });

  socket.on('error', (err) => {
    console.log(`[relay] socket error for ${host}:${port}: ${err.message}`);
    shutdown('upstream error');
  });

  socket.on('close', () => shutdown('upstream closed'));

  ws.on('message', (data, isBinary) => {
    if (!isBinary) return;
    socket.write(data);
  });

  ws.on('close', () => shutdown('client closed'));
  ws.on('error', () => shutdown('client error'));
});

server.listen(PORT, BIND, () => {
  console.log(`[relay] listening on ws://${BIND}:${PORT}`);
  if (BIND !== '127.0.0.1' && BIND !== 'localhost') {
    console.log('[relay] WARNING: bound to a public interface. Anyone who can reach this');
    console.log('[relay] port can open TCP connections through it. Set ALLOWED_HOSTS.');
  }
});
