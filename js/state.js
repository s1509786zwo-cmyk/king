// ═══════════════════════════════════════════════════════════
// KINGDOMS state — game state creation & serialization
// ═══════════════════════════════════════════════════════════
import { Rng } from './core.js';
import { generateMap, T } from './map.js';
import { BUILDINGS, NATION_DEFS, DIFFICULTIES, TERRAIN_TYPES, TAX_LEVELS } from './defs.js';

export const SAVE_VERSION = 3;

export function createState(config) {
  const seed = config.seed ?? (Math.floor(Math.random() * 1e9));
  const diff = DIFFICULTIES.find(d => d.id === config.difficulty) || DIFFICULTIES[1];
  const terrain = TERRAIN_TYPES.find(t => t.id === config.terrain) || TERRAIN_TYPES[0];
  const map = generateMap(112, 112, config.terrain, seed);
  const rng = new Rng(seed ^ 0xabc123);

  const res = {
    gold: diff.gold, wood: diff.wood, stone: diff.stone, iron: 60,
    food: diff.food, wheat: 60, meat: 20, fish: 20, cloth: 10, tools: 10,
  };

  const state = {
    version: SAVE_VERSION,
    config: {
      kingdom: config.kingdom || 'アストリア',
      flag: config.flag || { pattern: 'cross', c1: '#1d4e89', c2: '#f2d06b' },
      color: config.color || '#2e6fd4',
      terrain: config.terrain || 'plains',
      difficulty: config.difficulty || 'normal',
      seed,
    },
    difficulty: diff,
    terrainMods: { food: terrain.fish || terrain.food, wood: terrain.wood, stone: terrain.stone, fish: terrain.fish || 1 },
    time: { day: 1, hour: 6, year: 1, season: 0, speed: 1, totalHours: 6, autosaveAt: 0 },
    map,
    res,
    resCap: 500,
    buildings: [],
    residents: [],
    army: { infantry: 0, archer: 0, cavalry: 0, heavy: 0, siege: 0 },
    training: [],           // {unit, count, left, total}
    research: { done: [], current: null, progress: 0 },
    age: 0,
    policies: {
      tax: 'normal',
      laws: [],
      budgets: { public: 30, military: 30, education: 30, health: 30 }, // % of income
      foodReserve: 0.3,     // keep this fraction of cap as reserve (not sold)
      tradePolicy: 'open',  // open | protectionist | mercantile
    },
    nations: [],
    events: { pending: null, cd: {}, seen: [], history: [] },
    quests: { done: [], current: 0 },
    achievements: [],
    stats: { warsWon: 0, warsLost: 0, peakPop: 0, builtTotal: 0, earned: 0, spent: 0, battles: 0, founded: 1 },
    log: [],
    camera: { fx: map.start.x, fy: map.start.y, zoom: 1, rot: 0 },
    flags: { warned: {} },
    gameOver: null,
    victory: null,
    _nextId: 1,
  };

  // foreign nations placed on map
  placeNations(state, rng);

  // starting settlement: keep plot + a few houses
  const sx = map.start.x, sy = map.start.y;
  addBuilding(state, 'hut', sx - 2, sy - 1, true);
  addBuilding(state, 'hut', sx + 1, sy - 1, true);
  addBuilding(state, 'well', sx, sy + 1, true);
  addBuilding(state, 'wheat_f', sx - 2, sy + 1, true);
  addBuilding(state, 'lumber', sx + 3, sy + 1, true);

  // starting residents
  const jobs0 = ['farmer', 'farmer', 'lumberjack', 'lumberjack', 'idle', 'idle'];
  for (let i = 0; i < 6; i++) addResident(state, rng, { job: jobs0[i], age: rng.int(18, 42) });

  log(state, '👑', `${state.config.kingdom}の歴史が始まりました。小さな集落を大王国へと築き上げましょう。`, 'story');
  log(state, '📜', '目標を達成し、時代を乗り越えてください。左のメニューから建築・政策・外交を行えます。', 'info');
  return state;
}

function placeNations(state, rng) {
  const map = state.map;
  const spots = [];
  const margin = 14;
  const candidates = [
    [margin, margin], [map.w - margin, margin],
    [margin, map.h - margin], [map.w - margin, map.h - margin],
    [Math.floor(map.w / 2), margin], [Math.floor(map.w / 2), map.h - margin],
  ];
  for (const [x, y] of candidates) {
    // find nearest land
    let best = null, bd = 1e9;
    for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 3 || yy < 3 || xx >= map.w - 3 || yy >= map.h - 3) continue;
      const t = map.type[yy * map.w + xx];
      if (t === T.WATER || t === T.MOUNTAIN) continue;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = { x: xx, y: yy }; }
    }
    if (best) spots.push(best);
  }
  // pick up to 4 spread out
  const chosen = [];
  for (const s of spots) {
    if (chosen.every(c => Math.hypot(c.x - s.x, c.y - s.y) > 28)) chosen.push(s);
    if (chosen.length >= 4) break;
  }
  chosen.forEach((pos, i) => {
    const def = NATION_DEFS[i % NATION_DEFS.length];
    state.nations.push({
      id: i + 1,
      name: def.name, color: def.color, flag: def.flag, king: def.king,
      policy: def.policy,
      power: 40 * def.power + rng.float(0, 15),
      eco: 40 + rng.float(0, 20),
      relation: rng.int(-15, 25),
      war: false, ally: false, trade: false, nap: false,
      defeated: false, tributed: 0,
      x: pos.x, y: pos.y,
      stance: def.policy, // policy influences AI
      lastAction: 0,
      warScore: 0, // + player winning
    });
    // mark territory owner around their capital
    const nid = i + 1;
    for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 8; dx++) {
      const xx = pos.x + dx, yy = pos.y + dy;
      if (xx < 0 || yy < 0 || xx >= map.w || yy >= map.h) continue;
      if (dx * dx + dy * dy <= 64) {
        const j = yy * map.w + xx;
        if (map.type[j] !== T.WATER && map.type[j] !== T.MOUNTAIN) map.owner = map.owner || new Uint8Array(map.w * map.h), map.owner[j] = nid;
      }
    }
  });
}

export function addBuilding(state, type, x, y, instant = false) {
  const def = BUILDINGS[type];
  const b = {
    id: state._nextId++,
    type, x, y,
    built: instant,
    progress: instant ? 1 : 0,
    active: true,
    jobs: 0,          // filled slots
    stock: 0,         // production progress accumulator
    era: state.age,
    hp: 100,
    rot: 0,
  };
  state.buildings.push(b);
  if (instant) state.stats.builtTotal++;
  return b;
}

export function addResident(state, rng, opts = {}) {
  const isF = opts.gender ? opts.gender === 'f' : rng.chance(0.5);
  const first = opts.first || (isF
    ? ['エレナ', 'ソフィア', 'マーガレット', 'リリア', 'クロエ', 'アイリス', 'ノラ', 'セラ', 'ユマ', 'エヴァ', 'ローズ', 'ミラ'][rng.int(0, 11)]
    : ['アルン', 'カイル', 'ガレット', 'ルカ', 'オスカー', 'フィン', 'レオ', 'シド', 'ノア', 'イーノ', 'タロス', 'デン'][rng.int(0, 11)]);
  const last = opts.last || ['グリーンウッド', 'ストーンヘイム', 'レイブロック', 'ダスクヴェール', 'ホワイトフォード', 'アイアンウッド', 'オールドリーチ', 'ショアモア'][rng.int(0, 7)];
  const r = {
    id: state._nextId++,
    first, last,
    name: `${first} ${last}`,
    gender: isF ? 'f' : 'm',
    age: opts.age ?? rng.int(16, 55),
    job: opts.job || 'idle',
    homeId: null,
    workId: null,
    health: rng.int(80, 100),
    happy: rng.int(55, 75),
    hunger: rng.int(70, 95),
    wealth: rng.int(5, 30),
    x: opts.x ?? state.map.start.x + rng.float(-2, 2),
    y: opts.y ?? state.map.start.y + rng.float(-2, 2),
    path: null, pathI: 0,
    tx: null, ty: null,
    state: 'idle', // idle | toWork | working | toHome | toMarket
    think: rng.float(0, 4),
    spouseId: null, parentId: null,
    sick: 0,
    edu: 0,
  };
  state.residents.push(r);
  state.stats.peakPop = Math.max(state.stats.peakPop, state.residents.length);
  return r;
}

// ── log ──
export function log(state, icon, text, type = 'info') {
  state.log.unshift({ d: state.time.day, y: state.time.year, icon, text, type, t: Date.now() });
  if (state.log.length > 80) state.log.length = 80;
}

// ═══════════ serialization ═══════════

export function serialize(state) {
  // strip transient fields
  const s = JSON.parse(JSON.stringify(state, (k, v) => {
    if (k === 'path') return undefined;
    if (k === 'tx' || k === 'ty') return undefined;
    if (k === 'difficulty' || k === 'terrainMods') return undefined; // re-derived on load
    return v;
  }));
  s.version = SAVE_VERSION;
  // typed arrays → plain
  s.map = {
    w: state.map.w, h: state.map.h,
    type: Array.from(state.map.type),
    elev: Array.from(state.map.elev),
    variant: Array.from(state.map.variant),
    moist: undefined,
    treeT: Array.from(state.map.treeT),
    start: state.map.start,
    seed: state.map.seed,
    owner: state.map.owner ? Array.from(state.map.owner) : null,
  };
  return JSON.stringify(s);
}

export function deserialize(json) {
  let data = typeof json === 'string' ? JSON.parse(json) : json;
  data = migrate(data);
  const diff = DIFFICULTIES.find(d => d.id === data.config.difficulty) || DIFFICULTIES[1];
  const terrain = TERRAIN_TYPES.find(t => t.id === data.config.terrain) || TERRAIN_TYPES[0];
  data.difficulty = diff;
  data.terrainMods = { food: terrain.food, wood: terrain.wood, stone: terrain.stone, fish: terrain.fish || 1 };
  // rehydrate map typed arrays
  const m = data.map;
  const map = {
    w: m.w, h: m.h,
    type: Uint8Array.from(m.type),
    elev: Float32Array.from(m.elev),
    variant: Uint8Array.from(m.variant),
    treeT: Float32Array.from(m.treeT),
    start: m.start, seed: m.seed,
    owner: m.owner ? Uint8Array.from(m.owner) : undefined,
  };
  data.map = map;
  // ensure collections exist (forward-compat safety)
  data.nations ??= [];
  data.quests ??= { done: [], current: 0 };
  data.achievements ??= [];
  data.training ??= [];
  data.events ??= { pending: null, cd: {}, seen: [], history: [] };
  data.log ??= [];
  data.stats ??= { warsWon: 0, warsLost: 0, peakPop: 0, builtTotal: 0, earned: 0, spent: 0, battles: 0, founded: 1 };
  data.flags ??= { warned: {} };
  data.gameOver ??= null;
  data.victory ??= null;
  data._nextId ??= (data.buildings.length + data.residents.length + 1000);
  data.version = SAVE_VERSION;
  return data;
}

// version migrations — never destroy data, only upgrade
const MIGRATIONS = {
  // v1 → v2: add policies.tradePolicy & budgets
  1: (d) => {
    d.policies = d.policies || {};
    d.policies.tradePolicy ??= 'open';
    d.policies.budgets ??= { public: 30, military: 30, education: 30, health: 30 };
    d.policies.foodReserve ??= 0.3;
    d.version = 2;
    return d;
  },
  // v2 → v3: add achievements/stats/logs
  2: (d) => {
    d.achievements ??= [];
    d.stats ??= { warsWon: 0, warsLost: 0, peakPop: 0, builtTotal: 0, earned: 0, spent: 0, battles: 0, founded: 1 };
    d.log ??= [];
    d.version = 3;
    return d;
  },
};

export function migrate(data) {
  let v = data.version || 1;
  let guard = 0;
  while (v < SAVE_VERSION && guard++ < 20) {
    const fn = MIGRATIONS[v];
    if (!fn) { data.version = SAVE_VERSION; break; }
    data = fn(data);
    v = data.version;
  }
  return data;
}
