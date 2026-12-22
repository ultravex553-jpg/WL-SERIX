/* Version catalogue + per-protocol packet layouts.
 *
 * Three protocol families are implemented:
 *   v1_8   — 1.8.x            full play support (terrain, physics, chat)
 *   v1_12  — 1.9  .. 1.12.2   full play support (paletted chunks)
 *   v1_13  — 1.13 .. 1.15.x   experimental (modern block-state ids, no terrain map)
 *   modern — 1.16 .. 1.21.11  handshake / login / ping only
 */

export const TIER = {
  FULL: 'full',
  EXPERIMENTAL: 'experimental',
  STATUS: 'status',
};

/** `protocol` for 1.21.9+ is best effort — Mojang does not publish a table. */
export const VERSIONS = [
  { label: '1.8', protocol: 47, tier: TIER.FULL },
  { label: '1.8.9', protocol: 47, tier: TIER.FULL },
  { label: '1.9.4', protocol: 110, tier: TIER.FULL },
  { label: '1.10.2', protocol: 210, tier: TIER.FULL },
  { label: '1.11.2', protocol: 316, tier: TIER.FULL },
  { label: '1.12', protocol: 335, tier: TIER.FULL },
  { label: '1.12.2', protocol: 340, tier: TIER.FULL },
  { label: '1.13.2', protocol: 404, tier: TIER.EXPERIMENTAL },
  { label: '1.14.4', protocol: 498, tier: TIER.EXPERIMENTAL },
  { label: '1.15.2', protocol: 578, tier: TIER.EXPERIMENTAL },
  { label: '1.16.5', protocol: 754, tier: TIER.STATUS },
  { label: '1.17.1', protocol: 756, tier: TIER.STATUS },
  { label: '1.18.2', protocol: 758, tier: TIER.STATUS },
  { label: '1.19.2', protocol: 760, tier: TIER.STATUS },
  { label: '1.19.4', protocol: 762, tier: TIER.STATUS },
  { label: '1.20.1', protocol: 763, tier: TIER.STATUS },
  { label: '1.20.4', protocol: 765, tier: TIER.STATUS },
  { label: '1.20.6', protocol: 766, tier: TIER.STATUS },
  { label: '1.21.1', protocol: 767, tier: TIER.STATUS },
  { label: '1.21.4', protocol: 769, tier: TIER.STATUS },
  { label: '1.21.5', protocol: 770, tier: TIER.STATUS },
  { label: '1.21.8', protocol: 772, tier: TIER.STATUS },
  { label: '1.21.10', protocol: 774, tier: TIER.STATUS },
  { label: '1.21.11', protocol: 775, tier: TIER.STATUS },
];

export const TIER_LABEL = {
  [TIER.FULL]: 'full play',
  [TIER.EXPERIMENTAL]: 'experimental',
  [TIER.STATUS]: 'ping only',
};

export function versionByLabel(label) {
  return VERSIONS.find((v) => v.label === label) || VERSIONS[0];
}

export function familyFor(protocol) {
  if (protocol <= 110) return 'v1_8';
  if (protocol <= 340) return 'v1_12';
  if (protocol <= 578) return 'v1_13';
  return 'modern';
}

const legacyState = (state) => (state >> 4) & 0xfff;
const legacyMeta = (state) => state & 0xf;

export const PROFILES = {
  v1_8: {
    family: 'v1_8',
    terrain: true,
    chunkFormat: 'legacy',
    blockId: legacyState,
    blockMeta: legacyMeta,
    keepAliveLong: false,
    teleportConfirm: false,
    joinGame: 'legacy',
    cb: {
      keepAlive: 0x00, joinGame: 0x01, chat: 0x02, timeUpdate: 0x03, health: 0x06,
      posLook: 0x08, heldItem: 0x09, chunkData: 0x21, blockChange: 0x23,
      chunkBulk: 0x26, spawnPos: 0x05, abilities: 0x39, disconnect: 0x40,
      compression: 0x46,
    },
    sb: {
      keepAlive: 0x00, chat: 0x01, player: 0x03, pos: 0x04, look: 0x05,
      posLook: 0x06, clientSettings: 0x15,
    },
  },

  v1_12: {
    family: 'v1_12',
    terrain: true,
    chunkFormat: 'paletted',
    blockId: legacyState,
    blockMeta: legacyMeta,
    keepAliveLong: true,
    teleportConfirm: true,
    joinGame: 'legacy',
    cb: {
      keepAlive: 0x1f, joinGame: 0x23, chat: 0x0f, timeUpdate: 0x47, health: 0x41,
      posLook: 0x2f, heldItem: 0x3a, chunkData: 0x20, blockChange: 0x0b,
      spawnPos: 0x46, abilities: 0x2c, disconnect: 0x1a, compression: 0x03,
    },
    sb: {
      teleportConfirm: 0x00, chat: 0x02, clientSettings: 0x04, keepAlive: 0x0b,
      player: 0x0c, pos: 0x0d, look: 0x0f, posLook: 0x0e,
    },
  },

  v1_13: {
    family: 'v1_13',
    terrain: false,
    chunkFormat: 'paletted-modern',
    blockId: (state) => state,
    blockMeta: () => 0,
    keepAliveLong: true,
    teleportConfirm: true,
    joinGame: 'modern',
    cb: {
      keepAlive: 0x21, joinGame: 0x25, chat: 0x0e, timeUpdate: 0x4e, health: 0x40,
      posLook: 0x32, heldItem: 0x3d, chunkData: 0x22, blockChange: 0x0b,
      spawnPos: 0x49, abilities: 0x31, disconnect: 0x1b, compression: 0x03,
    },
    sb: {
      teleportConfirm: 0x00, chat: 0x02, clientSettings: 0x04, keepAlive: 0x0e,
      player: 0x0f, pos: 0x10, look: 0x12, posLook: 0x11,
    },
  },

  modern: {
    family: 'modern',
    terrain: false,
    chunkFormat: 'none',
    blockId: (state) => state,
    blockMeta: () => 0,
    keepAliveLong: true,
    teleportConfirm: true,
    joinGame: 'modern',
    cb: {},
    sb: {},
  },
};

export function profileFor(protocol) {
  return PROFILES[familyFor(protocol)];
}
