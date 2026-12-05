// ═══════════════════════════════════════════════════════════
// KINGDOMS render — isometric world renderer
// terrain, buildings (3D-style procedural art), residents,
// particles, day/night, seasons, weather, flags, preview
// ═══════════════════════════════════════════════════════════
import { Camera, clamp, lerp, TW, TH, Rng } from './core.js';
import { T } from './map.js';
import { BUILDINGS, UNITS, AGES } from './defs.js';
import { SEASONS } from './sim.js';

const rng = new Rng(777);

// smooth value noise (deterministic, tile-space)
function hash2(x, y) {
  let h = x * 374761393 + y * 668265263;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}
function vnoise(x, y, scale = 8) {
  const fx = x / scale, fy = y / scale;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = fx - x0, ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const a = hash2(x0, y0), b = hash2(x0 + 1, y0), c = hash2(x0, y0 + 1), d = hash2(x0 + 1, y0 + 1);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
}

// ── palettes ──
const GROUND = [
  // spring, summer, autumn, winter  (light -> dark grass range)
  ['#8ec46a', '#7db257', '#bda45c', '#d7ded6'],
  ['#96ca72', '#86bb60', '#c9b064', '#e0e6de'],
  ['#6f9f53', '#628f47', '#a08a4c', '#c2cbc3'],
];
const FOREST_COL = [
  ['#4e9e3f', '#3d7f31', '#a06f2e', '#7a8577'],
  ['#57ab45', '#448a36', '#b07c33', '#849083'],
];
const WATER_COL = '#3f7fbf';
const SAND_COL = '#d8c48a';
const MOUNT_COL = '#9d9689';
const SNOW_COL = '#eef3f6';
const MARSH_COL = '#6d8f6a';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cam = new Camera(112, 112);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.particles = [];
    this.t = 0;
    this.quality = 'high';
    this.hoverTile = null;
    this.preview = null;      // {type, x, y, ok}
    this.selected = null;     // {kind:'building'|'resident', id}
    this.ripples = [];
    this.floaters = [];       // floating "+12" texts
    this.flagCache = new Map();
    this._buildingCache = new Map();
    this.tex = {};
    this.patCache = new Map();
    this.buildingCache = new Map();
    this.treeCache = new Map();
    this.loadTextures();
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.quality === 'low' ? 1 : 2);
    this.canvas.width = Math.floor(w * this.dpr);
    this.canvas.height = Math.floor(h * this.dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.cam.resize(w, h);
    this.vw = w; this.vh = h;
  }

  // 3D world point → screen
  p3(x, y, z) { return this.cam.w2s(x, y, z); }

  // ────────────────────────────────────────────
  // main draw
  // ────────────────────────────────────────────
  draw(state, dt) {
    this.t += dt;
    const ctx = this.ctx;
    const W = this.vw, H = this.vh;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // sky
    const hour = state.time.hour;
    const night = nightFactor(hour);
    const skyTop = mixHex('#8ec5e8', '#0c1631', night);
    const skyBot = mixHex('#cfe8f5', '#1a2547', night);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, skyTop); g.addColorStop(1, skyBot);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    const map = state.map;
    const cam = this.cam;
    cam.fx = state.camera.fx; cam.fy = state.camera.fy;
    cam.zoom = state.camera.zoom; cam.rot = state.camera.rot;

    const [x0, y0, x1, y1] = cam.viewBBox(map.w, map.h);
    const season = state.time.season;

    // ── ground tiles ──
    this.drawGround(state, x0, y0, x1, y1, season, night);

    // ── depth-sorted objects ──
    const objs = [];
    // trees & mountains from terrain
    const treeDensity = this.quality === 'low' ? 0.7 : 1;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * map.w + x;
        const t = map.type[i];
        if (t === T.FOREST && map.treeT[i] < treeDensity) {
          objs.push({ d: x + y + 0.1, kind: 'tree', x, y, v: map.treeT[i], var: map.variant[i] });
        } else if (t === T.MOUNTAIN) {
          const e = map.elev[i];
          const isPeak = e >= (map.elev[i - 1] ?? 0) && e >= (map.elev[i + 1] ?? 0)
            && e >= (map.elev[i - map.w] ?? 0) && e >= (map.elev[i + map.w] ?? 0);
          if (isPeak) objs.push({ d: x + y + 0.2, kind: 'mount', x, y, v: e, var: map.variant[i] });
        } else if (t === T.MARSH) {
          // reeds drawn on ground
        }
      }
    }
    // buildings
    for (const b of state.buildings) {
      const d = BUILDINGS[b.type];
      if (b.x + d.size[0] < x0 - 3 || b.x > x1 + 3 || b.y + d.size[1] < y0 - 3 || b.y > y1 + 3) continue;
      objs.push({ d: b.x + b.y + d.size[0] + d.size[1], kind: 'bld', b });
    }
    // foreign capitals
    for (const n of state.nations) {
      if (n.x < x0 - 4 || n.x > x1 + 4 || n.y < y0 - 4 || n.y > y1 + 4) continue;
      objs.push({ d: n.x + n.y + 3, kind: 'nation', n });
    }
    // residents
    for (const r of state.residents) {
      if (r.x < x0 - 1 || r.x > x1 + 1 || r.y < y0 - 1 || r.y > y1 + 1) continue;
      objs.push({ d: r.x + r.y + 0.5, kind: 'res', r });
    }

    objs.sort((a, b) => a.d - b.d);

    const wind = Math.sin(this.t * 0.7) * 0.5 + 0.5;
    for (const o of objs) {
      if (o.kind === 'tree') this.drawTree(o.x, o.y, o.v, o.var, season, wind, night);
      else if (o.kind === 'mount') this.drawMountain(o.x, o.y, o.v, o.var, season, night);
      else if (o.kind === 'bld') this.drawBuildingCached(state, o.b, season, night, wind);
      else if (o.kind === 'nation') this.drawNationCapital(state, o.n, night, wind);
      else if (o.kind === 'res') this.drawResident(state, o.r, night);
    }

    // ── weather particles ──
    this.drawWeather(state, dt, W, H, season);

    // ── smoke & ambient particles ──
    this.updateParticles(state, dt, night);
    this.drawParticles(night);

    // ── floating texts ──
    this.drawFloaters(dt);

    // ── placement preview ──
    if (this.preview) this.drawPreview(state);

    // ── selection ──
    this.drawSelection(state);

    // ── hover tile ──
    if (this.hoverTile && !this.preview) {
      const [hx, hy] = this.hoverTile;
      this.strokeTile(hx, hy, 'rgba(255,255,255,0.35)', 1.5);
    }

    // ── day/night tint ──
    if (night > 0.02) {
      ctx.fillStyle = `rgba(8,14,44,${night * 0.66})`;
      ctx.fillRect(0, 0, W, H);
    }
    // dawn/dusk warm tint
    const dusk = duskFactor(hour);
    if (dusk > 0.02) {
      ctx.fillStyle = `rgba(255,140,60,${dusk * 0.18})`;
      ctx.fillRect(0, 0, W, H);
    }

    // vignette
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(10,6,2,0.34)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);

    ctx.restore();
  }

  // ────────────────────────────────────────────
  // ground
  // ────────────────────────────────────────────
  drawGround(state, x0, y0, x1, y1, season, night) {
    const ctx = this.ctx;
    const map = state.map;
    const q = this.quality;
    const z = this.cam.zoom;
    const [ox, oy] = this.p3(0, 0, 0);
    const hw = (TW / 2) * z, hh = (TH / 2) * z;

    ctx.save();
    ctx.translate(ox, oy);

    // diamond path for a tile at screen-relative coords
    const diamond = (sx, sy, grow = 1.03) => {
      const w2 = hw * grow, h2 = hh * grow;
      ctx.beginPath();
      ctx.moveTo(sx, sy - h2);
      ctx.lineTo(sx + w2, sy);
      ctx.lineTo(sx, sy + h2);
      ctx.lineTo(sx - w2, sy);
      ctx.closePath();
    };

    // ── seasonal tint per terrain kind ──
    const tintFor = (t, x, y) => {
      const smooth = vnoise(x + 11, y + 7, 6);     // continuous, no per-tile checkerboard
      if (season === 3) {
        if (t === T.WATER) return 'rgba(150,182,208,0.22)';
        if (t === T.MOUNTAIN) return `rgba(238,244,248,${0.42 + smooth * 0.1})`;
        return `rgba(240,246,250,${0.52 + smooth * 0.12})`;
      }
      if (season === 2) {
        if (t === T.WATER) return 'rgba(120,140,160,0.10)';
        if (t === T.MOUNTAIN) return 'rgba(224,204,172,0.10)';
        return `rgba(206,138,54,${0.14 + smooth * 0.12})`;
      }
      if (season === 1) {
        if (t === T.WATER) return 'rgba(80,140,200,0.06)';
        return `rgba(255,240,170,${0.02 + smooth * 0.06})`;
      }
      if (t === T.WATER) return 'rgba(120,180,220,0.06)';
      if (t === T.MOUNTAIN) return 'rgba(200,210,200,0.08)';
      return `rgba(190,255,150,${0.03 + smooth * 0.07})`;
    };

    const texKeyFor = (t) => {
      if (t === T.WATER) return 'water';
      if (t === T.MOUNTAIN) return 'rock';
      if (t === T.ROAD) return 'path';
      if (t === T.FIELD) return 'dirt';
      if (t === T.SAND) return 'sand';
      if (t === T.MARSH) return 'grass';
      return 'grass';
    };

    // base carpet: grass everywhere (also fills gaps between diamonds)
    const grassPat = this.pattern('grass', z);
    // 不透明な下地（半透明テクスチャに空が透けないように）
    ctx.fillStyle = GROUND[0][season];
    ctx.fillRect(-4000, -3000, 9000, 7000);
    if (grassPat) {
      // 縮小時はテクスチャを薄くして繰り返しの縞を見せない
      ctx.globalAlpha = clamp((z - 0.32) / 0.5, 0.16, 1);
      ctx.fillStyle = grassPat;
      ctx.fillRect(-4000, -3000, 9000, 7000);
      ctx.globalAlpha = 1;
    }
    // 草むらの斑点（低倍率でも単調にならないよう、細かいノイズを薄く重ねる）
    if (z < 0.9) {
      const sp = this._speckle(z);
      if (sp) { ctx.globalAlpha = 0.5; ctx.fillStyle = sp; ctx.fillRect(-4000, -3000, 9000, 7000); ctx.globalAlpha = 1; }
    }

    // ── tiles ──
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * map.w + x;
        const t = map.type[i];
        const v = map.variant[i] || 0;
        const n = v;
        const sxw = (x + 0.5 - 0) * 0, dummy = 0; // placeholder to keep linters quiet
        const [sx, sy] = this.p3(x + 0.5, y + 0.5, 0);

        // base grass handled by carpet — only non-grass needs its own texture
        if (t !== T.GRASS && t !== T.FOREST && t !== T.MARSH) {
          const key = texKeyFor(t);
          const pat = this.pattern(key, z);
          diamond(sx - ox, sy - oy, 1.03);
          if (pat) {
            // 下地を敷いてからテクスチャ（岩や道が草の色に沈まないように）
            ctx.fillStyle = t === T.WATER ? WATER_COL : t === T.MOUNTAIN ? MOUNT_COL
              : t === T.SAND ? SAND_COL : t === T.ROAD ? '#9a8a6c' : '#a8894f';
            ctx.fill();
            ctx.fillStyle = pat; ctx.fill();
          }
          else {
            ctx.fillStyle = t === T.WATER ? WATER_COL : t === T.MOUNTAIN ? MOUNT_COL
              : t === T.SAND ? SAND_COL : t === T.ROAD ? '#9a8a6c' : '#a8894f';
            ctx.fill();
          }
        }

        if (t === T.MOUNTAIN) {
          diamond(sx - ox, sy - oy, 1.03);
          ctx.fillStyle = 'rgba(146,146,140,0.20)';
          ctx.fill();
        }

        // forest floor darkening / marsh wetness
        if (t === T.FOREST) {
          diamond(sx - ox, sy - oy, 1.03);
          ctx.fillStyle = `rgba(30,58,26,${0.24 + n * 0.1})`;
          ctx.fill();
        } else if (t === T.MARSH) {
          diamond(sx - ox, sy - oy, 1.03);
          ctx.fillStyle = 'rgba(56,84,70,0.34)';
          ctx.fill();
        } else if (t === T.SAND) {
          diamond(sx - ox, sy - oy, 1.03);
          ctx.fillStyle = 'rgba(240,222,175,0.16)';
          ctx.fill();
        } else if (t === T.FIELD) {
          diamond(sx - ox, sy - oy, 1.03);
          ctx.fillStyle = 'rgba(150,116,62,0.5)';
          ctx.fill();
        }

        // slope shading (hillshade) — only on distinctive terrain, not every grass tile
        if (q !== 'low' && t !== T.WATER && t !== T.GRASS) {
          const e = map.elev[i];
          const ex1 = map.elev[i + (x + 1 < map.w ? 1 : 0)] ?? e;
          const ey1 = map.elev[i + (y + 1 < map.h ? map.w : 0)] ?? e;
          const ex0 = map.elev[i - (x > 0 ? 1 : 0)] ?? e;
          const ey0 = map.elev[i - (y > 0 ? map.w : 0)] ?? e;
          const slope = (ex1 - ex0) * 0.55 + (ey1 - ey0) * 0.45;
          if (Math.abs(slope) > 0.015) {
            diamond(sx - ox, sy - oy, 1.03);
            ctx.fillStyle = slope > 0
              ? `rgba(255,250,225,${Math.min(0.14, slope * 0.45)})`
              : `rgba(30,45,20,${Math.min(0.14, -slope * 0.45)})`;
            ctx.fill();
          }
        }

        // season tint (grass is washed once at the end — cheaper and smoother)
        if (t !== T.GRASS) {
          diamond(sx - ox, sy - oy, 1.03);
          ctx.fillStyle = tintFor(t, x, y);
          ctx.fill();
        }

        // water: animated highlights
        if (t === T.WATER) {
          const wave = Math.sin(this.t * 1.5 + x * 0.8 + y * 0.6) * 0.5 + 0.5;
          diamond(sx - ox, sy - oy, 1.0);
          ctx.fillStyle = `rgba(190,235,245,${0.03 + wave * 0.05})`;
          ctx.fill();
        }
      }
    }

    // ── seasonal wash over grass (single fill, no per-tile banding) ──
    {
      const washCol = season === 3 ? 'rgba(238,244,250,0.42)'
        : season === 2 ? 'rgba(206,138,54,0.14)'
          : season === 1 ? 'rgba(255,240,170,0.05)'
            : 'rgba(190,255,150,0.05)';
      ctx.fillStyle = washCol;
      ctx.fillRect(-4000, -3000, 9000, 7000);
    }

    // ── shoreline foam ──
    if (q !== 'low') {
      ctx.lineWidth = Math.max(1, 1.6 * z);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = y * map.w + x;
          if (map.type[i] !== T.WATER) continue;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const xx = x + dx, yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= map.w || yy >= map.h) continue;
            if (map.type[yy * map.w + xx] === T.WATER) continue;
            const wave = Math.sin(this.t * 2.0 + x * 1.1 + y * 0.7) * 0.5 + 0.5;
            const [ax, ay] = this.p3(x + 0.5, y + 0.5, 0);
            const edge = [
              [[x + 1, y], [x + 1, y + 1]], [[x, y], [x, y + 1]],
              [[x, y + 1], [x + 1, y + 1]], [[x, y], [x + 1, y]],
            ][dx === 1 ? 0 : dx === -1 ? 1 : dy === 1 ? 2 : 3];
            const p0 = this.p3(edge[0][0], edge[0][1], 0);
            const p1 = this.p3(edge[1][0], edge[1][1], 0);
            ctx.strokeStyle = `rgba(240,250,255,${0.22 + wave * 0.28})`;
            ctx.beginPath();
            ctx.moveTo(p0[0] - ox, p0[1] - oy);
            ctx.lineTo(p1[0] - ox, p1[1] - oy);
            ctx.stroke();
          }
        }
      }
      ctx.lineWidth = 1;
    }

    // ── extruded rock cliffs where the massif drops away ──
    if (q !== 'low') {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = y * map.w + x;
          if (map.type[i] !== T.MOUNTAIN) continue;
          const corners = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]];
          const norms = [[0, -1], [1, 0], [0, 1], [-1, 0]];
          for (let f = 0; f < 4; f++) {
            const [rnx, rny] = this.cam._rot(norms[f][0], norms[f][1]);
            if (rnx + rny <= 0) continue;
            const nx2 = x + norms[f][0], ny2 = y + norms[f][1];
            const nb = (nx2 < 0 || ny2 < 0 || nx2 >= map.w || ny2 >= map.h) ? T.GRASS : map.type[ny2 * map.w + nx2];
            if (nb === T.MOUNTAIN) continue;
            const a = corners[f], c = corners[(f + 1) % 4];
            const p0 = this.p3(a[0], a[1], 0), p1 = this.p3(c[0], c[1], 0);
            const drop = (8 + ((map.variant[i] * 13) % 10)) * z;
            ctx.beginPath();
            ctx.moveTo(p0[0] - ox, p0[1] - oy);
            ctx.lineTo(p1[0] - ox, p1[1] - oy);
            ctx.lineTo(p1[0] - ox, p1[1] - oy + drop);
            ctx.lineTo(p0[0] - ox, p0[1] - oy + drop);
            ctx.closePath();
            const gcl = ctx.createLinearGradient(0, p0[1] - oy, 0, p0[1] - oy + drop);
            gcl.addColorStop(0, '#a8a091');
            gcl.addColorStop(1, '#5f594f');
            ctx.fillStyle = gcl;
            ctx.fill();
            ctx.strokeStyle = 'rgba(40,36,30,0.30)';
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }
      }
    }

    // ── marsh glints ──
    if (q !== 'low') {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = y * map.w + x;
          if (map.type[i] !== T.MARSH) continue;
          const v = map.variant[i] || 0;
          const [px, py] = this.p3(x + 0.35 + ((v * 41) % 100) / 200, y + 0.35 + ((v * 67) % 100) / 200, 0);
          const glint = Math.sin(this.t * 1.4 + x + y) * 0.5 + 0.5;
          ctx.fillStyle = `rgba(150,210,230,${0.12 + glint * 0.16})`;
          ctx.beginPath();
          ctx.ellipse(px - ox, py - oy, 6 * z, 3 * z, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();

    // ── drifting cloud shadows ──
    if (q !== 'low') {
      for (let i = 0; i < 3; i++) {
        const drift = this.t * 5;
        const cxp = ((i * 0.37 + drift * 0.0004) % 1) * (this.vw + 700) - 350;
        const cyp = ((i * 0.61 + drift * 0.0003) % 1) * (this.vh + 500) - 250;
        const r = (200 + i * 80) * Math.max(0.6, z * 0.9);
        const g2 = ctx.createRadialGradient(cxp, cyp, 0, cxp, cyp, r);
        g2.addColorStop(0, 'rgba(24,40,20,0.09)');
        g2.addColorStop(1, 'rgba(24,40,20,0)');
        ctx.fillStyle = g2;
        ctx.beginPath(); ctx.ellipse(cxp, cyp, r, r * 0.55, 0, 0, Math.PI * 2); ctx.fill();
      }
    }

    // ── owner borders (foreign territory) ──
    if (map.owner) {
      ctx.lineWidth = 2;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const o = map.owner[y * map.w + x];
          if (!o) continue;
          const n = state.nations.find(nn => nn.id === o);
          if (!n) continue;
          ctx.strokeStyle = n.color + 'cc';
          const nbs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
          for (const [dx, dy] of nbs) {
            const xx = x + dx, yy = y + dy;
            const oo = (xx >= 0 && yy >= 0 && xx < map.w && yy < map.h) ? map.owner[yy * map.w + xx] : -1;
            if (oo !== o) this.strokeTileEdge(x, y, dx, dy);
          }
        }
      }
      ctx.lineWidth = 1;
    }
  }

  // 細かい草の斑点（繰り返しが目立たないよう小さなノイズタイル）
  _speckle(z) {
    if (typeof document === 'undefined') return null;
    const bucket = Math.round(clamp(z, 0.35, 1.2) * 10) / 10;
    const id = 'speckle|' + bucket;
    const hit = this.patCache.get(id);
    if (hit) return hit;
    const size = 128;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const c2 = cv.getContext('2d');
    if (!c2) return null;
    const rg = new Rng(0x51ee);
    const rnd = () => rg.next();
    for (let i = 0; i < 260; i++) {
      const x = rnd() * size, y = rnd() * size, r = 1 + rnd() * 2.2;
      c2.fillStyle = rnd() < 0.5 ? 'rgba(36,66,26,0.10)' : 'rgba(226,244,180,0.09)';
      c2.beginPath(); c2.arc(x, y, r, 0, Math.PI * 2); c2.fill();
      if (x < 4) { c2.beginPath(); c2.arc(x + size, y, r, 0, Math.PI * 2); c2.fill(); }
      if (y < 4) { c2.beginPath(); c2.arc(x, y + size, r, 0, Math.PI * 2); c2.fill(); }
    }
    // 画面ピクセル基準で拡大：倍率が低いほど斑点を大きく
    const scale = clamp(1 / bucket, 1, 2.4);
    const out = document.createElement('canvas');
    out.width = out.height = Math.round(size * scale);
    const c3 = out.getContext('2d');
    if (!c3) return null;
    c3.imageSmoothingEnabled = true;
    c3.drawImage(cv, 0, 0, out.width, out.height);
    let pat = null;
    try { pat = this.ctx.createPattern(out, 'repeat'); } catch { return null; }
    this.patCache.set(id, pat);
    return pat;
  }

  // texture pattern cache (world-locked, zoom aware) — pre-scaled offscreen canvases
  pattern(key, zoom) {
    if (typeof Image === 'undefined' || typeof document === 'undefined') return null;
    const img = this.tex[key];
    if (!img) return null;
    const bucket = Math.round(clamp(zoom, 0.5, 2.2) * 4) / 4;   // 0.5 .. 2.25 in 0.25 steps
    const id = key + '|' + bucket;
    const cached = this.patCache.get(id);
    if (cached) return cached;

    const base = { grass: 0.46, rock: 0.40, dirt: 0.30, water: 0.42, path: 0.34, sand: 0.40 }[key] ?? 0.45;
    const size = Math.max(48, Math.round(512 * base * bucket));
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const c2 = cv.getContext('2d');
    if (!c2) return null;
    c2.imageSmoothingEnabled = true;
    c2.imageSmoothingQuality = 'high';
    try { c2.drawImage(img, 0, 0, size, size); } catch { return null; }
    let pat = null;
    try { pat = this.ctx.createPattern(cv, 'repeat'); } catch { return null; }
    this.patCache.set(id, pat);
    return pat;
  }

  loadTextures() {
    if (typeof Image === 'undefined') return;
    const srcs = {
      grass: 'art/tex-grass.jpg',
      rock: 'art/tex-rock.jpg',
      water: 'art/tex-water.jpg',
      dirt: 'art/tex-dirt.jpg',
      path: 'art/tex-path.jpg',
      sand: 'art/tex-sand.jpg',
    };
    for (const [k, src] of Object.entries(srcs)) {
      const img = new Image();
      img.onload = () => { this.tex[k] = img; this.patCache.clear(); };
      img.onerror = () => console.warn('texture load failed', src);
      img.src = src;
    }
  }

  _grainPattern(ctx) {
    if (this._grainPat) return this._grainPat;
    const n = 96;
    const cv = document.createElement('canvas');
    cv.width = cv.height = n;
    const c2 = cv.getContext('2d');
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * n, y = Math.random() * n;
      const a = 0.03 + Math.random() * 0.07;
      c2.fillStyle = Math.random() > 0.5 ? `rgba(255,255,235,${a})` : `rgba(40,60,20,${a})`;
      c2.fillRect(x, y, 1.5, 1.5);
    }
    try { this._grainPat = ctx.createPattern(cv, 'repeat'); } catch { this._grainPat = null; }
    return this._grainPat;
  }

  fillTile(x, y, col, grow = 1) {
    const ctx = this.ctx;
    const [sx, sy] = this.p3(x + 0.5, y + 0.5, 0);
    const z = this.cam.zoom;
    const hw = (TW / 2) * z * grow, hh = (TH / 2) * z * grow;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(sx, sy - hh);
    ctx.lineTo(sx + hw, sy);
    ctx.lineTo(sx, sy + hh);
    ctx.lineTo(sx - hw, sy);
    ctx.closePath();
    ctx.fill();
  }

  strokeTile(x, y, col, w = 1) {
    const ctx = this.ctx;
    const [sx, sy] = this.p3(x + 0.5, y + 0.5, 0);
    const z = this.cam.zoom;
    const hw = (TW / 2) * z, hh = (TH / 2) * z;
    ctx.strokeStyle = col; ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(sx, sy - hh);
    ctx.lineTo(sx + hw, sy);
    ctx.lineTo(sx, sy + hh);
    ctx.lineTo(sx - hw, sy);
    ctx.closePath();
    ctx.stroke();
  }

  strokeTileEdge(x, y, dx, dy) {
    const ctx = this.ctx;
    const z = this.cam.zoom;
    const hw = (TW / 2) * z, hh = (TH / 2) * z;
    // edge between (x,y) and (x+dx,y+dy)
    let ax, ay, bx, by;
    const cx = x + 0.5, cy = y + 0.5;
    if (dx === 1) { ax = cx + 0.5; ay = cy; bx = cx; by = cy + 0.5; }
    else if (dx === -1) { ax = cx - 0.5; ay = cy; bx = cx; by = cy - 0.5; }
    else if (dy === 1) { ax = cx; ay = cy + 0.5; bx = cx - 0.5; by = cy; }
    else { ax = cx; ay = cy - 0.5; bx = cx + 0.5; by = cy; }
    const [sx1, sy1] = this.p3(ax, ay, 0);
    const [sx2, sy2] = this.p3(bx, by, 0);
    ctx.beginPath();
    ctx.moveTo(sx1, sy1); ctx.lineTo(sx2, sy2);
    ctx.stroke();
  }

  // ────────────────────────────────────────────
  // trees / mountains
  // ────────────────────────────────────────────
  drawTree(x, y, v, variant, season, wind, night) {
    const ctx = this.ctx;
    const z = this.cam.zoom;
    const [sx, sy] = this.p3(x + 0.5 + v * 0.4 - 0.2, y + 0.5 + (v * 7 % 1) * 0.4 - 0.2, 0);
    const sway = Math.sin(this.t * 1.1 + x * 0.7 + y * 0.5) * 1.6 * z * wind;
    const spr = this._treeSprite(v, variant, season, z);
    ctx.drawImage(spr.cv, sx - spr.ax + sway * 0.6, sy - spr.ay, spr.w, spr.h);
  }

  // 木はスプライト化してキャッシュ（森が広くても軽い）
  _treeSprite(v, variant, season, z) {
    if (this.quality === 'low') {
      const key = `t|${variant % 3}|${season}|${z.toFixed(1)}|l`;
      let spr = this.treeCache.get(key);
      if (!spr) { spr = this._renderTree(v, variant, season, z); this.treeCache.set(key, spr); }
      return spr;
    }
    const key = `t|${variant % 3}|${season}|${z.toFixed(1)}|${Math.round(v * 8)}`;
    let spr = this.treeCache.get(key);
    if (!spr) {
      spr = this._renderTree(v, variant, season, z);
      if (this.treeCache.size > 420) this.treeCache.delete(this.treeCache.keys().next().value);
      this.treeCache.set(key, spr);
    }
    return spr;
  }

  _renderTree(v, variant, season, z) {
    const isConifer = variant % 3 === 2;
    const big = 0.85 + (v * 3 % 1) * 0.5;
    const h = (30 + v * 16) * z * big;
    const w = (13 + (v * 13 % 1) * 6) * z * big;
    const dpr = Math.min(typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1, 2);
    const cw = Math.ceil(w * 2.6 + 12);
    const ch = Math.ceil(h + 18 + w * 0.5);
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(cw * dpr); cv.height = Math.ceil(ch * dpr);
    const c = cv.getContext('2d');
    if (!c) return { cv, w: cw, h: ch, ax: cw / 2, ay: ch };
    c.scale(dpr, dpr);
    const sx = cw / 2, sy = ch;      // 地面の接地点

    // 接地影
    c.fillStyle = 'rgba(20,30,12,0.22)';
    c.beginPath(); c.ellipse(sx + w * 0.18, sy - w * 0.04, w * 0.95, w * 0.34, 0, 0, Math.PI * 2); c.fill();

    // 幹
    const trunkW = Math.max(1.6, 2.6 * z * big);
    c.fillStyle = '#5d4429';
    c.beginPath();
    c.moveTo(sx - trunkW, sy);
    c.lineTo(sx + trunkW, sy);
    c.lineTo(sx + trunkW * 0.62, sy - h * 0.42);
    c.lineTo(sx - trunkW * 0.62, sy - h * 0.42);
    c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,240,210,0.10)';
    c.fillRect(sx - trunkW * 0.7, sy - h * 0.4, trunkW * 0.6, h * 0.38);

    const base = FOREST_COL[variant % 2][season];
    const dark = shadeHex(base, 0.74);
    const light = shadeHex(base, 1.16);

    if (isConifer) {
      const tiers = 4;
      for (let i = 0; i < tiers; i++) {
        const t = i / tiers;
        const ly = sy - h * (0.22 + t * 0.62);
        const lw = w * (1.05 - t * 0.62);
        const lh = h * 0.26;
        c.fillStyle = dark;
        c.beginPath();
        c.moveTo(sx, ly - lh);
        c.lineTo(sx + lw, ly + lh * 0.35);
        c.lineTo(sx + lw * 0.1, ly + lh * 0.5);
        c.closePath(); c.fill();
        c.fillStyle = base;
        c.beginPath();
        c.moveTo(sx, ly - lh);
        c.lineTo(sx - lw, ly + lh * 0.35);
        c.lineTo(sx + lw * 0.1, ly + lh * 0.5);
        c.closePath(); c.fill();
        c.strokeStyle = 'rgba(255,255,220,0.16)';
        c.lineWidth = 1;
        c.beginPath(); c.moveTo(sx, ly - lh); c.lineTo(sx - lw, ly + lh * 0.35); c.stroke();
        if (season === 3) {
          c.fillStyle = 'rgba(248,252,255,0.82)';
          c.beginPath();
          c.moveTo(sx, ly - lh);
          c.lineTo(sx - lw * 0.55, ly - lh * 0.1);
          c.lineTo(sx + lw * 0.5, ly - lh * 0.2);
          c.closePath(); c.fill();
        }
      }
    } else {
      const cy = sy - h * 0.62;
      const blobs = [
        [0, 0, w * 1.0],
        [-w * 0.62, w * 0.22, w * 0.66],
        [w * 0.6, w * 0.2, w * 0.68],
        [-w * 0.28, -w * 0.5, w * 0.62],
        [w * 0.3, -w * 0.46, w * 0.6],
      ];
      c.fillStyle = dark;
      for (const [bx, by, br] of blobs) {
        c.beginPath(); c.arc(sx + bx, cy + by + br * 0.16, br, 0, Math.PI * 2); c.fill();
      }
      for (let i = 0; i < blobs.length; i++) {
        const [bx, by, br] = blobs[i];
        c.fillStyle = i % 2 ? base : shadeHex(base, 0.94);
        c.beginPath(); c.arc(sx + bx - br * 0.1, cy + by - br * 0.16, br * 0.9, 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = light;
      c.globalAlpha = 0.5;
      c.beginPath(); c.arc(sx - w * 0.3, cy - w * 0.42, w * 0.34, 0, Math.PI * 2); c.fill();
      c.globalAlpha = 1;
      if (season === 0 && variant % 4 === 0) {
        c.fillStyle = 'rgba(255,196,216,0.5)';
        for (let i = 0; i < 4; i++) {
          c.beginPath();
          c.arc(sx + ((i * 37) % 10 - 5) * z, cy + ((i * 53) % 9 - 4) * z, w * 0.2, 0, Math.PI * 2);
          c.fill();
        }
      }
      if (season === 3) {
        c.fillStyle = 'rgba(250,253,255,0.72)';
        for (let i = 0; i < 3; i++) {
          const [bx, by, br] = blobs[i];
          c.beginPath();
          c.ellipse(sx + bx, cy + by - br * 0.42, br * 0.62, br * 0.24, 0, 0, Math.PI * 2);
          c.fill();
        }
      }
    }
    return { cv, w: cw, h: ch, ax: cw / 2, ay: ch };
  }

  drawMountain(x, y, elev, variant, season, night) {
    const ctx = this.ctx;
    const z = this.cam.zoom;
    const [sx, sy] = this.p3(x + 0.5, y + 0.5, 0);
    const h = (24 + elev * 34) * z;
    const w = (48 + (variant % 4) * 8) * z;
    const sk = 0.92 + ((variant * 37) % 100) / 100 * 0.18;   // silhouette asymmetry

    // cast shadow
    ctx.fillStyle = 'rgba(30,34,40,0.18)';
    ctx.beginPath();
    ctx.ellipse(sx + w * 0.35, sy + w * 0.06, w * 0.95, w * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

    // silhouette: craggy profile built from both sides
    const left = [
      [-w, 0], [-w * 0.78, -h * 0.26], [-w * 0.52, -h * 0.34],
      [-w * 0.34 * sk, -h * 0.66], [-w * 0.12, -h * 0.8], [0, -h],
    ];
    const right = [
      [w * 0.16, -h * 0.72], [w * 0.34, -h * 0.6], [w * 0.5 * sk, -h * 0.32],
      [w * 0.82, -h * 0.18], [w, 0],
    ];
    const pts = left.concat(right).map(([dx, dy]) => [sx + dx, sy + dy]);

    // lit (left) and shadowed (right) halves
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    const grad = ctx.createLinearGradient(sx - w, sy - h, sx + w, sy);
    grad.addColorStop(0, shadeHex(MOUNT_COL, 1.18));
    grad.addColorStop(0.45, MOUNT_COL);
    grad.addColorStop(1, shadeHex(MOUNT_COL, 0.7));
    ctx.fillStyle = grad;
    ctx.fill();

    // shadow-side facet for form
    ctx.beginPath();
    ctx.moveTo(sx, sy - h);
    ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    ctx.lineTo(sx + w * 0.1, sy + 2);
    ctx.closePath();
    ctx.fillStyle = 'rgba(38,44,52,0.28)';
    ctx.fill();

    // rock striations
    if (this.quality !== 'low') {
      ctx.strokeStyle = 'rgba(40,44,50,0.22)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 4; i++) {
        const t = i / 5;
        const yy = sy - h * t * 0.9;
        const halfW = w * (1 - t) * 0.85;
        ctx.beginPath();
        ctx.moveTo(sx - halfW, yy + h * 0.02);
        ctx.lineTo(sx + halfW * 0.9, yy - h * 0.01);
        ctx.stroke();
      }
    }

    // snow cap: winter always, otherwise only for high peaks
    const snowy = season === 3 || elev > 0.86;
    if (snowy) {
      const capH = h * (season === 3 ? 0.42 : 0.26);
      ctx.beginPath();
      ctx.moveTo(sx, sy - h);
      ctx.lineTo(sx + w * 0.3, sy - h + capH * 0.85);
      ctx.lineTo(sx + w * 0.14, sy - h + capH * 0.66);
      ctx.lineTo(sx - w * 0.02, sy - h + capH * 0.92);
      ctx.lineTo(sx - w * 0.2, sy - h + capH * 0.6);
      ctx.lineTo(sx - w * 0.34, sy - h + capH * 0.8);
      ctx.closePath();
      ctx.fillStyle = season === 3 ? '#f4f8fb' : 'rgba(246,250,253,0.92)';
      ctx.fill();
      ctx.fillStyle = 'rgba(180,200,220,0.5)';
      ctx.beginPath();
      ctx.moveTo(sx, sy - h);
      ctx.lineTo(sx + w * 0.3, sy - h + capH * 0.85);
      ctx.lineTo(sx + w * 0.1, sy - h + capH * 0.5);
      ctx.closePath(); ctx.fill();
    }

    // grassy / rocky foot blend
    ctx.fillStyle = season === 3 ? 'rgba(226,234,232,0.5)' : 'rgba(96,110,86,0.45)';
    ctx.beginPath();
    ctx.ellipse(sx, sy + 1, w * 0.95, w * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // ────────────────────────────────────────────
  // generic 3D building renderer
  // ────────────────────────────────────────────
  // world-space convex hull (screen px) — used for soft cast shadows
  hull(pts) {
    if (pts.length < 3) return pts;
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [];
    for (const q of p) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
      lower.push(q);
    }
    const upper = [];
    for (let i = p.length - 1; i >= 0; i--) {
      const q = p[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
      upper.push(q);
    }
    upper.pop(); lower.pop();
    return lower.concat(upper);
  }

  fillPoly(pts, fill, stroke, lw = 1) {
    const ctx = this.ctx;
    if (!pts.length) return;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  }

  // round tower with conical roof
  drawTurret(wx, wy, rad, hPx, wallCol, roofCol, opts = {}) {
    const ctx = this.ctx;
    const z = this.cam.zoom;
    const [sx, sy] = this.p3(wx, wy, 0);
    const rx = rad * (TW / 2) * z;
    const ry = rad * (TH / 2) * z;
    const h = hPx * z;
    // shadow
    ctx.fillStyle = 'rgba(22,18,10,0.20)';
    ctx.beginPath(); ctx.ellipse(sx + rx * 0.5, sy + ry * 0.3, rx * 1.2, ry * 0.9, 0, 0, Math.PI * 2); ctx.fill();
    // body
    const g = ctx.createLinearGradient(sx - rx, 0, sx + rx, 0);
    g.addColorStop(0, shadeHex(wallCol, 0.82));
    g.addColorStop(0.35, shadeHex(wallCol, 1.12));
    g.addColorStop(1, shadeHex(wallCol, 0.7));
    ctx.fillStyle = g;
    ctx.fillRect(sx - rx, sy - h, rx * 2, h);
    ctx.beginPath(); ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI); ctx.fill();
    // stone courses
    if (this.quality !== 'low') {
      ctx.strokeStyle = 'rgba(60,52,40,0.16)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 6; i++) {
        const yy = sy - (h * i) / 6;
        ctx.beginPath(); ctx.moveTo(sx - rx, yy); ctx.lineTo(sx + rx, yy); ctx.stroke();
      }
    }
    // windows
    ctx.fillStyle = opts.night ? '#ffd97a' : '#5e7285';
    for (let i = 0; i < 2; i++) {
      ctx.fillRect(sx - rx * 0.25, sy - h * (0.45 + i * 0.3), rx * 0.5, h * 0.12);
    }
    // crenellations or conical roof
    if (opts.cone !== false) {
      const roofR = rx * 1.22;
      const apexH = roofR * 1.55;
      const topY = sy - h;
      // base rim (dark underside of the eaves)
      ctx.fillStyle = 'rgba(30,24,14,0.35)';
      ctx.beginPath(); ctx.ellipse(sx, topY + ry * 0.15, roofR, ry * 0.95, 0, 0, Math.PI * 2); ctx.fill();
      // cone silhouette
      ctx.beginPath();
      ctx.moveTo(sx - roofR, topY);
      ctx.lineTo(sx, topY - apexH);
      ctx.lineTo(sx + roofR, topY);
      ctx.ellipse(sx, topY, roofR, ry * 0.95, 0, 0, Math.PI);
      ctx.closePath();
      const gcone = ctx.createLinearGradient(sx - roofR, topY - apexH, sx + roofR, topY);
      gcone.addColorStop(0, shadeHex(roofCol, 1.18));
      gcone.addColorStop(0.45, roofCol);
      gcone.addColorStop(1, shadeHex(roofCol, 0.66));
      ctx.fillStyle = gcone;
      ctx.fill();
      // shingle bands
      if (this.quality !== 'low') {
        ctx.strokeStyle = 'rgba(20,14,8,0.18)';
        ctx.lineWidth = 1;
        for (let i = 1; i <= 3; i++) {
          const t = i / 4;
          const rr = roofR * t;
          ctx.beginPath();
          ctx.ellipse(sx, topY - apexH * (1 - t) + ry * 0.2 * t, rr, ry * 0.95 * t, 0, 0, Math.PI);
          ctx.stroke();
        }
      }
      // highlight along the lit edge
      ctx.strokeStyle = 'rgba(255,255,235,0.25)';
      ctx.beginPath(); ctx.moveTo(sx - roofR * 0.98, topY); ctx.lineTo(sx, topY - apexH); ctx.stroke();
      if (opts.flag) {
        const wave = Math.sin(this.t * 3 + wx) * 2 * z;
        const fy = topY - apexH;
        ctx.strokeStyle = '#4a3520'; ctx.lineWidth = 1.4 * z;
        ctx.beginPath(); ctx.moveTo(sx, fy); ctx.lineTo(sx, fy - 13 * z); ctx.stroke();
        ctx.fillStyle = opts.flagColor || '#c23a2a';
        ctx.beginPath();
        ctx.moveTo(sx, fy - 13 * z);
        ctx.quadraticCurveTo(sx + 6 * z, fy - 11 * z + wave, sx + 12 * z, fy - 10 * z + wave);
        ctx.lineTo(sx + 12 * z, fy - 5 * z + wave);
        ctx.quadraticCurveTo(sx + 6 * z, fy - 5 * z + wave, sx, fy - 6 * z);
        ctx.closePath(); ctx.fill();
        ctx.lineWidth = 1;
      }
    } else {
      // merlons around the top rim
      const count = 7;
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const bx = sx - rx * 0.92 + rx * 1.84 * t;
        const yy = sy - h + Math.sin(t * Math.PI) * ry * 0.9;
        ctx.fillStyle = i % 2 ? shadeHex(wallCol, 1.08) : shadeHex(wallCol, 0.92);
        ctx.fillRect(bx - rx * 0.1, yy - 5 * z, rx * 0.2, 5 * z);
      }
    }
  }

  // battlement merlons along the visible top edges of a box
  drawMerlons(x, y, w, h, topZ, col) {
    const ctx = this.ctx;
    const z = this.cam.zoom;
    const edges = [
      { a: [x, y + h], b: [x + w, y + h], n: [0, 1] },
      { a: [x + w, y], b: [x + w, y + h], n: [1, 0] },
    ];
    for (const e of edges) {
      const [rnx, rny] = this.cam._rot(e.n[0], e.n[1]);
      if (rnx + rny <= 0) continue;
      const len = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
      const count = Math.max(2, Math.round(len / 0.34));
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const wx = lerp(e.a[0], e.b[0], t), wy = lerp(e.a[1], e.b[1], t);
        const [px, py] = this.p3(wx, wy, topZ);
        const s2 = 2.2 * z;
        ctx.fillStyle = i % 2 ? shadeHex(col, 1.02) : shadeHex(col, 0.88);
        ctx.fillRect(px - s2, py - 5 * z, s2 * 2, 5 * z);
      }
    }
  }

  // soft projected shadow on the ground
  drawShadow(x, y, w, h, heightPx, alpha = 0.2) {
    const ctx = this.ctx;
    const z = this.cam.zoom;
    const off = heightPx * 0.42;                 // px offset of shadow
    const dxs = off * 0.62, dys = off * 0.46;    // sun from upper-left
    const base = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(c => this.p3(c[0], c[1], 0));
    const moved = base.map(p => [p[0] + dxs, p[1] + dys]);
    const hull = this.hull(base.concat(moved));
    ctx.save();
    ctx.filter = 'none';
    const g = ctx.createLinearGradient(
      base[0][0], base[0][1], base[0][0] + dxs * 1.6, base[0][1] + dys * 1.6);
    g.addColorStop(0, `rgba(24,18,10,${alpha})`);
    g.addColorStop(1, `rgba(24,18,10,${alpha * 0.35})`);
    this.fillPoly(hull, g);
    ctx.restore();
  }

  // 建物の本体（壁・屋根・影）をオフスクリーンに焼いてキャッシュ → 大量の建物でも軽い
  drawBuildingCached(state, b, season, night, wind) {
    if (this.quality === 'low' || !b.built) {
      this.drawBuilding(state, b, season, night, wind);
      return;
    }
    const def = BUILDINGS[b.type];
    if ((ART[b.type]?.h ?? 20) <= 4) {   // fields / parks: cheap plots, no cache
      this.drawBuilding(state, b, season, night, wind);
      return;
    }
    const [w, h] = def.size;
    const z = this.cam.zoom;
    const nq = Math.round(clamp(night, 0, 1) * 5) / 5;
    const key = `${b.type}|${state.age}|${b.level || 1}|${season}|${nq}|${z.toFixed(2)}|${(b.hp || 100) < 60 ? 1 : 0}|${b.id % 5}`;
    let spr = this.buildingCache.get(key);
    if (!spr) {
      this._spriteBuilds = (this._spriteBuilds || 0) + 1;
      spr = this._buildSprite(state, b, season, night, wind, z);
      if (this.buildingCache.size > 260) {
        const first = this.buildingCache.keys().next().value;
        this.buildingCache.delete(first);
      }
      this.buildingCache.set(key, spr);
    }
    const [px, py] = this.p3(b.x + w / 2, b.y + h / 2, 0);
    this.ctx.drawImage(spr.cv, px - spr.cw / 2, py - spr.ch / 2, spr.cw, spr.ch);

    // 動く演出（煙・風車・旗・作物など）はキャッシュの上に描く
    const era = Math.max(state.age, def.era || 0);
    const art = buildingArt(b.type, era, b.level || 1);
    this.drawBuildingExtras(state, b, def, art, this.cam.zoom, season, night, wind, era);
  }

  _buildSprite(state, b, season, night, wind, z) {
    const def = BUILDINGS[b.type];
    const [w, h] = def.size;
    const era = Math.max(state.age, def.era || 0);
    const level = b.level || 1;
    const art = buildingArt(b.type, era, level);
    const ws = WALL_STYLE[def.cat];
    if (ws) art.wall = mixHex(art.wall, ws, 0.45);
    const seed = (b.id * 2654435761) >>> 0;
    const tintA = ['#cbb79c', '#c2b39c', '#d2c6b0', '#c7b195', '#b9a891'][seed % 5];
    art.wall = mixHex(art.wall, tintA, 0.34);
    art.roofCol = shadeHex(art.roofCol, 0.92 + ((seed >> 5) % 100) / 100 * 0.16);

    const dpr = Math.min(typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1, 2);
    const cw = Math.ceil(((w + h) * (TW / 2) + 30) * z);
    const ch = Math.ceil(((w + h) * (TH / 2) + (art.h + art.roofH) * 2 + 34) * z);
    const cv = document.createElement('canvas');
    cv.width = Math.max(8, Math.ceil(cw * dpr));
    cv.height = Math.max(8, Math.ceil(ch * dpr));
    const c2 = cv.getContext('2d');
    c2.scale(dpr, dpr);

    // 一時的に描画先を差し替えて本体だけ焼く
    const oldCtx = this.ctx, oldVW = this.vw, oldVH = this.vh;
    const cam = this.cam;
    const ofx = cam.fx, ofy = cam.fy, ovw = cam.vw, ovh = cam.vh;
    this.ctx = c2; this.vw = cw; this.vh = ch;
    cam.vw = cw; cam.vh = ch;
    cam.fx = b.x + w / 2; cam.fy = b.y + h / 2;
    try {
      this._drawBuildingBody(state, b, season, night, wind, era, art, true);
      this._buildingSignatures(state, b, def, art, z, night, season);
    } catch (e) { console.warn('sprite error', b.type, e); }
    this.ctx = oldCtx; this.vw = oldVW; this.vh = oldVH;
    cam.fx = ofx; cam.fy = ofy; cam.vw = ovw; cam.vh = ovh;
    return { cv, cw, ch };
  }

  drawBuilding(state, b, season, night, wind) {
    const ctx = this.ctx;
    const def = BUILDINGS[b.type];
    const z = this.cam.zoom;
    const [w, h] = def.size;
    const x = b.x, y = b.y;

    // construction site
    if (!b.built) {
      this.drawConstruction(x, y, w, h, b.progress || 0, def);
      return;
    }

    const level = b.level || 1;
    const era = Math.max(state.age, def.era || 0);
    const art = buildingArt(b.type, era, level);
    const ws = WALL_STYLE[def.cat];
    if (ws) art.wall = mixHex(art.wall, ws, 0.45);
    // 建物ごとの微妙な色ゆらぎ（同じ型が並んでも単調にならない）
    const seed = (b.id * 2654435761) >>> 0;
    const tintA = ['#cbb79c', '#c2b39c', '#d2c6b0', '#c7b195', '#b9a891'][seed % 5];
    art.wall = mixHex(art.wall, tintA, 0.34);
    art.roofCol = shadeHex(art.roofCol, 0.92 + ((seed >> 5) % 100) / 100 * 0.16);
    const isGround = art.h <= 4;         // fields, parks, plazas: no walls

    // ── ground-level plots (fields / parks / plazas) ──
    if (isGround) {
      this.drawPlot(state, b, def, art, season, night, wind);
      return;
    }

    const H = art.h;
    const x1 = x + w, y1 = y + h;

    // packed-earth base so the building sits in the ground
    const padE = 0.12;
    const pad = [[x - padE, y - padE], [x + w + padE, y - padE], [x + w + padE, y + h + padE], [x - padE, y + h + padE]]
      .map(c => this.p3(c[0], c[1], 0));
    this.fillPoly(pad, 'rgba(120,102,74,0.22)');

    this._drawBuildingBody(state, b, season, night, wind, era, art, true);

    // extras
    this.drawBuildingExtras(state, b, def, art, z, season, night, wind, era);
    this._buildingSignatures(state, b, def, art, z, night, season);
  }

  _drawBuildingBody(state, b, season, night, wind, era, art, withPad) {
    const ctx = this.ctx;
    const z = this.cam.zoom;
    const def = BUILDINGS[b.type];
    const [w, h] = def.size;
    const x = b.x, y = b.y;
    const H = art.h;
    const x1 = x + w, y1 = y + h;

    if (withPad) {
      const padE = 0.12;
      const pad = [[x - padE, y - padE], [x + w + padE, y - padE], [x + w + padE, y + h + padE], [x - padE, y + h + padE]]
        .map(c => this.p3(c[0], c[1], 0));
      this.fillPoly(pad, 'rgba(120,102,74,0.22)');
    }

    // cast shadow
    this.drawShadow(x, y, w, h, (H + art.roofH) * z * 0.9, 0.26);

    // ── walls ──
    const corners = [[x, y], [x1, y], [x1, y1], [x, y1]];
    const normals = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    const faces = [];
    for (let i = 0; i < 4; i++) {
      const a = corners[i], c = corners[(i + 1) % 4];
      const [rnx, rny] = this.cam._rot(normals[i][0], normals[i][1]);
      faces.push({ i, a, c, rnx, rny, vis: rnx + rny > 0, depth: rnx + rny });
    }
    faces.sort((p, q) => p.depth - q.depth);

    for (const f of faces) {
      const p0 = this.p3(f.a[0], f.a[1], 0);
      const p1 = this.p3(f.c[0], f.c[1], 0);
      const p2 = this.p3(f.c[0], f.c[1], H);
      const p3t = this.p3(f.a[0], f.a[1], H);
      const shade = f.vis ? (0.98 + 0.13 * f.rnx - 0.17 * f.rny) : 0.74;
      const wallCol = shadeHex(art.wall, shade);

      // base fill
      this.fillPoly([p0, p1, p2, p3t], wallCol);
      // vertical ambient gradient
      if (this.quality !== 'low') {
        const g = ctx.createLinearGradient(0, p0[1], 0, p3t[1]);
        g.addColorStop(0, 'rgba(30,22,12,0.20)');
        g.addColorStop(0.55, 'rgba(30,22,12,0.02)');
        g.addColorStop(1, 'rgba(255,246,225,0.09)');
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]);
        ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3t[0], p3t[1]);
        ctx.closePath(); ctx.clip();
        ctx.fillStyle = g;
        ctx.fillRect(Math.min(p0[0], p3t[0]) - 4, p3t[1] - 4, Math.abs(p1[0] - p0[0]) + 12, Math.abs(p0[1] - p3t[1]) + 12);
        ctx.restore();
      }
      // stone plinth
      const plinth = 0.16;
      const b0 = p0, b1 = p1;
      const t1 = [lerp(p0[0], p3t[0], plinth), lerp(p0[1], p3t[1], plinth)];
      const t2 = [lerp(p1[0], p2[0], plinth), lerp(p1[1], p2[1], plinth)];
      this.fillPoly([b0, b1, t2, t1], shadeHex('#8f8878', f.vis ? shade : 0.74));

      if (f.vis) {
        // half-timber framing
        if (this.quality !== 'low' && art.timber !== 0) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]);
          ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3t[0], p3t[1]);
          ctx.closePath(); ctx.clip();
          ctx.strokeStyle = `rgba(74,52,30,${art.timber === 2 ? 0.5 : 0.34})`;
          ctx.lineWidth = Math.max(1, 1.6 * z);
          const beamT = [0.42, 0.72];
          for (const t of beamT) {
            const ax = lerp(p0[0], p3t[0], t), ay = lerp(p0[1], p3t[1], t);
            const bx2 = lerp(p1[0], p2[0], t), by2 = lerp(p1[1], p2[1], t);
            ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx2, by2); ctx.stroke();
          }
          const studs = Math.max(2, Math.round(w));
          for (let i = 1; i < studs; i++) {
            const t = i / studs;
            const ax = lerp(p0[0], p1[0], t), ay = lerp(p0[1], p1[1], t);
            const bx2 = lerp(p3t[0], p2[0], t), by2 = lerp(p3t[1], p2[1], t);
            ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx2, by2); ctx.stroke();
          }
          ctx.restore();
        }
        this.drawWindowsOnFace({ p0, p1, p2, p3: p3t }, art, z, night, b);
        ctx.strokeStyle = 'rgba(40,30,18,0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]);
        ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3t[0], p3t[1]);
        ctx.closePath(); ctx.stroke();
      }
    }

    // door on the front-most face
    const front = faces[faces.length - 1];
    this.drawDoor(front, art, z, night);

    // roof
    this.drawRoof(x, y, w, h, art, z, season, wind, b);

  }

  // ── signature silhouettes for landmark buildings ──
  _buildingSignatures(state, b, def, art, z, night, season) {
    const ctx = this.ctx;
    const x = b.x, y = b.y, w = def.size[0], h = def.size[1];
    const H = art.h;
    const nightOn = night > 0.25;
    const flagC = state.config.color;
    if (b.type === 'castle') {
      this.drawTurret(x - 0.05, y - 0.05, 0.42, H * 0.85, art.wall, shadeHex(art.roofCol, 0.9), { flag: true, flagColor: flagC, night: nightOn });
      this.drawTurret(x + w + 0.05, y - 0.05, 0.42, H * 0.85, art.wall, shadeHex(art.roofCol, 0.9), { flag: true, flagColor: flagC, night: nightOn });
      this.drawTurret(x - 0.05, y + h + 0.05, 0.42, H * 0.95, art.wall, art.roofCol, { flag: true, flagColor: flagC, night: nightOn });
      this.drawTurret(x + w + 0.05, y + h + 0.05, 0.42, H * 0.95, art.wall, art.roofCol, { flag: true, flagColor: flagC, night: nightOn });
      this.drawTurret(x + w / 2, y + h / 2, 0.55, H * 1.5, shadeHex(art.wall, 1.03), art.roofCol, { flag: true, flagColor: flagC, night: nightOn });
      this.drawMerlons(x, y, w, h, H + 2, art.wall);
    } else if (b.type === 'keep') {
      this.drawTurret(x + w / 2, y + h / 2, 0.5, H * 1.35, art.wall, art.roofCol, { flag: true, flagColor: flagC, night: nightOn });
      this.drawTurret(x + 0.1, y + h + 0.1, 0.34, H * 0.8, art.wall, art.roofCol, { night: nightOn });
      this.drawMerlons(x, y, w, h, H + 2, art.wall);
    } else if (b.type === 'gate') {
      this.drawTurret(x + 0.15, y + h + 0.1, 0.34, H * 1.25, art.wall, art.roofCol, { flag: true, flagColor: flagC, night: nightOn });
      this.drawTurret(x + w - 0.15, y + h + 0.1, 0.34, H * 1.25, art.wall, art.roofCol, { flag: true, flagColor: flagC, night: nightOn });
    } else if (b.type === 'tower') {
      this.drawTurret(x + w / 2, y + h / 2, 0.42, H * 1.7, art.wall, art.roofCol, { flag: true, flagColor: flagC, night: nightOn });
    } else if (b.type === 'wall') {
      this.drawMerlons(x, y, w, h, H + 1, art.wall);
    } else if (b.type === 'church' || b.type === 'cathedral') {
      const spireH = b.type === 'cathedral' ? H * 2.2 : H * 1.5;
      // bell tower body
      const bw = 0.34;
      const [bx, by] = this.p3(x + w * 0.5, y + h * 0.22, 0);
      const rx2 = bw * (TW / 2) * z, ry2 = bw * (TH / 2) * z;
      ctx.fillStyle = shadeHex(art.wall, 1.02);
      ctx.fillRect(bx - rx2, by - spireH * 0.62, rx2 * 2, spireH * 0.62);
      ctx.fillStyle = shadeHex(art.wall, 0.82);
      ctx.fillRect(bx - rx2, by - spireH * 0.62, rx2 * 0.5, spireH * 0.62);
      // belfry openings
      ctx.fillStyle = nightOn ? '#ffd97a' : '#4a4038';
      ctx.fillRect(bx - rx2 * 0.4, by - spireH * 0.55, rx2 * 0.8, spireH * 0.12);
      // spire
      ctx.fillStyle = shadeHex(art.roofCol, 0.85);
      ctx.beginPath();
      ctx.moveTo(bx, by - spireH);
      ctx.lineTo(bx + rx2 * 1.05, by - spireH * 0.62);
      ctx.lineTo(bx - rx2 * 1.05, by - spireH * 0.62);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = shadeHex(art.roofCol, 1.1);
      ctx.beginPath();
      ctx.moveTo(bx, by - spireH);
      ctx.lineTo(bx - rx2 * 1.05, by - spireH * 0.62);
      ctx.lineTo(bx, by - spireH * 0.6);
      ctx.closePath(); ctx.fill();
      // cross
      ctx.strokeStyle = '#e8c86a';
      ctx.lineWidth = 2 * z;
      ctx.beginPath();
      ctx.moveTo(bx, by - spireH - 9 * z); ctx.lineTo(bx, by - spireH + 1);
      ctx.moveTo(bx - 4 * z, by - spireH - 6 * z); ctx.lineTo(bx + 4 * z, by - spireH - 6 * z);
      ctx.stroke();
      ctx.lineWidth = 1;
    } else if (b.type === 'windmill') {
      // (sails drawn in extras)
    }

    // night activity glow
    if (night > 0.3 && def.jobs > 0 && b.jobs > 0) {
      const [cx, cy] = this.p3(x + w / 2, y + h / 2, H * 0.4);
      ctx.fillStyle = `rgba(255,210,120,${0.12 * night})`;
      ctx.beginPath(); ctx.arc(cx, cy, 26 * z, 0, Math.PI * 2); ctx.fill();
    }
  }

  // fields / parks / plazas — flat textured plots
  drawPlot(state, b, def, art, season, night, wind) {
    const ctx = this.ctx;
    const z = this.cam.zoom;
    const [w, h] = def.size;
    const x = b.x, y = b.y;
    const isField = def.cat === 'food' && (b.type.includes('field') || ['wheat_f', 'veg_f', 'orchard', 'ranch'].includes(b.type));
    // soil base
    const soil = season === 3 ? '#8d8674' : shadeHex(art.wall, 1.0);
    this.fillPoly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(c => this.p3(c[0], c[1], 0)), soil);
    if (this.quality === 'low') return;

    if (isField) {
      const rows = Math.max(3, Math.round(h * 4));
      const cropCol = season === 3 ? '#b9b19a'
        : b.type === 'veg_f' ? (season === 1 ? '#4e9a34' : '#5aa83c')
          : b.type === 'orchard' ? '#4c8a34'
            : season === 2 ? '#d9b13a' : season === 0 ? '#8fbf4a' : '#d8c445';
      const lw = Math.max(1, 1.5 * z);
      ctx.lineWidth = lw;
      for (let i = 0; i < rows; i++) {
        const t = (i + 0.5) / rows;
        const a = this.p3(x + 0.08, y + h * t, 0.1);
        const c = this.p3(x + w - 0.08, y + h * t, 0.1);
        // furrow shadow
        ctx.strokeStyle = 'rgba(58,42,22,0.34)';
        ctx.beginPath(); ctx.moveTo(a[0], a[1] + lw); ctx.lineTo(c[0], c[1] + lw); ctx.stroke();
        // crop row
        ctx.strokeStyle = i % 2 ? cropCol : shadeHex(cropCol, 0.88);
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(c[0], c[1]); ctx.stroke();
      }
      // border fence / ridge
      const pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(c => this.p3(c[0], c[1], 0));
      this.fillPoly(pts, null, 'rgba(60,44,24,0.5)', 1.4);
      // corner posts
      ctx.fillStyle = '#7a5a34';
      for (const c of [[x + 0.06, y + 0.06], [x + w - 0.06, y + 0.06], [x + w - 0.06, y + h - 0.06], [x + 0.06, y + h - 0.06]]) {
        const [px, py] = this.p3(c[0], c[1], 0);
        ctx.fillRect(px - 1.2 * z, py - 6 * z, 2.4 * z, 6 * z);
      }
    } else if (b.type === 'park') {
      // lawn with flower dots and a path
      const lawn = season === 3 ? 'rgba(235,240,245,0.55)' : season === 2 ? 'rgba(140,160,70,0.35)' : 'rgba(90,160,70,0.35)';
      this.fillPoly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(c => this.p3(c[0], c[1], 0)), lawn);
      for (let i = 0; i < 10; i++) {
        const px = x + 0.15 + ((i * 37) % 100) / 100 * (w - 0.3);
        const py = y + 0.15 + ((i * 61) % 100) / 100 * (h - 0.3);
        const [sx, sy] = this.p3(px, py, 0.1);
        ctx.fillStyle = ['#e8697a', '#f0d05a', '#e8e8f0', '#c06ae0'][i % 4];
        ctx.beginPath(); ctx.arc(sx, sy, 1.7 * z, 0, Math.PI * 2); ctx.fill();
      }
      // benches
      for (let i = 0; i < 2; i++) {
        const [sx, sy] = this.p3(x + 0.5 + i * 0.9, y + h - 0.3, 0);
        ctx.fillStyle = '#8a5a34';
        ctx.fillRect(sx - 4 * z, sy - 5 * z, 8 * z, 3 * z);
      }
    } else {
      // plaza / fountain base — cobbles
      const pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(c => this.p3(c[0], c[1], 0));
      this.fillPoly(pts, null, 'rgba(90,84,74,0.5)', 1.4);
      ctx.strokeStyle = 'rgba(120,112,100,0.28)';
      ctx.lineWidth = 1;
      for (let iy = 0; iy < h + 2; iy++) {
        const a = this.p3(x, y + iy * 0.5, 0.1);
        const c = this.p3(x + w, y + iy * 0.5, 0.1);
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(c[0], c[1]); ctx.stroke();
      }
      for (let ix = 0; ix < w + 2; ix++) {
        const a = this.p3(x + ix * 0.5, y, 0.1);
        const c = this.p3(x + ix * 0.5, y + h, 0.1);
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(c[0], c[1]); ctx.stroke();
      }
      // fountain water disc
      if (b.type === 'fountain') {
        const [cx, cy] = this.p3(x + w / 2, y + h / 2, 0.2);
        ctx.fillStyle = '#9fc4d8';
        ctx.beginPath(); ctx.ellipse(cx, cy, 10 * z, 5 * z, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.beginPath(); ctx.ellipse(cx, cy, 10 * z, 5 * z, 0, 0, Math.PI * 2); ctx.stroke();
      }
    }
    this.drawBuildingExtras(state, b, def, art, z, season, night, wind, state.age);
  }

  drawWindowsOnFace(q, art, z, night, b) {
    if (!art.windows) return;
    const ctx = this.ctx;
    const n = art.winN || 2;
    const [x0, y0] = [q.p0[0], q.p0[1]];
    const [x1, y1] = [q.p1[0], q.p1[1]];
    const ww = 6 * z, wh = 8 * z;
    for (let i = 0; i < n; i++) {
      const t = (i + 1) / (n + 1);
      const bx = lerp(x0, x1, t);
      const by = lerp(y0, y1, t);
      const tx = lerp(q.p3[0], q.p2[0], t);
      const ty = lerp(q.p3[1], q.p2[1], t);
      for (const frac of (art.h > 26 ? [0.34, 0.62] : [0.44])) {
        const wx = lerp(bx, tx, frac);
        const wy = lerp(by, ty, frac);
        // frame
        ctx.fillStyle = 'rgba(58,42,26,0.9)';
        ctx.fillRect(wx - ww / 2 - 1, wy - wh / 2 - 1, ww + 2, wh + 2);
        // pane
        ctx.fillStyle = night > 0.25
          ? `rgba(255,214,120,${0.72 + 0.1 * Math.sin(this.t * 3 + i)})`
          : '#8fc6de';
        ctx.fillRect(wx - ww / 2, wy - wh / 2, ww, wh);
        // mullion
        ctx.strokeStyle = 'rgba(40,30,18,0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(wx, wy - wh / 2); ctx.lineTo(wx, wy + wh / 2);
        ctx.moveTo(wx - ww / 2, wy); ctx.lineTo(wx + ww / 2, wy);
        ctx.stroke();
      }
    }
  }

  drawDoor(face, art, z, night) {
    const ctx = this.ctx;
    if (!face) return;
    const q = face;
    const t = 0.5;
    const bx = lerp(q.a[0], q.c[0], t), by = lerp(q.a[1], q.c[1], t);
    const [dx, dy] = this.p3(bx, by, 0);
    const dw = 10 * z, dh = 15 * z;
    // door frame
    ctx.fillStyle = shadeHex(art.wall, 0.7);
    ctx.fillRect(dx - dw / 2 - 1.5 * z, dy - dh - 1.5 * z, dw + 3 * z, dh + 1.5 * z);
    // arch top
    ctx.beginPath();
    ctx.arc(dx, dy - dh, dw / 2, Math.PI, 0);
    ctx.fill();
    // door leaf
    ctx.fillStyle = art.doorCol || '#5e3d1f';
    ctx.fillRect(dx - dw / 2, dy - dh, dw, dh);
    ctx.beginPath(); ctx.arc(dx, dy - dh, dw / 2, Math.PI, 0); ctx.fill();
    // planks
    ctx.strokeStyle = 'rgba(30,18,8,0.4)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 3; i++) {
      const px = dx - dw / 2 + (dw * i) / 3;
      ctx.beginPath(); ctx.moveTo(px, dy - dh); ctx.lineTo(px, dy); ctx.stroke();
    }
    // handle
    ctx.fillStyle = '#e8c86a';
    ctx.beginPath(); ctx.arc(dx + dw * 0.28, dy - dh * 0.42, 1.5 * z, 0, Math.PI * 2); ctx.fill();
    // step
    ctx.fillStyle = 'rgba(80,74,64,0.85)';
    ctx.beginPath();
    ctx.ellipse(dx, dy + 1, dw * 0.75, 3 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    // warm spill at night
    if (night > 0.25) {
      const g = ctx.createRadialGradient(dx, dy - dh * 0.2, 1, dx, dy - dh * 0.2, 22 * z);
      g.addColorStop(0, `rgba(255,200,110,${0.3 * night})`);
      g.addColorStop(1, 'rgba(255,200,110,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(dx, dy, 22 * z, 11 * z, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  // roof must be called right after walls: eave overhang, shaded slopes, ridge cap
  drawRoof(x, y, w, h, art, z, season, wind, b) {
    const ctx = this.ctx;
    const H = art.h;
    const roofH = art.roofH;
    const style = art.roof;
    if (roofH <= 0 && style !== 'flat') return;

    const e = art.eave ?? 0.18;
    const E0 = [x - e, y - e], E1 = [x + w + e, y - e], E2 = [x + w + e, y + h + e], E3 = [x - e, y + h + e];

    let roofCol = art.roofCol;
    if (season === 3) roofCol = mixHex(roofCol, '#ffffff', 0.6);

    // eave shadow on walls
    const [wx, wy] = this.p3(x + w / 2, y + h / 2, H);
    const g = ctx.createRadialGradient(wx, wy, 2, wx, wy, (Math.max(w, h) + 1) * 20 * z);
    g.addColorStop(0, 'rgba(20,14,6,0.22)');
    g.addColorStop(1, 'rgba(20,14,6,0)');
    ctx.save();
    ctx.beginPath();
    const wallPts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(c => this.p3(c[0], c[1], H));
    ctx.moveTo(wallPts[0][0], wallPts[0][1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(wallPts[i][0], wallPts[i][1]);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = g;
    ctx.fillRect(wx - 200 * z, wy - 100 * z, 400 * z, 200 * z);
    ctx.restore();

    const c0 = this.p3(E0[0], E0[1], H), c1 = this.p3(E1[0], E1[1], H);
    const c2 = this.p3(E2[0], E2[1], H), c3 = this.p3(E3[0], E3[1], H);
    const flat = (pts, col, stroke = 'rgba(30,20,10,0.28)') => this.fillPoly(pts, col, stroke, 1);

    // shingle texture helper: lines parallel to the eave
    const shingles = (a, b, apexA, apexB, col) => {
      if (this.quality === 'low') return;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      ctx.lineTo(apexB[0], apexB[1]); ctx.lineTo(apexA[0], apexA[1]);
      ctx.closePath(); ctx.clip();
      ctx.strokeStyle = 'rgba(18,12,6,0.16)';
      ctx.lineWidth = 1;
      const rows = 5;
      for (let i = 1; i < rows; i++) {
        const t = i / rows;
        ctx.beginPath();
        ctx.moveTo(lerp(a[0], apexA[0], t), lerp(a[1], apexA[1], t));
        ctx.lineTo(lerp(b[0], apexB[0], t), lerp(b[1], apexB[1], t));
        ctx.stroke();
      }
      // tile seams
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      for (let i = 1; i < 7; i++) {
        const t = i / 7;
        ctx.beginPath();
        ctx.moveTo(lerp(a[0], b[0], t), lerp(a[1], b[1], t));
        ctx.lineTo(lerp(apexA[0], apexB[0], t) , lerp(apexA[1], apexB[1], t));
        ctx.stroke();
      }
      ctx.restore();
    };

    if (style === 'flat') {
      // parapet edge + flat top
      const top = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(c => this.p3(c[0], c[1], H + 2));
      this.fillPoly(top, shadeHex(roofCol, 1.02), 'rgba(30,20,10,0.3)', 1);
      // parapet walls on visible sides
      for (const [a, c] of [[0, 1], [1, 2], [2, 3], [3, 0]]) {
        const A = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]][a];
        const C = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]][c];
        const [rnx, rny] = this.cam._rot(a === 0 ? 0 : a === 1 ? 1 : a === 2 ? 0 : -1, a === 0 ? -1 : a === 1 ? 0 : a === 2 ? 1 : 0);
        if (rnx + rny <= 0) continue;
        const p0 = this.p3(A[0], A[1], H + 2), p1 = this.p3(C[0], C[1], H + 2);
        const p2 = this.p3(C[0], C[1], H + 7), p3t = this.p3(A[0], A[1], H + 7);
        this.fillPoly([p0, p1, p2, p3t], shadeHex(roofCol, 0.9), 'rgba(30,20,10,0.3)', 1);
      }
      return;
    }

    if (style === 'pyramid') {
      const apex = this.p3(x + w / 2, y + h / 2, H + roofH);
      const ring = [c0, c1, c2, c3];
      const order = [0, 1, 2, 3].map(i => ({ i, d: this.cam._rot(...[[0, -1], [1, 0], [0, 1], [-1, 0]][i]) }))
        .sort((p, q) => (p.d[0] + p.d[1]) - (q.d[0] + q.d[1]));
      for (const { i } of order) {
        const a = ring[i], c = ring[(i + 1) % 4];
        const sh = 0.78 + 0.24 * ((i + 1) % 2);
        flat([a, c, apex], shadeHex(roofCol, sh));
        shingles(a, c, apex, apex);
      }
      // finial
      ctx.strokeStyle = '#8a6a3a';
      ctx.lineWidth = 2 * z;
      ctx.beginPath(); ctx.moveTo(apex[0], apex[1]); ctx.lineTo(apex[0], apex[1] - 7 * z); ctx.stroke();
      ctx.fillStyle = '#e8c86a';
      ctx.beginPath(); ctx.arc(apex[0], apex[1] - 8 * z, 2.4 * z, 0, Math.PI * 2); ctx.fill();
      return;
    }

    // ── gable roof ──
    const alongX = style === 'gableX' ? false : true;   // ridge direction
    let RA, RB;
    if (alongX) {
      RA = this.p3(E0[0], y + h / 2, H + roofH);
      RB = this.p3(E1[0], y + h / 2, H + roofH);
    } else {
      RA = this.p3(x + w / 2, E0[1], H + roofH);
      RB = this.p3(x + w / 2, E3[1], H + roofH);
    }

    // decide which slope faces camera: normal of the eave side
    const slopeAPts = alongX ? [c0, c1, RB, RA] : [c0, c3, RB, RA];   // "north" slope
    const slopeBPts = alongX ? [c3, c2, RB, RA] : [c1, c2, RB, RA];   // "south" slope
    const nA = alongX ? [0, -1] : [-1, 0];
    const nB = alongX ? [0, 1] : [1, 0];
    const visA = (() => { const [rx, ry] = this.cam._rot(nA[0], nA[1]); return rx + ry > 0; })();
    const visB = (() => { const [rx, ry] = this.cam._rot(nB[0], nB[1]); return rx + ry > 0; })();
    const first = visA && !visB ? slopeAPts : visB && !visA ? slopeBPts : slopeAPts;
    const second = first === slopeAPts ? slopeBPts : slopeAPts;

    // gable end triangles (wall colour, with timber)
    const triAt = (pA, pB, apex, dark) => {
      this.fillPoly([pA, pB, apex], shadeHex(art.wall, dark ? 0.9 : 1.02), 'rgba(30,20,10,0.28)', 1);
      if (this.quality !== 'low' && art.timber !== 0) {
        ctx.save();
        ctx.beginPath(); ctx.moveTo(pA[0], pA[1]); ctx.lineTo(pB[0], pB[1]); ctx.lineTo(apex[0], apex[1]); ctx.closePath(); ctx.clip();
        ctx.strokeStyle = 'rgba(74,52,30,0.4)';
        ctx.lineWidth = Math.max(1, 1.5 * z);
        ctx.beginPath();
        ctx.moveTo(lerp(pA[0], apex[0], 0.85), lerp(pA[1], apex[1], 0.85));
        ctx.lineTo(lerp(pB[0], apex[0], 0.85), lerp(pB[1], apex[1], 0.85));
        ctx.stroke();
        ctx.restore();
      }
    };
    if (alongX) {
      const visE0 = (() => { const [rx, ry] = this.cam._rot(-1, 0); return rx + ry > 0; })();
      const visE1 = (() => { const [rx, ry] = this.cam._rot(1, 0); return rx + ry > 0; })();
      if (visE0) triAt(c0, c3, RA, true);
      if (visE1) triAt(c1, c2, RB, false);
    } else {
      const visE0 = (() => { const [rx, ry] = this.cam._rot(0, -1); return rx + ry > 0; })();
      const visE1 = (() => { const [rx, ry] = this.cam._rot(0, 1); return rx + ry > 0; })();
      if (visE0) triAt(c0, c1, RA, true);
      if (visE1) triAt(c3, c2, RB, false);
    }

    // slopes: draw the far one first (darker), then the near one
    const drawSlope = (pts, bright) => {
      const col = shadeHex(roofCol, bright);
      this.fillPoly(pts, col);
      // vertical gradient for curvature
      if (this.quality !== 'low') {
        const g2 = ctx.createLinearGradient(pts[0][0], pts[0][1], pts[3][0], pts[3][1]);
        g2.addColorStop(0, 'rgba(255,255,255,0.10)');
        g2.addColorStop(1, 'rgba(0,0,0,0.16)');
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath(); ctx.clip();
        ctx.fillStyle = g2;
        ctx.fillRect(Math.min(...pts.map(p => p[0])) - 2, Math.min(...pts.map(p => p[1])) - 2,
          Math.max(...pts.map(p => p[0])) - Math.min(...pts.map(p => p[0])) + 4,
          Math.max(...pts.map(p => p[1])) - Math.min(...pts.map(p => p[1])) + 4);
        ctx.restore();
      }
      shingles(pts[0], pts[1], pts[3], pts[2]);
    };
    const slopeBright = (first === slopeAPts) ? (visA ? 1.06 : 0.82) : (visB ? 1.06 : 0.82);
    drawSlope(first, 1.06);
    drawSlope(second, 0.8);

    // ridge cap
    ctx.strokeStyle = shadeHex(roofCol, 0.62);
    ctx.lineWidth = Math.max(1.5, 3 * z);
    ctx.beginPath(); ctx.moveTo(RA[0], RA[1]); ctx.lineTo(RB[0], RB[1]); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(RA[0], RA[1] - 1); ctx.lineTo(RB[0], RB[1] - 1); ctx.stroke();

    // chimney handled in extras
  }

  drawConstruction(x, y, w, h, prog, def) {
    const ctx = this.ctx;
    const z = this.cam.zoom;
    // foundation
    const corners = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    const pts = corners.map(c => this.p3(c[0], c[1], 0));
    ctx.fillStyle = 'rgba(120,100,70,0.5)';
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(60,40,20,0.6)';
    ctx.stroke();

    // scaffolding + rising wall
    const wallH = (6 + prog * 26) * z;
    const cx = x + w / 2, cy = y + h / 2;
    const [bx, by] = this.p3(cx, cy, 0);
    ctx.fillStyle = `rgba(150,120,80,${0.35 + prog * 0.5})`;
    ctx.fillRect(bx - w * 14 * z, by - wallH, w * 28 * z, wallH);
    // scaffold poles
    ctx.strokeStyle = '#8a6a3a';
    ctx.lineWidth = 2 * z;
    for (let i = 0; i < 3; i++) {
      const ox = (i - 1) * w * 10 * z;
      ctx.beginPath();
      ctx.moveTo(bx + ox, by);
      ctx.lineTo(bx + ox, by - wallH - 8 * z);
      ctx.stroke();
    }
    ctx.lineWidth = 1;
    // progress bar
    const bw = 34 * z;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(bx - bw / 2, by - wallH - 20 * z, bw, 5 * z);
    ctx.fillStyle = '#7fd45a';
    ctx.fillRect(bx - bw / 2 + 1, by - wallH - 20 * z + 1, (bw - 2) * prog, 5 * z - 2);
  }

  drawBuildingExtras(state, b, def, art, z, season, night, wind, era) {
    const ctx = this.ctx;
    const x = b.x, y = b.y, w = def.size[0], h = def.size[1];

    // chimney smoke
    if (art.chimney && b.built && (this.t % 1) < 1) {
      const [cx, cy] = this.p3(x + w * 0.7, y + h * 0.3, art.h + art.roofH * 0.7);
      if (this.particles.length < (this.quality === 'low' ? 40 : 140) && Math.random() < 0.06) {
        this.particles.push({
          x: cx, y: cy, vx: (Math.random() - 0.3) * 6, vy: -14 - Math.random() * 10,
          life: 1.6 + Math.random(), max: 2, r: 3 + Math.random() * 3, kind: 'smoke',
        });
      }
    }

    // windmill sails
    if (b.type === 'windmill') {
      const [cx, cy] = this.p3(x + 0.5, y + 0.5, art.h * 0.9);
      const ang = this.t * 1.4;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.strokeStyle = '#e8dcc0';
      ctx.lineWidth = 3 * z;
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -22 * z);
        ctx.stroke();
        ctx.fillStyle = 'rgba(230,220,190,0.85)';
        ctx.fillRect(-3 * z, -22 * z, 6 * z, 14 * z);
      }
      ctx.restore();
      ctx.lineWidth = 1;
    }

    // flag on kingdom buildings & castle
    if (art.flag) {
      const [fx, fy] = this.p3(x + w / 2, y + h / 2, art.h + art.roofH + 0.35);
      const wave = Math.sin(this.t * 3 + x) * 3 * z;
      ctx.strokeStyle = '#4a3520';
      ctx.lineWidth = 1.5 * z;
      ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy - 16 * z); ctx.stroke();
      const fc = state.config.color;
      ctx.fillStyle = fc;
      ctx.beginPath();
      ctx.moveTo(fx, fy - 16 * z);
      ctx.quadraticCurveTo(fx + 7 * z, fy - 14 * z + wave, fx + 13 * z, fy - 13 * z + wave);
      ctx.lineTo(fx + 13 * z, fy - 7 * z + wave);
      ctx.quadraticCurveTo(fx + 7 * z, fy - 7 * z + wave, fx, fy - 8 * z);
      ctx.closePath(); ctx.fill();
      ctx.lineWidth = 1;
    }

    // market stalls
    if (b.type === 'market') {
      const cols = ['#d4574e', '#4e7fd4', '#57b04e', '#d4b04e'];
      for (let i = 0; i < 4; i++) {
        const sx = x + 0.25 + (i % 2) * 0.5, sy = y + 0.25 + Math.floor(i / 2) * 0.5;
        const [px, py] = this.p3(sx, sy, 0);
        ctx.fillStyle = cols[i];
        ctx.beginPath();
        ctx.moveTo(px, py - 14 * z);
        ctx.lineTo(px + 11 * z, py - 8 * z);
        ctx.lineTo(px, py - 2 * z);
        ctx.lineTo(px - 11 * z, py - 8 * z);
        ctx.closePath(); ctx.fill();
      }
    }

    // 果樹園の木（畑の畝は drawPlot 側で描画）
    if (b.type === 'orchard') {
      for (let iy = 0; iy < 2; iy++) for (let ix = 0; ix < 2; ix++) {
        const [tx, ty] = this.p3(x + 0.5 + ix, y + 0.5 + iy, 0);
        ctx.fillStyle = 'rgba(40,30,12,0.25)';
        ctx.beginPath(); ctx.ellipse(tx, ty, 7 * z, 3 * z, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#5a3a1e';
        ctx.fillRect(tx - 1.5 * z, ty - 12 * z, 3 * z, 12 * z);
        const leafCol = season === 3 ? '#8f968d' : season === 2 ? '#c86830' : season === 1 ? '#367f2f' : '#5aa84a';
        ctx.fillStyle = leafCol;
        ctx.beginPath(); ctx.arc(tx, ty - 16 * z, 8 * z, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.beginPath(); ctx.arc(tx - 2 * z, ty - 19 * z, 4 * z, 0, Math.PI * 2); ctx.fill();
        if (season === 3) {
          ctx.fillStyle = 'rgba(252,254,255,0.8)';
          ctx.beginPath(); ctx.ellipse(tx, ty - 21 * z, 6.5 * z, 3 * z, 0, 0, Math.PI * 2); ctx.fill();
        }
        if (season !== 3) {
          ctx.fillStyle = '#d44';
          ctx.beginPath(); ctx.arc(tx - 3 * z, ty - 18 * z, 1.6 * z, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    // ranch animals
    if (b.type === 'ranch') {
      for (let i = 0; i < 3; i++) {
        const ax = x + 0.4 + ((this.t * 0.15 + i * 0.7) % 1) * 1.4;
        const ay = y + 0.5 + Math.sin(this.t * 0.5 + i * 2) * 0.4 + 0.5;
        const [px, py] = this.p3(ax, ay, 0);
        ctx.fillStyle = i === 1 ? '#8a6a4a' : '#e8e4dc';
        ctx.beginPath(); ctx.ellipse(px, py - 5 * z, 6 * z, 4 * z, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#5a4a3a';
        ctx.beginPath(); ctx.arc(px + 5 * z, py - 7 * z, 2.5 * z, 0, Math.PI * 2); ctx.fill();
      }
    }

    // tower / wall crenellations
    if (b.type === 'tower' || b.type === 'wall' || b.type === 'gate' || b.type === 'castle' || b.type === 'keep') {
      const [cx, cy] = this.p3(x + w / 2, y + h / 2, art.h);
      // battlement dots
      ctx.fillStyle = shadeHex(art.wall, 0.9);
      for (let i = 0; i < 5; i++) {
        const t = i / 4;
        const px = lerp(cx - 16 * z * w / 2, cx + 16 * z * w / 2, t);
        ctx.fillRect(px - 2 * z, cy - 4 * z, 4 * z, 5 * z);
      }
    }

    // church/cathedral cross
    if (b.type === 'church' || b.type === 'cathedral') {
      const [cx, cy] = this.p3(x + w / 2, y + h * 0.3, art.h + art.roofH + 0.4);
      ctx.strokeStyle = '#e8c86a';
      ctx.lineWidth = 2.5 * z;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 12 * z); ctx.lineTo(cx, cy);
      ctx.moveTo(cx - 5 * z, cy - 8 * z); ctx.lineTo(cx + 5 * z, cy - 8 * z);
      ctx.stroke();
      ctx.lineWidth = 1;
    }

    // library/book glow
    if (b.type === 'library' && night > 0.2) {
      const [cx, cy] = this.p3(x + w / 2, y + h / 2, art.h * 0.5);
      ctx.fillStyle = `rgba(140,190,255,${0.2 * night})`;
      ctx.beginPath(); ctx.arc(cx, cy, 20 * z, 0, Math.PI * 2); ctx.fill();
    }

    // damaged look
    if (b.hp < 60) {
      const [cx, cy] = this.p3(x + w / 2, y + h / 2, art.h * 0.5);
      ctx.strokeStyle = 'rgba(80,30,10,0.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - 8 * z, cy - 10 * z);
      ctx.lineTo(cx - 2 * z, cy);
      ctx.lineTo(cx - 7 * z, cy + 8 * z);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
  }

  // ────────────────────────────────────────────
  // nation capital
  // ────────────────────────────────────────────
  drawNationCapital(state, n, night, wind) {
    const ctx = this.ctx;
    const z = this.cam.zoom;
    const [cx, cy] = this.p3(n.x, n.y, 0);
    if (n.defeated) {
      // ruins
      ctx.fillStyle = 'rgba(90,80,70,0.8)';
      ctx.fillRect(cx - 12 * z, cy - 10 * z, 24 * z, 10 * z);
      ctx.fillStyle = 'rgba(60,55,50,0.9)';
      ctx.fillRect(cx - 6 * z, cy - 18 * z, 8 * z, 8 * z);
      return;
    }
    // castle silhouette with nation color
    const hgt = 44 * z;
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(cx, cy, 26 * z, 10 * z, 0, 0, Math.PI * 2); ctx.fill();
    // main keep
    ctx.fillStyle = '#9aa0a8';
    ctx.fillRect(cx - 16 * z, cy - hgt, 32 * z, hgt);
    ctx.fillStyle = '#848a92';
    ctx.fillRect(cx - 16 * z, cy - hgt, 12 * z, hgt);
    // towers
    ctx.fillStyle = '#a8aeb6';
    ctx.fillRect(cx - 24 * z, cy - hgt * 0.8, 10 * z, hgt * 0.8);
    ctx.fillRect(cx + 14 * z, cy - hgt * 0.8, 10 * z, hgt * 0.8);
    // battlements
    ctx.fillStyle = '#7a808a';
    for (let i = 0; i < 6; i++) ctx.fillRect(cx - 16 * z + i * 5.5 * z, cy - hgt - 5 * z, 3.5 * z, 5 * z);
    // flag
    const wave = Math.sin(this.t * 3 + n.id) * 3 * z;
    ctx.strokeStyle = '#3a3a3a'; ctx.lineWidth = 1.5 * z;
    ctx.beginPath(); ctx.moveTo(cx, cy - hgt - 5 * z); ctx.lineTo(cx, cy - hgt - 22 * z); ctx.stroke();
    ctx.fillStyle = n.color;
    ctx.beginPath();
    ctx.moveTo(cx, cy - hgt - 22 * z);
    ctx.quadraticCurveTo(cx + 8 * z, cy - hgt - 20 * z + wave, cx + 15 * z, cy - hgt - 19 * z + wave);
    ctx.lineTo(cx + 15 * z, cy - hgt - 12 * z + wave);
    ctx.quadraticCurveTo(cx + 8 * z, cy - hgt - 12 * z + wave, cx, cy - hgt - 13 * z);
    ctx.closePath(); ctx.fill();
    ctx.lineWidth = 1;
    // name plate
    if (this.cam.zoom > 0.55) {
      ctx.font = `${Math.max(9, 10 * z)}px "Yu Gothic", sans-serif`;
      ctx.textAlign = 'center';
      const label = n.defeated ? `${n.name}（滅亡）` : n.name;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(cx - tw / 2 - 5, cy + 6, tw + 10, 15);
      ctx.fillStyle = n.defeated ? '#aaa' : '#fff';
      ctx.fillText(label, cx, cy + 17);
      // war marker
      if (n.war) {
        ctx.fillStyle = '#ff5a4a';
        ctx.font = `bold ${Math.max(10, 11 * z)}px sans-serif`;
        ctx.fillText('⚔ 戦争中', cx, cy + 33);
      } else if (n.ally) {
        ctx.fillStyle = '#7fe07f';
        ctx.font = `${Math.max(10, 11 * z)}px sans-serif`;
        ctx.fillText('🤝 同盟', cx, cy + 33);
      }
      ctx.textAlign = 'left';
    }
  }

  // ────────────────────────────────────────────
  // residents
  // ────────────────────────────────────────────
  drawResident(state, r, night) {
    const ctx = this.ctx;
    const z = this.cam.zoom;
    const [sx, sy] = this.p3(r.x, r.y, 0);
    const scale = z * (r.age < 14 ? 0.72 : 1);
    const hgt = 15 * scale;
    const far = z < 1.0;

    // shadow
    ctx.fillStyle = 'rgba(20,26,12,0.18)';
    ctx.beginPath(); ctx.ellipse(sx, sy, 5 * scale, 2.2 * scale, 0, 0, Math.PI * 2); ctx.fill();

    if (far) {
      // 低倍率では簡易シルエット（大量表示でも軽い）
      ctx.fillStyle = r.col || '#7a8a5a';
      ctx.fillRect(sx - 2.2 * scale, sy - hgt * 0.8, 4.4 * scale, hgt * 0.8);
      ctx.fillStyle = '#e8c49a';
      ctx.beginPath(); ctx.arc(sx, sy - hgt * 0.88, 2.6 * scale, 0, Math.PI * 2); ctx.fill();
    } else {
      const walk = (r.path || r.tx != null) ? Math.sin(this.t * 9 + r.id) : 0;
      // legs
      ctx.strokeStyle = '#3a3226';
      ctx.lineWidth = Math.max(1, 2 * scale);
      ctx.beginPath();
      ctx.moveTo(sx - 1.4 * scale, sy - 5 * scale);
      ctx.lineTo(sx - 1.4 * scale + walk * 2, sy);
      ctx.moveTo(sx + 1.4 * scale, sy - 5 * scale);
      ctx.lineTo(sx + 1.4 * scale - walk * 2, sy);
      ctx.stroke();
      // body
      if (!r.col) {
        r.col = {
          farmer: '#7a9e4e', lumberjack: '#8a6a3a', miner: '#6a6a72', craftsman: '#9a7f4e',
          merchant: '#4e7fa8', soldier: '#8a4a3a', doctor: '#e8e8e8', priest: '#5a5a72',
          teacher: '#7a5a9e', idle: '#9a9a92',
        }[r.job] || '#9a9a92';
      }
      ctx.fillStyle = r.col;
      ctx.beginPath();
      ctx.moveTo(sx - 3.4 * scale, sy - 5 * scale);
      ctx.lineTo(sx + 3.4 * scale, sy - 5 * scale);
      ctx.lineTo(sx + 2.4 * scale, sy - hgt * 0.72);
      ctx.lineTo(sx - 2.4 * scale, sy - hgt * 0.72);
      ctx.closePath(); ctx.fill();
      // head
      ctx.fillStyle = '#e8c49a';
      ctx.beginPath(); ctx.arc(sx, sy - hgt * 0.85, 3.2 * scale, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = r.gender === 'f' ? '#6a4a2a' : '#3a3020';
      ctx.beginPath(); ctx.arc(sx, sy - hgt * 0.9, 3.2 * scale, Math.PI, Math.PI * 2); ctx.fill();

      // 状態アイコンは拡大時のみ（フォント描画は重い）
      if (z > 1.35 && (r.sick > 0 || r.hunger > 85)) {
        ctx.font = `${8 * scale}px sans-serif`;
        ctx.fillText(r.sick > 0 ? '🤒' : '🍽️', sx - 4 * scale, sy - hgt - 4 * scale);
      }
    }

    // selected ring
    if (this.selected && this.selected.kind === 'res' && this.selected.id === r.id) {
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(sx, sy, 7 * scale, 3.5 * scale, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1;
    }
  }

  // ────────────────────────────────────────────
  // preview / selection
  // ────────────────────────────────────────────
  drawPreview(state) {
    const ctx = this.ctx;
    const { type, x, y, ok } = this.preview;
    const def = BUILDINGS[type];
    const [w, h] = def.size;
    // tile highlight
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) {
      this.strokeTile(x + dx, y + dy, ok ? 'rgba(90,230,120,0.9)' : 'rgba(240,70,70,0.9)', 2);
      this.fillTile(x + dx, y + dy, ok ? 'rgba(90,230,120,0.22)' : 'rgba(240,70,70,0.22)');
    }
    // ghost building
    ctx.globalAlpha = 0.65;
    const fake = { type, x, y, built: true, level: 1, jobs: 0, id: -1 };
    const art = buildingArt(type, state.age, 1);
    const z = this.cam.zoom;
    const H = art.h;
    const corners = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    const pts = corners.map(c => this.p3(c[0], c[1], 0));
    const tops = corners.map(c => this.p3(c[0], c[1], H));
    // simple box + roof
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b2 = pts[(i + 1) % 4], t2 = tops[(i + 1) % 4], t1 = tops[i];
      ctx.fillStyle = i % 2 ? shadeHex(art.wall, 0.85) : art.wall;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b2[0], b2[1]); ctx.lineTo(t2[0], t2[1]); ctx.lineTo(t1[0], t1[1]);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.stroke();
    }
    ctx.fillStyle = art.roofCol;
    ctx.beginPath();
    ctx.moveTo(tops[0][0], tops[0][1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(tops[i][0], tops[i][1]);
    ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
  }

  drawSelection(state) {
    if (!this.selected) return;
    if (this.selected.kind === 'building') {
      const b = state.buildings.find(x => x.id === this.selected.id);
      if (!b) return;
      const def = BUILDINGS[b.type];
      const [w, h] = def.size;
      for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) {
        this.strokeTile(b.x + dx, b.y + dy, '#ffe066', 2);
      }
    }
  }

  // ────────────────────────────────────────────
  // particles / weather / floaters
  // ────────────────────────────────────────────
  updateParticles(state, dt, night) {
    // ambient: fireflies at night? keep smoke only
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'smoke') { p.vx += Math.sin(this.t * 2 + i) * 2 * dt; p.r += 4 * dt; }
    }
  }

  drawParticles(night) {
    const ctx = this.ctx;
    for (const p of this.particles) {
      const a = clamp(p.life / p.max, 0, 1);
      if (p.kind === 'smoke') {
        ctx.fillStyle = `rgba(200,200,205,${a * 0.4})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  drawWeather(state, dt, W, H, season) {
    const ctx = this.ctx;
    // weather derived from day pattern
    const day = state.time.day;
    const isRain = state.flags.weather === 'rain';
    const isSnow = season === 3 && state.flags.weather !== 'clear';
    const isStorm = state.flags.weather === 'storm';

    if (!isRain && !isSnow && !isStorm) return;
    const count = this.quality === 'low' ? 40 : this.quality === 'med' ? 90 : 160;
    if (!this._wParticles) this._wParticles = [];
    while (this._wParticles.length < count) {
      this._wParticles.push({ x: Math.random() * W, y: Math.random() * H, v: 0.5 + Math.random() });
    }
    ctx.save();
    if (isSnow) {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (const p of this._wParticles) {
        p.y += (30 + p.v * 40) * dt;
        p.x += Math.sin(p.y * 0.02 + this.t) * 20 * dt;
        if (p.y > H) { p.y = -5; p.x = Math.random() * W; }
        ctx.beginPath(); ctx.arc(p.x, p.y, 1.5 + p.v, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = 'rgba(235,240,248,0.18)';
      ctx.fillRect(0, 0, W, H);
    } else {
      ctx.strokeStyle = isStorm ? 'rgba(190,205,230,0.55)' : 'rgba(160,190,225,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const p of this._wParticles) {
        p.y += (isStorm ? 900 : 620) * p.v * dt;
        p.x += (isStorm ? 160 : 60) * dt;
        if (p.y > H) { p.y = -10; p.x = Math.random() * W; }
        if (p.x > W) p.x = 0;
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - 2, p.y - 9 * p.v);
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(30,40,60,0.22)';
      ctx.fillRect(0, 0, W, H);
      // lightning flash
      if (isStorm && Math.random() < 0.004) {
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.fillRect(0, 0, W, H);
        this._flash = 0.2;
      }
      if (this._flash > 0) {
        this._flash -= dt;
        ctx.fillStyle = `rgba(255,255,255,${this._flash})`;
        ctx.fillRect(0, 0, W, H);
      }
    }
    ctx.restore();
  }

  addFloater(wx, wy, text, color = '#ffe066') {
    const [x, y] = this.cam.w2s(wx, wy, 0.5);
    this.floaters.push({ x, y, text, color, life: 1.4 });
  }

  drawFloaters(dt) {
    const ctx = this.ctx;
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life -= dt;
      f.y -= 26 * dt;
      if (f.life <= 0) { this.floaters.splice(i, 1); continue; }
      ctx.globalAlpha = clamp(f.life, 0, 1);
      ctx.font = 'bold 13px "Yu Gothic", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText(f.text, f.x + 1, f.y + 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.globalAlpha = 1;
      ctx.textAlign = 'left';
    }
  }
}

// ────────────────────────────────────────────
// building art parameters per type & era
// ────────────────────────────────────────────
const WALL_STYLE = {
  housing: '#dccfb8', food: '#cbb894', industry: '#b59a72',
  public: '#e2dbcb', military: '#b3ada0', kingdom: '#c2bcae',
};
const ART = {
  hut:        { h: 16, roofH: 14, roof: 'gable', wall: '#c8b890', roofCol: '#9a7a4a', chimney: 1, windows: 1, winN: 1 },
  house:      { h: 22, roofH: 16, roof: 'gable', wall: '#d8cfc0', roofCol: '#a05a44', chimney: 1, windows: 1, winN: 2 },
  house_lg:   { h: 30, roofH: 18, roof: 'gableX', wall: '#e0d8c8', roofCol: '#8a5a4a', chimney: 1, windows: 1, winN: 3 },
  manor:      { h: 34, roofH: 20, roof: 'gable', wall: '#d8d0c4', roofCol: '#4a5a7a', chimney: 1, windows: 1, winN: 3, flag: 1 },
  apartments: { h: 40, roofH: 8, roof: 'flat', wall: '#cfc8bc', roofCol: '#8a8478', windows: 1, winN: 4 },

  wheat_f:    { h: 2, roofH: 0, roof: 'flat', wall: '#a89868', roofCol: '#c8b048' },
  veg_f:      { h: 2, roofH: 0, roof: 'flat', wall: '#8a9a68', roofCol: '#6aa83c' },
  orchard:    { h: 2, roofH: 0, roof: 'flat', wall: '#7a8a58', roofCol: '#5a8a3a' },
  ranch:      { h: 2, roofH: 0, roof: 'flat', wall: '#9a8a68', roofCol: '#8a7a58' },
  windmill:   { h: 34, roofH: 14, roof: 'pyramid', wall: '#d8d0c0', roofCol: '#7a5a4a', chimney: 0, windows: 1, winN: 1 },
  bakery:     { h: 20, roofH: 14, roof: 'gable', wall: '#e0d0b0', roofCol: '#b06a3a', chimney: 1, windows: 1, winN: 2 },
  fishery:    { h: 14, roofH: 12, roof: 'gable', wall: '#b8a888', roofCol: '#5a7a9a', windows: 1, winN: 1 },

  lumber:     { h: 16, roofH: 10, roof: 'gable', wall: '#a8885a', roofCol: '#7a5a3a', chimney: 1, windows: 1, winN: 1 },
  quarry:     { h: 8, roofH: 6, roof: 'flat', wall: '#a8a49a', roofCol: '#8a867c' },
  mine:       { h: 10, roofH: 8, roof: 'gable', wall: '#8a8078', roofCol: '#6a625a', chimney: 1 },
  sawmill:    { h: 18, roofH: 12, roof: 'gableX', wall: '#b89868', roofCol: '#8a6a4a', chimney: 1, windows: 1, winN: 2 },
  smithy:     { h: 18, roofH: 12, roof: 'gable', wall: '#9a8a7a', roofCol: '#6a5a4a', chimney: 1, windows: 1, winN: 1 },
  mill:       { h: 22, roofH: 14, roof: 'gable', wall: '#d0c8b8', roofCol: '#7a6a5a', chimney: 1, windows: 1, winN: 2 },
  market:     { h: 10, roofH: 4, roof: 'flat', wall: '#c8b898', roofCol: '#a89878' },
  warehouse:  { h: 24, roofH: 10, roof: 'gableX', wall: '#c0b49c', roofCol: '#8a7a5c', windows: 1, winN: 3 },

  well:       { h: 10, roofH: 8, roof: 'pyramid', wall: '#b0aca4', roofCol: '#7a6a5a' },
  tavern:     { h: 22, roofH: 16, roof: 'gable', wall: '#d0b890', roofCol: '#8a5a3a', chimney: 1, windows: 1, winN: 2 },
  church:     { h: 34, roofH: 22, roof: 'gable', wall: '#e0dcd4', roofCol: '#5a6a7a', chimney: 0, windows: 1, winN: 2 },
  school:     { h: 24, roofH: 14, roof: 'gable', wall: '#d8d0c0', roofCol: '#6a7a9a', chimney: 1, windows: 1, winN: 3 },
  hospital:   { h: 26, roofH: 12, roof: 'flat', wall: '#e8e4dc', roofCol: '#c8c4bc', windows: 1, winN: 3 },
  park:       { h: 2, roofH: 0, roof: 'flat', wall: '#7a9a5a', roofCol: '#5a8a3a' },
  plaza:      { h: 1, roofH: 0, roof: 'flat', wall: '#b8b4ac', roofCol: '#a8a49c' },
  fountain:   { h: 12, roofH: 10, roof: 'pyramid', wall: '#b8c4cc', roofCol: '#6a9ab8' },

  barracks:   { h: 24, roofH: 14, roof: 'gableX', wall: '#b0a48c', roofCol: '#6a5a4a', chimney: 1, windows: 1, winN: 3, flag: 1 },
  archery:    { h: 20, roofH: 12, roof: 'gable', wall: '#b8a888', roofCol: '#7a6a4a', windows: 1, winN: 2 },
  stables:    { h: 20, roofH: 14, roof: 'gableX', wall: '#c0a878', roofCol: '#8a6a3a', windows: 1, winN: 2 },
  wall:       { h: 20, roofH: 4, roof: 'flat', wall: '#a8a49c', roofCol: '#98948c' },
  tower:      { h: 30, roofH: 4, roof: 'flat', wall: '#c0b9ab', roofCol: '#7f8896', windows: 1, winN: 1 },
  gate:       { h: 30, roofH: 4, roof: 'flat', wall: '#bdb6a8', roofCol: '#8a8478', windows: 1, winN: 2, flag: 1 },
  armory:     { h: 22, roofH: 12, roof: 'gable', wall: '#a8a098', roofCol: '#5a6068', chimney: 1, windows: 1, winN: 2 },

  keep:       { h: 44, roofH: 6, roof: 'flat', wall: '#cdc6b8', roofCol: '#8a8478', windows: 1, winN: 3, flag: 1 },
  castle:     { h: 52, roofH: 6, roof: 'flat', wall: '#cfc8bb', roofCol: '#8a8478', windows: 1, winN: 4, flag: 1 },
  council:    { h: 32, roofH: 18, roof: 'gable', wall: '#d8d2c6', roofCol: '#5a6a5a', windows: 1, winN: 3, flag: 1 },
  embassy:    { h: 28, roofH: 16, roof: 'gable', wall: '#d0c8bc', roofCol: '#7a5a8a', windows: 1, winN: 3 },
  library:    { h: 30, roofH: 16, roof: 'gableX', wall: '#d8d0c0', roofCol: '#5a6a8a', windows: 1, winN: 3 },
  cathedral:  { h: 60, roofH: 30, roof: 'gable', wall: '#e8e4dc', roofCol: '#4a5a72', windows: 1, winN: 4, flag: 1 },
};

function buildingArt(type, era, level) {
  const base = ART[type] || { h: 20, roofH: 14, roof: 'gable', wall: '#c8bfae', roofCol: '#8a6a5a' };
  const art = { ...base };
  // era upgrades: fancier roofs & stone walls
  if (era >= 2 && (base.h > 4)) {
    art.wall = mixHex(base.wall, '#d8d4cc', 0.25);
    art.roofCol = mixHex(base.roofCol, '#5a6a86', 0.3);
  }
  if (era >= 3 && base.h > 4) {
    art.wall = mixHex(art.wall, '#e4e0d8', 0.3);
    art.roofCol = mixHex(art.roofCol, '#3a4a6a', 0.35);
    if (art.chimney == null) art.chimney = 1;
  }
  // level upgrades slightly taller
  if (level > 1 && base.h > 4) {
    art.h = base.h * (1 + (level - 1) * 0.18);
    art.roofH = base.roofH * (1 + (level - 1) * 0.1);
  }
  return art;
}

// ── color utils ──
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
}
export function mixHex(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex(lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t));
}
function shadeHex(hex, f) {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(r * f, g * f, b * f);
}

function nightFactor(hour) {
  if (hour >= 20) return clamp((hour - 20) / 2.5, 0, 1) * 0.9 + 0.1;
  if (hour < 5) return 1;
  if (hour < 8) return 1 - (hour - 5) / 3;
  if (hour >= 18) return (hour - 18) / 2 * 0.9;
  return 0;
}
function duskFactor(hour) {
  const d1 = Math.exp(-Math.pow((hour - 6.5) / 1.5, 2));
  const d2 = Math.exp(-Math.pow((hour - 18.5) / 1.5, 2));
  return Math.max(d1, d2);
}
