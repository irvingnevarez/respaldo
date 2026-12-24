// ═══════════════════════════════════════════════════════════════════════
//  DETAIL DRAW — the GPU side of the detail instances.
//
//  One mesh per type, one instanced draw per type. Each frame the instances of
//  the chunks in view are copied, run by run, into the type's instance buffer
//  (the worker already sorted them by type); moving things — traffic, the
//  helicopter — are appended by whoever owns them.
// ═══════════════════════════════════════════════════════════════════════

var SH_DET_VS = SH_HEAD + `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aCol;          // rgb, emission / 4
layout(location = 2) in vec4 aNrm;          // face, corner occlusion, material, blink group (unnormalised)
layout(location = 3) in vec4 iPos;          // x, y, z, yaw
layout(location = 4) in vec4 iTint;         // rgb, flags (0..255)
layout(location = 5) in vec4 iLight;        // lamp rgb, sky
layout(location = 6) in vec4 iExtra;        // moon visibility, phase (0..255)
uniform mat4 uVP;
uniform float uTime;
out vec4 vCol;
out vec3 vN;
out vec4 vLight;
out float vMoon;
flat out vec2 vMat;                         // material id, moving
void main() {
  float c = cos(iPos.w), s = sin(iPos.w);
  vec3 p = vec3(c * aPos.x + s * aPos.z, aPos.y, c * aPos.z - s * aPos.x) + iPos.xyz;
  int f = int(aNrm.x + 0.5);
  vec3 n = f == 0 ? vec3(1.,0.,0.) : f == 1 ? vec3(-1.,0.,0.) : f == 2 ? vec3(0.,1.,0.) : f == 3 ? vec3(0.,-1.,0.) : f == 4 ? vec3(0.,0.,1.) : vec3(0.,0.,-1.);
  vN = vec3(c * n.x + s * n.z, n.y, c * n.z - s * n.x);
  int bl = int(aNrm.w + 0.5);
  vec3 col = aCol.rgb;
  float emit = aCol.a, ph = iExtra.y / 255.0;
  if (bl == 1) col *= iTint.rgb / 255.0;
  else if (bl == 2) emit *= step(fract(uTime * 1.5 + ph), 0.5) + 0.04;
  else if (bl == 3) emit *= step(0.5, fract(uTime * 1.5 + ph)) + 0.04;
  else if (bl == 7) emit *= mod(iTint.w, 2.0) > 0.5 ? (iTint.w > 1.5 && aCol.r > aCol.g * 2.0 ? 2.6 : 1.0) : 0.02;   // a parked car's lamps are off; brake lamps flare
  else if (bl >= 4) {                       // a signal head: green, amber, red, half a cycle apart by direction
    float k = fract(uTime / 14.0 + (iExtra.y > 0.5 ? 0.5 : 0.0));
    float on = bl == 6 ? step(k, 0.42) : (bl == 5 ? step(0.42, k) * step(k, 0.50) : step(0.50, k));
    emit *= on; col *= 0.22 + 0.78 * on;
  }
  vCol = vec4(col * (0.55 + 0.45 * aNrm.y / 3.0), emit);
  vLight = iLight;
  vMoon = iExtra.x / 255.0;
  vMat = vec2(aNrm.z, mod(iTint.w, 2.0));
  gl_Position = uVP * vec4(p, 1.0);
}`;

var SH_DET_FS = SH_HEAD + `
in vec4 vCol;
in vec3 vN;
in vec4 vLight;
in float vMoon;
flat in vec2 vMat;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
layout(location = 3) out vec4 o3;
void main() {
  o0 = vCol;
  o1 = vec4(normalize(vN) * 0.5 + 0.5, vMat.x / 255.0);
  o2 = vLight;
  o3 = vec4(vMoon, 0.0, 1.0, vMat.y > 0.5 ? 1.0 : 0.25);        // 1: moves (no motion blur), 0.25: fine detail
}`;

var SH_DETSH_VS = SH_HEAD + `
layout(location = 0) in vec3 aPos;
layout(location = 3) in vec4 iPos;
uniform mat4 uVP;
out vec2 vXZ;
void main() {
  float c = cos(iPos.w), s = sin(iPos.w);
  vec3 p = vec3(c * aPos.x + s * aPos.z, aPos.y, c * aPos.z - s * aPos.x) + iPos.xyz;
  vXZ = p.xz;
  gl_Position = uVP * vec4(p, 1.0);
}`;

class VxDetail {
  constructor(gl) {
    this.gl = gl;
    this.prog = GL_prog(gl, SH_DET_VS, SH_DET_FS, 'detail');
    this.shProg = GL_prog(gl, SH_DETSH_VS, SH_shadowFS(false), 'detailShadow');
    const models = DM_all();
    this.types = models.map(M => this.makeType(M));
    this.moving = [];                 // {t, x, y, z, yaw, tint, lamp: [r,g,b], sky, moon, ph} refreshed by the game
    this.tris = 0; this.count = 0;
  }

  makeType(M) {
    const gl = this.gl, m = M.parts[0].mesh(DM_VS);
    const t = { n: m.n, cap: 0, data: null, f32: null, len: 0 };
    t.vao = gl.createVertexArray();
    gl.bindVertexArray(t.vao);
    const vbo = gl.createBuffer(), ibo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, m.vbuf, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 20, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, false, 20, 16);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.ibuf, gl.STATIC_DRAW);
    t.inst = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, t.inst);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, false, 28, 16);
    gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, true, 28, 20);
    gl.enableVertexAttribArray(6); gl.vertexAttribPointer(6, 4, gl.UNSIGNED_BYTE, false, 28, 24);
    for (let a = 3; a <= 6; a++) gl.vertexAttribDivisor(a, 1);
    gl.bindVertexArray(null);
    return t;
  }

  grow(t, need) {
    let cap = t.cap || 64;
    while (cap < need) cap *= 2;
    const data = new Uint8Array(cap * DT_BYTES);
    if (t.data) data.set(t.data.subarray(0, t.len * DT_BYTES));
    t.data = data; t.f32 = new Float32Array(data.buffer); t.cap = cap;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, t.inst);
    gl.bufferData(gl.ARRAY_BUFFER, cap * DT_BYTES, gl.DYNAMIC_DRAW);
  }

  // Copy the instances of the chunks that pass `planes` (null: all) within `near`
  // blocks (the essential things — cars and lamp posts, which replace voxels —
  // reach `far`), then the moving ones, and upload.
  gather(world, cam, planes, near, far, moving) {
    const gl = this.gl, T = this.types;
    for (const t of T) t.len = 0;
    for (const c of world.chunks.values()) {
      const d = c.detail;
      if (!d || !d.n) continue;
      const x0 = c.cx * 16, z0 = c.cz * 16;
      const dx = x0 + 8 - cam.x, dz = z0 + 8 - cam.z, dist = Math.hypot(dx, dz);
      if (dist > far + 12) continue;
      if (planes && !M4_boxVisible(planes, x0 - 5, 0, z0 - 5, x0 + 21, c.maxY + 6, z0 + 21)) continue;
      for (let k = 0; k < d.table.length; k += 3) {
        const type = d.table[k], first = d.table[k + 1], n = d.table[k + 2];
        if (type > DT.LAMP && dist > near + 12) continue;
        const t = T[type];
        if (t.len + n > t.cap) this.grow(t, t.len + n);
        t.data.set(d.data.subarray(first * DT_BYTES, (first + n) * DT_BYTES), t.len * DT_BYTES);
        t.len += n;
      }
    }
    if (moving) for (let i = 0; i < this.moving.length; i++) this.push(this.moving[i]);
    let count = 0, tris = 0;
    for (const t of T) {
      if (!t.len) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, t.inst);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, t.data, 0, t.len * DT_BYTES);
      count += t.len; tris += t.len * t.n / 3;
    }
    this.count = count; this.tris = tris;
  }

  push(e) {
    const t = this.types[e.t];
    if (t.len + 1 > t.cap) this.grow(t, t.len + 1);
    const i = t.len++, o = i * DT_BYTES, f = t.f32, d = t.data;
    f[i * 7] = e.x; f[i * 7 + 1] = e.y; f[i * 7 + 2] = e.z; f[i * 7 + 3] = e.yaw;
    d[o + 16] = e.tint[0]; d[o + 17] = e.tint[1]; d[o + 18] = e.tint[2]; d[o + 19] = e.braking ? 3 : 1;       // moves; bit 2: braking
    d[o + 20] = Math.min(255, e.lamp[0] * 127.5); d[o + 21] = Math.min(255, e.lamp[1] * 127.5); d[o + 22] = Math.min(255, e.lamp[2] * 127.5);
    d[o + 23] = Math.min(255, e.sky * 255);
    d[o + 24] = Math.min(255, e.moon * 255); d[o + 25] = e.ph || 0;
  }

  // Draw what gather() collected with program `p` (already in use).
  draw() {
    const gl = this.gl;
    for (const t of this.types) {
      if (!t.len) continue;
      gl.bindVertexArray(t.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, t.n, gl.UNSIGNED_SHORT, 0, t.len);
    }
    gl.bindVertexArray(null);
  }
}
