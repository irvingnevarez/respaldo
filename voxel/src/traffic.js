// ═══════════════════════════════════════════════════════════════════════
//  TRAFFIC — cars that drive the avenues.
//
//  Every other north-south street has two lanes of traffic, right-hand, around
//  the camera. Cars keep their distance, brake for whoever steps in front of
//  them, light the wet road with their headlights and carry their red lamps
//  behind. They are solid enough to stand on. Only the cars near the camera
//  exist; a lane fills itself again at its far ends as the camera moves.
// ═══════════════════════════════════════════════════════════════════════

var TF_RANGE = 170;
var TF_HX = 1.12, TF_HZ = 2.05, TF_TOP = 1.9;      // a car's half width, half length, roof height

class VxTraffic {
  constructor() {
    this.lanes = new Map();
    this.t = null;                 // the game time of the last update
    this.seed = 12345;
    this.cars = 0;
  }

  rnd() {
    let t = this.seed += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }

  newCar(p) {
    const h = (this.rnd() * 4294967296) >>> 0;
    const type = DT_carType(h);
    return { p: p, v: 0, vmax: 8 + this.rnd() * 6, type: type, tint: DT_PAINT[(h >>> 12) % DT_PAINT.length], h: h,
      braking: false, road: false, roadAt: 1e9, lamp: [0, 0, 0], litAt: 1e9 };
  }

  gap() { return 15 + Math.pow(this.rnd(), 2) * 40; }

  // keep lanes around the camera, fill and drive them
  update(time, cam, obstacles, world) {
    let dt = this.t === null ? 0 : time - this.t;
    this.t = time;
    if (!(dt > 0)) dt = 0;
    if (dt > 0.1) dt = 0.1;
    const s0 = Math.floor((cam.x - TF_RANGE) / WG_PITCH), s1 = Math.floor((cam.x + TF_RANGE) / WG_PITCH);
    const want = new Set();
    for (let s = s0; s <= s1; s++) {
      if (!WG_isAvenue(s)) continue;
      for (const dir of [1, -1]) {
        const key = s * 2 + (dir > 0 ? 0 : 1);
        want.add(key);
        let L = this.lanes.get(key);
        if (!L) {
          L = { s: s, dir: dir, x: s * WG_PITCH + (dir > 0 ? 3.5 : 6.5), cars: [] };
          const camP = cam.z * dir;
          for (let p = camP - TF_RANGE + this.rnd() * 20; p < camP + TF_RANGE; p += this.gap()) { const c = this.newCar(p); c.v = c.vmax; L.cars.push(c); }
          this.lanes.set(key, L);
        }
        this.drive(L, dt, cam, obstacles);
      }
    }
    for (const k of this.lanes.keys()) if (!want.has(k)) this.lanes.delete(k);
  }

  drive(L, dt, cam, obstacles) {
    const cars = L.cars, camP = cam.z * L.dir;
    if (!cars.length) cars.push(this.newCar(camP));
    // cars sorted by progress: [0] is the rearmost
    while (cars[0].p > camP - TF_RANGE + 14) { const c = this.newCar(cars[0].p - this.gap()); c.v = c.vmax; cars.unshift(c); }
    while (cars[cars.length - 1].p < camP + TF_RANGE - 14) { const c = this.newCar(cars[cars.length - 1].p + this.gap()); c.v = c.vmax; cars.push(c); }
    while (cars.length > 1 && cars[cars.length - 1].p > camP + TF_RANGE + 60) cars.pop();
    while (cars.length > 1 && cars[0].p < camP - TF_RANGE - 60) cars.shift();
    if (dt <= 0) return;
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      let gap = i < cars.length - 1 ? cars[i + 1].p - c.p - 5.5 : 1e9;
      for (let k = 0; k < obstacles.length; k++) {
        const o = obstacles[k];
        if (Math.abs(o.x - L.x) > 1.9 || o.y > WG_GY + 4.5 || o.y < WG_GY - 2) continue;
        const ahead = o.z * L.dir - c.p;
        if (ahead > 0.4 && ahead < 18) gap = Math.min(gap, ahead - 3.4);
      }
      const want = NZ_clamp((gap - 0.8) * 1.3, 0, c.vmax);
      c.braking = want < c.v - 0.4 || c.v < 0.25;
      c.v = Math.max(0, c.v + NZ_clamp(want - c.v, -24 * dt, 4.5 * dt));
      c.p += c.v * dt;
    }
  }

  // What the renderer needs this frame: the car instances for the detail pass,
  // headlight spots (nearest first) and small glows (tail lamps, police lights).
  emit(cam, world, out) {
    out.cars.length = 0; out.spots.length = 0; out.glows.length = 0;
    let n = 0;
    for (const L of this.lanes.values()) {
      const x = L.x;
      for (let i = 0; i < L.cars.length; i++) {
        const c = L.cars[i], z = c.p * L.dir;
        const dx = x - cam.x, dz = z - cam.z, d2 = dx * dx + dz * dz;
        if (d2 > 190 * 190) continue;
        // streets end at water; the bridge carries its own
        if (Math.abs(c.p - c.roadAt) > 3) {
          c.roadAt = c.p;
          const k = WG_colInfo(Math.floor(x), Math.floor(z), TF_col).kind;
          c.road = k === WG_K.ROAD || k === WG_K.BRIDGE;
        }
        if (!c.road) continue;
        if (d2 < 120 * 120 && Math.abs(c.p - c.litAt) > 2.5) { c.litAt = c.p; this.lampLight(c, x, z, world); }
        const y = WG_GY + 1;
        out.cars.push(c.pose || (c.pose = { t: c.type, x: 0, y: y, z: 0, yaw: 0, tint: c.tint, lamp: c.lamp, sky: 0.72, moon: 0.7, ph: c.h & 255, braking: false }));
        const P = c.pose;
        P.x = x; P.z = z; P.yaw = L.dir > 0 ? 0 : Math.PI; P.braking = c.braking; P.lamp = c.lamp;
        n++;
        if (d2 < 100 * 100) out.spots.push({ x: x, y: y + 0.85, z: z + L.dir * 2.2, dx: 0, dy: -0.13, dz: L.dir * 0.991, r: 2.1, g: 1.85, b: 1.45, range: 28, d2: d2 });
        if (d2 < 36 * 36) out.glows.push([x, y + 0.9, z - L.dir * 2.45, 1.5, 1.0, 0.07, 0.04, c.braking ? 1.5 : 0.65]);
        if (c.type === DT.POLICE && d2 < 80 * 80) {
          const ph = ((this.t || 0) * 1.5 + (c.h & 255) / 255) % 1;
          out.glows.push([x, y + 2.3, z, 3.4, ph < 0.5 ? 1.0 : 0.1, 0.1, ph < 0.5 ? 0.1 : 1.0, 1.3]);
        }
      }
    }
    out.spots.sort(function (a, b) { return a.d2 - b.d2; });
    this.cars = n;
  }

  // lamp light on a car: the nearby emitters, unshadowed
  lampLight(c, x, z, world) {
    let r = 0, g = 0, b = 0;
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16), y = WG_GY + 2;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const ch = world.chunks.get(JB_key(cx + i, cz + j));
      if (!ch) continue;
      for (const e of ch.emitters) {
        const dx = e[0] - x, dy = e[1] - y, dz = e[2] - z, R = e[7], d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= R * R || R < 1) continue;
        const f = 1 - Math.sqrt(d2) / R, k = f * f * e[6] * 0.8;
        r += e[3] * k; g += e[4] * k; b += e[5] * k;
      }
    }
    c.lamp[0] = Math.min(1.2, r); c.lamp[1] = Math.min(1.2, g); c.lamp[2] = Math.min(1.2, b);
  }

  // Cars are solid to the player: stand on a roof and ride it, or be pushed aside.
  collide(b, dt) {
    for (const L of this.lanes.values()) {
      if (Math.abs(b.x - L.x) > TF_HX + 1) continue;
      for (const c of L.cars) {
        if (!c.road) continue;
        const z = c.p * L.dir, base = WG_GY + 1, top = base + TF_TOP;
        const ox = TF_HX + b.hw - Math.abs(b.x - L.x), oz = TF_HZ + b.hw - Math.abs(b.z - z);
        if (ox <= 0 || oz <= 0 || b.y >= top || b.y + b.h <= base) continue;
        if (b.y >= top - 0.6 && b.vy <= 1) { b.y = top; b.vy = 0; b.onGround = true; b.z += L.dir * c.v * dt; }
        else if (ox < oz) { b.x += b.x >= L.x ? ox : -ox; b.vx = 0; }
        else { b.z += b.z >= z ? oz : -oz; b.vz = 0; }
      }
    }
  }
}
var TF_col = { kind: 0, top: 0, b: null };
