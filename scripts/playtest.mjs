// バランス検証: 自動プレイで2年（120日）進め、統計を出力
import { createState } from '../js/state.js';
import * as sim from '../js/sim.js';
import { BUILDINGS, AGES } from '../js/defs.js';

function autoPlay(diff = 'normal', days = 120) {
  const s = createState({
    kingdom: 'テスト', flag: { pattern: 'cross', c1: '#c8a341', c2: '#8e2b2b' },
    color: '#2e6fd4', terrain: 'plains', difficulty: diff, seed: 20261201,
  });
  const sx = s.map.start.x, sy = s.map.start.y;

  // 建てる順番（簡易AI）
  const order = ['wheat_f', 'house', 'well', 'wheat_f', 'mill', 'bakery', 'house', 'lumber',
    'quarry', 'market', 'veg_f', 'house', 'lumber', 'sawmill', 'tavern', 'house', 'wheat_f',
    'house', 'church', 'house', 'smithy', 'house', 'school', 'house', 'warehouse', 'house',
    'quarry', 'barracks', 'house', 'mine'];

  const tryBuild = (type) => {
    const d = BUILDINGS[type];
    if (!d) return false;
    // 空き地を探す
    for (let r = 2; r < 18; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = sx + dx, y = sy + dy;
          if (sim.canPlace(s, type, x, y).ok) return sim.placeBuilding(s, type, x, y).ok;
        }
      }
    }
    return false;
  };

  const rows = [];
  let built = 0, buildIdx = 0, failCount = 0;
  for (let day = 1; day <= days; day++) {
    // 毎日: 建てられるものを建てる / 研究
    // 時代の進化（条件を満たせば自動で進める）
    const ar = sim.ageRequirements(s);
    if (ar && ar.allOk) {
      const r = sim.advanceAge(s);
      if (r.ok) console.log(`  → day ${day}: ${AGES[s.age].name} へ進化`);
    }
    if (day % 2 === 0) {
      // 住居が足りなければ家を優先。家が建てられない場合は通常の順番にフォールバック
      const target = order[buildIdx % order.length];
      let done = tryBuild(target);
      if (done) built++;
      // 順番待ちの建物が建てられず住居が逼迫している時は家でフォールバック
      if (!done && sim.housingCap(s) - s.residents.length < 2 && tryBuild('house')) done = true;
      if (done) { buildIdx++; failCount = 0; }
      else { failCount++; if (failCount > 6) { buildIdx++; failCount = 0; } }
      // 研究
      if (!s.research.current) {
        for (const t of ['agri1', 'build1', 'trade1', 'med1', 'edu1', 'mil1']) {
          if (!s.research.done.includes(t) && sim.startResearch(s, t).ok) break;
        }
      }
      // 兵士
      if (s.army.infantry < 6) sim.trainUnits(s, 'infantry', 2);
    }
    for (let h = 0; h < 24; h++) sim.tickHour(s, 1);

    if (day % 15 === 0) {
      const pop = s.residents.length;
      const houseCap = sim.housingCap(s);
      const emp = sim.employed(s);
      const happy = Math.round(sim.avgHappy(s));
      rows.push({
        day, pop, cap: houseCap, emp,
        gold: Math.round(s.res.gold), food: Math.round(s.res.food),
        wheat: Math.round(s.res.wheat), wood: Math.round(s.res.wood),
        stone: Math.round(s.res.stone), iron: Math.round(s.res.iron),
        happy, age: AGES[s.age].name, b: s.buildings.length,
        tax: s.policies.tax, sick: s.flags.sick || 0,
      });
    }
  }
  console.log(`\n=== ${diff} / ${days}日 ===`);
  console.table(rows);
  console.log('最終: 研究', s.research.done.join(','), '| 実績', s.achievements.length, '| クエスト達成', s.quests.done.length, '| 日誌', s.log.length);
  return s;
}

const a = autoPlay('normal', 120);
const b = autoPlay('hard', 120);
