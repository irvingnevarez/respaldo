// ═══════════════════════════════════════════════════════════════════════
//  AMBIENCE — what moves in the city besides the people in it: steam rising
//  from manholes and roof vents, and a police helicopter that circles overhead
//  and sweeps the streets with its searchlight.
// ═══════════════════════════════════════════════════════════════════════

var AM_PUFFS = 8;               // puffs alive over one vent
var AM_STEAM_MAX = 224;

var SH_STEAM_VS = SH_HEAD + `
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aPosR;       // centre, radius
layout(location = 2) in vec4 aColA;       // light on it, opacity
layout(location = 3) in vec2 aSeed;       // place in the noise, turn
uniform mat4 uVP;
uniform vec3 uRight;
uniform vec3 uUp;
out vec4 vColA;
out vec2 vUV;
out vec2 vN;
void main() {
  float c = cos(aSeed.y), s = sin(aSeed.y);
  vUV = aCorner;
  vN = mat2(c, s, -s, c) * aCorner * 0.5 + aSeed.x;
  vColA = aColA;
  gl_Position = uVP * vec4(aPosR.xyz + (uRight * aCorner.x + uUp * aCorner.y) * aPosR.w, 1.0);
}`;

var SH_STEAM_FS = SH_HEAD + `
in vec4 vColA;
in vec2 vUV;
in vec2 vN;
uniform sampler2D uDepth;
uniform sampler2D uNoiseA;
uniform vec2 uNF;
layout(location = 0) out vec4 oColor;
float linZ(float d) { return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }
void main() {
  float r = length(vUV);
  if (r >= 1.0) discard;
  float sd = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r;
  float soft = clamp((linZ(sd) - linZ(gl_FragCoord.z)) * 1.6, 0.0, 1.0);      // no hard edge where it meets a wall
  float n = textureLod(uNoiseA, vN * 0.55, 0.0).r, m = textureLod(uNoiseA, vN * 1.7 + 0.37, 0.0).g;
  float a = vColA.a * (1.0 - smoothstep(0.2, 1.0, r)) * smoothstep(0.22, 0.78, n * 0.65 + m * 0.55) * soft;
  if (a < 0.004) discard;
  oColor = vec4(vColA.rgb * a, a);                                            // premultiplied
}`;

class VxSteam {
  constructor(r) {
    const gl = r.gl;
    this.r = r;
    this.prog = GL_prog(gl, SH_STEAM_VS, SH_STEAM_FS, 'steam');
    this.data = new Float32Array(AM_STEAM_MAX * 10);
    this.n = 0;
    this.cache = new WeakMap();
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const q = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, q);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    this.vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 40, 0); gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 16); gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 40, 32); gl.vertexAttribDivisor(3, 1);
    gl.bindVertexArray(null);
  }

  // the vents of a chunk: [x, y, z, lamp r g b, phase], from its detail instances
  vents(c) {
    const d = c.detail;
    if (!d || !d.n) return null;
    let v = this.cache.get(d);
    if (v) return v;
    v = [];
    const f = new Float32Array(d.data.buffer, d.data.byteOffset, d.n * (DT_BYTES / 4));
    for (let k = 0; k < d.table.length; k += 3) {
      const type = d.table[k];
      if (type !== DT.MANHOLE && type !== DT.ROOFVENT) continue;
      for (let i = d.table[k + 1], end = i + d.table[k + 2]; i < end; i++) {
        const x = f[i * 7], y = f[i * 7 + 1], z = f[i * 7 + 2], o = i * DT_BYTES;
        const h = (Math.imul(Math.floor(x), 73856093) ^ Math.imul(Math.floor(z), 19349663)) >>> 0;
        if (h % 5 > (type === DT.MANHOLE ? 2 : 0)) continue;        // not every cover leaks
        v.push({ x: x, y: y + (type === DT.MANHOLE ? 0.1 : 0.7), z: z, lr: d.data[o + 20] / 127.5, lg: d.data[o + 21] / 127.5, lb: d.data[o + 22] / 127.5, ph: (h % 997) / 997 });
      }
    }
    this.cache.set(d, v);
    return v;
  }

  // Puffs are a pure function of the clock: nothing is simulated or remembered.
  update(world, cam, time, spots, fog) {
    this.n = 0;
    const max = this.r.Q.steam === undefined ? 160 : this.r.Q.steam;      // set by the quality level
    if (max <= 0) return;
    const near = [];
    for (const c of world.chunks.values()) {
      const dx = c.cx * 16 + 8 - cam.x, dz = c.cz * 16 + 8 - cam.z;
      if (dx * dx + dz * dz > 80 * 80) continue;
      const v = this.vents(c);
      if (!v) continue;
      for (const s of v) {
        const ex = s.x - cam.x, ey = s.y - cam.y, ez = s.z - cam.z, d2 = ex * ex + ey * ey + ez * ez;
        if (d2 > 70 * 70 || (ex * cam.fx + ey * cam.fy + ez * cam.fz < -4)) continue;
        s.d2 = d2; near.push(s);
      }
    }
    near.sort(function (a, b) { return a.d2 - b.d2; });
    const count = Math.min(near.length, Math.floor(Math.min(max, AM_STEAM_MAX) / AM_PUFFS));
    const D = this.data;
    // farthest first, so that the blend goes back to front
    for (let i = count - 1; i >= 0; i--) {
      const s = near[i], fade = 1 - NZ_clamp((Math.sqrt(s.d2) - 45) / 25, 0, 1);
      for (let k = 0; k < AM_PUFFS; k++) {
        const age = (time * 0.26 + k / AM_PUFFS + s.ph) % 1;
        const x = s.x + age * age * 1.5 + Math.sin(time * 0.7 + k * 2.1 + s.ph * 9) * 0.16 * age;
        const y = s.y + age * 2.5 + age * age * 0.8;
        const z = s.z + age * age * 0.45 + Math.cos(time * 0.55 + k * 1.7 + s.ph * 5) * 0.16 * age;
        let r = 0.085 + fog[0] * 0.8 + s.lr * 0.26, g = 0.092 + fog[1] * 0.8 + s.lg * 0.26, b = 0.108 + fog[2] * 0.8 + s.lb * 0.26;
        // headlights and searchlights shine through it
        for (let j = 0; j < spots.length && j < 10; j++) {
          const L = spots[j], lx = x - L.x, ly = y - L.y, lz = z - L.z, d = Math.sqrt(lx * lx + ly * ly + lz * lz);
          if (d >= L.range || d < 0.01) continue;
          const c = (lx * L.dx + ly * L.dy + lz * L.dz) / d, edge = L.edge === undefined ? 0.84 : L.edge;
          if (c <= edge - (1 - edge)) continue;
          const f = 1 - d / L.range, w = f * f * NZ_clamp((c - edge + (1 - edge)) / (2 * (1 - edge)), 0, 1) * 0.30;
          r += L.r * w; g += L.g * w; b += L.b * w;
        }
        const q = this.n++ * 10;
        D[q] = x; D[q + 1] = y; D[q + 2] = z; D[q + 3] = 0.22 + age * 1.15;
        D[q + 4] = r; D[q + 5] = g; D[q + 6] = b;
        D[q + 7] = 0.85 * Math.sin(Math.PI * Math.min(1, age * 1.12)) * (1 - age * 0.45) * fade;
        D[q + 8] = s.ph + k * 0.137; D[q + 9] = k * 2.4 + age * 0.9;
      }
    }
  }

  // drawn into the lit scene, with blending on; leaves it additive again
  draw(cam, depth, noise) {
    if (!this.n) return;
    const gl = this.r.gl, p = this.prog;
    gl.useProgram(p.id);
    gl.uniformMatrix4fv(p.u('uVP'), false, cam.vp);
    gl.uniform3f(p.u('uRight'), cam.rx, cam.ry, cam.rz);
    gl.uniform3f(p.u('uUp'), cam.ux, cam.uy, cam.uz);
    gl.uniform2f(p.u('uNF'), cam.near, cam.far);
    this.r.tex(p, 'uDepth', 0, depth); this.r.tex(p, 'uNoiseA', 1, noise);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.n * 10);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n);
    gl.blendFunc(gl.ONE, gl.ONE);
  }
}

// ── the police helicopter ────────────────────────────────────────────────
class VxHeli {
  constructor() {
    this.x = null; this.y = 0; this.z = 0; this.yaw = 0; this.t = null;
    this.aim = [0, 0, 0];
    this.alt = 0;
    this.col = { kind: 0, top: 0, b: null };
    this.hull = { t: DT.HELI, x: 0, y: 0, z: 0, yaw: 0, tint: [28, 40, 70], lamp: [0.34, 0.25, 0.17], sky: 1, moon: 1, ph: 0 };
    this.rotor = { t: DT.ROTOR, x: 0, y: 0, z: 0, yaw: 0, tint: [28, 40, 70], lamp: [0.34, 0.25, 0.17], sky: 1, moon: 1, ph: 0 };
  }

  // circle what the camera follows, clear of the roofs
  update(time, focus, world) {
    let dt = this.t === null ? 0 : time - this.t;
    this.t = time;
    if (!(dt > 0)) dt = 0;
    if (dt > 0.1) dt = 0.1;
    const a = time * 0.13;
    const tx = focus.x + Math.cos(a) * 24, tz = focus.z + Math.sin(a) * 24;
    // the highest roof under it and just ahead of it
    let top = WG_GY + 25;
    for (let k = 0; k <= 3; k++) {
      const x = focus.x + Math.cos(a + k * 0.14) * 24, z = focus.z + Math.sin(a + k * 0.14) * 24;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const t = WG_colInfo(Math.floor(x + i * 4), Math.floor(z + j * 4), this.col).top;
        if (t > top) top = t;
      }
    }
    const ty = top + 9;
    // it flies there, unless it is so far behind that it must have gone elsewhere
    if (this.x === null || Math.hypot(tx - this.x, tz - this.z) > 140) { this.x = tx; this.z = tz; this.alt = ty; }
    const px = this.x, pz = this.z, k = 1 - Math.exp(-dt * 0.8);
    this.x += (tx - this.x) * k; this.z += (tz - this.z) * k;
    this.alt += (ty - this.alt) * (1 - Math.exp(-dt * 0.45));
    this.y = this.alt + Math.sin(time * 0.9) * 0.6;
    const vx = this.x - px, vz = this.z - pz;
    if (vx * vx + vz * vz > 1e-6) this.yaw = Math.atan2(vx, vz);
    // the light hunts about the street below
    this.aim[0] = focus.x + Math.sin(time * 0.43) * 9 + Math.sin(time * 0.17) * 7;
    this.aim[1] = WG_GY + 1;
    this.aim[2] = focus.z + Math.cos(time * 0.31) * 9 + Math.cos(time * 0.23) * 6;
  }

  // the model, the searchlight and the running lamps, added to the frame's lists
  emit(moving, spots, glows, beams) {
    if (this.x === null) return;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const H = this.hull, R = this.rotor;
    H.x = R.x = this.x; H.z = R.z = this.z; H.y = this.y; R.y = this.y + 9 * DM_VS;
    H.yaw = this.yaw; R.yaw = (this.t || 0) * 23;
    moving.push(H, R);
    const lx = this.x + s * 1.75, ly = this.y - 0.8, lz = this.z + c * 1.75;       // the lamp under the nose
    let dx = this.aim[0] - lx, dy = this.aim[1] - ly, dz = this.aim[2] - lz;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    // first in the list: the lighting pass takes only so many
    spots.unshift({ x: lx, y: ly, z: lz, dx: dx, dy: dy, dz: dz, r: 13, g: 14.5, b: 17, range: len * 1.75, edge: 0.992, glow: 0, d2: -1 });
    beams.push({ p0: [lx, ly, lz], p1: [this.aim[0], this.aim[1] - 0.5, this.aim[2]], tint: [0.11, 0.14, 0.20], w: 0.22, w1: len * 0.105 });
    const t = this.t || 0;
    glows.push([lx, ly, lz, 2.6, 0.8, 0.86, 1.0, 2.4]);
    glows.push([this.x - c * 0.95, this.y + 0.2, this.z + s * 0.95, 0.9, 1.0, 0.1, 0.08, 1.2]);      // port
    glows.push([this.x + c * 0.95, this.y + 0.2, this.z - s * 0.95, 0.9, 0.1, 1.0, 0.3, 1.2]);       // starboard
    if (t % 1.3 < 0.12) glows.push([this.x - s * 4, this.y + 1.4, this.z - c * 4, 2.8, 1.0, 1.0, 1.0, 2.6]);   // the strobe on the tail
  }
}
