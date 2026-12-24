// ═══════════════════════════════════════════════════════════════════════
//  DETAIL — where the small things go. Shared with the worker.
//
//  Cars, lamp posts, fire escapes, air conditioners, drain pipes, awnings,
//  cornices, cables, traffic lights, manholes and the clutter of a sidewalk are
//  not voxels of the world: they are finer voxel models, placed by rules that are
//  pure functions of (x, y, z) like the rest of the city, and drawn instanced.
//  Where one must still stop a body (a parked car, a lamp pole) the world keeps an
//  invisible PROXY block in its place.
//
//  A record is 28 bytes: position and yaw (4 floats), tint rgb + flags, the lamp
//  light rgb + sky at that spot, moon visibility + a phase for blinking.
// ═══════════════════════════════════════════════════════════════════════

var DT = {
  SEDAN: 0, TAXI: 1, POLICE: 2, SUV: 3, VAN: 4, LAMP: 5, HYDRANT: 6, TRASHCAN: 7, BAGS: 8, MAILBOX: 9,
  SIGNAL: 10, MANHOLE: 11, ACUNIT: 12, FIREESC: 13, PIPE: 14, AWNING: 15, CORNICE: 16, WIRE: 17,
  ROOFVENT: 18, ROOFAC: 19, DISH: 20, ROOFPIPES: 21, HELI: 22, ROTOR: 23, COUNT: 24,
};
var DT_BYTES = 28;

// wall faces, in the order the facade generator numbers them: -x, +x, -z, +z
var DT_NX = [-1, 1, 0, 0], DT_NZ = [0, 0, -1, 1];
var DT_YAW = [-Math.PI / 2, Math.PI / 2, Math.PI, 0];      // model front (+z) turned to the face's normal

// The car parked over column (x, z), or null: {a0: first along-coordinate, lane, axis, h}
function WG_carFor(x, z) {
  const ux = NZ_mod(x, WG_PITCH), uz = NZ_mod(z, WG_PITCH);
  let along, lane, strip, axis;
  if (ux < WG_ST && uz >= WG_ST) {                    // street along z
    if (!((ux >= 2 && ux <= 3) || (ux >= 6 && ux <= 7))) return null;
    const s = Math.floor(x / WG_PITCH);
    if (WG_isAvenue(s)) return null;                  // avenues carry moving traffic instead
    lane = ux <= 3 ? 0 : 1; strip = s * 2 + lane; along = z; axis = 1;
  } else if (uz < WG_ST && ux >= WG_ST) {             // street along x
    if (!((uz >= 2 && uz <= 3) || (uz >= 6 && uz <= 7))) return null;
    lane = uz <= 3 ? 0 : 1; strip = Math.floor(z / WG_PITCH) * 2 + lane + 1000; along = x; axis = 0;
  } else return null;
  const slot = Math.floor(along / 10), la = NZ_mod(along, 10);
  const h = NZ_hash(slot, strip, 77);
  if ((h & 255) / 255 > 0.38) return null;
  const off = (h >>> 8) % 5;
  // The whole car must sit clear of the crossings. Deciding that per column would
  // slice a car in half at the edge of the exclusion zone, so decide it per car.
  const m0 = NZ_mod(slot * 10 + off, WG_PITCH);
  if (m0 < WG_ST + 2 || m0 + 3 > WG_PITCH - 4) return null;
  const i = la - off;
  if (i < 0 || i > 3) return null;
  return { a0: slot * 10 + off, i: i, lane: lane, axis: axis, h: h };
}

// Every other north-south street is an avenue: traffic flows on it.
function WG_isAvenue(s) { return NZ_mod(s, 2) === 0; }

// body colours, sRGB
var DT_PAINT = [[118, 20, 24], [28, 48, 100], [168, 170, 178], [20, 22, 26], [18, 20, 24], [92, 96, 104], [20, 56, 40], [150, 154, 162]];

// Which car model a hash picks.
function DT_carType(h) {
  const k = (h >>> 20) & 31;
  return k < 15 ? DT.SEDAN : k < 21 ? DT.SUV : k < 24 ? DT.VAN : k < 28 ? DT.TAXI : k < 30 ? DT.POLICE : DT.SEDAN;
}

// Collect the detail instances whose anchor lies in chunk (cx, cz).
//   ctx.vox    the chunk's voxels          ctx.light(px, py, pz, nx, ny, nz) -> [sky, moon, r, g, b]
function DT_place(cx, cz, ctx) {
  const list = [];
  const vox = ctx.vox, H = WG_H, ox = cx * 16, oz = cz * 16;
  const at = (x, y, z) => vox[(x * 16 + z) * H + y];
  const put = function (type, lx, y, lz, yaw, tint, lightN, flags, phase) {
    const n = lightN || [0, 1, 0];
    const L = ctx.light(lx + n[0] * 0.35, y + 0.5 + n[1] * 0.35, lz + n[2] * 0.35, n[0], n[1], n[2]);
    list.push({ t: type, x: ox + lx, y: y, z: oz + lz, yaw: yaw, tint: tint || [255, 255, 255], L: L, fl: flags || 0, ph: phase || 0 });
  };
  const col = { kind: 0, top: 0, b: null }, ncol = { kind: 0, top: 0, b: null };

  for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
    const x = ox + i, z = oz + j;
    WG_colInfo(x, z, col);
    const kd = col.kind;
    const ux = NZ_mod(x, WG_PITCH), uz = NZ_mod(z, WG_PITCH);

    // ── parked cars: one per car, at its first column and first lane column ──
    if (kd === WG_K.ROAD) {
      const car = WG_carFor(x, z);
      const first = car && car.i === 0 && (car.axis ? (ux === 2 || ux === 6) : (uz === 2 || uz === 6));
      if (first && at(i, WG_GY + 1, j) === BK.PROXY) {
        const mid = car.a0 + 2;
        const lx = car.axis ? Math.floor(x / WG_PITCH) * WG_PITCH + (car.lane ? 7 : 3) - ox : mid - ox;
        const lz = car.axis ? mid - oz : Math.floor(z / WG_PITCH) * WG_PITCH + (car.lane ? 7 : 3) - oz;
        const yaw = car.axis ? (car.lane ? 0 : Math.PI) : (car.lane ? Math.PI / 2 : -Math.PI / 2);
        const type = DT_carType(car.h);
        const tint = DT_PAINT[(car.h >>> 12) % DT_PAINT.length];
        put(type, lx, WG_GY + 1, lz, yaw, tint, null, 0, (car.h & 255));
      }
    }

    // ── lamp posts ──
    if (kd === WG_K.SIDEWALK || kd === WG_K.ROAD) {
      const lamp = WG_lampAt(x, z);
      if (lamp && lamp.part === 1 && at(i, WG_GY + 2, j) === BK.PROXY) {
        const alongZ = ux < WG_ST && uz >= WG_ST;
        const yaw = alongZ ? (lamp.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (lamp.dir > 0 ? 0 : Math.PI);
        put(DT.LAMP, i + 0.5, WG_GY + 2, j + 0.5, yaw);
      }
    }

    // ── street clutter ──
    if (kd === WG_K.SIDEWALK && at(i, WG_GY + 2, j) === 0) {
      const h = NZ_hash(x, z, 61);
      const corner = (ux === 1 || ux === 8) && (uz === 1 || uz === 8) && (ux < WG_ST && uz < WG_ST);
      if (corner) {
        // a traffic light on each corner of the crossing, facing the lane it rules
        const yaw = ux === 1 ? (uz === 1 ? 0 : -Math.PI / 2) : (uz === 1 ? Math.PI / 2 : Math.PI);
        put(DT.SIGNAL, i + 0.5, WG_GY + 2, j + 0.5, yaw, null, null, 0, (ux === uz) ? 0 : 1);
      } else if ((ux === 1 || ux === 8 || uz === 1 || uz === 8) && h % 197 === 0) {
        put(DT.HYDRANT, i + 0.5, WG_GY + 2, j + 0.5, (h >>> 8) % 4 * Math.PI / 2);
      } else if ((ux === 1 || ux === 8) && h % 331 === 5) {
        put(DT.MAILBOX, i + 0.5, WG_GY + 2, j + 0.5, ux === 1 ? Math.PI / 2 : -Math.PI / 2);
      } else if (ux === 0 || ux === 9 || uz === 0 || uz === 9) {
        // against the building line
        if (h % 19 === 3) put(DT.TRASHCAN, i + 0.5, WG_GY + 2, j + 0.5, (h >>> 6) % 8 * Math.PI / 4);
        else if (h % 29 === 7) put(DT.BAGS, i + 0.5, WG_GY + 2, j + 0.5, (h >>> 9) % 8 * Math.PI / 4);
      }
    }
    if (kd === WG_K.ROAD && at(i, WG_GY + 1, j) === 0 && NZ_hash(x, z, 13) % 419 === 0) {
      put(DT.MANHOLE, i + 0.5, WG_GY + 1, j + 0.5, 0, null, null, 0, NZ_hash(x, z, 14) & 255);
    }

    // ── cables across the street, from facade to facade ──
    if (ux === 0 && uz >= WG_ST && NZ_mod(z, 13) === 6) {
      const h = NZ_hash(Math.floor(x / WG_PITCH), z, 3);
      if (h % 5 < 2) {
        WG_colInfo(x - 1, z, ncol);
        const lt = ncol.kind === WG_K.BUILDING ? ncol.top : 0;
        WG_colInfo(x + WG_ST, z, ncol);
        const rt = ncol.kind === WG_K.BUILDING ? ncol.top : 0;
        const top = Math.min(lt, rt);
        if (top > WG_BASE + 10) {
          const y = WG_BASE + 8 + ((h >>> 4) % Math.min(16, top - WG_BASE - 9));
          put(DT.WIRE, i, y, j + 0.5, Math.PI / 2, null, null, 0, (h >>> 12) & 255);
        }
      }
    }

    if (kd !== WG_K.BUILDING || !col.b) continue;
    const b = col.b, st = WG_STY[b.st], T = col.top;

    // ── facade fittings, on every exposed side of this column ──
    for (let s = 0; s < 4; s++) {
      const nx = DT_NX[s], nz = DT_NZ[s];
      WG_colInfo(x + nx, z + nz, ncol);
      const low = ncol.kind === WG_K.BUILDING ? Math.max(WG_BASE, ncol.top) : WG_BASE;
      if (low >= T - 1) continue;
      const u = (s < 2 ? z : x) + b.wo, iu = NZ_mod(u, st.WP), cu = Math.floor(u / st.WP);
      const a0 = s < 2 ? b.z0 : b.x0, a1 = s < 2 ? b.z1 : b.x1, av = s < 2 ? z : x;
      if (av === a0 || av === a1 - 1) continue;                      // corners stay plain
      const lx = i + 0.5 + nx * 0.5, lz = j + 0.5 + nz * 0.5, yaw = DT_YAW[s], nv = [nx, 0, nz];
      const floors = Math.floor((T - 1 - WG_BASE) / st.FH);

      // air conditioners under some windows
      if (iu === 1 && st.FH >= 4 && b.st !== 1 && b.st !== 4 && b.st !== 7 && !b.special) {
        for (let f = 1; f < floors; f++) {
          const y = WG_BASE + f * st.FH + st.wy;
          if (y - 1 < low) continue;
          if (NZ_hash(b.seed, s * 31 + f, cu) % 100 < 9) put(DT.ACUNIT, lx, y - 0.75, lz, yaw, null, nv);
        }
      }
      // fire escapes down the face of some brick and carnival blocks
      if ((b.st === 3 || b.st === 7) && a1 - a0 >= 14) {
        const h = NZ_hash(b.seed, s, 9);
        if (h % 100 < 42 && av === a0 + 4 + ((h >>> 8) % (a1 - a0 - 10))) {
          for (let f = 1; f <= floors - 1; f++) {
            const y = WG_BASE + f * st.FH;
            if (y >= low + 2) put(DT.FIREESC, lx, y, lz, yaw, null, nv, 0, f === 1 ? 1 : 0);
          }
        }
      }
      // a drain pipe near one corner
      if (av === a0 + 1 && NZ_hash(b.seed, s, 11) % 100 < 45 && b.st !== 1) {
        for (let y = Math.max(WG_BASE, low); y + 4 <= T - 1; y += 4) put(DT.PIPE, lx, y, lz, yaw, null, nv);
      }
      // a cornice under the roof edge of the older styles
      if ((b.st === 2 || b.st === 3 || b.st === 4) && T - 2 > low) put(DT.CORNICE, lx, T - 2, lz, yaw, b.st === 3 ? [180, 170, 162] : [215, 218, 225], nv);
      // awnings over open shops
      if (st.store && !b.special && low <= WG_BASE && T > WG_BASE + 6) {
        const n = WG_shopCells(st) * st.WP, su = Math.floor(u / n);
        if (u === su * n + (n >> 1) && WG_shop(b, s, su * WG_shopCells(st), st)) {
          const h = NZ_hash(b.seed + s * 17, su, 83);
          if (h % 100 < 55) put(DT.AWNING, lx, WG_BASE + 3.0, lz, yaw, DT_AWN[(h >>> 8) % DT_AWN.length], nv, 0, h & 255);
        }
      }
    }

    // ── on the flat roofs ──
    if (b.roof === 0 && !b.special && T < H - 6 && x > b.x0 + 2 && x < b.x1 - 3 && z > b.z0 + 2 && z < b.z1 - 3 && at(i, T, j) === 0) {
      const h = NZ_hash(x, z, 555);
      if (h % 700 === 1) put(DT.ROOFAC, i + 0.5, T, j + 0.5, (h >>> 10) % 4 * Math.PI / 2);
      else if (h % 500 === 3) put(DT.ROOFVENT, i + 0.5, T, j + 0.5, 0, null, null, 0, (h >>> 9) & 255);
      else if (h % 1100 === 5) put(DT.DISH, i + 0.5, T, j + 0.5, (h >>> 10) % 4 * Math.PI / 2);
      else if (h % 1500 === 7) put(DT.ROOFPIPES, i + 0.5, T, j + 0.5, (h >>> 10) % 4 * Math.PI / 2);
    }
  }
  return DT_pack(list);
}

var DT_AWN = [[140, 32, 34], [26, 80, 70], [32, 44, 96], [150, 116, 36], [68, 32, 80], [48, 50, 58]];

// Pack sorted by type, with a table of [type, first, count] so the renderer can copy
// whole runs.
function DT_pack(list) {
  list.sort(function (a, b) { return a.t - b.t; });
  const n = list.length, data = new Uint8Array(n * DT_BYTES), f = new Float32Array(data.buffer), table = [];
  for (let i = 0; i < n; i++) {
    const e = list[i], o = i * DT_BYTES;
    f[i * 7] = e.x; f[i * 7 + 1] = e.y; f[i * 7 + 2] = e.z; f[i * 7 + 3] = e.yaw;
    data[o + 16] = e.tint[0]; data[o + 17] = e.tint[1]; data[o + 18] = e.tint[2]; data[o + 19] = e.fl;
    data[o + 20] = Math.min(255, e.L[2] * 127.5); data[o + 21] = Math.min(255, e.L[3] * 127.5); data[o + 22] = Math.min(255, e.L[4] * 127.5);
    data[o + 23] = Math.min(255, e.L[0] * 255);
    data[o + 24] = Math.min(255, e.L[1] * 255); data[o + 25] = e.ph;
    if (!table.length || table[table.length - 3] !== e.t) table.push(e.t, i, 1);
    else table[table.length - 1]++;
  }
  return { data: data, table: table, n: n };
}
