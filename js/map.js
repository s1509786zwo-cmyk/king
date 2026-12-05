// ═══════════════════════════════════════════════════════════
// KINGDOMS map — generation, tiles, pathfinding helpers
// ═══════════════════════════════════════════════════════════
import { makeNoise, Rng } from './core.js';

export const T = { GRASS: 0, FOREST: 1, WATER: 2, MOUNTAIN: 3, SAND: 4, ROAD: 5, FIELD: 6, SNOW: 7, MARSH: 8 };

export function generateMap(w, h, terrainType, seed) {
  const rng = new Rng(seed);
  const noise = makeNoise(seed);
  const noise2 = makeNoise(seed ^ 0x5f356495);

  const elev = new Float32Array(w * h);
  const moist = new Float32Array(w * h);
  const type = new Uint8Array(w * h);
  const variant = new Uint8Array(w * h); // visual variation 0..3
  const treeT = new Float32Array(w * h); // tree density for forests

  const landBias = { plains: 0.02, forest: 0.0, highland: -0.05, coast: -0.1, riverland: 0.03 }[terrainType] || 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const nx = x / w, ny = y / h;
      // large scale elevation
      let e = noise.fbm(nx * 4.2, ny * 4.2, 5) * 0.6 + noise2.noise2(nx * 9, ny * 9) * 0.25;
      // edge falloff → island-ish borders (map edges become water/mountain)
      const ex = Math.min(nx, 1 - nx), ey = Math.min(ny, 1 - ny);
      const edge = Math.min(ex, ey);
      if (edge < 0.06) e -= (0.06 - edge) * 6;
      e += landBias;
      elev[i] = e;
      moist[i] = noise2.fbm(nx * 5 + 13.7, ny * 5 + 7.3, 4);
    }
  }

  // normalize elevation to 0..1
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < w * h; i++) { if (elev[i] < mn) mn = elev[i]; if (elev[i] > mx) mx = elev[i]; }
  const rg = mx - mn || 1;
  for (let i = 0; i < w * h; i++) elev[i] = (elev[i] - mn) / rg;

  // special terrain adjustments
  if (terrainType === 'highland') {
    for (let i = 0; i < w * h; i++) elev[i] = Math.pow(elev[i], 0.75);
  }
  if (terrainType === 'coast') {
    // more water on one side
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      elev[i] -= Math.max(0, (x / w) - 0.62) * 1.4;
    }
  }

  // rivers: carve from high to low along noise gradient
  const riverCount = terrainType === 'riverland' ? 4 : terrainType === 'coast' ? 2 : 3;
  for (let r = 0; r < riverCount; r++) {
    let x = rng.float(0.15, 0.85) * w, y = rng.float(0.1, 0.4) * h;
    let steps = 0;
    while (steps < 400) {
      const xi = Math.floor(x), yi = Math.floor(y);
      if (xi < 1 || yi < 1 || xi >= w - 1 || yi >= h - 1) break;
      const i = yi * w + xi;
      if (elev[i] < 0.32) break; // reached lowland/lake
      // carve
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = (yi + dy) * w + (xi + dx);
        const d = Math.abs(dx) + Math.abs(dy);
        if (d === 0) elev[j] = Math.min(elev[j], 0.30);
        else if (d === 1) elev[j] = Math.min(elev[j], 0.33);
      }
      // flow downhill with noise
      let best = i, bestE = elev[i];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = (yi + dy) * w + (xi + dx);
        if (elev[j] < bestE) { bestE = elev[j]; best = j; }
      }
      if (best === i) {
        x += noise.noise2(x * 0.1 + r * 31, y * 0.1) * 2;
        y += 0.7;
      } else {
        x = (best % w) + rng.float(-0.3, 0.3);
        y = Math.floor(best / w) + rng.float(-0.3, 0.3);
      }
      steps++;
    }
  }

  // classify tiles
  const WATER_L = 0.30, MOUNT_L = 0.74, SAND_L = 0.335;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const e = elev[i], m = moist[i];
      variant[i] = rng.int(0, 3);
      if (e < WATER_L) {
        type[i] = T.WATER;
      } else if (e < SAND_L && (terrainType === 'coast' || e < WATER_L + 0.02)) {
        type[i] = T.SAND;
      } else if (e > MOUNT_L || (terrainType === 'highland' && e > MOUNT_L - 0.06)) {
        type[i] = T.MOUNTAIN;
      } else if (m > 0.18 && e < MOUNT_L - 0.05 && rng.next() < (terrainType === 'forest' ? 0.75 : 0.45)) {
        type[i] = T.FOREST;
        treeT[i] = rng.next();
      } else if (m < -0.32 && rng.chance(0.3)) {
        type[i] = T.MARSH;
      } else {
        type[i] = T.GRASS;
      }
    }
  }

  // find a good start location: flat grass near water & forest, away from edges
  let best = null, bestScore = -1e9;
  for (let y = Math.floor(h * 0.2); y < h * 0.8; y += 2) {
    for (let x = Math.floor(w * 0.2); x < w * 0.8; x += 2) {
      const i = y * w + x;
      if (type[i] !== T.GRASS) continue;
      // neighborhood scan
      let water = 0, forest = 0, mnt = 0, flat = 0, n = 0;
      for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        n++;
        if (type[j] === T.WATER) water++;
        if (type[j] === T.FOREST) forest++;
        if (type[j] === T.MOUNTAIN) mnt++;
        if (type[j] === T.GRASS) flat++;
      }
      const score = flat / n * 3 + Math.abs(water / n - 0.12) * 4 + forest / n * 2 - mnt / n * 3
        - (Math.abs(x - w / 2) + Math.abs(y - h / 2)) / (w + h);
      if (score > bestScore) { bestScore = score; best = { x, y }; }
    }
  }
  if (!best) best = { x: Math.floor(w / 2), y: Math.floor(h / 2) };

  // clear a start plateau
  const cx = best.x, cy = best.y;
  for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
    const xx = cx + dx, yy = cy + dy;
    if (xx < 1 || yy < 1 || xx >= w - 1 || yy >= h - 1) continue;
    const d = Math.hypot(dx, dy);
    if (d > 5) continue;
    const i = yy * w + xx;
    if (type[i] === T.WATER || type[i] === T.MOUNTAIN) type[i] = T.GRASS;
    else if (type[i] === T.FOREST && d < 3.2) type[i] = T.GRASS;
  }

  return { w, h, type, elev, moist, variant, treeT, start: best, seed };
}

// neighbor helpers
export function idx(map, x, y) { return y * map.w + x; }
export function inB(map, x, y) { return x >= 0 && y >= 0 && x < map.w && y < map.h; }
export function isWater(map, x, y) { return inB(map, x, y) && map.type[y * map.w + x] === T.WATER; }
export function isForest(map, x, y) { return inB(map, x, y) && map.type[y * map.w + x] === T.FOREST; }
export function isMountain(map, x, y) { return inB(map, x, y) && map.type[y * map.w + x] === T.MOUNTAIN; }

export function nearType(map, x, y, t, r = 1) {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (dx === 0 && dy === 0) continue;
    if (isType(map, x + dx, y + dy, t)) return true;
  }
  return false;
}
export function isType(map, x, y, t) { return inB(map, x, y) && map.type[y * map.w + x] === t; }

// A* pathfinding on walkable tiles. occupancy: Set of "x,y" blocked by buildings
export function findPath(map, sx, sy, tx, ty, occupancy, maxIter = 4000) {
  if (sx === tx && sy === ty) return [];
  const w = map.w;
  const key = (x, y) => y * w + x;
  const open = new Map(); // id -> {x,y,g,f,par}
  const closed = new Set();
  const hFn = (x, y) => Math.abs(x - tx) + Math.abs(y - ty);
  const start = { x: sx, y: sy, g: 0, f: hFn(sx, sy), par: null };
  open.set(key(sx, sy), start);
  let iter = 0;
  while (open.size && iter < maxIter) {
    // find min f (linear scan ok for small; use simple bucket)
    let cur = null, curK = -1;
    for (const [k, n] of open) {
      if (!cur || n.f < cur.f) { cur = n; curK = k; }
    }
    open.delete(curK);
    closed.add(curK);
    if (cur.x === tx && cur.y === ty) {
      const path = [];
      let n = cur;
      while (n.par) { path.push({ x: n.x, y: n.y }); n = n.par; }
      path.reverse();
      return path;
    }
    iter++;
    for (let d = 0; d < 4; d++) {
      const nx = cur.x + (d === 0 ? 1 : d === 2 ? -1 : 0);
      const ny = cur.y + (d === 1 ? 1 : d === 3 ? -1 : 0);
      if (!inB(map, nx, ny)) continue;
      const ti = ny * w + nx;
      const tt = map.type[ti];
      if (tt === T.WATER || tt === T.MOUNTAIN) continue;
      if (occupancy && occupancy.has(key(nx, ny))) continue;
      const nk = key(nx, ny);
      if (closed.has(nk)) continue;
      const cost = (tt === T.ROAD ? 0.5 : tt === T.FOREST ? 1.6 : tt === T.MARSH ? 1.5 : 1);
      const ng = cur.g + cost;
      const ex = open.get(nk);
      if (!ex || ng < ex.g) {
        open.set(nk, { x: nx, y: ny, g: ng, f: ng + hFn(nx, ny), par: cur });
      }
    }
  }
  return null;
}
