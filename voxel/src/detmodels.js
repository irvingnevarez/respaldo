// ═══════════════════════════════════════════════════════════════════════
//  DETAIL MODELS — the meshes the detail instances use, built from code at
//  1/8 block per voxel. Front is +z, the ground (or the wall plane) is 0.
//  Each voxel names a material by block id, so paint, chrome, glass, rust and
//  cloth are shaded by the same material code as the city.
// ═══════════════════════════════════════════════════════════════════════

var DM_VS = 0.125;

function DM_new(name) { const M = new VxModel(name, DM_VS); M.part(name, null, 0, 0, 0); return M; }
// a box [x0,x1) x [y0,y1) x [z0,z1) of one material
function DM_box(M, x0, y0, z0, x1, y1, z1, hex, mat, bl) {
  const P = M.parts[0], em = (mat && BK_EMIT[mat]) ? BK_EMIT[mat] / 4 : 0;
  for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) P.at(x, y, z, hex, em, mat, bl);
}
function DM_erase(M, x0, y0, z0, x1, y1, z1) { M.parts[0].erase(x0, y0, z0, x1, y1, z1); }
// a solid of revolution about the y axis: radius r(y) between y0 and y1
function DM_round(M, cx, cz, y0, y1, r, hex, mat, bl) {
  const P = M.parts[0], em = (mat && BK_EMIT[mat]) ? BK_EMIT[mat] / 4 : 0;
  for (let y = y0; y < y1; y++) {
    const rr = typeof r === 'function' ? r(y) : r;
    for (let x = Math.floor(cx - rr - 1); x <= cx + rr; x++) for (let z = Math.floor(cz - rr - 1); z <= cz + rr; z++) {
      if (Math.hypot(x + 0.5 - cx, z + 0.5 - cz) <= rr) P.at(x, y, z, hex, em, mat, bl);
    }
  }
}

// ── vehicles ──────────────────────────────────────────────────────────────
// opts: paint (hex), tint (paint takes the instance colour), cab(y) -> [z0, z1] or
// null, roof height, box (a van's cargo body)
function DM_car(kind) {
  const M = DM_new('car_' + kind);
  const paint = kind === 'taxi' ? '#e6b41e' : '#e9eaee';
  const tint = (kind === 'sedan' || kind === 'suv' || kind === 'van') ? 1 : 0;
  const CP = BK.CAR_WHITE, GL = BK.GLASS, ST = BK.STEEL, SD = BK.STEEL_DK, BL = BK.BLACK;
  const body = function (x0, y0, z0, x1, y1, z1, hex) { DM_box(M, x0, y0, z0, x1, y1, z1, hex || paint, CP, hex ? 0 : tint); };

  DM_box(M, -7, 2, -14, 7, 4, 14, '#14151a', SD);                     // chassis
  body(-8, 4, -16, 8, 8, 16);                                            // lower body
  body(-7, 8, 7, 7, 9, 15);                                              // bonnet crown
  body(-7, 8, -15, 7, 9, -10);                                           // boot lid
  for (const sx of [-8, 7]) { DM_erase(M, sx, 4, 15, sx + 1, 9, 16); DM_erase(M, sx, 4, -16, sx + 1, 9, -15); }   // rounded ends
  DM_erase(M, -8, 7, 15, 8, 9, 16);

  // the cabin: glass all round, pillars, a painted roof, a raked screen
  const suv = kind === 'suv', van = kind === 'van';
  const top = suv ? 16 : (van ? 17 : 15);
  const back = van ? 5 : (suv ? -15 : -9);
  for (let y = 8; y < top; y++) {
    const front = 8 - Math.floor((y - 8) * 0.75), rear = back + (van ? 0 : Math.floor((y - 8) * (suv ? 0.2 : 0.55)));
    if (van) continue;
    DM_box(M, -7, y, rear, 7, y + 1, front, '#0d141d', GL);
    for (const x of [-7, 6]) for (const z of [rear, -1, front - 1]) if (z >= rear && z < front) DM_box(M, x, y, z, x + 1, y + 1, z + 1, paint, CP, tint);
    if (y >= top - 1) body(-7, y, rear, 7, y + 1, front);
  }
  if (van) {
    for (let y = 8; y < 15; y++) {
      const front = 14 - Math.floor((y - 8) * 0.7);
      DM_box(M, -7, y, 5, 7, y + 1, front, '#0d141d', GL);
      for (const x of [-7, 6]) DM_box(M, x, y, front - 1, x + 1, y + 1, front, paint, CP, tint);
    }
    body(-7, 15, 5, 7, 16, 10);
    body(-8, 8, -16, 8, 18, 5);                                          // the cargo box
    DM_box(M, -8, 12, -16, 8, 13, 5, '#2b2e36', SD);
  }
  if (suv) { for (const x of [-6, 5]) DM_box(M, x, 16, -12, x + 1, 17, 3, '#20222a', SD); DM_box(M, -6, 16, -8, 6, 17, -7, '#20222a', SD); DM_box(M, -6, 16, 0, 6, 17, 1, '#20222a', SD); }

  // door lines and handles
  for (const x of [-8, 7]) { DM_box(M, x, 5, -1, x + 1, 8, 0, '#3a3d46', SD); DM_box(M, x, 7, 2, x + 1, 8, 4, '#aab0bc', ST); }
  // mirrors
  for (const x of [-9, 8]) DM_box(M, x, 8, 7, x + 1, 10, 8, paint, CP, tint);

  // wheels in their wells
  for (const wz of [-10, 10]) {
    for (let y = 0; y < 8; y++) for (let z = wz - 5; z <= wz + 5; z++) {
      const d = Math.hypot(y + 0.5 - 3.5, z + 0.5 - wz);
      for (const x of [-8, 7]) { if (d <= 4.6) DM_erase(M, x, y, z, x + 1, y + 1, z + 1); }
      for (const x of [-9, -8, 7, 8]) if (d <= 3.6) DM_box(M, x, y, z, x + 1, y + 1, z + 1, d <= 1.7 ? '#9298a4' : '#0c0d10', d <= 1.7 ? ST : BL);
    }
  }
  // nose: lamps, grille, bumper, plate
  DM_box(M, -7, 6, 15, -4, 7, 16, '#fff4cc', BK.HEADLIGHT, 7); DM_box(M, 4, 6, 15, 7, 7, 16, '#fff4cc', BK.HEADLIGHT, 7);
  DM_box(M, -3, 5, 15, 3, 7, 16, '#0a0b0e', SD);
  DM_box(M, -7, 3, 15, 7, 4, 17, '#70767f', ST);
  // tail: lamps, bumper, plate, exhaust
  DM_box(M, -7, 6, -16, -4, 8, -15, '#ff2a1e', BK.TAILLIGHT, 7); DM_box(M, 4, 6, -16, 7, 8, -15, '#ff2a1e', BK.TAILLIGHT, 7);
  DM_box(M, -7, 3, -17, 7, 4, -15, '#70767f', ST);
  DM_box(M, -2, 5, -17, 2, 6, -16, '#d8d4c2', BK.WHITE);
  DM_box(M, 3, 3, -17, 5, 4, -16, '#4a4e57', ST);

  if (kind === 'taxi') {
    DM_box(M, -4, 15, -3, 4, 17, 0, '#fff2a0', BK.HEADLIGHT);
    for (let z = -16; z < 16; z++) for (const x of [-9, 8]) DM_box(M, x === -9 ? -8 : 7, 6, z, x === -9 ? -7 : 8, 7, z + 1, (z & 3) < 2 ? '#14151a' : '#e9eaee', BK.BLACK);
  }
  if (kind === 'police') {
    body(-8, 4, -16, 8, 8, -8, '#15171d'); body(-8, 4, 8, 8, 8, 16, '#15171d'); body(-7, 8, 7, 7, 9, 15, '#15171d');
    for (const x of [-8, 7]) DM_box(M, x, 5, -5, x + 1, 7, 6, '#1d3fa8', CP);
    DM_box(M, -5, 15, -3, -1, 17, 0, '#ff2420', BK.BEACON_RED, 2);
    DM_box(M, -1, 15, -3, 1, 16, 0, '#c8ccd6', ST);
    DM_box(M, 1, 15, -3, 5, 17, 0, '#2858ff', BK.NEON_CYAN, 3);
    DM_box(M, -7, 6, 15, -4, 7, 16, '#fff4cc', BK.HEADLIGHT, 7); DM_box(M, 4, 6, 15, 7, 7, 16, '#fff4cc', BK.HEADLIGHT, 7);
    DM_box(M, -7, 6, -16, -4, 8, -15, '#ff2a1e', BK.TAILLIGHT, 7); DM_box(M, 4, 6, -16, 7, 8, -15, '#ff2a1e', BK.TAILLIGHT, 7);
  }
  return M;
}

// ── street lamp: base, tapered post, arm and a luminaire whose lens faces down ──
function DM_lamp() {
  const M = DM_new('lamp');
  const iron = '#242a36';
  DM_round(M, 0, 0, 0, 2, 3.2, iron, BK.STEEL_DK); DM_round(M, 0, 0, 2, 6, 2.2, iron, BK.STEEL_DK);
  DM_box(M, -1, 6, -1, 1, 52, 1, iron, BK.LAMP_POLE);
  DM_box(M, -2, 14, -2, 2, 15, 2, '#3a4252', BK.STEEL); DM_box(M, -2, 46, -2, 2, 47, 2, '#3a4252', BK.STEEL);
  DM_round(M, 0, 0, 52, 55, function (y) { return y === 52 ? 1.6 : (y === 53 ? 1.2 : 0.6); }, iron, BK.LAMP_POLE);
  DM_box(M, -1, 50, 1, 0, 51, 14, iron, BK.LAMP_POLE);
  for (let k = 0; k < 7; k++) DM_box(M, -1, 43 + k, 1 + k, 0, 44 + k, 2 + k, iron, BK.LAMP_POLE);     // brace
  DM_box(M, -3, 51, 13, 3, 53, 20, iron, BK.STEEL_DK);                // housing
  DM_box(M, -2, 53, 14, 2, 54, 19, iron, BK.STEEL_DK);
  DM_box(M, -2, 50, 14, 2, 51, 19, '#ffb060', BK.LAMP_LIGHT);          // lens
  return M;
}

// ── sidewalk clutter ──────────────────────────────────────────────────────
function DM_hydrant() {
  const M = DM_new('hydrant');
  DM_round(M, 0, 0, 0, 1, 2.6, '#8a1c16', BK.RED); DM_round(M, 0, 0, 1, 6, 2.0, '#a82018', BK.RED);
  DM_round(M, 0, 0, 6, 8, function (y) { return y === 6 ? 2.4 : 1.2; }, '#c8a420', BK.HAZ_Y);
  DM_box(M, -3, 3, -1, -2, 5, 1, '#c8a420', BK.HAZ_Y); DM_box(M, 2, 3, -1, 3, 5, 1, '#c8a420', BK.HAZ_Y); DM_box(M, -1, 3, 2, 1, 5, 3, '#c8a420', BK.HAZ_Y);
  return M;
}
function DM_trashcan() {
  const M = DM_new('trashcan');
  DM_round(M, 0, 0, 0, 7, 2.8, '#46564c', BK.STEEL); DM_round(M, 0, 0, 3, 4, 3.2, '#2b342f', BK.STEEL_DK);
  DM_round(M, 0, 0, 7, 8, 3.3, '#5a6c60', BK.STEEL); DM_round(M, 0, 0, 8, 9, 1.4, '#2b342f', BK.STEEL_DK);
  return M;
}
function DM_bags() {
  const M = DM_new('bags');
  const blob = function (cx, cz, r, h, hex) {
    DM_round(M, cx, cz, 0, h, function (y) { return r * Math.sqrt(Math.max(0.15, 1 - Math.pow((y - h * 0.4) / (h * 0.75), 2))); }, hex, BK.CAR_BLACK);
    DM_box(M, Math.round(cx) - 1, h, Math.round(cz), Math.round(cx), h + 1, Math.round(cz) + 1, hex, BK.CAR_BLACK);
  };
  blob(-1.5, 0, 3.1, 5, '#15171b'); blob(2.2, 1.0, 2.4, 4, '#1b1f26'); blob(1.0, -2.4, 2.0, 3, '#101215');
  return M;
}
// a squat drop box on four short legs, with a hooded slot and a collection plate
function DM_mailbox() {
  const M = DM_new('mailbox');
  for (const x of [-4, 3]) for (const z of [-2, 1]) DM_box(M, x, 0, z, x + 1, 2, z + 1, '#20242c', BK.STEEL_DK);
  DM_box(M, -4, 2, -2, 4, 8, 2, '#24406e', BK.CAR_BLUE);
  DM_box(M, -4, 8, -1, 4, 9, 1, '#24406e', BK.CAR_BLUE);
  DM_box(M, -4, 7, 2, 4, 8, 3, '#2c4e86', BK.CAR_BLUE);                  // the hood over the slot
  DM_box(M, -3, 6, 1, 3, 7, 2, '#05070b', BK.BLACK);                     // the slot
  DM_box(M, -2, 3, 2, 2, 5, 3, '#8a7a2c', BK.HAZ_Y);                     // collection times
  return M;
}

// Signal head facing +z. Blink groups 4, 5, 6 are red, amber and green; the shader
// runs the cycle, half a period apart for the two directions.
function DM_signal() {
  const M = DM_new('signal');
  const iron = '#1e232c';
  DM_round(M, 0, 0, 0, 2, 2.2, iron, BK.STEEL_DK);
  DM_box(M, -1, 2, -1, 1, 24, 1, iron, BK.LAMP_POLE);
  DM_box(M, -3, 24, -2, 3, 34, 2, '#14181e', BK.STEEL_DK);
  DM_box(M, -4, 23, -2, 4, 24, -1, '#c8a420', BK.HAZ_Y); DM_box(M, -4, 34, -2, 4, 35, -1, '#c8a420', BK.HAZ_Y);
  const lamp = function (y, hex, mat, bl) { DM_box(M, -2, y, 2, 2, y + 2, 3, hex, mat, bl); DM_box(M, -3, y + 2, 2, 3, y + 3, 4, '#14181e', BK.STEEL_DK); };
  lamp(30, '#ff3020', BK.BEACON_RED, 4); lamp(27, '#ffb020', BK.HEADLIGHT, 5); lamp(24, '#30ff70', BK.NEON_GREEN, 6);
  return M;
}
function DM_manhole() {
  const M = DM_new('manhole');
  DM_round(M, 0, 0, 0, 1, 4.2, '#3a3d44', BK.STEEL_DK);
  DM_round(M, 0, 0, 0, 1, 3.2, '#2c2f36', BK.STEEL);
  for (const x of [-2, 0, 2]) DM_box(M, x, 0, -3, x + 1, 1, 3, '#43474f', BK.STEEL_DK);
  return M;
}

// ── on the facades (the wall plane is z = 0, out is +z) ───────────────────
function DM_acunit() {
  const M = DM_new('acunit');
  DM_box(M, -4, 0, 0, 4, 5, 4, '#b4b8c0', BK.CONCRETE_LT);
  DM_box(M, -3, 1, 4, 3, 4, 5, '#2a2e36', BK.STEEL_DK);
  for (const x of [-2, 0, 2]) DM_box(M, x, 1, 5, x + 1, 4, 6, '#8a909c', BK.STEEL);
  DM_box(M, -4, 5, 0, 4, 6, 5, '#8c9098', BK.STEEL);
  DM_box(M, -5, -1, 0, -4, 1, 3, '#2a2e36', BK.STEEL_DK); DM_box(M, 4, -1, 0, 5, 1, 3, '#2a2e36', BK.STEEL_DK);
  return M;
}
// one floor of a fire escape: a grating platform, its railing, and the ladder down
// to the floor below (4 blocks)
function DM_fireesc() {
  const M = DM_new('fireesc');
  const iron = '#3a2a24', dark = '#241a17';
  for (let x = -12; x < 12; x++) if (((x + 12) % 3) !== 2) DM_box(M, x, 0, 0, x + 1, 1, 9, iron, BK.RUST);
  DM_box(M, -12, -1, 0, 12, 0, 1, dark, BK.RUST); DM_box(M, -12, -1, 8, 12, 0, 9, dark, BK.RUST);
  for (const x of [-12, -6, 0, 5, 11]) DM_box(M, x, 1, 8, x + 1, 9, 9, iron, BK.RUST);
  DM_box(M, -12, 8, 8, 12, 9, 9, iron, BK.RUST); DM_box(M, -12, 5, 8, 12, 6, 9, dark, BK.RUST);
  for (const x of [-12, 11]) { DM_box(M, x, 8, 0, x + 1, 9, 9, iron, BK.RUST); DM_box(M, x, 1, 4, x + 1, 8, 5, iron, BK.RUST); }
  for (const x of [5, 10]) DM_box(M, x, -31, 6, x + 1, 9, 7, iron, BK.RUST);                 // ladder rails
  for (let y = -30; y < 0; y += 3) DM_box(M, 6, y, 6, 10, y + 1, 7, dark, BK.RUST);
  DM_box(M, -11, -6, 0, -10, 0, 2, dark, BK.RUST); DM_box(M, 9, -6, 0, 10, 0, 2, dark, BK.RUST);
  return M;
}
function DM_pipe() {
  const M = DM_new('pipe');
  DM_box(M, -1, 0, 1, 1, 32, 3, '#4a4f58', BK.STEEL_DK);
  for (const y of [3, 19]) DM_box(M, -2, y, 0, 2, y + 2, 3, '#2c2f36', BK.RUST);
  return M;
}
// a sloped, striped shop awning four blocks wide; y = 0 at the wall
function DM_awning() {
  const M = DM_new('awning');
  for (let x = -16; x < 16; x++) {
    const stripe = (((x + 16) >> 2) & 1) === 0;
    const hex = stripe ? '#d8d4cc' : '#b7ad9c', bl = stripe ? 1 : 0;
    for (let z = 0; z < 11; z++) {
      const y = -Math.floor(z * 0.45);
      DM_box(M, x, y, z, x + 1, y + 1, z + 1, hex, BK.BENCH, bl);
    }
    DM_box(M, x, -7 + ((x & 3) === 1 || (x & 3) === 2 ? -1 : 0), 10, x + 1, -4, 11, hex, BK.BENCH, bl);
  }
  for (const x of [-16, 15]) for (let k = 0; k < 9; k++) DM_box(M, x, -10 + k, k, x + 1, -9 + k, k + 1, '#2c2f36', BK.STEEL_DK);
  return M;
}
// one block of cornice: stepped mouldings and dentils
function DM_cornice() {
  const M = DM_new('cornice');
  const s = '#d4d6dc';
  DM_box(M, -4, 6, 0, 4, 8, 4, s, BK.CONCRETE_LT, 1);
  DM_box(M, -4, 4, 0, 4, 6, 3, s, BK.CONCRETE_LT, 1);
  DM_box(M, -4, 3, 0, 4, 4, 2, s, BK.CONCRETE_LT, 1);
  for (const x of [-4, 0]) DM_box(M, x, 1, 0, x + 2, 3, 2, s, BK.CONCRETE_LT, 1);
  DM_box(M, -4, 0, 0, 4, 1, 1, s, BK.CONCRETE_LT, 1);
  return M;
}
// a cable slung across a ten-block street, sagging a block; runs along +z
function DM_wire() {
  const M = DM_new('wire');
  let py = 0;
  for (let z = 0; z < 80; z++) {
    const y = -Math.round(Math.sin(Math.PI * z / 79) * 8);
    DM_box(M, 0, Math.min(y, py), z, 1, Math.max(y, py) + 1, z + 1, '#14161c', BK.LAMP_POLE);
    py = y;
  }
  for (const z of [20, 58]) { const y = -Math.round(Math.sin(Math.PI * z / 79) * 8); DM_box(M, -1, y - 2, z, 2, y, z + 2, '#2a2e36', BK.STEEL_DK); }
  return M;
}

// ── on the roofs ──────────────────────────────────────────────────────────
function DM_roofvent() {
  const M = DM_new('roofvent');
  DM_box(M, -4, 0, -4, 4, 1, 4, '#3a3d44', BK.STEEL_DK);
  DM_round(M, 0, 0, 1, 6, 2.4, '#8b919c', BK.STEEL);
  DM_round(M, 0, 0, 6, 9, function (y) { return y === 6 ? 3.6 : (y === 7 ? 2.8 : 1.4); }, '#a4a9b4', BK.STEEL);
  return M;
}
function DM_roofac() {
  const M = DM_new('roofac');
  DM_box(M, -8, 0, -6, 8, 2, 6, '#2a2e36', BK.STEEL_DK);
  DM_box(M, -7, 2, -5, 7, 8, 5, '#9aa0ab', BK.STEEL);
  for (let x = -6; x < 6; x += 2) DM_box(M, x, 3, 5, x + 1, 7, 6, '#3a3f4a', BK.STEEL_DK);
  DM_round(M, -3, 0, 8, 9, 3.2, '#2a2e36', BK.STEEL_DK); DM_round(M, 3.5, 0, 8, 9, 2.6, '#2a2e36', BK.STEEL_DK);
  return M;
}
function DM_dish() {
  const M = DM_new('dish');
  DM_box(M, -1, 0, -1, 1, 8, 1, '#4a4f58', BK.STEEL_DK);
  for (let x = -6; x <= 6; x++) for (let y = -6; y <= 6; y++) {
    const d = Math.hypot(x, y);
    if (d > 6.2) continue;
    const z = Math.floor(d * d / 14) + 1;
    DM_box(M, x, 10 + y, z - Math.floor(y * 0.35), x + 1, 11 + y, z + 1 - Math.floor(y * 0.35), '#c2c6d0', BK.STEEL);
  }
  DM_box(M, -1, 9, 2, 0, 10, 7, '#4a4f58', BK.STEEL_DK);
  return M;
}
function DM_roofpipes() {
  const M = DM_new('roofpipes');
  DM_box(M, -10, 1, -2, 10, 3, 0, '#6a707c', BK.STEEL);
  DM_box(M, -10, 1, 2, 6, 3, 4, '#7a4a30', BK.RUST);
  for (const x of [-9, -1, 7]) DM_box(M, x, 0, -3, x + 2, 1, 5, '#2a2e36', BK.STEEL_DK);
  DM_box(M, 8, 3, -2, 10, 8, 0, '#6a707c', BK.STEEL); DM_box(M, -10, 3, 2, -8, 6, 4, '#7a4a30', BK.RUST);
  return M;
}

// ── a police helicopter, nose +z, and its rotor ───────────────────────────
function DM_heli() {
  const M = DM_new('heli');
  const hull = '#1b2a4c', trim = '#e8e8ee';
  for (let z = -10; z < 18; z++) {
    const t = (z - 4) / 14, rx = Math.max(2, 7 * Math.sqrt(Math.max(0, 1 - t * t * 0.9))), ry = Math.max(2, 6 * Math.sqrt(Math.max(0, 1 - t * t * 0.9)));
    for (let x = -8; x < 8; x++) for (let y = -6; y < 8; y++) {
      const u = (x + 0.5) / rx, v = (y + 0.5) / ry;
      if (u * u + v * v > 1) continue;
      const glass = z > 8 && y > -2;
      DM_box(M, x, y, z, x + 1, y + 1, z + 1, glass ? '#0f1a28' : (y === 0 ? trim : hull), glass ? BK.GLASS : BK.CAR_BLUE);
    }
  }
  DM_box(M, -1, 0, -32, 1, 3, -10, hull, BK.CAR_BLUE);
  DM_box(M, -1, 3, -34, 1, 10, -30, hull, BK.CAR_BLUE); DM_box(M, 1, 2, -33, 2, 8, -32, '#2a2e36', BK.STEEL_DK); DM_box(M, -7, 1, -28, 7, 2, -25, hull, BK.CAR_BLUE);
  DM_box(M, -1, 7, -2, 1, 9, 2, '#2a2e36', BK.STEEL_DK);
  for (const x of [-7, 6]) { DM_box(M, x, -10, -8, x + 1, -9, 14, '#2a2e36', BK.STEEL_DK); DM_box(M, x, -9, -4, x + 1, -4, -3, '#2a2e36', BK.STEEL_DK); DM_box(M, x, -9, 8, x + 1, -4, 9, '#2a2e36', BK.STEEL_DK); }
  DM_box(M, -2, -7, 12, 2, -5, 16, '#fff6d8', BK.HEADLIGHT);
  DM_box(M, -8, 1, 2, -7, 2, 4, '#ff2420', BK.BEACON_RED, 2); DM_box(M, 7, 1, 2, 8, 2, 4, '#30ff70', BK.NEON_GREEN, 3);
  DM_box(M, -1, 10, -33, 1, 12, -31, '#ffffff', BK.HEADLIGHT, 2);
  return M;
}
function DM_rotor() {
  const M = DM_new('rotor');
  DM_box(M, -28, 0, -1, 28, 1, 1, '#1a1c22', BK.STEEL_DK);
  DM_box(M, -1, 0, -28, 1, 1, 28, '#1a1c22', BK.STEEL_DK);
  DM_box(M, -2, -1, -2, 2, 2, 2, '#2a2e36', BK.STEEL_DK);
  return M;
}

// The models in the order of the DT ids.
function DM_all() {
  return [DM_car('sedan'), DM_car('taxi'), DM_car('police'), DM_car('suv'), DM_car('van'), DM_lamp(), DM_hydrant(), DM_trashcan(), DM_bags(), DM_mailbox(),
    DM_signal(), DM_manhole(), DM_acunit(), DM_fireesc(), DM_pipe(), DM_awning(), DM_cornice(), DM_wire(), DM_roofvent(), DM_roofac(), DM_dish(), DM_roofpipes(),
    DM_heli(), DM_rotor()];
}
