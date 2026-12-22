/* Persisted launcher settings, performance "mods" and presets. */

const STORE_KEY = 'ultravex.settings.v1';

const guessRelay = () => {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const host = location.hostname || 'localhost';
  return `${scheme}://${host}:8081`;
};

export const MODS = [
  {
    id: 'fpsBoost',
    name: 'FPS Boost',
    desc: 'Renders at 85% internal resolution and pulls the fog wall closer.',
    gain: '+15%',
  },
  {
    id: 'chunkOptimizer',
    name: 'Chunk Optimizer',
    desc: 'Builds chunk meshes on a time budget, so no single frame hitches.',
    gain: 'no stutter',
  },
  {
    id: 'frustumCulling',
    name: 'Chunk Culling',
    desc: 'Skips every chunk outside the camera frustum.',
    gain: '+30%',
  },
  {
    id: 'fastLight',
    name: 'Fast Light',
    desc: 'Skips per-face light sampling. Flatter shading, fewer lookups.',
    gain: '+10%',
  },
  {
    id: 'waterPass',
    name: 'Water & Glass Pass',
    desc: 'Draws translucent blocks. Turn off for a cheap win on weak GPUs.',
    gain: '+8%',
  },
  {
    id: 'frameCap',
    name: 'Cap at 60 FPS',
    desc: 'Less GPU load and heat on laptops and phones.',
    gain: 'cooler',
  },
  {
    id: 'lowEnd',
    name: 'Low-End Mode',
    desc: '4 chunk view, 70% resolution, fog pushed right in.',
    gain: 'potato PC',
  },
];

export const PRESETS = {
  potato: {
    renderDistance: 4, resolutionScale: 0.7, fov: 70,
    mods: { fpsBoost: true, chunkOptimizer: true, frustumCulling: true, fastLight: true, waterPass: false, frameCap: true, lowEnd: true },
  },
  balanced: {
    renderDistance: 6, resolutionScale: 1, fov: 72,
    mods: { fpsBoost: true, chunkOptimizer: true, frustumCulling: true, fastLight: false, waterPass: true, frameCap: false, lowEnd: false },
  },
  fps: {
    renderDistance: 5, resolutionScale: 0.8, fov: 78,
    mods: { fpsBoost: true, chunkOptimizer: true, frustumCulling: true, fastLight: true, waterPass: true, frameCap: true, lowEnd: false },
  },
};

export const DEFAULT_SERVERS = [
  { name: 'Hypixel', addr: 'mc.hypixel.net:25565', note: 'online-mode · 1.8–1.21', locked: true },
  { name: 'Local test server', addr: 'localhost:25565', note: 'offline-mode · your own' },
  { name: 'Aternos / free host', addr: 'yourserver.aternos.me:25565', note: 'set online-mode=false' },
];

export const DEFAULTS = {
  username: 'Steve',
  version: '1.8.9',
  relay: guessRelay(),
  serverAddr: 'localhost:25565',
  renderDistance: 6,
  fov: 72,
  sensitivity: 0.16,
  resolutionScale: 1,
  brightness: 1,
  mods: { ...PRESETS.balanced.mods },
  servers: DEFAULT_SERVERS.map((s) => ({ ...s })),
};

export function loadSettings() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
  } catch { /* ignore corrupt state */ }
  return {
    ...DEFAULTS,
    ...(saved || {}),
    mods: { ...DEFAULTS.mods, ...(saved?.mods || {}) },
    servers: saved?.servers?.length ? saved.servers : DEFAULTS.servers,
  };
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(settings));
  } catch { /* storage may be unavailable */ }
}

export function applyPreset(settings, name) {
  const preset = PRESETS[name];
  if (!preset) return settings;
  settings.renderDistance = preset.renderDistance;
  settings.resolutionScale = preset.resolutionScale;
  settings.fov = preset.fov;
  settings.mods = { ...preset.mods };
  return settings;
}

export function splitAddress(addr) {
  const clean = (addr || '').trim().replace(/^wss?:\/\//i, '').replace(/\/.*$/, '');
  const idx = clean.lastIndexOf(':');
  if (idx > 0 && /^\d+$/.test(clean.slice(idx + 1))) {
    return { host: clean.slice(0, idx), port: Number(clean.slice(idx + 1)) };
  }
  return { host: clean, port: 25565 };
}
