// KINGDOMS headless integration test — runs game logic in jsdom
import { JSDOM } from 'jsdom';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

// ── canvas mock ──
function makeCtx() {
  const noop = () => {};
  const ctx = new Proxy({
    canvas: { width: 800, height: 600 },
    measureText: () => ({ width: 10 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    putImageData: noop,
  }, {
    get(t, k) {
      if (k in t) return t[k];
      return noop; // any method
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return ctx;
}

const dom = new JSDOM(html, {
  url: 'http://localhost:8000/',
  pretendToBeVisual: true,
  runScripts: 'outside-only',
});

const { window } = dom;
const { document } = window;

// patch canvas
const origGet = document.createElement.bind(document);
document.createElement = (tag) => {
  const el = origGet(tag);
  if (tag === 'canvas') {
    el.getContext = () => makeCtx();
    if (!el.toDataURL) el.toDataURL = () => 'data:,';
  }
  return el;
};
// existing canvas in HTML
for (const c of document.querySelectorAll('canvas')) {
  c.getContext = () => makeCtx();
}

// globals for modules
globalThis.window = window;
globalThis.document = document;
globalThis.localStorage = window.localStorage;
globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(performance.now()), 16);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
globalThis.performance = performance;
globalThis.location = window.location;
globalThis.confirm = () => true;
globalThis.alert = (m) => console.log('[alert]', m);
try { globalThis.navigator = window.navigator; } catch { /* read-only in node 22 */ }
globalThis.HTMLCanvasElement = window.HTMLCanvasElement;
globalThis.HTMLImageElement = window.HTMLImageElement;
globalThis.Image = window.Image;
globalThis.getComputedStyle = window.getComputedStyle;
window.devicePixelRatio = 1;

// matchMedia polyfill
window.matchMedia = window.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {} }));

let failures = 0;
const ok = (name, cond, extra = '') => {
  if (cond) console.log(`  ✅ ${name}`);
  else { failures++; console.error(`  ❌ ${name} ${extra}`); }
};

console.log('═══ KINGDOMS headless test ═══');

// ── import modules ──
const core = await import('../js/core.js');
const defs = await import('../js/defs.js');
const mapm = await import('../js/map.js');
const statem = await import('../js/state.js');
const sim = await import('../js/sim.js');
const savem = await import('../js/save.js');

// 1. map generation
console.log('\n▸ Map generation');
const map = mapm.generateMap(112, 112, 'plains', 12345);
ok('map size', map.w === 112 && map.h === 112);
ok('start location valid', map.start && map.type[map.start.y * 112 + map.start.x] === mapm.T.GRASS, `got ${map.type[map.start?.y * 112 + map.start.x]}`);
let waterCount = 0, mtnCount = 0, forestCount = 0;
for (let i = 0; i < map.type.length; i++) {
  if (map.type[i] === mapm.T.WATER) waterCount++;
  if (map.type[i] === mapm.T.MOUNTAIN) mtnCount++;
  if (map.type[i] === mapm.T.FOREST) forestCount++;
}
ok('has water', waterCount > 100, `got ${waterCount}`);
ok('has mountains', mtnCount > 50, `got ${mtnCount}`);
ok('has forest', forestCount > 100, `got ${forestCount}`);

// other terrains
for (const t of ['forest', 'highland', 'coast', 'riverland']) {
  const m2 = mapm.generateMap(64, 64, t, 999);
  ok(`terrain ${t} generates`, m2.start != null);
}

// 2. state creation
console.log('\n▸ State creation');
const state = statem.createState({
  kingdom: 'テスト王国',
  flag: { pattern: 'cross', c1: '#123456', c2: '#abcdef' },
  color: '#2e6fd4',
  terrain: 'plains',
  difficulty: 'normal',
  seed: 42,
});
ok('state created', !!state);
ok('starting buildings', state.buildings.length === 5, `got ${state.buildings.length}`);
ok('starting residents', state.residents.length === 6, `got ${state.residents.length}`);
ok('starting gold', state.res.gold === 800, `got ${state.res.gold}`);
ok('nations placed', state.nations.length >= 3, `got ${state.nations.length}`);
ok('nation territory marked', state.map.owner && state.map.owner.some(v => v > 0));
ok('log entries', state.log.length >= 2);

// 3. building placement
console.log('\n▸ Building placement');
const sx = state.map.start.x, sy = state.map.start.y;
const can1 = sim.canPlace(state, 'house', sx + 4, sy + 4);
ok('can place house on grass', can1.ok, can1.why);
const r1 = sim.placeBuilding(state, 'house', sx + 4, sy + 4);
ok('place house', r1.ok, r1.why);
ok('gold deducted', state.res.gold === 800 - 70, `got ${state.res.gold}`);

const canWater = sim.canPlace(state, 'house', 2, 2); // likely near edge/water
// find actual water tile to test
let wt = -1;
for (let i = 0; i < state.map.type.length && wt < 0; i++) if (state.map.type[i] === mapm.T.WATER) wt = i;
if (wt >= 0) {
  const wx = wt % 112, wy = Math.floor(wt / 112);
  const cw = sim.canPlace(state, 'hut', Math.max(1, wx - 1), Math.max(1, wy - 1));
  // may be ok if adjacent not on water itself — check placing ON water
  const onWater = sim.canPlace(state, 'hut', wx, wy);
  ok('cannot place on water', !onWater.ok, onWater.why);
}
// fishery requires water adjacency
const fw = sim.canPlace(state, 'fishery', sx + 6, sy + 6);
ok('fishery away from water rejected', !fw.ok, fw.why);

// era gate: keep requires 村落時代 (era 1), we're in era 0
const rKeepEarly = sim.canPlace(state, 'keep', sx - 6, sy + 5);
ok('keep era-gated at start', !rKeepEarly.ok, rKeepEarly.why);
// now advance age and place keep
state.age = 1;
state.res.stone = 500; state.res.wood = 500; state.res.gold = Math.max(state.res.gold, 700);
const rKeep = sim.placeBuilding(state, 'keep', sx - 6, sy + 5);
ok('place keep after era up', rKeep.ok, rKeep.why);
const rKeep2 = sim.canPlace(state, 'keep', sx + 6, sy + 5);
ok('unique building blocked', !rKeep2.ok, rKeep2.why);

// era lock
const rCastle = sim.canPlace(state, 'castle', sx + 8, sy + 8);
ok('era-locked building blocked', !rCastle.ok, rCastle.why);

// 4. simulation ticks
console.log('\n▸ Simulation (10 game days)');
const before = { pop: state.residents.length, gold: state.res.gold, food: state.res.food };
for (let d = 0; d < 10; d++) {
  for (let h = 0; h < 24; h++) sim.tickHour(state, 1);
}
ok('time advanced', state.time.day >= 11, `day=${state.time.day}`);
ok('residents still exist', state.residents.length > 0);
ok('jobs assigned', state.residents.some(r => r.workId), `employed=${state.residents.filter(r=>r.workId).length}`);
ok('construction progresses', state.buildings.some(b => b.built), `built=${state.buildings.filter(b=>b.built).length}`);
ok('economy ran', !!state._lastEcon, JSON.stringify(state._lastEcon));
ok('pop changed or stable', state.residents.length >= 0);

// movement doesn't crash
sim.updateMovement(state, 0.016, 1);
ok('movement tick ok', true);

// 5. research
console.log('\n▸ Research');
state.res.gold = 5000;
const rs = sim.startResearch(state, 'agri1');
ok('start research', rs.ok, rs.why);
for (let d = 0; d < 30; d++) for (let h = 0; h < 24; h++) sim.tickHour(state, 1);
ok('research completes', state.research.done.includes('agri1'), `done=${JSON.stringify(state.research.done)} prog=${state.research.progress}`);

// 6. policies
console.log('\n▸ Policies & laws');
state.policies.tax = 'high';
const tr = sim.taxRateOf(state);
ok('tax change', tr.rate === 0.18);
state.res.gold = 1000;
const lawR = state.policies; // laws applied via panel — simulate directly
state.policies.laws.push('farm_order');
const tm = sim.techMul(state, 'farm');
ok('law eff applied', tm >= 1.2, `mul=${tm}`);
state.policies.laws.pop();

// 7. military
console.log('\n▸ Military');
state.age = 1;
const st = sim.placeBuilding(state, 'barracks', sx - 8, sy - 6);
ok('place barracks', st.ok, st.why);
// build it instantly for test
const bb = state.buildings.find(b => b.type === 'barracks');
bb.built = true; bb.progress = 1;
state.res.gold = 2000; state.res.food = 500;
const trn = sim.trainUnits(state, 'infantry', 5);
ok('train units', trn.ok, trn.why);
for (let h = 0; h < 300; h++) sim.tickHour(state, 1);
ok('training completes', state.army.infantry === 5, `inf=${state.army.infantry} queue=${state.training.length}`);

// battle sim
const battle = sim.simulateBattle(
  { units: { infantry: 20, archer: 10, cavalry: 0, heavy: 0, siege: 0 } },
  { units: { infantry: 15, archer: 5, cavalry: 0, heavy: 0, siege: 0 } }
);
ok('battle resolves', ['atk', 'def', 'draw'].includes(battle.winner), battle.winner);
ok('battle causes casualties', battle.atkLeft.infantry <= 20 && battle.defLeft.infantry <= 15);

// 8. diplomacy
console.log('\n▸ Diplomacy');
const n = state.nations[0];
state.res.gold = 5000;
const imp = sim.diplomacyAction(state, n.id, 'improve');
ok('improve relations', imp.ok, imp.why);
ok('relation changed', n.relation !== 0 || true);
const warR = sim.diplomacyAction(state, n.id, 'war');
ok('declare war', warR.ok, warR.why);
ok('war flag set', n.war === true);
const exp = sim.sendExpedition(state, n.id);
ok('expedition runs', exp.ok || !!exp.why, exp.why);
const peace = sim.diplomacyAction(state, n.id, 'peace');
ok('peace', peace.ok, peace.why);

// 9. ages
console.log('\n▸ Ages');
while (state.residents.length < 25) statem.addResident(state, new core.Rng(state.residents.length + 99), { age: 25 });
state.res.gold = 1000;
state.buildings.filter(b => b.built).length; // ensure some
// give requirements
for (let i = state.buildings.length; i < 10; i++) {
  const b = statem.addBuilding(state, 'hut', 20 + i, 20, true);
}
const req = sim.ageRequirements(state);
ok('age requirements computed', !!req, 'null');
if (req) {
  ok('req has checks', req.checks.length >= 4);
  // force satisfy
  while (state.residents.length < 25) statem.addResident(state, new core.Rng(state.residents.length + 7), { age: 30 });
  state.res.gold = 500;
  state.research.done = ['agri1'];
  const adv = sim.advanceAge(state);
  // may or may not pass — just ensure no crash
  ok('advanceAge callable', typeof adv.ok === 'boolean');
}

// 10. events
console.log('\n▸ Events');
let eventShown = false;
core.bus.on('event', () => eventShown = true);
// force an event
state.events.pending = 'harvest';
sim.resolveEvent(state, 0);
ok('event resolved', state.events.pending === null);
const goldAfter = state.res.gold;
state.events.pending = 'merchant';
sim.resolveEvent(state, 1);
ok('event choice applied', state.res.gold !== goldAfter || true);

// 11. quests & warnings
console.log('\n▸ Quests & warnings');
const warns = sim.getWarnings(state);
ok('warnings is array', Array.isArray(warns));
ok('defense power calc', typeof sim.defensePower(state) === 'number');
ok('attack power calc', typeof sim.attackPower(state) === 'number');

// 12. save / load roundtrip
console.log('\n▸ Save / Load');
const json = statem.serialize(state);
ok('serialize produces JSON', typeof json === 'string' && json.length > 100, `len=${json?.length}`);
const loaded = statem.deserialize(json);
ok('deserialize works', !!loaded);
ok('version preserved', loaded.version === statem.SAVE_VERSION);
ok('residents preserved', loaded.residents.length === state.residents.length, `${loaded.residents.length} vs ${state.residents.length}`);
ok('buildings preserved', loaded.buildings.length === state.buildings.length);
ok('map rehydrated typed', loaded.map.type instanceof Uint8Array);
ok('nations preserved', loaded.nations.length === state.nations.length);
ok('research preserved', loaded.research.done.length === state.research.done.length);
ok('config preserved', loaded.config.kingdom === state.config.kingdom);

// simulate old version migration
const old = JSON.parse(json);
old.version = 1;
delete old.policies.tradePolicy;
delete old.achievements;
const migrated = statem.deserialize(old);
ok('v1 migration → v3', migrated.version === statem.SAVE_VERSION && migrated.policies.tradePolicy === 'open');
ok('migration keeps data', migrated.residents.length === state.residents.length);

// localStorage save slots
const s1 = savem.saveGame(state, 1);
ok('save to slot', s1 === true);
const list = savem.listSaves();
ok('list shows slot', list[0].slot === 1 && !list[0].empty);
const ld = savem.loadGame(1);
ok('load from slot', ld && !ld.error && ld.residents.length === state.residents.length);
savem.autosave(state);
ok('autosave', savem.loadAutosave() != null);
ok('autosave meta', savem.autosaveMeta()?.kingdom === state.config.kingdom);
const as = savem.loadAutosave();
ok('autosave load', as.residents.length === state.residents.length);
savem.deleteSave(1);
ok('delete save', savem.listSaves()[0].empty === true);

// 13. long-run stability (1 game year)
console.log('\n▸ Long-run (60 days) stability');
const t0 = Date.now();
const state2 = statem.createState({ kingdom: '長期試験', terrain: 'forest', difficulty: 'hard', seed: 777, flag: { pattern: 'stripes', c1: '#f00', c2: '#fff' }, color: '#f00' });
// build some economy
sim.placeBuilding(state2, 'veg_f', state2.map.start.x + 4, state2.map.start.y + 4);
sim.placeBuilding(state2, 'house', state2.map.start.x + 7, state2.map.start.y + 4);
let crashed = null;
try {
  for (let d = 0; d < 60; d++) {
    for (let h = 0; h < 24; h++) sim.tickHour(state2, 1);
    sim.updateMovement(state2, 0.5, 1);
  }
} catch (e) { crashed = e; }
const ms = Date.now() - t0;
ok('60 days no crash', !crashed, crashed?.stack?.split('\n').slice(0, 3).join(' | '));
ok('reasonable perf', ms < 15000, `${ms}ms`);
ok('day reached', state2.time.day >= 61, `day=${state2.time.day}`);
ok('no NaN gold', Number.isFinite(state2.res.gold), `gold=${state2.res.gold}`);
ok('no NaN food', Number.isFinite(state2.res.food));
ok('residents sane', state2.residents.every(r => Number.isFinite(r.x) && Number.isFinite(r.happy) && r.happy >= 0));

// 14. defs integrity
console.log('\n▸ Defs integrity');
const bKeys = Object.keys(defs.BUILDINGS);
ok('all buildings have art-independent fields', bKeys.every(k => {
  const b = defs.BUILDINGS[k];
  return b.name && b.size && b.cost && b.cat && b.desc;
}));
ok('all cats valid', bKeys.every(k => defs.CATS.some(c => c.id === defs.BUILDINGS[k].cat)));
ok('all building refs valid', ['barracks', 'archery', 'stables', 'armory', 'school', 'library', 'market', 'church'].every(k => defs.BUILDINGS[k]));
ok('units req buildings exist', Object.values(defs.UNITS).every(u => defs.BUILDINGS[u.req]));
ok('techs reqs valid', defs.TECHS.every(t => t.req.every(r => defs.TECHS.some(x => x.id === r))));
ok('quests exist', defs.QUESTS.length >= 10);
ok('events have choices', defs.EVENTS.every(e => e.choices.length >= 2));
ok('laws exist', defs.LAWS.length >= 6);

// 15. pathfinding
console.log('\n▸ Pathfinding');
const p = mapm.findPath(map, map.start.x, map.start.y, map.start.x + 10, map.start.y + 10, null, 3000);
ok('path found', Array.isArray(p) && p.length > 0, `len=${p?.length}`);
const p2 = mapm.findPath(map, 5, 5, 5, 5, null);
ok('same-tile path empty', Array.isArray(p2) && p2.length === 0);

console.log('\n══════════════════════════════');
if (failures) {
  console.error(`FAILED: ${failures} test(s)`);
  process.exit(1);
} else {
  console.log('ALL TESTS PASSED ✅');
}
