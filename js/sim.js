// ═══════════════════════════════════════════════════════════
// KINGDOMS sim — core simulation: time, construction, economy,
// residents, research, military, diplomacy, events, ages
// ═══════════════════════════════════════════════════════════
import { Rng, clamp, bus, fmt } from './core.js';
import { T, findPath, inB, isWater, isForest, isMountain } from './map.js';
import { BUILDINGS, TECHS, LAWS, TAX_LEVELS, UNITS, COUNTER, EVENTS, RES, RES_KEYS, AGES, totalSoldiers, QUESTS, ACHIEVEMENTS } from './defs.js';
import { log, addResident, addBuilding } from './state.js';

const rng = new Rng((Date.now() & 0xffff) ^ 0x51ed);

// ── helpers ──
export function popOf(s) { return s.residents.length; }
export function housingCap(s) {
  let c = 0;
  for (const b of s.buildings) if (b.built) c += BUILDINGS[b.type].pop || 0;
  return c;
}
export function employed(s) { return s.residents.filter(r => r.workId).length; }

export function techMul(s, key) {
  let m = 1;
  for (const t of TECHS) {
    if (s.research.done.includes(t.id) && t.eff && t.eff[key] != null) m *= t.eff[key];
  }
  for (const id of s.policies.laws) {
    const L = LAWS.find(l => l.id === id);
    if (L && L.eff && L.eff[key] != null) m *= L.eff[key];
  }
  if (key === 'happy') { // additive keys handled separately
    m = 1;
    for (const t of TECHS) if (s.research.done.includes(t.id) && t.eff?.happy) m += t.eff.happy;
    for (const id of s.policies.laws) { const L = LAWS.find(l => l.id === id); if (L?.eff?.happy) m += L.eff.happy; }
    return m;
  }
  return m;
}

export function avgHappy(s) {
  if (!s.residents.length) return 50;
  let sum = 0;
  for (const r of s.residents) sum += r.happy;
  return sum / s.residents.length;
}

export function taxRateOf(s) {
  const t = TAX_LEVELS.find(x => x.id === s.policies.tax) || TAX_LEVELS[2];
  return t;
}

export function totalUpkeep(s) {
  let u = 0;
  const kingdomMul = techMul(s, 'kingdomUp');
  const lawMul = s.policies.laws.length ? LAWS.filter(l => s.policies.laws.includes(l.id)).reduce((a, l) => a * (l.eff?.upkeep || 1), 1) : 1;
  for (const b of s.buildings) {
    if (!b.built) continue;
    const d = BUILDINGS[b.type];
    let up = d.upkeep || 0;
    if (d.cat === 'kingdom') up *= kingdomMul;
    u += up;
  }
  u *= lawMul;
  u += totalSoldiers(s) * 0.4 * techMul(s, 'soldierUp');
  return u;
}

export function defensePower(s) {
  let d = 0;
  const defMul = techMul(s, 'def');
  for (const b of s.buildings) {
    if (!b.built) continue;
    const def = BUILDINGS[b.type].def || 0;
    if (def) d += def * (1 + (b.level || 1) * 0.2);
  }
  d *= defMul;
  d += totalSoldiers(s) * 3;
  d += popOf(s) * 0.12;          // 民兵（住民は自衛に加わる）
  d += avgHappy(s) * 0.2;
  return Math.round(d);
}

export function attackPower(s) {
  let a = 0;
  const atkMul = techMul(s, 'atk');
  const army = s.army;
  for (const k of Object.keys(UNITS)) {
    let u = UNITS[k].atk * (army[k] || 0);
    if (k === 'cavalry') u *= techMul(s, 'cav');
    a += u;
  }
  return Math.round(a * atkMul);
}

// ── tile occupancy ──
export function occupancySet(s) {
  const set = new Set();
  for (const b of s.buildings) {
    const d = BUILDINGS[b.type];
    const [w, h] = d.size;
    for (let y = b.y; y < b.y + h; y++) for (let x = b.x; x < b.x + w; x++) set.add(y * s.map.w + x);
  }
  for (const n of s.nations) {
    if (n.defeated) continue;
    for (let dy = -2; dy <= 3; dy++) for (let dx = -2; dx <= 3; dx++) {
      const x = n.x + dx, y = n.y + dy;
      if (inB(s.map, x, y)) set.add(y * s.map.w + x);
    }
  }
  return set;
}

export function tileOwner(s, x, y) {
  if (!s.map.owner) return 0;
  if (!inB(s.map, x, y)) return -1;
  return s.map.owner[y * s.map.w + x];
}

export function canPlace(s, type, x, y) {
  const d = BUILDINGS[type];
  if (!d) return { ok: false, why: '不正な建物' };
  const [w, h] = d.size;
  if (x < 1 || y < 1 || x + w >= s.map.w - 1 || y + h >= s.map.h - 1) return { ok: false, why: 'マップ外です' };
  if ((d.era || 0) > s.age) return { ok: false, why: `${AGES[d.era].name}以降に解禁` };
  if (d.unique && s.buildings.some(b => b.type === type)) return { ok: false, why: '既に建設済み（一棟のみ）' };

  const occ = occupancySet(s);
  let hasWater = false, hasForest = false, hasMountain = false;
  for (let y2 = y; y2 < y + h; y2++) for (let x2 = x; x2 < x + w; x2++) {
    if (occ.has(y2 * s.map.w + x2)) return { ok: false, why: '他の建物と重なっています' };
    const owner = tileOwner(s, x2, y2);
    if (owner > 0) return { ok: false, why: '他国の領土です' };
    const t = s.map.type[y2 * s.map.w + x2];
    if (t === T.WATER) return { ok: false, why: '水上には建設できません' };
    if (t === T.MOUNTAIN) return { ok: false, why: '山には建設できません' };
    if (t === T.MARSH) return { ok: false, why: '湿地は建設できません' };
    if (isWater(s.map, x2 - 1, y2) || isWater(s.map, x2 + 1, y2) || isWater(s.map, x2, y2 - 1) || isWater(s.map, x2, y2 + 1)) hasWater = true;
    if (isForest(s.map, x2 - 1, y2) || isForest(s.map, x2 + 1, y2) || isForest(s.map, x2, y2 - 1) || isForest(s.map, x2, y2 + 1)
      || isForest(s.map, x2 - 1, y2 - 1) || isForest(s.map, x2 + 1, y2 + 1) || isForest(s.map, x2 + 1, y2 - 1) || isForest(s.map, x2 - 1, y2 + 1)) hasForest = true;
    if (isMountain(s.map, x2 - 1, y2) || isMountain(s.map, x2 + 1, y2) || isMountain(s.map, x2, y2 - 1) || isMountain(s.map, x2, y2 + 1)) hasMountain = true;
  }
  if (d.water && !hasWater) return { ok: false, why: '水辺にのみ建設できます' };
  if (d.forest && !hasForest) return { ok: false, why: '森に隣接する場所が必要です' };
  if (d.mountain && !hasMountain) return { ok: false, why: '山に隣接する場所が必要です' };

  // cost
  for (const k of Object.keys(d.cost)) {
    if ((s.res[k] || 0) < d.cost[k]) return { ok: false, why: `${k}が不足しています` };
  }
  return { ok: true };
}

export function placeBuilding(s, type, x, y) {
  const chk = canPlace(s, type, x, y);
  if (!chk.ok) return chk;
  const d = BUILDINGS[type];
  for (const k of Object.keys(d.cost)) { s.res[k] -= d.cost[k]; s.stats.spent += d.cost[k] || 0; }
  const b = addBuilding(s, type, x, y, false);
  b.level = 1;
  carveRoad(s, b);
  log(s, d.icon, `${d.name}の建設を開始しました。`, 'build');
  bus.emit('changed');
  return { ok: true, b };
}

// ── 街道の自動敷設: 新しい建物を既存の道網へ繋ぐ ──
export function carveRoad(s, b) {
  const d = BUILDINGS[b.type];
  const map = s.map;
  const [w, h] = d.size;
  const cx = b.x + w / 2, cy = b.y + h / 2;
  // 建物の外周タイル
  const ring = [];
  for (let x = b.x; x < b.x + w; x++) { ring.push([x, b.y - 1]); ring.push([x, b.y + h]); }
  for (let y = b.y; y < b.y + h; y++) { ring.push([b.x - 1, y]); ring.push([b.x + w, y]); }
  const usable = (x, y) => {
    if (!inB(map, x, y)) return false;
    const t = map.type[y * map.w + x];
    return t === T.GRASS || t === T.SAND || t === T.MARSH || t === T.ROAD;
  };
  // 近くの道を探す
  let target = null, bestD = 1e9;
  const R = 22;
  for (let y = Math.max(0, b.y - R); y < Math.min(map.h, b.y + h + R); y++) {
    for (let x = Math.max(0, b.x - R); x < Math.min(map.w, b.x + w + R); x++) {
      if (map.type[y * map.w + x] !== T.ROAD) continue;
      const dd = Math.abs(x - cx) + Math.abs(y - cy);
      if (dd < bestD) { bestD = dd; target = [x, y]; }
    }
  }
  // 道がなければ最寄りの建設済み建物へ
  if (!target) {
    let best = null, bd = 1e9;
    for (const o of s.buildings) {
      if (o.id === b.id || !o.built) continue;
      const od = BUILDINGS[o.type];
      const dd = Math.abs(o.x + od.size[0] / 2 - cx) + Math.abs(o.y + od.size[1] / 2 - cy);
      if (dd < bd) { bd = dd; best = o; }
    }
    if (!best) return 0;
    const od = BUILDINGS[best.type];
    target = [best.x + Math.floor(od.size[0] / 2), best.y + od.size[1]];
    // 建物タイルは通行不可なので、外周に寄せる
    if (!usable(target[0], target[1])) {
      const cand = [[best.x - 1, best.y + od.size[1] - 1], [best.x + od.size[0], best.y + od.size[1] - 1],
        [best.x + od.size[0] - 1, best.y - 1], [best.x + od.size[0] - 1, best.y + od.size[1]]];
      target = cand.find(([x, y]) => usable(x, y)) || null;
      if (!target) return 0;
    }
  }
  const occ = occupancySet(s);
  let bestPath = null;
  for (const [sx0, sy0] of ring) {
    if (!usable(sx0, sy0)) continue;
    if (sx0 === target[0] && sy0 === target[1]) { bestPath = []; break; }
    const path = findPath(map, sx0, sy0, target[0], target[1], occ, 2600);
    if (path && (!bestPath || path.length < bestPath.length)) {
      bestPath = path;
      if (path.length <= 2) break;
    }
  }
  if (!bestPath || bestPath.length > 60) return 0;
  let n = 0;
  for (const p of bestPath) {
    const i = p.y * map.w + p.x;
    const t = map.type[i];
    if (t === T.GRASS || t === T.SAND || t === T.MARSH) { map.type[i] = T.ROAD; n++; }
  }
  return n;
}

export function cancelBuilding(s, id) {
  const i = s.buildings.findIndex(b => b.id === id);
  if (i < 0) return false;
  const b = s.buildings[i];
  if (b.built) return false;
  const d = BUILDINGS[b.type];
  for (const k of Object.keys(d.cost)) s.res[k] = (s.res[k] || 0) + d.cost[k] * 0.8;
  s.buildings.splice(i, 1);
  bus.emit('changed');
  return true;
}

export function demolishBuilding(s, id) {
  const i = s.buildings.findIndex(b => b.id === id);
  if (i < 0) return false;
  const b = s.buildings[i];
  const d = BUILDINGS[b.type];
  for (const k of Object.keys(d.cost)) s.res[k] = (s.res[k] || 0) + Math.floor(d.cost[k] * 0.4);
  s.buildings.splice(i, 1);
  // evict residents
  for (const r of s.residents) {
    if (r.homeId === id) r.homeId = null;
    if (r.workId === id) { r.workId = null; r.job = 'idle'; r.state = 'idle'; r.path = null; }
  }
  log(s, '🔨', `${d.name}を取り壊しました。`, 'build');
  bus.emit('changed');
  return true;
}

export function upgradeBuilding(s, id) {
  const b = s.buildings.find(x => x.id === id);
  if (!b || !b.built) return { ok: false, why: '建設中です' };
  b.level = b.level || 1;
  if (b.level >= 3) return { ok: false, why: '最大レベルです' };
  const d = BUILDINGS[b.type];
  const cost = {
    gold: Math.round((d.cost.gold || 0) * 0.7 * b.level),
    wood: Math.round((d.cost.wood || 0) * 0.5 * b.level),
    stone: Math.round((d.cost.stone || 0) * 0.5 * b.level),
  };
  for (const k of Object.keys(cost)) {
    if (!cost[k]) continue;
    if ((s.res[k] || 0) < cost[k]) return { ok: false, why: `${k}が不足しています` };
  }
  for (const k of Object.keys(cost)) if (cost[k]) { s.res[k] -= cost[k]; s.stats.spent += cost[k]; }
  b.level++;
  log(s, '⬆️', `${d.name}をレベル${b.level}に強化しました。`, 'build');
  bus.emit('changed');
  return { ok: true };
}

// ── production multiplier for a building ──
function prodMul(s, type, def) {
  let m = 1;
  const mods = s.terrainMods || { food: 1, wood: 1, stone: 1, fish: 1 };
  if (def.cat === 'food') m *= (mods.food || 1);
  if (def.out?.wood) m *= (mods.wood || 1);
  if (def.out?.stone) m *= (mods.stone || 1);
  if (def.out?.fish) m *= (mods.fish || 1);
  if (def.cat === 'food') m *= techMul(s, 'farm');
  if (type === 'ranch' || type === 'orchard') m *= techMul(s, 'ranch');
  if (def.out?.fish) m *= techMul(s, 'fish');
  if (type === 'market') m *= techMul(s, 'market');
  if (s.flags.farmDebuff && s.time.day < s.flags.farmDebuff.until && def.cat === 'food') m *= s.flags.farmDebuff.mul;
  m *= b_seasonMul;
  return m;
}
let b_seasonMul = 1;

export function setSeasonMul(m) { b_seasonMul = m; }

// ── construction & production (hourly) ──
function tickConstruction(s, hours) {
  const buildMul = 1 / (techMul(s, 'build'));
  const pubBoost = 1 + (s.policies.budgets.public / 100) * 0.6;
  const idleWorkers = s.residents.filter(r => !r.workId && r.age >= 14 && r.age < 65).length;
  const laborBoost = 1 + Math.min(idleWorkers, 30) * 0.015;
  for (const b of s.buildings) {
    if (b.built) continue;
    const d = BUILDINGS[b.type];
    const rate = (hours / d.time) * pubBoost * laborBoost * buildMul;
    b.progress = Math.min(1, (b.progress || 0) + rate);
    if (b.progress >= 1) {
      b.built = true;
      s.stats.builtTotal++;
      log(s, '🏗️', `${d.name}が完成しました！`, 'good');
      bus.emit('built', b);
    }
  }
}

function tickProduction(s, hours) {
  const cap = s.resCap;
  let storageFull = false;
  const lawFarm = s.policies.laws.includes('farm_order') ? 1.2 : 1;
  for (const b of s.buildings) {
    if (!b.built || !b.active || !b.jobs) continue;
    const d = BUILDINGS[b.type];
    if (!d.out) continue;

    // season effect for farms
    let m = prodMul(s, b.type, d);
    if (d.cat === 'food') m *= lawFarm;

    // inputs
    if (d.in) {
      let ok = true;
      for (const k of Object.keys(d.in)) {
        if ((s.res[k] || 0) < d.in[k] * b.jobs * hours) { ok = false; break; }
      }
      if (!ok) continue;
      for (const k of Object.keys(d.in)) s.res[k] -= d.in[k] * b.jobs * hours;
    }
    for (const k of Object.keys(d.out)) {
      const amt = d.out[k] * b.jobs * hours * m;
      const next = (s.res[k] || 0) + amt;
      if (k !== 'gold' && next > cap) { storageFull = true; continue; }
      s.res[k] = next;
      if (k === 'gold') s.stats.earned += amt;
    }
  }
  s.flags.storageFull = storageFull;
}

// ── 資源の1日あたり生産/消費（経済パネル表示用） ──
export function productionRates(s) {
  const out = {};
  for (const k of Object.keys(RES)) out[k] = { prod: 0, cons: 0 };
  const lawFarm = s.policies.laws.includes('farm_order') ? 1.2 : 1;
  for (const b of s.buildings) {
    if (!b.built || !b.active || !b.jobs) continue;
    const d = BUILDINGS[b.type];
    let m = prodMul(s, b.type, d);
    if (d.cat === 'food') m *= lawFarm;
    if (d.out) for (const k of Object.keys(d.out)) if (out[k]) out[k].prod += d.out[k] * b.jobs * 24 * m;
    if (d.in) for (const k of Object.keys(d.in)) if (out[k]) out[k].cons += d.in[k] * b.jobs * 24;
  }
  // 住民の食料消費
  const pop = popOf(s);
  out.food.cons += pop * 0.55;
  // 維持費（金貨）
  out.gold.cons += totalUpkeep(s);
  out.gold.prod += pop * taxRateOf(s).rate * 12 * (s.policies.laws.includes('tax_cut') ? 0.8 : 1) * techMul(s, 'income');
  return out;
}

// ── daily economy ──
function tickEconomyDay(s) {
  const pop = popOf(s);
  const employedN = employed(s);
  const tr = taxRateOf(s);
  const lawTax = s.policies.laws.includes('tax_cut') ? 0.8 : 1;
  const incomeMul = techMul(s, 'income');

  let taxIncome = pop * tr.rate * 12 * lawTax * incomeMul;
  if (s.policies.tradePolicy === 'mercantile') taxIncome *= 1.15;
  if (s.policies.tradePolicy === 'protectionist') taxIncome *= 0.9;

  // market sales of surplus goods
  const markets = s.buildings.filter(b => b.built && b.type === 'market' && b.jobs > 0).length;
  let marketIncome = 0;
  if (markets > 0) {
    const reserve = s.resCap * s.policies.foodReserve;
    const prices = { food: 1.2, meat: 2.5, fish: 2.0, cloth: 4.0, tools: 6.0, wheat: 0.8, wood: 0.5, stone: 0.6, iron: 1.5 };
    for (const k of ['food', 'meat', 'fish', 'cloth', 'tools', 'wheat']) {
      const threshold = k === 'food' ? Math.max(reserve, 50) : 20;
      const surplus = (s.res[k] || 0) - threshold;
      if (surplus <= 0) continue;
      const sell = Math.min(surplus, markets * 15);
      const priceMul = (s.policies.tradePolicy === 'mercantile' ? 1.3 : s.policies.tradePolicy === 'protectionist' ? 0.8 : 1) * techMul(s, 'market');
      const gain = sell * (prices[k] || 1) * 0.15 * priceMul;
      s.res[k] -= sell;
      marketIncome += gain;
    }
  }

  // trade agreements
  let tradeIncome = 0;
  for (const n of s.nations) {
    if (n.trade && !n.war && !n.defeated) tradeIncome += n.eco * 0.04 * techMul(s, 'trade');
  }
  // tribute from defeated nations
  for (const n of s.nations) if (n.defeated && n.tributed > 0) tradeIncome += n.tributed;

  const income = taxIncome + marketIncome + tradeIncome;
  const upkeep = totalUpkeep(s);
  const net = income - upkeep;

  // budgets spend from income
  const bud = s.policies.budgets;
  const budgetSpend = income * ((bud.public + bud.military + bud.education + bud.health) / 100) * 0.35;

  const before = s.res.gold;
  s.res.gold += net - budgetSpend;
  if (s.res.gold < 0) {
    // debt: services stall
    s.flags.debt = true;
    s.res.gold = Math.max(s.res.gold, -200);
  } else s.flags.debt = false;

  s._lastEcon = { income, upkeep, net, tax: taxIncome, market: marketIncome, trade: tradeIncome, budget: budgetSpend };

  // resident wages & wealth (flavor + taxes feel)
  for (const r of s.residents) {
    if (r.workId && r.age >= 14 && r.age < 65) r.wealth = Math.min(500, r.wealth + 2 + tr.rate * 10);
  }

  // food consumption
  consumeFood(s);

  // research progress (daily)
  tickResearchDay(s);

  // aging on year handled elsewhere
  bus.emit('econ');
}

function consumeFood(s) {
  const pop = popOf(s);
  let need = pop * 0.55;
  let happyFood = 0;
  // prefer food, then meat/fish, then wheat (half)
  const eat = (key, amt, val) => {
    const have = Math.floor(s.res[key] || 0);
    const used = Math.min(have, Math.max(0, Math.ceil(amt)));
    if (used > 0) s.res[key] -= used;
    return used * val;
  };
  // staple food first
  let got = eat('food', need, 1);
  happyFood += got;
  // meat & fish as luxury food
  if (got < need) {
    const extra = eat('meat', need - got, 1) + eat('fish', need - got, 1);
    got += extra;
    happyFood += extra * 1.5;
  }
  // raw wheat as last resort (half value)
  if (got < need) {
    const w = eat('wheat', (need - got) * 1.7, 0.6);
    got += w;
    happyFood += w * 0.5;
  }
  let shortage = need - got;
  // 緊急の食料購入: 金貨があれば市場から食料を買い付ける
  if (shortage > 0 && (s.res.gold || 0) > 40 && need > 0) {
    const buy = Math.min(shortage, Math.floor(need * 0.6));
    const price = 3.2;
    const afford = Math.floor((s.res.gold - 30) / price);
    const n2 = Math.max(0, Math.min(buy, afford));
    if (n2 > 0) {
      s.res.gold -= n2 * price;
      s.res.food = (s.res.food || 0) + n2;
      got += n2;
      shortage = need - got;
      if (!s.flags.boughtFoodAt || s.time.day - s.flags.boughtFoodAt >= 3) {
        s.flags.boughtFoodAt = s.time.day;
        log(s, '🪙', `食料不足のため市場から${n2}食料を緊急購入しました（${Math.round(n2 * price)}金貨）。`, 'warn');
      }
    }
  }
  s.flags.foodShortage = Math.max(0, shortage);
  if (shortage > 0) {
    // everyone a bit hungrier
    for (const r of s.residents) r.hunger = clamp(r.hunger + (shortage / Math.max(1, pop)) * 60, 0, 100);
  } else {
    for (const r of s.residents) r.hunger = clamp(r.hunger - 55, 0, 100);
    // cloth comfort bonus
    if ((s.res.cloth || 0) > pop * 0.05) for (const r of s.residents) r.happy = clamp(r.happy + 0.5, 0, 100);
  }
}

// ── jobs assignment ──
export function assignJobs(s) {
  const homes = s.buildings.filter(b => b.built && BUILDINGS[b.type].pop);
  const works = s.buildings.filter(b => b.built && BUILDINGS[b.type].jobs && b.active);
  for (const b of works) b.jobs = 0;
  // reset
  for (const r of s.residents) {
    r.homeId = null; r.workId = null;
    if (r.age < 14 || r.age >= 65) { r.job = 'idle'; }
  }
  // homes first (capacity)
  const capUsed = {};
  const adults = s.residents.filter(r => r.age >= 14);
  const others = s.residents.filter(r => r.age < 14);
  const order = [...adults, ...others];
  for (const r of order) {
    let best = null, bd = 1e9;
    for (const h of homes) {
      const used = capUsed[h.id] || 0;
      const cap = Math.round((BUILDINGS[h.type].pop || 0) * (1 + ((h.level || 1) - 1) * 0.3));
      if (used >= cap) continue;
      const dx = h.x - r.x, dy = h.y - r.y;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = h; }
    }
    if (best) { r.homeId = best.id; capUsed[best.id] = (capUsed[best.id] || 0) + 1; }
  }
  // jobs
  const jobType = {
    wheat_f: 'farmer', veg_f: 'farmer', orchard: 'farmer', ranch: 'farmer', fishery: 'farmer',
    lumber: 'lumberjack', sawmill: 'lumberjack',
    quarry: 'miner', mine: 'miner',
    smithy: 'craftsman', mill: 'craftsman', windmill: 'craftsman', bakery: 'craftsman', warehouse: 'craftsman',
    market: 'merchant',
    barracks: 'soldier', archery: 'soldier', stables: 'soldier', armory: 'soldier', tower: 'soldier', gate: 'soldier',
    hospital: 'doctor', church: 'priest', cathedral: 'priest',
    school: 'teacher', library: 'teacher',
    keep: 'merchant', castle: 'merchant', council: 'merchant', embassy: 'merchant',
    tavern: 'merchant', manor: 'merchant',
  };
  for (const r of order) {
    if (r.age < 14 || r.age >= 65) continue;
    if (r.workId) continue;
    let best = null, bd = 1e9, bestDef = null;
    for (const w of works) {
      const d = BUILDINGS[w.type];
      if (w.jobs >= d.jobs) continue;
      const jt = jobType[w.type];
      if (r.job !== 'idle' && r.job !== jt && r.homeId) {
        // keep previous job if possible
      }
      const dx = w.x - r.x, dy = w.y - r.y;
      const dist = dx * dx + dy * dy;
      const pref = (r.job === jt) ? -1e6 : 0;
      // 食料チェーン → 生産 → 公共 → その他の順で優先的に働き手を割り当てる
      const prio = d.out ? (d.in ? 0 : 1) : 2;
      // 無人の生産施設には最初の1人を優先的に割り当てる（採石場などが永久に無人化しないように）
      const emptyBonus = (d.out && w.jobs === 0) ? -1200 : 0;
      const score = dist + pref + prio * 400 + emptyBonus;
      if (score < bd) { bd = score; best = w; bestDef = d; }
    }
    if (best) {
      best.jobs++;
      r.workId = best.id;
      r.job = jobType[best.type] || 'idle';
    } else r.job = 'idle';
  }
}

// ── happiness & health (daily) ──
function tickResidentsDay(s) {
  const pop = popOf(s);
  const tr = taxRateOf(s);
  const cap = housingCap(s);
  const crowding = cap > 0 ? clamp((cap - pop) / Math.max(4, cap), -1, 1) : -1;
  const foodOK = !s.flags.foodShortage;
  const lawHappy = techMul(s, 'happy');
  const budgetM = (s.policies.budgets.public + s.policies.budgets.health) / 60;
  const order = s.policies.laws.reduce((a, id) => a + (LAWS.find(l => l.id === id)?.eff?.order || 0), 0);
  const defense = defensePower(s);
  const atWar = s.nations.some(n => n.war);
  const safety = clamp(defense / 50 + (atWar ? -10 : 5) + order * 0.3, -20, 15);

  // aura map: precompute per-building aura contributions by tile
  const auraTiles = new Map();
  const auraMul = techMul(s, 'aura');
  for (const b of s.buildings) {
    if (!b.built) continue;
    const d = BUILDINGS[b.type];
    if (!d.aura) continue;
    const radius = Math.round(d.aura * auraMul);
    const val = (d.happy || 0) * (1 + ((b.level || 1) - 1) * 0.25) * (d.cat === 'public' ? (1 + (s.policies.budgets.public / 100) * 0.5) : 1);
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const x = b.x + dx, y = b.y + dy;
      const k = y * s.map.w + x;
      auraTiles.set(k, (auraTiles.get(k) || 0) + val);
    }
  }

  let sum = 0, deaths = 0, sick = 0;
  const healMul = techMul(s, 'heal') * (1 + s.policies.budgets.health / 100);
  const healthMul = techMul(s, 'health');
  for (const r of s.residents) {
    let target = 55;
    // food
    if (r.hunger > 80) target -= 25;
    else if (r.hunger < 30 && foodOK) target += 10;
    // housing
    target += crowding * 18;
    // taxes
    target += tr.happy;
    // employment
    if (r.age >= 14 && r.age < 65) target += r.workId ? 6 : -12;
    // aura
    const k = Math.floor(r.y) * s.map.w + Math.floor(r.x);
    const aura = auraTiles.get(k) || 0;
    target += Math.min(aura, 22);
    // health
    if (r.sick > 0) target -= 15;
    if (r.health < 40) target -= 12;
    // laws & tech & safety
    target += lawHappy + safety;
    // budget boost
    target += (budgetM - 1) * 4;
    // wealth
    if (r.wealth > 100) target += 4;
    // age extremes
    if (r.age > 65) target -= 3;
    target = clamp(target, 0, 100);
    r.happy += (target - r.happy) * 0.35;
    r.happy = clamp(r.happy, 0, 100);
    sum += r.happy;

    // health
    let dh = 0;
    if (r.hunger > 85) dh -= 6 * (1 / healthMul);
    if (r.sick > 0) { dh -= 4 / healMul; r.sick -= 1; sick++; }
    if (r.happy > 75) dh += 1.5;
    if (r.happy < 25) dh -= 2;
    if ((s.res.food || 0) > 0 && r.hunger < 50) dh += 1;
    r.health = clamp(r.health + dh, 0, 100);

    // death
    const maxAge = 72 + (techMul(s, 'lifespan') - 1) * 10;
    if (r.health <= 0 || (r.age > maxAge && rng.chance(0.08))) deaths++;
    if (r.hunger >= 100 && rng.chance(0.06)) deaths++;
  }

  if (deaths > 0 && s.residents.length > 0) {
    for (let i = 0; i < deaths && s.residents.length > 0; i++) {
      const idx = rng.int(0, s.residents.length - 1);
      const d = s.residents.splice(idx, 1)[0];
      if (d) log(s, '💀', `${d.name}（${d.age}歳）が亡くなりました。`, 'bad');
    }
  }
  if (sick > 0) s.flags.sick = sick; else s.flags.sick = 0;

  // emigration if very unhappy
  if (avgHappy(s) < 25 && pop > 3 && s.residents.length > 0 && rng.chance(0.4)) {
    const idx = rng.int(0, s.residents.length - 1);
    const d = s.residents.splice(idx, 1)[0];
    if (d) log(s, '🚶', `${d.name}が不満を抱えて家を出ました。`, 'bad');
  }
}

// ── population growth (daily) ──
function tickPopulation(s) {
  const pop = popOf(s);
  const cap = housingCap(s);
  const happy = avgHappy(s);
  const foodOK = !s.flags.foodShortage && (s.res.food || 0) > pop * 0.4;

  if (pop < cap && (happy > 50 || pop <= 6) && foodOK && rng.chance(0.16 + Math.max(0, happy - 50) * 0.005)) {
    // immigration or birth
    const r = addResident(s, rng, { age: rng.int(18, 40) });
    if (rng.chance(0.6)) {
      log(s, '👋', `${r.name}がこの町に移り住みました。`, 'good');
    } else {
      r.age = rng.int(0, 5);
      r.first = rng.chance(0.5) ? 'リリー' : 'ジョセフ';
      r.name = `${r.first} ${r.last}`;
      log(s, '👶', `新しい命、${r.name}が生まれました！`, 'good');
    }
  }
  // starvation emigration
  if ((s.flags.foodShortage || 0) > pop * 0.3 && rng.chance(0.3) && pop > 5) {
    const idx = rng.int(0, s.residents.length - 1);
    const d = s.residents.splice(idx, 1)[0];
    log(s, '🍽️', `${d.name}が飢饉を避けて町を去りました。`, 'bad');
  }
  s.stats.peakPop = Math.max(s.stats.peakPop, popOf(s));
}

// ── research ──
function tickResearchDay(s) {
  if (!s.research.current) return;
  const tech = TECHS.find(t => t.id === s.research.current);
  if (!tech) { s.research.current = null; return; }
  const schools = s.buildings.filter(b => b.built && (b.type === 'school' || b.type === 'library') && b.jobs > 0).length;
  const rate = (3 + schools * 4) * (s.policies.budgets.education / 30) * techMul(s, 'research');
  s.research.progress += rate;
  if (s.research.progress >= tech.time) {
    s.research.done.push(tech.id);
    s.research.current = null;
    s.research.progress = 0;
    log(s, tech.icon, `研究完了：「${tech.name}」 — ${tech.desc}`, 'good');
    bus.emit('tech', tech);
  }
}

export function startResearch(s, id) {
  const tech = TECHS.find(t => t.id === id);
  if (!tech) return { ok: false };
  if (s.research.done.includes(id)) return { ok: false, why: '研究済みです' };
  if (s.research.current === id) return { ok: false, why: '既に研究中です' };
  if (s.research.current) return { ok: false, why: '他の研究を完了させてください' };
  if (tech.req.some(r => !s.research.done.includes(r))) return { ok: false, why: '前提技術が未研究です' };
  if (s.res.gold < tech.cost) return { ok: false, why: '金貨が不足しています' };
  s.res.gold -= tech.cost;
  s.stats.spent += tech.cost;
  s.research.current = id;
  s.research.progress = 0;
  log(s, '🔬', `研究を開始：「${tech.name}」`, 'info');
  bus.emit('changed');
  return { ok: true };
}

// ── ages ──
export function ageRequirements(s) {
  const next = s.age + 1;
  if (next >= AGES.length) return null;
  const reqs = [
    { pop: 12, techs: 0, gold: 150, buildings: 6, special: null },
    { pop: 34, techs: 2, gold: 600, buildings: 13, special: 'church' },
    { pop: 90, techs: 6, gold: 1800, buildings: 26, special: 'market' },
    { pop: 200, techs: 12, gold: 4500, buildings: 42, special: 'castle' },
  ][next - 1];
  if (!reqs) return null;
  const techs = s.research.done.length;
  const bcount = s.buildings.filter(b => b.built).length;
  const checks = [
    { key: 'pop', label: `人口 ${reqs.pop}`, cur: popOf(s), need: reqs.pop, ok: popOf(s) >= reqs.pop },
    { key: 'techs', label: `技術 ${reqs.techs}種`, cur: techs, need: reqs.techs, ok: techs >= reqs.techs },
    { key: 'gold', label: `金貨 ${fmt(reqs.gold)}`, cur: Math.floor(s.res.gold), need: reqs.gold, ok: s.res.gold >= reqs.gold },
    { key: 'buildings', label: `完成建物 ${reqs.buildings}棟`, cur: bcount, need: reqs.buildings, ok: bcount >= reqs.buildings },
  ];
  if (reqs.special) {
    const has = s.buildings.some(b => b.type === reqs.special && b.built);
    checks.push({ key: 'special', label: `${BUILDINGS[reqs.special].name}`, cur: has ? 1 : 0, need: 1, ok: has });
  }
  return { next, checks, allOk: checks.every(c => c.ok) };
}

export function advanceAge(s) {
  const req = ageRequirements(s);
  if (!req || !req.allOk) return { ok: false, why: '条件を満たしていません' };
  s.age = req.next;
  log(s, '🏛️', `時代が進みました！「${AGES[s.age].name}」へようこそ。`, 'story');
  bus.emit('age', s.age);
  bus.emit('changed');
  // victory check
  if (s.age >= 4 && popOf(s) >= 300 && s.buildings.some(b => b.type === 'castle' && b.built)) {
    if (!s.victory) {
      s.victory = { day: s.time.day, year: s.time.year };
      log(s, '👑', '王国は帝国時代を迎え、永く語り継がれる大帝国となりました！', 'story');
      bus.emit('victory');
    }
  }
  return { ok: true };
}

// ── military training ──
export function trainUnits(s, unitId, count = 1) {
  const u = UNITS[unitId];
  if (!u) return { ok: false };
  if (s.age < u.era) return { ok: false, why: `${AGES[u.era].name}以降に解禁` };
  if (!s.buildings.some(b => b.type === u.req && b.built)) return { ok: false, why: `${BUILDINGS[u.req].name}が必要です` };
  count = clamp(count, 1, 50);
  const cost = {};
  for (const k of Object.keys(u.cost)) cost[k] = u.cost[k] * count;
  for (const k of Object.keys(cost)) {
    if ((s.res[k] || 0) < cost[k]) return { ok: false, why: `${k}が不足しています` };
  }
  for (const k of Object.keys(cost)) { s.res[k] -= cost[k]; s.stats.spent += cost[k]; }
  const speed = 1 + (s.policies.budgets.military / 100) * 0.8;
  s.training.push({ unit: unitId, count, left: u.train * count / speed, total: u.train * count / speed });
  log(s, u.icon, `${u.name}×${count}の訓練を開始しました。`, 'info');
  bus.emit('changed');
  return { ok: true };
}

function tickTraining(s, hours) {
  if (!s.training.length) return;
  for (let i = s.training.length - 1; i >= 0; i--) {
    const t = s.training[i];
    t.left -= hours;
    if (t.left <= 0) {
      s.army[t.unit] = (s.army[t.unit] || 0) + t.count;
      const u = UNITS[t.unit];
      log(s, u.icon, `${u.name}×${t.count}の訓練が完了しました。`, 'good');
      s.training.splice(i, 1);
      bus.emit('army');
    }
  }
}

// ── battles ──
export function simulateBattle(atk, def) {
  // atk/def: {infantry, archer, cavalry, heavy, siege} counts + bonus numbers
  const a = { ...atk.units }, d = { ...def.units };
  let aBonus = atk.bonus || 0, dBonus = def.bonus || 0;
  let rounds = 0;
  const logb = [];
  while (rounds < 30) {
    rounds++;
    const aPow = armyPow(a, d, 'atk') + aBonus;
    const dPow = armyPow(d, a, 'def') + dBonus;
    if (aPow <= 0 && dPow <= 0) break;
    // casualties proportional
    const aLoss = applyLosses(a, dPow * 0.12, 'def');
    const dLoss = applyLosses(d, aPow * 0.12, 'atk');
    logb.push(`R${rounds}: 攻撃 ${aPow.toFixed(0)} vs 防御 ${dPow.toFixed(0)}`);
    if (armyTotal(a) <= 0 || armyTotal(d) <= 0) break;
    if (aPow <= 0 && armyTotal(a) > 0 && rounds > 6) break;
  }
  const aLeft = armyTotal(a), dLeft = armyTotal(d);
  let winner;
  if (aLeft <= 0 && dLeft <= 0) winner = 'draw';
  else if (dLeft <= 0) winner = 'atk';
  else if (aLeft <= 0) winner = 'def';
  else {
    const aPow = armyPow(a, d, 'atk') + aBonus, dPow = armyPow(d, a, 'def') + dBonus;
    winner = aPow * 1.1 > dPow ? 'atk' : 'def';
  }
  return { winner, atkLeft: a, defLeft: d, rounds, log: logb };
}
function armyTotal(u) { return Object.values(u).reduce((a, b) => a + b, 0); }
function armyPow(u, enemy, mode) {
  let p = 0;
  for (const k of Object.keys(u)) {
    if (!u[k]) continue;
    const base = mode === 'atk' ? (UNITS[k]?.atk || 5) : (UNITS[k]?.def || 5);
    let mult = 1;
    for (const ek of Object.keys(enemy)) {
      if (!enemy[ek]) continue;
      const c = COUNTER[k]?.[ek];
      if (c) mult = Math.max(mult, c);
      const rc = COUNTER[ek]?.[k];
      if (rc) mult = Math.min(mult, 1 / rc);
    }
    p += base * u[k] * mult;
  }
  return p;
}
function applyLosses(u, damage, mode) {
  const total = armyTotal(u);
  if (total <= 0) return 0;
  let remaining = damage;
  let lost = 0;
  for (const k of Object.keys(u)) {
    if (!u[k] || remaining <= 0) continue;
    const share = u[k] / total;
    const l = Math.min(u[k], Math.round(damage * share * (mode === 'def' ? 1.1 : 1)));
    u[k] -= l; lost += l; remaining -= damage * share;
  }
  return lost;
}

export function sendExpedition(s, nationId) {
  const n = s.nations.find(x => x.id === nationId);
  if (!n) return { ok: false };
  if (!n.war) return { ok: false, why: '宣戦布告していません' };
  if (n.defeated) return { ok: false, why: '既に敗北した国です' };
  const goldCost = 200, foodCost = 150;
  if (s.res.gold < goldCost || s.res.food < foodCost) return { ok: false, why: '金貨200・食料150が必要です' };
  s.res.gold -= goldCost; s.res.food -= foodCost;
  const aUnits = { ...s.army };
  if (armyTotal(aUnits) <= 0) return { ok: false, why: '出征できる兵士がいません' };
  const dUnits = {
    infantry: Math.round(n.power / 8), archer: Math.round(n.power / 14),
    cavalry: n.policy === 'military' ? Math.round(n.power / 12) : Math.round(n.power / 25),
    heavy: n.power > 80 ? Math.round(n.power / 20) : 0,
    siege: 0,
  };
  const result = simulateBattle(
    { units: aUnits, bonus: attackPower(s) * 0.1 },
    { units: dUnits, bonus: n.power * 0.4 }
  );
  s.stats.battles++;
  // apply losses
  for (const k of Object.keys(s.army)) {
    const before = s.army[k];
    s.army[k] = result.atkLeft[k] || 0;
    if (before > s.army[k]) log(s, '⚔️', `${UNITS[k].name}の損失: ${before - s.army[k]}名`, 'bad');
  }
  if (result.winner === 'atk') {
    s.stats.warsWon++;
    const loot = Math.round(n.eco * 2 + 150);
    s.res.gold += loot; s.stats.earned += loot;
    // annex territory ring around their capital
    if (s.map.owner) {
      for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) {
        const x = n.x + dx, y = n.y + dy;
        if (inB(s.map, x, y) && dx * dx + dy * dy <= 49) {
          const j = y * s.map.w + x;
          if (s.map.owner[j] === n.id) s.map.owner[j] = 0;
        }
      }
    }
    n.defeated = true;
    n.war = false;
    n.relation = -60;
    n.tributed = Math.round(n.eco * 0.05);
    log(s, '🏆', `${n.name}を打倒！金貨${loot}を略奪し、領土を併合しました！`, 'story');
    bus.emit('nation');
    return { ok: true, result, victory: true };
  } else {
    s.stats.warsLost++;
    n.warScore = (n.warScore || 0) + 1;
    log(s, '🏳️', `${n.name}への遠征は失敗しました…`, 'bad');
    // enemy counterattack raids
    raidFromNation(s, n);
    return { ok: true, result, victory: false };
  }
}

export function raidFromNation(s, n) {
  const d = defensePower(s) * 1.15;
  const ePow = n.power * (s.difficulty?.aiPower || 1) * rng.float(0.45, 0.8);
  if (d >= ePow) {
    const loot = Math.round(30 + ePow);
    s.res.gold = Math.max(0, s.res.gold - loot * 0.3);
    log(s, '🛡️', `${n.name}の侵攻を撃退しました！（略奪被害 軽微）`, 'good');
    return 'win';
  } else {
    // damage buildings
    const targets = s.buildings.filter(b => b.built);
    let destroyed = 0;
    if (targets.length > 8 && rng.chance(0.45)) {
      const nKill = 1;
      for (let i = 0; i < nKill; i++) {
        const idx = rng.int(0, targets.length - 1);
        const b = targets[idx];
        if (b.type === 'keep' || b.type === 'castle') continue;
        s.buildings.splice(s.buildings.indexOf(b), 1);
        for (const r of s.residents) {
          if (r.homeId === b.id) r.homeId = null;
          if (r.workId === b.id) { r.workId = null; r.job = 'idle'; }
        }
        destroyed++;
      }
    }
    const popLoss = Math.min(popOf(s), rng.int(1, 2));
    for (let i = 0; i < popLoss; i++) s.residents.splice(rng.int(0, s.residents.length - 1), 1);
    log(s, '🔥', `${n.name}の侵攻により${destroyed}棟の建物と${popLoss}人が失われました…`, 'bad');
    bus.emit('raid');
    return 'lose';
  }
}

// ── diplomacy ──
export function diplomacyAction(s, nid, action) {
  const n = s.nations.find(x => x.id === nid);
  if (!n) return { ok: false };
  const hasEmbassy = s.buildings.some(b => b.type === 'embassy' && b.built);
  const discount = hasEmbassy ? 0.7 : 1;

  switch (action) {
    case 'improve': {
      const cost = Math.round(100 * discount);
      if (s.res.gold < cost) return { ok: false, why: `金貨${cost}が必要です` };
      s.res.gold -= cost; s.stats.spent += cost;
      const gain = Math.round(rng.int(10, 20) * (hasEmbassy ? 1.5 : 1));
      n.relation = clamp(n.relation + gain, -100, 100);
      log(s, '🤝', `${n.name}との関係を改善しました（+${gain}）。`, 'info');
      break;
    }
    case 'trade': {
      if (n.war) return { ok: false, why: '戦争中は締結できません' };
      if (n.relation < 20) return { ok: false, why: '関係が20以上必要です' };
      if (n.trade) return { ok: false, why: '既に交易協定があります' };
      n.trade = true; n.relation = clamp(n.relation + 8, -100, 100);
      log(s, '🐫', `${n.name}と交易協定を締結しました。毎日の収入が増加します。`, 'good');
      break;
    }
    case 'nap': {
      if (n.war) return { ok: false, why: '戦争中は締結できません' };
      if (n.relation < 10) return { ok: false, why: '関係が10以上必要です' };
      n.nap = true; n.relation = clamp(n.relation + 5, -100, 100);
      log(s, '🕊️', `${n.name}と不可侵条約を締結しました。`, 'good');
      break;
    }
    case 'ally': {
      if (n.war) return { ok: false, why: '戦争中は締結できません' };
      if (n.ally) return { ok: false, why: '既に同盟国です' };
      if (n.relation < 50) return { ok: false, why: '関係が50以上必要です' };
      n.ally = true; n.relation = clamp(n.relation + 10, -100, 100);
      n.trade = true;
      log(s, '👑', `${n.name}と同盟を締結しました！`, 'story');
      bus.emit('nation');
      break;
    }
    case 'war': {
      if (n.war) return { ok: false, why: '既に戦争中です' };
      if (n.defeated) return { ok: false, why: '既に敗北した国です' };
      if (n.ally) { n.ally = false; }
      n.war = true; n.nap = false; n.relation = clamp(n.relation - 80, -100, 100);
      log(s, '⚔️', `${n.name}に宣戦布告しました！`, 'story');
      bus.emit('nation');
      break;
    }
    case 'peace': {
      if (!n.war) return { ok: false, why: '戦争中ではありません' };
      n.war = false;
      n.relation = clamp(n.relation + 20, -100, 100);
      log(s, '🕊️', `${n.name}と停戦しました。`, 'good');
      bus.emit('nation');
      break;
    }
    default: return { ok: false };
  }
  bus.emit('changed');
  return { ok: true };
}

function tickDiplomacyDay(s) {
  const playerPower = attackPower(s) + defensePower(s);
  for (const n of s.nations) {
    if (n.defeated) continue;
    // grow
    n.eco += rng.float(0.2, 1.2) * (s.difficulty?.aiPower || 1);
    const growthCap = 26 + playerPower * 1.5;
    if (n.power < growthCap) {
      if (n.policy === 'military') n.power += rng.float(0.3, 1.0);
      else n.power += rng.float(0.1, 0.5);
    }
    if (n.policy === 'trade') n.eco += rng.float(0.3, 0.9);

    // relation drift
    if (n.war) n.relation = clamp(n.relation - 0.5, -100, 100);
    else if (n.ally) n.relation = clamp(n.relation + 0.3, -100, 100);
    else {
      const bias = n.policy === 'trade' ? 0.15 : n.policy === 'military' ? -0.15 : 0;
      n.relation = clamp(n.relation + bias, -100, 100);
    }

    // AI declares war on player
    const warsActive = s.nations.filter(x => x.war).length;
    const warLimit = s.time.day > 180 ? 2 : 1;
    if (!n.war && !n.nap && !n.ally && s.time.day > 90 && warsActive < warLimit) {
      const chance = n.relation < -25 ? 0.012 * (s.difficulty?.aiPower || 1) : 0.002;
      if (rng.chance(chance) && n.power * (s.difficulty?.aiPower || 1) > playerPower * 0.9) {
        n.war = true; n.relation = clamp(n.relation - 60, -100, 100);
        log(s, '⚔️', `${n.name}が我が国に宣戦布告しました！`, 'bad');
        bus.emit('nation');
      }
    }

    // AI raids during war
    if (n.war && rng.chance(0.045 * (s.difficulty?.aiPower || 1))) {
      raidFromNation(s, n);
    }

    // AI nations fight each other (world feels alive)
    if (rng.chance(0.01)) {
      const other = s.nations.filter(x => x.id !== n.id && !x.defeated);
      if (other.length) {
        const o = rng.pick(other);
        if (n.power > o.power * 1.3) {
          o.power -= n.power * 0.1;
          n.power -= o.power * 0.03;
          log(s, '🌍', `${n.name}が${o.name}と戦火を交えました。`, 'info');
        }
      }
    }

    // peace offer from weaker enemy
    if (n.war && n.power < playerPower * 0.4 && rng.chance(0.05)) {
      n.war = false;
      n.relation = clamp(n.relation + 25, -100, 100);
      const tribute = Math.round(50 + n.eco);
      s.res.gold += tribute; s.stats.earned += tribute;
      log(s, '🕊️', `${n.name}が敗北を認め、金貨${tribute}の貢ぎ物と引き換えに停戦しました。`, 'good');
      bus.emit('nation');
    }
  }
}

// ── events ──
function rollEvent(s) {
  if (s.events.pending) return;
  const diffMul = s.difficulty?.eventMul || 1;
  if (!rng.chance(0.10 * diffMul)) return;
  const pop = popOf(s);
  const happy = avgHappy(s);
  const pool = EVENTS.filter(e => {
    if (s.time.day < e.min) return false;
    if (e.once && s.events.seen.includes(e.id)) return false;
    if (s.events.cd[e.id] && s.time.day < s.events.cd[e.id]) return false;
    if (e.maxHappy != null && happy > e.maxHappy) return false;
    if (e.minHappy != null && happy < e.minHappy) return false;
    if (e.taxMin != null && taxRateOf(s).rate < e.taxMin) return false;
    if (e.id === 'plague' && s.age < 1) return false;
    if (e.id === 'rebel' && happy > 40) return false;
    return true;
  });
  if (!pool.length) return;
  const ev = rng.pick(pool);
  s.events.pending = ev.id;
  s.events.seen.push(ev.id);
  s.events.cd[ev.id] = s.time.day + 25;
  bus.emit('event', ev);
}

export function resolveEvent(s, choiceIdx) {
  const ev = EVENTS.find(e => e.id === s.events.pending);
  if (!ev) { s.events.pending = null; return; }
  const ch = ev.choices[choiceIdx];
  s.events.pending = null;
  if (!ch) return;
  const e = ch.eff || {};
  const apply = (key, val) => {
    if (key === 'gold' || key === 'wood' || key === 'stone' || key === 'iron' || key === 'food' || key === 'wheat' || key === 'meat' || key === 'fish' || key === 'cloth' || key === 'tools') {
      s.res[key] = Math.max(0, (s.res[key] || 0) + val);
      if (val > 0 && (key === 'gold')) s.stats.earned += val;
      if (val < 0) s.stats.spent += -val;
    } else if (key === 'happy') {
      for (const r of s.residents) r.happy = clamp(r.happy + val, 0, 100);
    } else if (key === 'pop') {
      for (let i = 0; i < val; i++) addResident(s, rng, { age: rng.int(16, 45) });
    } else if (key === 'rel') {
      for (const n of s.nations) if (!n.defeated) n.relation = clamp(n.relation + val, -100, 100);
    } else if (key === 'order') {
      // temporary safety boost
      s.flags.orderBonus = (s.flags.orderBonus || 0) + val;
    } else if (key === 'researchBoost') {
      if (s.research.current) s.research.progress += TECHS.find(t => t.id === s.research.current)?.time * val || 0;
    } else if (key === 'farmShield') {
      s.flags.farmShield = s.time.day + 10;
    } else if (key === 'farmDebuff') {
      s.flags.farmDebuff = { mul: 1 - val, until: s.time.day + (e.days || 7) };
    } else if (key === 'plagueShield') {
      s.flags.plagueShield = s.time.day + 14;
      if (val === 1) for (const r of s.residents) if (rng.chance(0.3)) r.sick = 0;
      else for (const r of s.residents) if (rng.chance(0.2)) r.sick = rng.int(1, 3);
    } else if (key === 'repair') {
      for (const b of s.buildings) b.hp = 100;
    } else if (key === 'taxPromise') {
      // lower tax one level
      const levels = ['none', 'low', 'normal', 'high', 'extreme'];
      const i = levels.indexOf(s.policies.tax);
      if (i > 0) s.policies.tax = levels[i - 1];
    }
  };
  for (const k of Object.keys(e)) apply(k, e[k]);
  log(s, ev.icon, `${ev.name}：「${ch.label}」を選択しました。`, 'info');
  bus.emit('changed');
}

// ── quests & achievements ──
function checkQuests(s) {
  const Q = QUESTS;
  while (s.quests.current < Q.length) {
    const q = Q[s.quests.current];
    if (q.check(s)) {
      for (const k of Object.keys(q.reward)) s.res[k] = (s.res[k] || 0) + q.reward[k];
      s.quests.done.push(q.id);
      s.quests.current++;
      log(s, '🎯', `目標達成：「${q.name}」！報酬を獲得しました。`, 'story');
      bus.emit('quest', q);
    } else break;
  }
  for (const a of ACHIEVEMENTS) {
    if (!s.achievements.includes(a.id) && a.check(s)) {
      s.achievements.push(a.id);
      log(s, a.icon, `実績解除：「${a.name}」`, 'story');
      bus.emit('ach', a);
    }
  }
}

// ── warnings ──
export function getWarnings(s) {
  const w = [];
  const pop = popOf(s);
  const cap = housingCap(s);
  if ((s.flags.foodShortage || 0) > 0) w.push({ icon: '🍽️', text: `食料が不足しています（${Math.ceil(s.flags.foodShortage)}人分）`, lv: 'bad' });
  else if ((s.res.food || 0) < pop * 2 && pop > 0) w.push({ icon: '🌾', text: '食料の備蓄が少なくなっています', lv: 'warn' });
  if (cap < pop) w.push({ icon: '🏠', text: `住宅が不足しています（${pop}/${cap}）`, lv: 'warn' });
  if (s.res.gold < 0) w.push({ icon: '🪙', text: '国庫が赤字です！', lv: 'bad' });
  if (s.flags.storageFull) w.push({ icon: '🏬', text: '倉庫が満杯で生産が止まっています', lv: 'warn' });
  if (avgHappy(s) < 35 && pop > 5) w.push({ icon: '😠', text: `住民の幸福度が低っています（${Math.round(avgHappy(s))}）`, lv: 'bad' });
  if (s.nations.some(n => n.war)) w.push({ icon: '⚔️', text: '戦争中です！軍を整備してください', lv: 'warn' });
  if (pop > 0 && employed(s) < pop * 0.4 && s.age >= 1) w.push({ icon: '🔨', text: '失業者が多くなっています', lv: 'warn' });
  if (s.flags.sick > 3) w.push({ icon: '🤒', text: `病気が流行っています（${s.flags.sick}人）`, lv: 'warn' });
  if (s.flags.debt) w.push({ icon: '📉', text: '維持費が払えず施設が機能低下中です', lv: 'bad' });
  if ((s.res.food || 0) <= 0 && pop > 0) w.push({ icon: '☠️', text: '飢饉の危険！即座に食料を確保してください', lv: 'bad' });
  return w;
}

// ── season & weather ──
export const SEASONS = [
  { name: '春', icon: '🌸', farm: 1.1 },
  { name: '夏', icon: '☀️', farm: 1.25 },
  { name: '秋', icon: '🍂', farm: 1.4 },
  { name: '冬', icon: '❄️', farm: 0.55 },
];

// ── main tick ──
export function tickHour(s, hours = 1) {
  s.time.totalHours += hours;
  s.time.hour += hours;
  while (s.time.hour >= 24) {
    s.time.hour -= 24;
    s.time.day++;
    tickDay(s);
  }
  tickConstruction(s, hours);
  tickProduction(s, hours);
  tickTraining(s, hours);
}

function tickDay(s) {
  const seasonLen = 15;
  const dayOfSeason = ((s.time.day - 1) % seasonLen) + 1;
  s.time.season = Math.floor(((s.time.day - 1) % (seasonLen * 4)) / seasonLen);

  // year boundary
  if ((s.time.day - 1) % (seasonLen * 4) === 0 && s.time.day > 1) {
    s.time.year++;
    for (const r of s.residents) r.age++;
    log(s, '📅', `第${s.time.year}年が始まりました。`, 'story');
  }

  const season = SEASONS[s.time.season];
  let farmMul = season.farm;
  if (s.flags.farmDebuff && s.time.day < s.flags.farmDebuff.until) farmMul *= s.flags.farmDebuff.mul;
  if (s.flags.farmShield && s.time.day < s.flags.farmShield) farmMul = Math.max(farmMul, 1.0);
  setSeasonMul(farmMul);

  assignJobs(s);
  tickEconomyDay(s);
  tickResidentsDay(s);
  tickPopulation(s);
  tickDiplomacyDay(s);
  rollEvent(s);
  checkQuests(s);

  // game over: everyone gone
  if (popOf(s) === 0 && s.time.day > 5 && !s.gameOver) {
    s.gameOver = { reason: '滅亡', text: '住民が全て去り、あなたの王国は歴史の舞台から姿を消しました…' };
    bus.emit('gameover', s.gameOver);
  }
  // victory by age already handled; check domination victory
  if (!s.victory && s.nations.length > 0 && s.nations.every(n => n.defeated) && popOf(s) >= 100) {
    s.victory = { day: s.time.day, year: s.time.year, type: '統一' };
    log(s, '👑', '全ての国を征服し、大陸統一を成し遂げました！', 'story');
    bus.emit('victory');
  }

  bus.emit('day');
}

// ── resident movement (per frame) ──
const pathQueue = [];
export function updateMovement(s, dtReal, speed) {
  if (speed <= 0) return;
  const dt = dtReal * speed;
  const hour = s.time.hour;

  for (const r of s.residents) {
    r.think -= dt;
    if (r.think <= 0) {
      r.think = rng.float(2, 6);
      decideAction(s, r, hour);
    }
    if (r.path && r.pathI < r.path.length) {
      const tgt = r.path[r.pathI];
      const dx = tgt.x - r.x, dy = tgt.y - r.y;
      const d = Math.hypot(dx, dy);
      const sp = 2.2 * dt;
      if (d < sp) {
        r.x = tgt.x; r.y = tgt.y; r.pathI++;
        if (r.pathI >= r.path.length) { r.path = null; arriveAction(s, r); }
      } else {
        r.x += dx / d * sp; r.y += dy / d * sp;
      }
    } else if (r.tx != null) {
      // direct move fallback
      const dx = r.tx - r.x, dy = r.ty - r.y;
      const d = Math.hypot(dx, dy);
      const sp = 2.2 * dt;
      if (d < 0.15) { r.tx = null; arriveAction(s, r); }
      else { r.x += dx / d * sp; r.y += dy / d * sp; }
    }
  }
}

function getB(s, id) { return s.buildings.find(b => b.id === id); }

function decideAction(s, r, hour) {
  if (r.path || r.tx != null) return;
  const home = r.homeId ? getB(s, r.homeId) : null;
  const work = r.workId ? getB(s, r.workId) : null;

  // seek food at market if very hungry
  if (r.hunger > 70 && rng.chance(0.5)) {
    const markets = s.buildings.filter(b => b.built && b.type === 'market');
    if (markets.length && (s.res.food > 0)) {
      const m = markets[rng.int(0, markets.length - 1)];
      gotoBuilding(s, r, m, 'toMarket');
      return;
    }
  }
  // work hours 7-18
  if (work && hour >= 7 && hour < 18 && r.age >= 14 && r.age < 65) {
    if (distB(r, work) > 1.5) { gotoBuilding(s, r, work, 'toWork'); return; }
    r.state = 'working';
    return;
  }
  // evening: tavern or home
  if (home) {
    if (distB(r, home) > 1.2) { gotoBuilding(s, r, home, 'toHome'); return; }
    r.state = 'idle';
    return;
  }
  // homeless wander near center
  if (r.tx == null && rng.chance(0.4)) {
    r.tx = clamp(r.x + rng.float(-4, 4), 2, s.map.w - 3);
    r.ty = clamp(r.y + rng.float(-4, 4), 2, s.map.h - 3);
    r.state = 'wander';
  }
}

function distB(r, b) {
  const d = BUILDINGS[b.type];
  const cx = b.x + d.size[0] / 2, cy = b.y + d.size[1] / 2;
  return Math.hypot(cx - r.x, cy - r.y);
}

function gotoBuilding(s, r, b, state) {
  const d = BUILDINGS[b.type];
  const tx = clamp(b.x + Math.floor(d.size[0] / 2), 1, s.map.w - 2);
  const ty = clamp(b.y + d.size[1], 1, s.map.h - 2);
  r.state = state;
  // queue pathfinding (limited)
  if (pathQueue.length < 40) pathQueue.push({ r, tx, ty });
  processPathQueue(s);
}

function processPathQueue(s) {
  let n = 0;
  while (pathQueue.length && n < 4) {
    const job = pathQueue.shift();
    const { r, tx, ty } = job;
    if (!s.residents.includes(r)) continue;
    const sx = Math.floor(r.x), sy = Math.floor(r.y);
    if (sx === tx && sy === ty) { r.path = null; r.tx = tx; r.ty = ty; n++; continue; }
    const path = findPath(s.map, sx, sy, tx, ty, null, 2500);
    if (path && path.length) {
      r.path = path; r.pathI = 0; r.tx = null;
    } else {
      r.tx = tx; r.ty = ty; r.path = null;
    }
    n++;
  }
}

function arriveAction(s, r) {
  if (r.state === 'toMarket') {
    // "buy" food: small gold for happiness
    if ((s.res.food || 0) > 0 && r.wealth >= 2) {
      r.wealth -= 2; r.hunger = clamp(r.hunger - 45, 0, 100);
      r.happy = clamp(r.happy + 3, 0, 100);
    }
    r.state = 'idle';
  } else if (r.state === 'toWork') r.state = 'working';
  else if (r.state === 'toHome') r.state = 'idle';
}

// ── season export for renderer ──
export function currentSeason(s) { return SEASONS[s.time.season]; }
