// 描画プレビュー生成: node scripts/shot.mjs [out.png] [hour] [zoom] [era]
// Renderer を node-canvas 上で動かし、実際の描画結果を PNG に保存する
import { createCanvas, Image as NImage, loadImage } from '@napi-rs/canvas';
import fs from 'fs';
import path from 'path';

const root = path.resolve(import.meta.dirname, '..');
const out = process.argv[2] || 'screenshots/world.png';
const hour = +(process.argv[3] ?? 10);
const zoom = +(process.argv[4] ?? 1.15);
const era = +(process.argv[5] ?? 2);
const W = 1280, H = 760;

const canvas = createCanvas(W, H);
canvas.style = {};
canvas.clientWidth = W;
canvas.clientHeight = H;

// --- 最小 DOM シム ---
const noop = () => {};
globalThis.window = { devicePixelRatio: 1, innerWidth: W, innerHeight: H, addEventListener: noop, matchMedia: () => ({ matches: false, addEventListener: noop }) };
globalThis.document = { createElement: (t) => (t === 'canvas' ? createCanvas(64, 64) : { style: {}, appendChild: noop, classList: { add: noop, remove: noop, toggle: noop, contains: () => false } }), addEventListener: noop, querySelector: () => null, querySelectorAll: () => [], body: { classList: { add: noop, remove: noop } } };
globalThis.requestAnimationFrame = noop;
globalThis.Image = NImage;
globalThis.DOMMatrix = globalThis.DOMMatrix || undefined;
process.chdir(root);
globalThis.localStorage = { getItem: () => null, setItem: noop, removeItem: noop, key: () => null, length: 0 };

const { createState } = await import('../js/state.js');
const { Renderer } = await import('../js/render.js');
const sim = await import('../js/sim.js');
const { Rng } = await import('../js/core.js');

const state = createState({
  kingdom: 'アルデン王国',
  flag: { pattern: 'cross', c1: '#c8a341', c2: '#8e2b2b' },
  color: '#2e6fd4',
  terrain: 'plains',
  difficulty: 'normal',
  seed: 20261201,
});

// Build a lively town for the screenshot
const sx = state.map.start.x, sy = state.map.start.y;
state.age = era;
state.research.done = [];
state.res.gold = 999999; state.res.wood = 99999; state.res.stone = 99999;
state.res.iron = 99999; state.res.food = 99999; state.res.wheat = 9999;
state.res.meat = 9999; state.res.fish = 9999; state.res.cloth = 9999; state.res.tools = 9999;

const plan = [
  // farms on the outskirts
  ['wheat_f', -9, -5], ['wheat_f', -11, -3], ['veg_f', -7, -7], ['orchard', -12, 1],
  ['ranch', -9, 3], ['windmill', -13, -2], ['bakery', -10, 6], ['mill', -7, 5],
  // industry
  ['lumber', 10, -5], ['sawmill', 11, -3], ['mine', -10, -8], ['smithy', 8, -3],
  ['market', 1, 1], ['warehouse', 6, -1], ['quarry', -13, 4],
  // public
  ['well', 3, 3], ['tavern', 5, 2], ['church', -2, 2], ['school', -4, 8],
  ['hospital', 6, 8], ['park', -6, 7], ['plaza', 2, 5], ['fountain', 4, 5],
  // housing rings
  ['house', 0, 7], ['house', 2, 8], ['house', 4, 8], ['house', -1, 9],
  ['house_lg', 7, 5], ['house_lg', -3, 5], ['hut', 9, 7], ['hut', 10, 9],
  ['manor', -5, 10], ['apartments', 8, 2],
  // military
  ['barracks', 9, -1], ['archery', 11, 1], ['tower', 13, 4], ['armory', 12, -1],
  ['wall', 0, -3], ['wall', 1, -3], ['wall', 2, -3], ['gate', 1, -4],
  // kingdom
  ['keep', -1, -1], ['castle', 3, -2], ['council', -4, 0], ['embassy', 6, 4],
  ['library', -6, 1], ['cathedral', -3, 4],
];
const fails = [];
for (const [type, dx, dy] of plan) {
  const chk = sim.canPlace(state, type, sx + dx, sy + dy);
  if (!chk.ok) { fails.push(`${type}@${dx},${dy}: ${chk.why}`); continue; }
  const r = sim.placeBuilding(state, type, sx + dx, sy + dy);
  if (r.ok) {
    const b = state.buildings[state.buildings.length - 1];
    b.built = true; b.progress = 1;
    for (let i = 0; i < (b.level || 1) - 1; i++) sim.upgradeBuilding(state, b.id);
    b.built = true; b.progress = 1;
  }
}

if (fails.length) console.log('placement skipped:', fails.join(' | '));
// residents to fill the streets
const rng = new Rng(4242);
while (state.residents.length < 60) {
  const { addResident } = await import('../js/state.js');
  addResident(state, rng, {});
}
for (let i = 0; i < 6; i++) for (const r of state.residents) sim.updateMovement(state, 0.4, 1);
sim.assignJobs(state);
for (let i = 0; i < 40; i++) sim.updateMovement(state, 0.25, 1);

const dayArg = +(process.argv[7] ?? 1);
state.time.day = dayArg;
state.time.hour = hour;
state.time.totalHours = dayArg * 24 + hour;
state.time.season = Math.floor(((dayArg - 1) % 60) / 15);
state.flags.weather = process.argv[6] || 'clear';

const ctx = canvas.getContext('2d');
const renderer = new Renderer(canvas);
renderer.ctx = ctx;
renderer.dpr = 1;
renderer.vw = W; renderer.vh = H;
renderer.quality = 'high';
state.camera.zoom = zoom;
state.camera.fx = sx + 0.5;
state.camera.fy = sy + 0.5;
renderer.cam.resize(W, H);

// textures are async in node — force-load them before drawing
await Promise.all(['grass', 'rock', 'water', 'dirt', 'path', 'sand'].map(async (k) => {
  try { renderer.tex[k] = await loadImage(path.join(root, 'art', `tex-${k}.jpg`)); } catch (e) { console.warn('tex fail', k); }
}));
renderer.patCache.clear();

// two frames so shimmer/anim state settles
renderer.draw(state, 0.016);
renderer.draw(state, 0.016);

fs.mkdirSync(path.dirname(path.join(root, out)), { recursive: true });
fs.writeFileSync(path.join(root, out), canvas.toBuffer('image/png'));
console.log('wrote', out, `${W}x${H}`, `buildings=${state.buildings.length} residents=${state.residents.length}`);
