/* Game loop, player physics, input, chunk streaming and HUD. */

import { Renderer } from './renderer.js';
import { World } from './world.js';
import { buildColumnMesh } from './mesher.js';
import { isSolidForPhysics } from './blocks.js';

const STEP = 1 / 60;
const GRAVITY = 28;
const JUMP_SPEED = 8.4;
const WALK_SPEED = 4.317;
const SPRINT_SPEED = 6.4;
const SNEAK_SPEED = 1.6;
const FLY_SPEED = 12;
const EYE_HEIGHT = 1.62;
const SNEAK_EYE = 1.42;

const toMcYaw = (deg) => (((180 - deg) % 360) + 360) % 360;
const toMcPitch = (deg) => -deg;

export class Game {
  constructor({ canvas, settings, touch, hud }) {
    this.canvas = canvas;
    this.settings = settings;
    this.touch = touch;
    this.hud = hud;
    this.chatLog = hud.chatEl;

    this.renderer = new Renderer(canvas);
    this.world = new World();
    this.client = null;
    this.demo = null;
    this.running = false;
    this.paused = false;
    this.mode = 'offline';
    this.serverLabel = 'offline';
    this.pendingChunks = [];
    this.lastCenter = '';
    this.keys = new Set();
    this.pointerLocked = false;
    this.chatOpen = false;
    this.lastFrame = 0;
    this.lastRender = 0;
    this.acc = 0;
    this.fps = 0;
    this.fpsFrames = 0;
    this.fpsTime = 0;
    this.sendTimer = 0;
    this.pruneTimer = 0;
    this.hudTimer = 0;

    this.player = {
      x: 0, y: 80, z: 0,
      vx: 0, vy: 0, vz: 0,
      yaw: 0, pitch: 0,
      onGround: false,
      flying: false,
      sprinting: false,
      sneaking: false,
      spawned: false,
    };

    this._bindInput();
  }

  /* ------------------------------- lifecycle ------------------------------ */

  start({ world, client = null, demo = null, spawn, mode = 'offline', serverLabel = 'offline', decode }) {
    this.world = world || new World();
    if (decode) this.world.decode = decode;
    this.client = client;
    this.demo = demo;
    this.mode = mode;
    this.serverLabel = serverLabel;
    this.pendingChunks = [];
    this.lastCenter = '';
    this.renderer.clearAll();

    const p = this.player;
    p.vx = 0; p.vy = 0; p.vz = 0;
    p.flying = false;
    if (spawn) {
      p.x = spawn.x; p.y = spawn.y; p.z = spawn.z;
      p.yaw = spawn.yaw ?? 0;
      p.pitch = spawn.pitch ?? 0;
      p.spawned = true;
    } else {
      p.spawned = false;
    }

    this.running = true;
    this.paused = false;
    this.lastFrame = performance.now();
    this.lastRender = 0;
    this.acc = 0;
    this.setStatus(serverLabel);
    requestAnimationFrame(this._tick);
  }

  stop() {
    this.running = false;
    if (this.client) this.client.close('Left the game');
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  setPaused(value) {
    this.paused = value;
    this.hud.pauseEl.classList.toggle('hidden', !value);
    if (value && document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  /* --------------------------------- input -------------------------------- */

  _bindInput() {
    window.addEventListener('keydown', (e) => {
      if (!this.running) return;
      if (this.chatOpen) {
        if (e.code === 'Escape') { this.closeChat(); e.preventDefault(); }
        return;
      }
      if (e.code === 'Escape') {
        this.setPaused(!this.paused);
        e.preventDefault();
        return;
      }
      if (e.code === 'KeyT' || e.code === 'Enter') {
        this.openChat(e.code === 'Enter' ? '/' : '');
        e.preventDefault();
        return;
      }
      this.keys.add(e.code);
      if (e.code === 'Space') e.preventDefault();
      if (e.code === 'KeyF' && !e.repeat) this.toggleFly();
      if (e.code === 'F3') this.hud.debugEl.classList.toggle('hidden');
    });

    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    this.canvas.addEventListener('click', () => {
      if (!this.running || this.paused || this.chatOpen) return;
      if (matchMedia('(pointer: coarse)').matches) return;
      this.canvas.requestPointerLock();
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (!this.pointerLocked && this.running && !this.paused && !this.chatOpen && !matchMedia('(pointer: coarse)').matches) {
        this.setPaused(true);
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked || this.paused) return;
      this.look(e.movementX, e.movementY);
    });

    this.touch.bindLookSurface(this.canvas);
  }

  look(dx, dy) {
    const sens = this.settings.sensitivity * 0.12;
    const p = this.player;
    p.yaw -= dx * sens;
    p.pitch -= dy * sens;
    const limit = Math.PI / 2 - 0.001;
    p.pitch = Math.max(-limit, Math.min(limit, p.pitch));
  }

  toggleFly() {
    this.player.flying = !this.player.flying;
    this.player.vy = 0;
    this.pushChat(this.player.flying ? 'Flight enabled' : 'Flight disabled', 'sys');
  }

  openChat(prefill = '') {
    this.chatOpen = true;
    this.hud.chatBar.classList.remove('hidden');
    this.hud.chatInput.value = prefill;
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    setTimeout(() => this.hud.chatInput.focus(), 10);
  }

  closeChat() {
    this.chatOpen = false;
    this.hud.chatBar.classList.add('hidden');
    this.hud.chatInput.blur();
  }

  sendChat(text) {
    const value = text.trim();
    if (!value) return;
    this.pushChat('<you> ' + value);
    if (this.client) this.client.sendChat(value);
    else this.pushChat('(offline world — nothing was sent)', 'sys');
  }

  /* -------------------------------- physics ------------------------------- */

  boxBlocked(minX, minY, minZ, maxX, maxY, maxZ) {
    const x0 = Math.floor(minX);
    const x1 = Math.floor(maxX - 1e-7);
    const y0 = Math.floor(minY);
    const y1 = Math.floor(maxY - 1e-7);
    const z0 = Math.floor(minZ);
    const z1 = Math.floor(maxZ - 1e-7);
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          const state = this.world.getState(x, y, z);
          if (state === -1) return true;
          if (state === 0) continue;
          if (isSolidForPhysics(this.world.decode(state))) return true;
        }
      }
    }
    return false;
  }

  collides() {
    const p = this.player;
    return this.boxBlocked(p.x - 0.3, p.y + 0.001, p.z - 0.3, p.x + 0.3, p.y + 1.8, p.z + 0.3);
  }

  onGround() {
    const p = this.player;
    return this.boxBlocked(p.x - 0.3, p.y - 0.08, p.z - 0.3, p.x + 0.3, p.y - 0.001, p.z + 0.3);
  }

  moveAxis(axis, delta) {
    if (delta === 0) return;
    const p = this.player;
    const steps = Math.min(24, Math.ceil(Math.abs(delta) / 0.2));
    const step = delta / steps;
    for (let i = 0; i < steps; i++) {
      const before = p[axis];
      p[axis] += step;
      if (this.collides()) {
        p[axis] = before;
        if (axis === 'y') {
          if (step < 0) p.onGround = true;
          p.vy = 0;
        } else if (axis === 'x') p.vx = 0;
        else p.vz = 0;
        return;
      }
    }
  }

  update(dt) {
    const p = this.player;
    const keys = this.keys;
    const touch = this.touch;

    let forward = 0;
    let strafe = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) forward += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) forward -= 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) strafe -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) strafe += 1;

    if (touch.enabled) {
      if (Math.abs(touch.stick.x) > 0.12) strafe += touch.stick.x;
      if (Math.abs(touch.stick.y) > 0.12) forward -= touch.stick.y;
    }

    const sprintHeld = keys.has('ControlLeft') || keys.has('KeyR') || touch.isHeld('sprint');
    p.sprinting = sprintHeld && forward > 0.1;
    p.sneaking = keys.has('ShiftLeft') || touch.isHeld('sneak');

    const len = Math.hypot(forward, strafe);
    if (len > 1) { forward /= len; strafe /= len; }

    const sy = Math.sin(p.yaw);
    const cy = Math.cos(p.yaw);
    let wishX = -sy * forward + cy * strafe;
    let wishZ = -cy * forward - sy * strafe;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1e-4) { wishX /= wishLen; wishZ /= wishLen; }

    let speed = p.flying ? FLY_SPEED : p.sneaking ? SNEAK_SPEED : p.sprinting ? SPRINT_SPEED : WALK_SPEED;
    if (p.flying && p.sprinting) speed *= 1.7;

    const accel = p.flying ? 10 : p.onGround ? 18 : 6;
    const targetX = wishLen > 1e-4 ? wishX * speed : 0;
    const targetZ = wishLen > 1e-4 ? wishZ * speed : 0;
    p.vx += (targetX - p.vx) * Math.min(1, accel * dt);
    p.vz += (targetZ - p.vz) * Math.min(1, accel * dt);

    const jumpPressed = keys.has('Space') || touch.isHeld('jump');
    const downPressed = touch.isHeld('sneak');

    if (p.flying) {
      const vertical = (jumpPressed ? 1 : 0) - (keys.has('ShiftLeft') || downPressed ? 1 : 0);
      p.vy += (vertical * FLY_SPEED - p.vy) * Math.min(1, 10 * dt);
    } else {
      p.vy -= GRAVITY * dt;
      if (p.vy < -78) p.vy = -78;
      if (jumpPressed && p.onGround) {
        p.vy = JUMP_SPEED;
        p.onGround = false;
      }
    }

    p.onGround = false;
    this.moveAxis('y', p.vy * dt);
    this.moveAxis('x', p.vx * dt);
    this.moveAxis('z', p.vz * dt);
    if (!p.onGround && this.onGround()) p.onGround = true;

    if (p.y < -24) {
      p.y = 120;
      p.vy = 0;
    }

    this.streamChunks(this.effectiveRenderDistance());
    this.world.unloadOutside(p.x, p.z, this.effectiveRenderDistance() + 1);
  }

  effectiveRenderDistance() {
    const mods = this.settings.mods;
    let rd = this.settings.renderDistance;
    if (mods.lowEnd) rd = Math.min(rd, 4);
    return Math.max(2, rd);
  }

  streamChunks(rd) {
    if (this.mode !== 'offline' || !this.demo) return;
    const p = this.player;
    const ccx = Math.floor(p.x / 16);
    const ccz = Math.floor(p.z / 16);
    const center = ccx + ':' + ccz;
    if (this.lastCenter !== center) {
      this.lastCenter = center;
      this.pendingChunks = this.demo.spawnArea(this.world, p.x, p.z, rd);
    }
  }

  /* -------------------------------- meshing ------------------------------- */

  meshDirty(budgetMs) {
    const deadline = performance.now() + budgetMs;
    const mods = this.settings.mods;
    for (const col of this.world.columns.values()) {
      if (!col.dirty) continue;
      col.mesh = buildColumnMesh(this.world, col, { fastLight: mods.fastLight });
      col.dirty = false;
      this.renderer.syncColumn(col);
      if (mods.chunkOptimizer && performance.now() > deadline) break;
    }
  }

  generateChunks(budgetMs) {
    if (!this.pendingChunks.length) return;
    const deadline = performance.now() + budgetMs;
    while (this.pendingChunks.length && performance.now() < deadline) {
      const [cx, cz] = this.pendingChunks.shift();
      if (!this.world.column(cx, cz)) this.demo.generateColumn(this.world, cx, cz);
    }
  }

  /* --------------------------------- render ------------------------------- */

  render() {
    const p = this.player;
    const mods = this.settings.mods;
    const rd = this.effectiveRenderDistance();
    let scale = this.settings.resolutionScale;
    if (mods.lowEnd) scale = Math.min(scale, 0.7);
    if (mods.fpsBoost) scale *= 0.85;

    const eye = p.y + (p.sneaking ? SNEAK_EYE : EYE_HEIGHT);
    this.renderer.draw({
      world: this.world,
      camera: { x: p.x, y: eye, z: p.z, yaw: p.yaw, pitch: p.pitch, fov: (this.settings.fov * Math.PI) / 180 },
      renderDistance: rd,
      resolutionScale: Math.max(0.4, scale),
      brightness: this.settings.brightness,
      drawTranslucent: mods.waterPass,
      frustumCulling: mods.frustumCulling,
    });
  }

  _tick = (now) => {
    if (!this.running) return;
    requestAnimationFrame(this._tick);

    const dt = Math.min(0.25, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    if (this.settings.mods.frameCap && now - this.lastRender < 1000 / 62) return;
    this.lastRender = now;

    if (!this.paused) {
      this.acc = Math.min(this.acc + dt, 0.2);
      while (this.acc >= STEP) {
        this.update(STEP);
        this.acc -= STEP;
      }
      this.generateChunks(this.settings.mods.chunkOptimizer ? 4 : 14);
      this.meshDirty(this.settings.mods.chunkOptimizer ? 6 : 60);
      this.render();
      this.sendMovement(dt);
    }

    this.fpsFrames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.4) {
      this.fps = Math.round(this.fpsFrames / this.fpsTime);
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }

    this.pruneTimer += dt;
    if (this.pruneTimer > 2) {
      this.pruneTimer = 0;
      this.renderer.prune(this.world);
    }

    this.hudTimer += dt;
    if (this.hudTimer > 0.2) {
      this.hudTimer = 0;
      this.updateHud();
    }
  };

  sendMovement(dt) {
    if (!this.client) return;
    this.sendTimer += dt;
    if (this.sendTimer < 0.05) return;
    this.sendTimer = 0;
    const p = this.player;
    this.client.sendPosition(
      p.x, p.y, p.z,
      toMcYaw((p.yaw * 180) / Math.PI),
      toMcPitch((p.pitch * 180) / Math.PI),
      p.onGround,
    );
  }

  teleport({ x, y, z, yaw, pitch }) {
    const p = this.player;
    p.x = x; p.y = y; p.z = z;
    p.vx = 0; p.vy = 0; p.vz = 0;
    p.yaw = ((((180 - yaw) % 360) + 360) % 360) * Math.PI / 180;
    p.pitch = (-pitch * Math.PI) / 180;
    p.spawned = true;
  }

  /* ---------------------------------- HUD --------------------------------- */

  updateHud() {
    const p = this.player;
    this.hud.fpsEl.textContent = this.fps + ' fps';
    this.hud.posEl.textContent = `${p.x.toFixed(0)} ${p.y.toFixed(0)} ${p.z.toFixed(0)}`;
    this.hud.serverEl.textContent = this.serverLabel;
    if (this.hud.statFps) this.hud.statFps.textContent = this.fps;
    if (this.hud.statChunks) this.hud.statChunks.textContent = this.world.columns.size;
    if (this.hud.flyEl) this.hud.flyEl.textContent = p.flying ? 'FLY' : '';
    if (this.hud.debugEl) {
      const s = this.renderer.stats;
      this.hud.debugEl.textContent =
        `${this.world.columns.size} chunks · ${s.drawCalls} draws · ${Math.round(s.triangles / 1000)}k tris`;
    }
  }

  pushChat(text, kind = '') {
    const line = document.createElement('div');
    if (kind) line.className = kind;
    line.textContent = text;
    this.chatLog.appendChild(line);
    while (this.chatLog.children.length > 10) this.chatLog.firstChild.remove();
    setTimeout(() => {
      line.style.transition = 'opacity .6s';
      line.style.opacity = '0';
      setTimeout(() => line.remove(), 700);
    }, 14000);
  }

  setStatus(label) {
    this.serverLabel = label;
  }
}
