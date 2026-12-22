/* Bootstrap: wires the launcher, the touch layer, the game loop and the network
 * client together. */

import { buildAtlas } from './atlas.js';
import { loadSettings, saveSettings, splitAddress } from './settings.js';
import { Launcher } from './launcher.js';
import { Game } from './game.js';
import { TouchControls } from './touch.js';
import { MCClient, pingServer } from './client.js';
import { World } from './world.js';
import { DemoWorld } from './demo.js';
import { versionByLabel, profileFor } from './versions.js';

const $ = (id) => document.getElementById(id);

function showError(message) {
  const bar = $('errbar');
  if (!bar) return;
  bar.classList.remove('hidden');
  bar.textContent = (bar.textContent ? bar.textContent + '\n' : '') + message;
}

window.addEventListener('error', (e) => {
  showError(`${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`);
});
window.addEventListener('unhandledrejection', (e) => {
  showError('Promise rejected: ' + (e.reason?.message || e.reason));
});

const settings = loadSettings();

const hud = {
  fpsEl: $('hudFps'),
  posEl: $('hudPos'),
  serverEl: $('hudServer'),
  flyEl: $('hudFly'),
  debugEl: $('hudDebug'),
  chatEl: $('chatLog'),
  chatInput: $('chatInput'),
  chatBar: $('chatBar'),
  pauseEl: $('pause'),
  statFps: $('statFps'),
  statChunks: $('statChunks'),
};

let game = null;
let launcher = null;

const touch = new TouchControls($('touchLayer'), {
  onAction: (action, payload) => {
    if (!game) return;
    if (action === 'chat') game.openChat('');
    else if (action === 'fly') game.toggleFly();
    else if (action === 'menu') game.setPaused(!game.paused);
    else if (action === 'command') game.sendChat(payload);
  },
  onLook: (dx, dy) => {
    if (game) game.look(dx * 1.8, dy * 1.8);
  },
});

const coarse = matchMedia('(pointer: coarse)').matches;
if (coarse && localStorage.getItem('ultravex.touch.v1') === null) {
  touch.setEnabled(true);
}

game = new Game({
  canvas: $('canvas'),
  settings,
  touch,
  hud,
});

try {
  game.renderer.setAtlas(buildAtlas());
} catch (err) {
  console.error(err);
}

/* ------------------------------- screens ------------------------------- */

function showGame() {
  $('launcher').classList.add('hidden');
  $('game').classList.remove('hidden');
  $('pause').classList.add('hidden');
}

function showLauncher() {
  $('game').classList.add('hidden');
  $('launcher').classList.remove('hidden');
  $('pause').classList.add('hidden');
}

function showLoading(title, sub) {
  $('loadingTitle').textContent = title;
  $('loadingSub').textContent = sub || 'Made By ULTRAVEX & MRSERAJ_YT';
  $('loading').classList.remove('hidden');
}

function hideLoading() {
  $('loading').classList.add('hidden');
}

function exitGame() {
  if (game) game.stop();
  touch.setEditing(false);
  $('btnEditTouch').textContent = 'Arrange';
  hideLoading();
  showLauncher();
  if (launcher) launcher.setStatus('Idle — pick a server or open the offline world.', '');
}

/* -------------------------------- actions ------------------------------- */

function play(values) {
  const info = versionByLabel(values.version);
  const { host, port } = splitAddress(values.addr);
  if (!host) {
    launcher.setStatus('Enter a server address first (host:port).', 'err');
    return;
  }
  if (!values.relay) {
    launcher.setStatus('Set the relay URL — browsers need it to reach a TCP server.', 'err');
    return;
  }

  launcher.setStatus(`Connecting to ${host}:${port} as ${values.username}…`, 'busy');
  showLoading('Connecting…', `${host}:${port} · ${info.label} · protocol ${info.protocol}`);

  const world = new World();
  const profile = profileFor(info.protocol);
  world.decode = profile.blockId;

  const client = new MCClient({
    relay: values.relay,
    host,
    port,
    username: values.username,
    protocol: info.protocol,
    world,
  });

  let started = false;
  const startView = (spawn) => {
    if (started) return;
    started = true;
    showGame();
    game.start({
      world,
      client,
      spawn,
      mode: 'online',
      serverLabel: `${host} · ${info.label}`,
      decode: profile.blockId,
    });
    hideLoading();
    game.pushChat(`Connected to ${host}:${port} as ${values.username}`, 'sys');
    game.pushChat('Made By ULTRAVEX & MRSERAJ_YT', 'sys');
  };

  client.on('login', () => {
    launcher.setStatus('Logged in — waiting for terrain…', 'busy');
    showLoading('Loading terrain…', 'Made By ULTRAVEX & MRSERAJ_YT');
  });

  client.on('joined', () => {
    client.sendClientSettings(Math.min(16, settings.renderDistance + 1));
    setTimeout(() => startView({ x: 0.5, y: 90, z: 0.5 }), 2500);
  });

  client.on('teleport', (t) => {
    startView({ x: t.x, y: t.y, z: t.z });
    game.teleport(t);
  });

  client.on('parseError', (msg) => {
    console.error('packet error:', msg);
    if (game.running) {
      game.pushChat('Packet error: ' + msg, 'err');
    } else {
      hideLoading();
      launcher.setStatus('Protocol error: ' + msg, 'err');
    }
  });

  client.on('chat', ({ text }) => {
    if (game.running) game.pushChat(text);
  });

  client.on('noterrain', () => {
    if (game.running) {
      game.pushChat('This version sends world data the web engine cannot decode — empty world.', 'err');
    }
  });

  client.on('kicked', (msg) => {
    hideLoading();
    if (started) {
      game.pushChat('Kicked: ' + msg, 'err');
      exitGame();
    } else {
      showLauncher();
      launcher.setStatus('Kicked: ' + msg, 'err');
    }
  });

  client.on('error', (msg) => {
    hideLoading();
    if (started) {
      game.pushChat('Error: ' + msg, 'err');
      exitGame();
    } else {
      showLauncher();
      launcher.setStatus(msg, 'err');
    }
  });

  client.on('close', (reason) => {
    if (started && game.running) {
      game.pushChat('Disconnected: ' + reason, 'err');
      exitGame();
    }
  });

  client.connect();
}

function startDemo() {
  const demo = new DemoWorld(((Date.now() / 1000) | 0) % 100000);
  const world = new World();
  world.decode = (state) => (state >> 4) & 0xfff;

  const h = demo.heightAt(0, 0);
  for (const [cx, cz] of demo.spawnArea(world, 0, 0, 2)) demo.generateColumn(world, cx, cz);

  showGame();
  game.start({
    world,
    demo,
    spawn: { x: 0.5, y: h + 2, z: 0.5 },
    mode: 'offline',
    serverLabel: 'offline world',
  });
  game.pushChat('Offline world ready — WASD move, Space jump, F fly, T chat.', 'sys');
  game.pushChat('Made By ULTRAVEX & MRSERAJ_YT', 'sys');
}

async function ping(values) {
  const info = versionByLabel(values.version);
  const { host, port } = splitAddress(values.addr);
  if (!host) {
    launcher.setStatus('Enter a server address first.', 'err');
    return;
  }
  launcher.setStatus(`Pinging ${host}:${port}…`, 'busy');
  try {
    const res = await pingServer({ relay: values.relay, host, port, protocol: info.protocol });
    launcher.setStatus(
      `${res.motd || '(no motd)'} — ${res.players}/${res.max} online · ${res.version} (protocol ${res.protocol})`,
      'ok',
    );
  } catch (err) {
    launcher.setStatus('Ping failed: ' + err.message, 'err');
  }
}

/* ------------------------------- launcher ------------------------------- */

launcher = new Launcher({
  settings,
  touch,
  onPlay: play,
  onDemo: startDemo,
  onPing: ping,
});

/* ------------------------------ game chrome ----------------------------- */

$('btnResume').addEventListener('click', () => game.setPaused(false));
$('btnDisconnect').addEventListener('click', () => exitGame());
$('btnPauseTouch').addEventListener('click', () => {
  touch.setEnabled(!touch.enabled);
  $('touchToggle').checked = touch.enabled;
  $('pauseTouchState').textContent = touch.enabled ? 'on' : 'off';
  saveSettings(settings);
});
$('btnPauseSettings').addEventListener('click', () => {
  exitGame();
  $('settingsList').scrollIntoView({ behavior: 'smooth', block: 'center' });
});
$('pauseTouchState').textContent = touch.enabled ? 'on' : 'off';

$('chatSend').addEventListener('click', () => {
  const text = $('chatInput').value;
  game.closeChat();
  game.sendChat(text);
});

$('chatInput').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') {
    const text = $('chatInput').value;
    game.closeChat();
    game.sendChat(text);
    e.preventDefault();
  } else if (e.key === 'Escape') {
    game.closeChat();
    e.preventDefault();
  }
});

document.addEventListener('contextmenu', (e) => {
  if (game.running) e.preventDefault();
});

window.addEventListener('beforeunload', () => saveSettings(settings));
