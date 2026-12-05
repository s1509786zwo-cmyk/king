// ═══════════════════════════════════════════════════════════
// KINGDOMS core — RNG, noise, utils, event bus, camera
// ═══════════════════════════════════════════════════════════

export class Rng {
  constructor(seed) {
    this.s = (seed >>> 0) || 0x9e3779b9;
  }
  next() {
    // mulberry32
    this.s = (this.s + 0x6D2B79F5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(a, b) { return a + Math.floor(this.next() * (b - a + 1)); }
  float(a = 0, b = 1) { return a + this.next() * (b - a); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p) { return this.next() < p; }
  shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
}

// value noise + fbm for terrain
export function makeNoise(seed) {
  const rng = new Rng(seed);
  const perm = new Uint8Array(512);
  const grad = [];
  for (let i = 0; i < 256; i++) perm[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  for (let i = 0; i < 256; i++) grad.push(rng.float(-1, 1));

  function val(xi, yi) { return grad[perm[(perm[xi & 255] + (yi & 255)) & 255]]; }
  function noise2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = val(xi, yi), b = val(xi + 1, yi), c = val(xi, yi + 1), d = val(xi + 1, yi + 1);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v; // -1..1
  }
  function fbm(x, y, oct = 4, lac = 2, gain = 0.5) {
    let amp = 1, freq = 1, sum = 0, norm = 0;
    for (let i = 0; i < oct; i++) {
      sum += noise2(x * freq, y * freq) * amp;
      norm += amp;
      amp *= gain; freq *= lac;
    }
    return sum / norm; // ~-1..1
  }
  return { noise2, fbm };
}

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };

export function fmt(n) {
  n = Math.round(n);
  if (!isFinite(n)) return '0';
  const abs = Math.abs(n);
  if (abs >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '億';
  if (abs >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
  if (abs >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(n);
}

let _uid = 1;
export const uid = () => _uid++;

// ── event bus ──
class Bus {
  constructor() { this.m = new Map(); }
  on(ev, fn) {
    if (!this.m.has(ev)) this.m.set(ev, new Set());
    this.m.get(ev).add(fn);
    return () => this.m.get(ev)?.delete(fn);
  }
  emit(ev, data) {
    const s = this.m.get(ev);
    if (s) for (const fn of [...s]) { try { fn(data); } catch (e) { console.error('[bus]', ev, e); } }
  }
}
export const bus = new Bus();

// ── isometric camera ──
export const TW = 64, TH = 32; // tile screen size at zoom 1 (z is in screen pixels)

export class Camera {
  constructor(mapW, mapH) {
    this.fx = mapW / 2; this.fy = mapH / 2; // focus in world tiles
    this.zoom = 1;
    this.rot = 0; // 0..3, 90° steps
    this.vw = 800; this.vh = 600;
  }
  resize(w, h) { this.vw = w; this.vh = h; }
  _rot(dx, dy) {
    switch (this.rot & 3) {
      case 0: return [dx, dy];
      case 1: return [dy, -dx];
      case 2: return [-dx, -dy];
      default: return [-dy, dx];
    }
  }
  _irot(dx, dy) {
    switch (this.rot & 3) {
      case 0: return [dx, dy];
      case 1: return [-dy, dx];
      case 2: return [-dx, -dy];
      default: return [dy, -dx];
    }
  }
  // world tiles (+ z height in tiles) → screen px
  w2s(wx, wy, wz = 0) {
    const [dx, dy] = this._rot(wx - this.fx, wy - this.fy);
    const sx = (dx - dy) * (TW / 2);
    const sy = (dx + dy) * (TH / 2) - wz;
    return [sx * this.zoom + this.vw / 2, sy * this.zoom + this.vh / 2];
  }
  // screen px → world tiles (ground plane z=0)
  s2w(sx, sy) {
    let u = (sx - this.vw / 2) / this.zoom;
    let v = (sy - this.vh / 2) / this.zoom;
    const ix = u / TW + v / TH;
    const iy = v / TH - u / TW;
    const [dx, dy] = this._irot(ix, iy);
    return [dx + this.fx, dy + this.fy];
  }
  // screen delta → world delta (for drag panning)
  panScreen(dsx, dsy) {
    const [wx0, wy0] = this.s2w(0, 0);
    const [wx1, wy1] = this.s2w(dsx, dsy);
    this.fx += wx0 - wx1;
    this.fy += wy0 - wy1;
  }
  zoomAt(sx, sy, factor) {
    const [wx, wy] = this.s2w(sx, sy);
    this.zoom = clamp(this.zoom * factor, 0.35, 2.4);
    const [wx2, wy2] = this.s2w(sx, sy);
    this.fx += wx - wx2;
    this.fy += wy - wy2;
  }
  rotate(dir = 1) {
    // rotate around focus, keep focus
    this.rot = ((this.rot + dir) % 4 + 4) % 4;
  }
  centerOn(wx, wy) { this.fx = wx; this.fy = wy; }
  // visible world-tile bbox (clamped later by caller)
  viewBBox(mw, mh) {
    const pts = [
      this.s2w(0, 0), this.s2w(this.vw, 0),
      this.s2w(0, this.vh), this.s2w(this.vw, this.vh),
    ];
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [x, y] of pts) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y);
      x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    return [
      clamp(Math.floor(x0) - 2, 0, mw - 1),
      clamp(Math.floor(y0) - 2, 0, mh - 1),
      clamp(Math.ceil(x1) + 2, 0, mw - 1),
      clamp(Math.ceil(y1) + 2, 0, mh - 1),
    ];
  }
}
