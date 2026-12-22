/* WebGL2 voxel renderer. One draw call per chunk column (plus one for water),
 * frustum culling, nearest-neighbour filtering and no post-processing — built
 * to keep integrated GPUs happy. */

import { columnKey } from './world.js';

const VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUV;
layout(location = 2) in float aShade;
uniform mat4 uViewProj;
uniform vec3 uCam;
uniform float uFogStart;
uniform float uFogEnd;
out vec2 vUV;
out float vShade;
out float vFog;
void main() {
  gl_Position = uViewProj * vec4(aPos, 1.0);
  vUV = aUV;
  vShade = aShade;
  vFog = clamp((distance(aPos, uCam) - uFogStart) / max(uFogEnd - uFogStart, 0.001), 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
uniform vec3 uFogColor;
uniform float uAlphaTest;
uniform float uBrightness;
in vec2 vUV;
in float vShade;
in float vFog;
out vec4 outColor;
void main() {
  vec4 c = texture(uTex, vUV);
  if (c.a < uAlphaTest) discard;
  vec3 rgb = c.rgb * vShade * uBrightness;
  rgb = mix(rgb, uFogColor, vFog);
  outColor = vec4(rgb, c.a);
}`;

const SKY_VERT = `#version 300 es
out vec2 vT;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vT = p;
  gl_Position = vec4(p * 2.0 - 1.0, 1.0, 1.0);
}`;

const SKY_FRAG = `#version 300 es
precision mediump float;
uniform vec3 uTop;
uniform vec3 uHorizon;
in vec2 vT;
out vec4 outColor;
void main() {
  float h = clamp(vT.y * 1.15, 0.0, 1.0);
  outColor = vec4(mix(uHorizon, uTop, pow(h, 0.75)), 1.0);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error('Shader error: ' + gl.getShaderInfoLog(sh));
  }
  return sh;
}

function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('Link error: ' + gl.getProgramInfoLog(p));
  }
  return p;
}

export function perspective(out, fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) / (near - far);
  out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
  return out;
}

export function viewMatrix(out, eye, yaw, pitch) {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const fx = -sy * cp, fy = sp, fz = -cy * cp;
  const rx = cy, ry = 0, rz = -sy;
  const ux = ry * fz - rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy - ry * fx;
  out[0] = rx; out[1] = ux; out[2] = -fx; out[3] = 0;
  out[4] = ry; out[5] = uy; out[6] = -fy; out[7] = 0;
  out[8] = rz; out[9] = uz; out[10] = -fz; out[11] = 0;
  out[12] = -(rx * eye[0] + ry * eye[1] + rz * eye[2]);
  out[13] = -(ux * eye[0] + uy * eye[1] + uz * eye[2]);
  out[14] = fx * eye[0] + fy * eye[1] + fz * eye[2];
  out[15] = 1;
  return out;
}

export function multiply(out, a, b) {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function frustumPlanes(m, planes) {
  const set = (i, a, b, c, d) => {
    const len = Math.hypot(a, b, c) || 1;
    planes[i * 4] = a / len;
    planes[i * 4 + 1] = b / len;
    planes[i * 4 + 2] = c / len;
    planes[i * 4 + 3] = d / len;
  };
  set(0, m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]);
  set(1, m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]);
  set(2, m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]);
  set(3, m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]);
  set(4, m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]);
  set(5, m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]);
  return planes;
}

function boxVisible(planes, minX, minY, minZ, maxX, maxY, maxZ) {
  for (let i = 0; i < 6; i++) {
    const a = planes[i * 4], b = planes[i * 4 + 1], c = planes[i * 4 + 2], d = planes[i * 4 + 3];
    const x = a > 0 ? maxX : minX;
    const y = b > 0 ? maxY : minY;
    const z = c > 0 ? maxZ : minZ;
    if (a * x + b * y + c * z + d < 0) return false;
  }
  return true;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
      desynchronized: true,
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.prog = program(gl, VERT, FRAG);
    this.sky = program(gl, SKY_VERT, SKY_FRAG);
    this.emptyVao = gl.createVertexArray();
    this.buffers = new Map();
    this.proj = new Float32Array(16);
    this.view = new Float32Array(16);
    this.viewProj = new Float32Array(16);
    this.planes = new Float32Array(24);
    this.stats = { drawCalls: 0, triangles: 0, columns: 0 };
    this.loc = {
      viewProj: gl.getUniformLocation(this.prog, 'uViewProj'),
      cam: gl.getUniformLocation(this.prog, 'uCam'),
      fogStart: gl.getUniformLocation(this.prog, 'uFogStart'),
      fogEnd: gl.getUniformLocation(this.prog, 'uFogEnd'),
      fogColor: gl.getUniformLocation(this.prog, 'uFogColor'),
      alphaTest: gl.getUniformLocation(this.prog, 'uAlphaTest'),
      brightness: gl.getUniformLocation(this.prog, 'uBrightness'),
      tex: gl.getUniformLocation(this.prog, 'uTex'),
    };
    this.skyLoc = {
      top: gl.getUniformLocation(this.sky, 'uTop'),
      horizon: gl.getUniformLocation(this.sky, 'uHorizon'),
    };
    this.texture = null;
  }

  setAtlas(source) {
    const gl = this.gl;
    if (!this.texture) this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  _upload(entry, data) {
    const gl = this.gl;
    let e = entry;
    if (!e) {
      e = { vbo: gl.createBuffer(), vao: gl.createVertexArray(), count: 0 };
    }
    gl.bindVertexArray(e.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, e.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 24, 20);
    gl.bindVertexArray(null);
    e.count = data.length / 6;
    return e;
  }

  syncColumn(col) {
    if (!col.mesh) return;
    const key = columnKey(col.cx, col.cz);
    let entry = this.buffers.get(key);
    if (!entry) {
      entry = { opaque: null, water: null };
      this.buffers.set(key, entry);
    }
    if (col.mesh.opaque.length) entry.opaque = this._upload(entry.opaque, col.mesh.opaque);
    else if (entry.opaque) entry.opaque.count = 0;
    if (col.mesh.water.length) entry.water = this._upload(entry.water, col.mesh.water);
    else if (entry.water) entry.water.count = 0;
  }

  releaseColumn(cx, cz) {
    this.releaseKey(columnKey(cx, cz));
  }

  releaseKey(key) {
    const gl = this.gl;
    const entry = this.buffers.get(key);
    if (!entry) return;
    for (const part of [entry.opaque, entry.water]) {
      if (!part) continue;
      gl.deleteBuffer(part.vbo);
      gl.deleteVertexArray(part.vao);
    }
    this.buffers.delete(key);
  }

  /** Free GPU memory for columns the world no longer holds. */
  prune(world) {
    for (const key of [...this.buffers.keys()]) {
      if (!world.columns.has(key)) this.releaseKey(key);
    }
  }

  clearAll() {
    for (const key of [...this.buffers.keys()]) this.releaseKey(key);
  }

  resize(scale = 1) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * scale;
    const w = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    return { w, h };
  }

  draw(opts) {
    const gl = this.gl;
    const { world, camera } = opts;
    const sky = opts.skyColor || [0.45, 0.66, 0.95];
    const fog = opts.fogColor || sky;
    const renderDistance = opts.renderDistance ?? 6;
    const { w, h } = this.resize(opts.resolutionScale ?? 1);

    gl.viewport(0, 0, w, h);
    gl.clearColor(fog[0], fog[1], fog[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // sky gradient
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.sky);
    gl.uniform3fv(this.skyLoc.top, sky.map((v) => v * 0.72));
    gl.uniform3fv(this.skyLoc.horizon, fog);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    perspective(this.proj, camera.fov, w / h, 0.06, 1100);
    viewMatrix(this.view, [camera.x, camera.y, camera.z], camera.yaw, camera.pitch);
    multiply(this.viewProj, this.proj, this.view);
    frustumPlanes(this.viewProj, this.planes);

    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(this.loc.viewProj, false, this.viewProj);
    gl.uniform3f(this.loc.cam, camera.x, camera.y, camera.z);
    gl.uniform1f(this.loc.fogStart, Math.max(2, renderDistance * 16 * 0.55));
    gl.uniform1f(this.loc.fogEnd, renderDistance * 16 * 0.98);
    gl.uniform3fv(this.loc.fogColor, fog);
    gl.uniform1f(this.loc.brightness, opts.brightness ?? 1);
    gl.uniform1i(this.loc.tex, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.disable(gl.BLEND);
    gl.uniform1f(this.loc.alphaTest, 0.5);

    this.stats.drawCalls = 0;
    this.stats.triangles = 0;
    this.stats.columns = 0;

    const visible = [];
    const cull = opts.frustumCulling !== false;
    world.forEachColumn((col) => {
      if (!col.mesh) return;
      const minX = col.cx << 4, minZ = col.cz << 4;
      if (cull && !boxVisible(this.planes, minX, 0, minZ, minX + 16, 256, minZ + 16)) return;
      visible.push(col);
    });

    for (const col of visible) {
      const entry = this.buffers.get(columnKey(col.cx, col.cz));
      if (!entry || !entry.opaque || entry.opaque.count === 0) continue;
      gl.bindVertexArray(entry.opaque.vao);
      gl.drawArrays(gl.TRIANGLES, 0, entry.opaque.count);
      this.stats.drawCalls++;
      this.stats.triangles += entry.opaque.count / 3;
    }
    this.stats.columns = visible.length;

    // translucent pass: water, glass, ice
    if (opts.drawTranslucent !== false) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      gl.uniform1f(this.loc.alphaTest, 0.02);
      for (const col of visible) {
        const entry = this.buffers.get(columnKey(col.cx, col.cz));
        if (!entry || !entry.water || entry.water.count === 0) continue;
        gl.bindVertexArray(entry.water.vao);
        gl.drawArrays(gl.TRIANGLES, 0, entry.water.count);
        this.stats.drawCalls++;
        this.stats.triangles += entry.water.count / 3;
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }
}
