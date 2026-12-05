// ═══════════════════════════════════════════════════════════
// KINGDOMS defs — resources, buildings, techs, policies, units, events
// ═══════════════════════════════════════════════════════════

// ── resources ──
export const RES = {
  gold:    { name: '金貨',  icon: '🪙', color: '#f0c040' },
  wood:    { name: '木材',  icon: '🪵', color: '#a0713c' },
  stone:   { name: '石材',  icon: '🪨', color: '#b0b4bb' },
  iron:    { name: '鉄',    icon: '⛓️', color: '#7f8790' },
  food:    { name: '食料',  icon: '🍞', color: '#e0a94e' },
  wheat:   { name: '小麦',  icon: '🌾', color: '#e8c860' },
  meat:    { name: '肉',    icon: '🍖', color: '#c96a4e' },
  fish:    { name: '魚',    icon: '🐟', color: '#6aa8d8' },
  cloth:   { name: '布',    icon: '🧵', color: '#c8a2d8' },
  tools:   { name: '道具',  icon: '🔨', color: '#9aa4b0' },
};
export const RES_KEYS = Object.keys(RES);

// ── ages (era) ──
export const AGES = [
  { name: '開拓時代', short: '開拓' },
  { name: '村落時代', short: '村落' },
  { name: '中世時代', short: '中世' },
  { name: '繁栄時代', short: '繁栄' },
  { name: '帝国時代', short: '帝国' },
];

// ── building categories ──
export const CATS = [
  { id: 'housing',   name: '住宅',     icon: '🏠' },
  { id: 'food',      name: '食料・農業', icon: '🌾' },
  { id: 'industry',  name: '資源・生産', icon: '⛏️' },
  { id: 'public',    name: '公共施設',  icon: '⛲' },
  { id: 'military',  name: '軍事施設',  icon: '🛡️' },
  { id: 'kingdom',   name: '王国施設',  icon: '👑' },
];

// size in tiles [w,h]; cost in resources; time in game-hours to build
// jobs = worker slots; upkeed = gold/day; req = {age, tech}
const B = (o) => o;
export const BUILDINGS = {
  // ── 住宅 ──
  hut:        B({ cat: 'housing', name: '小さな農民の家', icon: '🏚️', size: [1, 1], cost: { gold: 30, wood: 20 }, time: 8, jobs: 0, pop: 4,  upkeep: 0.2, era: 0,
    desc: '簡素な茅葺きの小屋。4人の住民を受け入れられる。' }),
  house:      B({ cat: 'housing', name: '一般住宅', icon: '🏠', size: [1, 1], cost: { gold: 70, wood: 40 }, time: 14, jobs: 0, pop: 6, upkeep: 0.4, era: 0,
    desc: '木骨塗り壁の住居。家族の生活の基盤。' }),
  house_lg:   B({ cat: 'housing', name: '大きな住宅', icon: '🏡', size: [2, 1], cost: { gold: 160, wood: 70, stone: 40 }, time: 24, jobs: 0, pop: 12, upkeep: 0.8, era: 1,
    desc: '二階建ての大きな家。12人まで住める。' }),
  manor:      B({ cat: 'housing', name: '貴族の屋敷', icon: '🏰', size: [2, 2], cost: { gold: 500, wood: 100, stone: 120 }, time: 48, jobs: 1, pop: 8, upkeep: 2.5, era: 2,
    desc: '石造の邸宅。周辺の住宅価値と住民の幸福度を高める。aura: 4, happy: 4' }),
  apartments: B({ cat: 'housing', name: '集合住宅', icon: '🏘️', size: [2, 2], cost: { gold: 320, wood: 80, stone: 100 }, time: 36, jobs: 0, pop: 24, upkeep: 1.5, era: 2,
    desc: '多くの住民を収容する共同住宅。24人まで住める。' }),

  // ── 食料・農業 ──
  wheat_f:    B({ cat: 'food', name: '小麦畑', icon: '🌾', size: [2, 2], cost: { gold: 40, wood: 10 }, time: 8, jobs: 2, upkeep: 0.2, era: 0,
    out: { wheat: 0.17 }, desc: '小麦を栽培する畑。収穫は季節に影響される。' }),
  veg_f:      B({ cat: 'food', name: '野菜畑', icon: '🥬', size: [2, 2], cost: { gold: 40, wood: 10 }, time: 8, jobs: 2, upkeep: 0.2, era: 0,
    out: { food: 0.11 }, desc: '野菜を栽培する畑。食料を直接生産する。' }),
  orchard:    B({ cat: 'food', name: '果樹園', icon: '🍎', size: [2, 2], cost: { gold: 80, wood: 30 }, time: 14, jobs: 2, upkeep: 0.3, era: 1,
    out: { food: 0.09, wheat: 0.03 }, desc: '果樹を栽培する園。食料と小麦を産出する。' }),
  ranch:      B({ cat: 'food', name: '牧場', icon: '🐄', size: [2, 2], cost: { gold: 120, wood: 50 }, time: 16, jobs: 3, upkeep: 0.5, era: 1,
    out: { meat: 0.10, cloth: 0.03 }, desc: '家畜を飼う牧場。肉と羊毛（布）を産出する。' }),
  windmill:   B({ cat: 'food', name: '風車', icon: '🌀', size: [1, 1], cost: { gold: 150, wood: 60, stone: 20 }, time: 20, jobs: 2, upkeep: 0.5, era: 1,
    in: { wheat: 0.12 }, out: { food: 0.20 }, desc: '小麦を製粉しパン（食料）へ。小麦より効率よく食料を生む。' }),
  bakery:     B({ cat: 'food', name: 'パン屋', icon: '🥖', size: [1, 1], cost: { gold: 130, wood: 40, stone: 30 }, time: 16, jobs: 2, upkeep: 0.5, era: 0,
    in: { wheat: 0.12 }, out: { food: 0.30 }, desc: '小麦から美味なパンを焼き出す。最高効率の食料生産。' }),
  fishery:    B({ cat: 'food', name: '漁港', icon: '⛵', size: [2, 1], cost: { gold: 100, wood: 60 }, time: 14, jobs: 3, upkeep: 0.4, era: 0,
    out: { fish: 0.12 }, water: true, desc: '川や湖で魚を獲る漁港。水辺にのみ建設可能。' }),

  // ── 資源・生産 ──
  lumber:     B({ cat: 'industry', name: '木こり小屋', icon: '🪓', size: [1, 1], cost: { gold: 50, wood: 20 }, time: 10, jobs: 2, upkeep: 0.3, era: 0,
    out: { wood: 0.10 }, forest: true, desc: '森で木を伐り出す。森林に隣接すると生産量が増加する。' }),
  quarry:     B({ cat: 'industry', name: '採石場', icon: '⛏️', size: [2, 2], cost: { gold: 120, wood: 40 }, time: 20, jobs: 3, upkeep: 0.6, era: 0,
    out: { stone: 0.08 }, mountain: true, desc: '山肌から石材を切り出す。山に隣接必須。' }),
  mine:       B({ cat: 'industry', name: '鉱山', icon: '⛏️', size: [2, 2], cost: { gold: 250, wood: 80, stone: 60 }, time: 32, jobs: 4, upkeep: 1.2, era: 2,
    out: { iron: 0.06 }, mountain: true, desc: '鉄鉱石を掘り出す鉱山。山に隣接必須。' }),
  sawmill:    B({ cat: 'industry', name: '製材所', icon: '🪚', size: [1, 1], cost: { gold: 140, wood: 50, stone: 20 }, time: 18, jobs: 2, upkeep: 0.6, era: 1,
    out: { wood: 0.16 }, forest: true, desc: '森林に面して丸太を製材する。木こり小屋より効率よく木材を産出。' }),
  smithy:     B({ cat: 'industry', name: '鍛冶屋', icon: '🔨', size: [1, 1], cost: { gold: 180, wood: 50, stone: 50 }, time: 22, jobs: 2, upkeep: 0.8, era: 1,
    in: { iron: 0.12, wood: 0.06 }, out: { tools: 0.06 }, desc: '鉄と木から道具を鍛える。道具は交易と軍備に役立つ。' }),
  mill:       B({ cat: 'industry', name: '製粉所', icon: '🏚️', size: [1, 1], cost: { gold: 120, wood: 50, stone: 30 }, time: 16, jobs: 2, upkeep: 0.5, era: 0,
    in: { wheat: 0.12 }, out: { food: 0.22 }, desc: '水車で小麦を製粉する食料加工施設。' }),
  market:     B({ cat: 'industry', name: '市場', icon: '🛒', size: [2, 2], cost: { gold: 200, wood: 60, stone: 40 }, time: 24, jobs: 3, upkeep: 1.0, era: 1,
    out: { gold: 0.05 }, desc: '品物が売買され税収が生まれる。周辺の商業を活性化する。' }),
  warehouse:  B({ cat: 'industry', name: '倉庫', icon: '🏬', size: [2, 2], cost: { gold: 160, wood: 70, stone: 40 }, time: 20, jobs: 2, upkeep: 0.6, era: 1,
    desc: '資源の保管容量を300増やす。' }),

  // ── 公共施設 ──
  well:       B({ cat: 'public', name: '井戸', icon: '💧', size: [1, 1], cost: { gold: 40, wood: 10, stone: 20 }, time: 8, jobs: 0, upkeep: 0.1, era: 0,
    aura: 3, happy: 3, desc: '清潔な水を供給する。周辺の衛生と幸福度を高める。' }),
  tavern:     B({ cat: 'public', name: '酒場', icon: '🍺', size: [1, 1], cost: { gold: 150, wood: 60, stone: 30 }, time: 18, jobs: 2, upkeep: 0.6, era: 1,
    aura: 4, happy: 6, desc: '住民が憩う場所。幸福度を大きく高める。' }),
  church:     B({ cat: 'public', name: '教会', icon: '⛪', size: [1, 2], cost: { gold: 300, wood: 80, stone: 120 }, time: 40, jobs: 2, upkeep: 1.5, era: 1,
    aura: 6, happy: 8, desc: '信仰と慰めの場。広い範囲の幸福度を高める。' }),
  school:     B({ cat: 'public', name: '学校', icon: '📚', size: [1, 1], cost: { gold: 250, wood: 60, stone: 60 }, time: 30, jobs: 2, upkeep: 1.2, era: 2,
    aura: 4, happy: 4, edu: 2, desc: '教育を施し研究を促進する。研究速度が上がる。' }),
  hospital:   B({ cat: 'public', name: '病院', icon: '🏥', size: [1, 2], cost: { gold: 400, wood: 60, stone: 100 }, time: 36, jobs: 3, upkeep: 2.0, era: 2,
    aura: 5, happy: 5, heal: 5, desc: '病人を治療する。疫病の被害を抑える。' }),
  park:       B({ cat: 'public', name: '公園', icon: '🌳', size: [2, 2], cost: { gold: 80, wood: 20, stone: 20 }, time: 12, jobs: 1, upkeep: 0.3, era: 1,
    aura: 4, happy: 5, desc: '緑豊かな憩いの場。周辺の幸福度を高める。' }),
  plaza:      B({ cat: 'public', name: '広場', icon: '🏛️', size: [2, 2], cost: { gold: 120, stone: 80 }, time: 16, jobs: 0, upkeep: 0.4, era: 1,
    aura: 4, happy: 5, desc: '石石畳の広場。市民の集いの場となる。' }),
  fountain:   B({ cat: 'public', name: '噴水', icon: '⛲', size: [1, 1], cost: { gold: 200, stone: 100 }, time: 18, jobs: 0, upkeep: 0.5, era: 2,
    aura: 5, happy: 7, desc: '美しき噴水。豪華さと幸福度を高める。' }),

  // ── 軍事施設 ──
  barracks:   B({ cat: 'military', name: '兵舎', icon: '⚔️', size: [2, 2], cost: { gold: 250, wood: 80, stone: 60 }, time: 28, jobs: 2, upkeep: 1.5, era: 1,
    mil: 2, desc: '歩兵と弓兵を訓練する。軍備の中枢。' }),
  archery:    B({ cat: 'military', name: '弓兵訓練所', icon: '🏹', size: [2, 2], cost: { gold: 220, wood: 90, stone: 30 }, time: 24, jobs: 2, upkeep: 1.2, era: 1,
    mil: 2, desc: '弓兵を専門的に訓練する。' }),
  stables:    B({ cat: 'military', name: '騎兵訓練所', icon: '🐎', size: [2, 2], cost: { gold: 400, wood: 100, stone: 60 }, time: 36, jobs: 3, upkeep: 2.0, era: 2,
    mil: 3, desc: '騎馬兵を育成する。強力だが高コスト。' }),
  wall:       B({ cat: 'military', name: '城壁', icon: '🧱', size: [1, 1], cost: { gold: 40, stone: 40 }, time: 6, jobs: 0, upkeep: 0.1, era: 1,
    def: 2, desc: '敵の侵攻を防ぐ城壁。連続して建てると防御力が増す。' }),
  tower:      B({ cat: 'military', name: '見張り塔', icon: '🗼', size: [1, 1], cost: { gold: 120, wood: 40, stone: 80 }, time: 16, jobs: 1, upkeep: 0.5, era: 1,
    def: 4, desc: '周囲を見渡す塔。防御力と視界を高める。' }),
  gate:       B({ cat: 'military', name: '城門', icon: '🏰', size: [1, 1], cost: { gold: 150, wood: 60, stone: 80 }, time: 18, jobs: 1, upkeep: 0.6, era: 1,
    def: 3, desc: '要塞の出入り口。防御の要衝。' }),
  armory:     B({ cat: 'military', name: '武器庫', icon: '🛡️', size: [1, 1], cost: { gold: 200, wood: 60, stone: 60 }, time: 22, jobs: 2, upkeep: 1.0, era: 2,
    mil: 2, desc: '武器と防具を保管・整備する。軍の攻撃力が上がる。' }),

  // ── 王国施設 ──
  keep:       B({ cat: 'kingdom', name: '領主の館', icon: '🏛️', size: [2, 2], cost: { gold: 600, wood: 150, stone: 150 }, time: 60, jobs: 4, upkeep: 3.0, era: 1, unique: true,
    aura: 6, happy: 6, def: 5, desc: '領主の政務の館。王国の中枢施設。' }),
  castle:     B({ cat: 'kingdom', name: '王城', icon: '🏰', size: [3, 3], cost: { gold: 2500, wood: 300, stone: 600 }, time: 120, jobs: 8, upkeep: 8.0, era: 3, unique: true,
    aura: 8, happy: 10, def: 15, desc: '王国の象徴となる壮麗な王城。強大な防御力。' }),
  council:    B({ cat: 'kingdom', name: '議会', icon: '⚖️', size: [2, 2], cost: { gold: 800, wood: 100, stone: 200 }, time: 60, jobs: 4, upkeep: 3.0, era: 2, unique: true,
    desc: '政策決定の場。法律の枠が1つ追加される。' }),
  embassy:    B({ cat: 'kingdom', name: '外交館', icon: '🤝', size: [2, 2], cost: { gold: 600, wood: 80, stone: 120 }, time: 48, jobs: 3, upkeep: 2.5, era: 2, unique: true,
    desc: '他国との交渉の場。外交行為の費用が下がり関係改善が速い。' }),
  library:    B({ cat: 'kingdom', name: '王立図書館', icon: '📖', size: [2, 2], cost: { gold: 700, wood: 120, stone: 150 }, time: 54, jobs: 4, upkeep: 3.0, era: 2, unique: true,
    desc: '知識の宝庫。研究速度が大きく上がる。' }),
  cathedral:  B({ cat: 'kingdom', name: '大聖堂', icon: '⛪', size: [3, 3], cost: { gold: 1800, wood: 200, stone: 500 }, time: 100, jobs: 6, upkeep: 6.0, era: 3, unique: true,
    aura: 10, happy: 14, desc: '信仰の頂点たる大聖堂。国土全体に幸福をもたらす。' }),
};

// production rate = per job per game-hour
// building aura effects

// ── tech tree ──
export const TECHS = [
  // field, id, name, cost(gold, time-h), req[], unlocks
  { f: 0, id: 'agri1', name: '改良農法', icon: '🌱', cost: 150, time: 40, req: [], desc: '畑の生産量が25%増加する。', eff: { farm: 1.25 } },
  { f: 0, id: 'agri2', name: '輪作制', icon: '🔄', cost: 350, time: 70, req: ['agri1'], desc: '畑の生産量がさらに25%増加する。', eff: { farm: 1.25 } },
  { f: 0, id: 'agri3', name: '選抜育種', icon: '🌿', cost: 700, time: 110, req: ['agri2'], desc: '牧場・果樹園の生産量が50%増加。', eff: { ranch: 1.5 } },
  { f: 0, id: 'agri4', name: '大農園経営', icon: '🏡', cost: 1400, time: 160, req: ['agri3'], desc: '全農業生産量が30%増加。', eff: { farm: 1.3 } },

  { f: 1, id: 'arch1', name: '石工術', icon: '🧱', cost: 200, time: 50, req: [], desc: '建設時間が15%短縮される。', eff: { build: 0.85 } },
  { f: 1, id: 'arch2', name: '拱構造', icon: '🌉', cost: 450, time: 80, req: ['arch1'], desc: '公共施設の効果範囲が25%拡大。', eff: { aura: 1.25 } },
  { f: 1, id: 'arch3', name: '石造建築', icon: '🏗️', cost: 900, time: 120, req: ['arch2'], desc: '建設時間がさらに15%短縮。', eff: { build: 0.85 } },
  { f: 1, id: 'arch4', name: '壮大な建築', icon: '🏛️', cost: 1800, time: 180, req: ['arch3'], desc: '王国施設の維持費が20%減少。', eff: { kingdomUp: 0.8 } },

  { f: 2, id: 'com1', name: '商業法', icon: '📜', cost: 180, time: 45, req: [], desc: '市場の収入が30%増加。', eff: { market: 1.3 } },
  { f: 2, id: 'com2', name: '交易路', icon: '🐫', cost: 400, time: 75, req: ['com1'], desc: '取引収入が25%増加。', eff: { trade: 1.25 } },
  { f: 2, id: 'com3', name: '商人ギルド', icon: '🏦', cost: 850, time: 115, req: ['com2'], desc: '全収入が10%増加。', eff: { income: 1.1 } },
  { f: 2, id: 'com4', name: '海運業', icon: '🚢', cost: 1600, time: 170, req: ['com3'], desc: '漁港生産+50%、交易+25%。', eff: { fish: 1.5, trade: 1.25 } },

  { f: 3, id: 'mil1', name: '徴兵制', icon: '💂', cost: 250, time: 55, req: [], desc: '兵士の維持費が20%減少。', eff: { soldierUp: 0.8 } },
  { f: 3, id: 'mil2', name: '鉄兵器', icon: '⚔️', cost: 550, time: 90, req: ['mil1'], desc: '軍の攻撃力が25%増加。', eff: { atk: 1.25 } },
  { f: 3, id: 'mil3', name: '城壁工学', icon: '🏰', cost: 1000, time: 130, req: ['mil2'], desc: '防御施設の防御力が40%増加。', eff: { def: 1.4 } },
  { f: 3, id: 'mil4', name: '騎馬戦術', icon: '🐴', cost: 2000, time: 190, req: ['mil3'], desc: '騎兵の攻撃力が50%増加。', eff: { cav: 1.5 } },

  { f: 4, id: 'med1', name: '衛生学', icon: '🩺', cost: 220, time: 50, req: [], desc: '住民の健康度が改善する。', eff: { health: 1.2 } },
  { f: 4, id: 'med2', name: '外科手術', icon: '🩹', cost: 500, time: 85, req: ['med1'], desc: '病院の治療効果が50%増加。', eff: { heal: 1.5 } },
  { f: 4, id: 'med3', name: '疫病学', icon: '🧬', cost: 1000, time: 125, req: ['med2'], desc: '疫病イベントの被害が半減。', eff: { plague: 0.5 } },
  { f: 4, id: 'med4', name: '長寿の医学', icon: '♾️', cost: 1900, time: 180, req: ['med3'], desc: '住民の寿命が延び、幸福度+3。', eff: { lifespan: 10, happy: 3 } },

  { f: 5, id: 'edu1', name: '読み書き', icon: '✏️', cost: 200, time: 45, req: [], desc: '研究速度が15%増加。', eff: { research: 1.15 } },
  { f: 5, id: 'edu2', name: '学問の提倡', icon: '🎓', cost: 480, time: 80, req: ['edu1'], desc: '学校の効果が50%増加。', eff: { school: 1.5 } },
  { f: 5, id: 'edu3', name: '大学設立', icon: '🏛️', cost: 950, time: 120, req: ['edu2'], desc: '研究速度がさらに30%増加。', eff: { research: 1.3 } },
  { f: 5, id: 'edu4', name: '啓蒙思想', icon: '💡', cost: 1800, time: 175, req: ['edu3'], desc: '幸福度+5、研究速度+20%。', eff: { happy: 5, research: 1.2 } },

  { f: 6, id: 'nav1', name: '造船術', icon: '⛵', cost: 240, time: 55, req: [], desc: '漁港の生産量が30%増加。', eff: { fish: 1.3 } },
  { f: 6, id: 'nav2', name: '遠洋航海', icon: '🧭', cost: 520, time: 90, req: ['nav1'], desc: '交易による収入が30%増加。', eff: { trade: 1.3 } },
  { f: 6, id: 'nav3', name: '海軍力', icon: '⚓', cost: 1100, time: 135, req: ['nav2'], desc: '国防力が15%増加、交易+20%。', eff: { def: 1.15, trade: 1.2 } },
  { f: 6, id: 'nav4', name: '新世界', icon: '🌍', cost: 2200, time: 200, req: ['nav3'], desc: '全収入が20%増加。', eff: { income: 1.2 } },
];
export const TECH_FIELDS = ['農業技術', '建築技術', '商業技術', '軍事技術', '医学', '教育', '航海技術'];

// ── policies / laws ──
export const LAWS = [
  { id: 'farm_order', name: '農業振興令', icon: '🌾', cost: 200, desc: '農業生産+20%、維持費+5%', eff: { farm: 1.2, upkeep: 1.05 } },
  { id: 'trade_free', name: '商業自由化', icon: '💱', cost: 300, desc: '収入+15%、幸福度-3', eff: { income: 1.15, happy: -3 } },
  { id: 'militarism', name: '軍備拡張令', icon: '⚔️', cost: 400, desc: '軍の攻撃+20%、維持費+15%', eff: { atk: 1.2, upkeep: 1.15 } },
  { id: 'edu_law', name: '教育普及令', icon: '📚', cost: 350, desc: '研究速度+25%、幸福度+2', eff: { research: 1.25, happy: 2 } },
  { id: 'tax_cut', name: '減税政策', icon: '🪙', cost: 500, desc: '幸福度+8、税収-20%', eff: { happy: 8, tax: 0.8 } },
  { id: 'charity', name: '慈善令', icon: '❤️', cost: 300, desc: '幸福度+6、金貨の維持費+10%', eff: { happy: 6, upkeep: 1.1 } },
  { id: 'curfew', name: '夜間外出禁止令', icon: '🌙', cost: 250, desc: '治安+10、幸福度-4', eff: { order: 10, happy: -4 } },
  { id: 'open_city', name: '開放都市令', icon: '🚪', cost: 400, desc: '交易+30%、幸福度+3、治安-5', eff: { trade: 1.3, happy: 3, order: -5 } },
];

// ── tax rates ──
export const TAX_LEVELS = [
  { id: 'none', name: '免税', rate: 0, happy: 6, desc: '住民は喜ぶが国庫は空っぽに。' },
  { id: 'low', name: '軽減', rate: 0.05, happy: 3, desc: '負担の少ない税制。' },
  { id: 'normal', name: '標準', rate: 0.10, happy: 0, desc: 'ほどよい負担と収入の均衡。' },
  { id: 'high', name: '重税', rate: 0.18, happy: -5, desc: '収入は増えるが住民の不満が高まる。' },
  { id: 'extreme', name: '苛斂誅求', rate: 0.28, happy: -12, desc: '激しい不満と反乱の危険。' },
];

// ── military units ──
export const UNITS = {
  infantry: { name: '歩兵', icon: '🗡️', atk: 6, def: 5, cost: { gold: 40, food: 20 }, train: 10, up: 0.5, era: 1, req: 'barracks',
    desc: '安価で堅実な前線兵。' },
  archer:   { name: '弓兵', icon: '🏹', atk: 8, def: 3, cost: { gold: 55, food: 20, wood: 10 }, train: 14, up: 0.6, era: 1, req: 'archery',
    desc: '遠距離から敵を削る。歩兵に強い。' },
  cavalry:  { name: '騎兵', icon: '🐎', atk: 14, def: 8, cost: { gold: 140, food: 40, meat: 20 }, train: 24, up: 1.4, era: 2, req: 'stables',
    desc: '機動力と突破力に優れる。弓兵に弱い。' },
  heavy:    { name: '重装兵', icon: '🛡️', atk: 11, def: 14, cost: { gold: 110, food: 30, iron: 20, tools: 5 }, train: 20, up: 1.0, era: 2, req: 'armory',
    desc: '鉄の鎧で守られた精鋭。歩兵の上位互換。' },
  siege:    { name: '攻城兵器', icon: '🪨', atk: 25, def: 2, cost: { gold: 300, wood: 80, iron: 40, tools: 15 }, train: 40, up: 2.0, era: 3, req: 'armory',
    desc: '城壁を破壊する攻城兵器。野戦では弱い。' },
};
// counter matrix: unit beats
export const COUNTER = {
  infantry: { archer: 0.7, cavalry: 1.2, siege: 1.5 },
  archer:   { infantry: 1.3, cavalry: 0.6, siege: 1.2 },
  cavalry:  { archer: 1.4, infantry: 0.8, siege: 1.3 },
  heavy:    { infantry: 1.3, archer: 1.1, cavalry: 1.0 },
  siege:    { wall: 3.0 },
};

// ── other nations ──
export const NATION_DEFS = [
  { name: 'アルダニア王国', color: '#c0392b', flag: { pattern: 'cross', c1: '#c0392b', c2: '#f5d76e' }, king: 'レオニド3世', policy: 'aggressive', power: 1.1 },
  { name: 'エルヴァリ連邦', color: '#2980b9', flag: { pattern: 'stripes', c1: '#2980b9', c2: '#ecf0f1' }, king: 'ソフィア大公', policy: 'trade', power: 0.9 },
  { name: 'ノルドガルド公国', color: '#8e44ad', flag: { pattern: 'saltire', c1: '#2c3e50', c2: '#8e44ad' }, king: 'ビョルン公', policy: 'military', power: 1.0 },
  { name: 'メルフィア教国', color: '#f39c12', flag: { pattern: 'emblem', c1: '#f39c12', c2: '#fff' }, king: '聖騎士団長カイアス', policy: 'pious', power: 0.8 },
  { name: 'サリオン商同盟', color: '#16a085', flag: { pattern: 'quarter', c1: '#16a085', c2: '#f1c40f' }, king: '評議会議長ドナ', policy: 'trade', power: 0.95 },
];

// ── events ──
export const EVENTS = [
  { id: 'harvest', name: '豊作', icon: '🌾', min: 8, w: 10, once: true,
    text: '今年は思わぬ豊作です。食料市場が活気にあふれています。',
    choices: [
      { label: '祝祭を行う', hint: '金貨 -60 / 幸福度 +8', eff: { gold: -60, happy: 8 } },
      { label: '備蓄に回す', hint: '食料 +250', eff: { food: 250 } },
    ] },
  { id: 'drought', name: '干ばつ', icon: '☀️', min: 15, w: 8,
    text: '長く雨が降らず、畑が枯れ始めています。',
    choices: [
      { label: '水路を整備する', hint: '金貨 -120 / 農業被害を防ぐ', eff: { gold: -120, farmShield: 1 } },
      { label: '耐え忍ぶ', hint: '食料生産 -30%（7日）', eff: { farmDebuff: 0.3, days: 7 } },
    ] },
  { id: 'plague', name: '疫病', icon: '☠️', min: 25, w: 7,
    text: '都市に疫病が流行し始めました。住民の健康が脅かされています。',
    choices: [
      { label: '医師を派遣', hint: '金貨 -200 / 被害を最小化', eff: { gold: -200, plagueShield: 1 } },
      { label: '町を封鎖', hint: '幸福度 -8 / 被害を軽減', eff: { happy: -8, plagueShield: 0.5 } },
    ] },
  { id: 'merchant', name: '商人の来訪', icon: '🐫', min: 10, w: 9,
    text: '遠方から来た商人が珍しい品を持って市場に現れました。',
    choices: [
      { label: '品を買う', hint: '金貨 -150 / 幸福度 +5', eff: { gold: -150, happy: 5 } },
      { label: '税をかける', hint: '金貨 +120 / 幸福度 -2', eff: { gold: 120, happy: -2 } },
    ] },
  { id: 'envoy', name: '他国からの使節', icon: '🤝', min: 20, w: 8,
    text: '隣国の使節が友好を求めて訪れました。',
    choices: [
      { label: '歓待する', hint: '金貨 -100 / 関係 +15', eff: { gold: -100, rel: 15 } },
      { label: '形式的に迎える', hint: '関係 +5', eff: { rel: 5 } },
    ] },
  { id: 'bandits', name: '盗賊の襲撃', icon: '🗡️', min: 18, w: 9,
    text: '盗賊団が街道を襲い、物資を奪い去了りました。',
    choices: [
      { label: '兵を派遣して討伐', hint: '食料 -80 / 治安 +5', eff: { food: -80, order: 5 } },
      { label: '見送る', hint: '木材 -60 / 石材 -40', eff: { wood: -60, stone: -40 } },
    ] },
  { id: 'rebel', name: '住民の反乱', icon: '🔥', min: 35, w: 6, minHappy: 0, maxHappy: 35,
    text: '重税に耐えかねた住民が反乱を起こしました！',
    choices: [
      { label: '武力で鎮圧', hint: '幸福度 -12 / 治安 +8', eff: { happy: -12, order: 8 } },
      { label: '譲歩して和解', hint: '金貨 -250 / 幸福度 +10', eff: { gold: -250, happy: 10 } },
    ] },
  { id: 'ore', name: '新資源の発見', icon: '💎', min: 22, w: 7, once: true,
    text: '山道を工事していた隊が、新しい鉱脈を発見しました！',
    choices: [
      { label: '即座に採掘開始', hint: '鉄 +120 / 金貨 -80', eff: { iron: 120, gold: -80 } },
      { label: '慎重に調査', hint: '石材 +80 / 金貨 +40', eff: { stone: 80, gold: 40 } },
    ] },
  { id: 'royal_birth', name: '王族の誕生', icon: '👶', min: 30, w: 6, once: true,
    text: '王家の後継ぎが誕生しました！国土が祝福に包まれています。',
    choices: [
      { label: '全国に発表', hint: '幸福度 +12 / 金貨 -100', eff: { happy: 12, gold: -100 } },
      { label: '静かに祝う', hint: '幸福度 +6', eff: { happy: 6 } },
    ] },
  { id: 'festival', name: '大規模な祭典', icon: '🎉', min: 16, w: 8,
    text: '季節の祭典の日。住民が街に繰り出しています。',
    choices: [
      { label: '豪華に開催', hint: '金貨 -180 / 幸福度 +14', eff: { gold: -180, happy: 14 } },
      { label: '簡素に開催', hint: '金貨 -50 / 幸福度 +6', eff: { gold: -50, happy: 6 } },
    ] },
  { id: 'refugees', name: '難民の来訪', icon: '🚶', min: 14, w: 8,
    text: '戦火を逃れた難民の一群が国境に到着しました。',
    choices: [
      { label: '受け入れる', hint: '人口+8 / 食料 -150 / 幸福度 +4', eff: { pop: 8, food: -150, happy: 4 } },
      { label: '通過を許す', hint: '幸福度 -3', eff: { happy: -3 } },
    ] },
  { id: 'scholar', name: '学者の来訪', icon: '🎓', min: 12, w: 8,
    text: '博識な学者が滞在を申し込み、知識を分かち合うと申しました。',
    choices: [
      { label: '招き入れる', hint: '金貨 -120 / 研究進捗 +15%', eff: { gold: -120, researchBoost: 0.15 } },
      { label: '講義のみ依頼', hint: '幸福度 +4', eff: { happy: 4 } },
    ] },
  { id: 'storm', name: '大暴風雨', icon: '🌩️', min: 18, w: 8,
    text: '記録的な暴風雨が建物に被害を与えています。',
    choices: [
      { label: '即時修復', hint: '木材 -80 / 石材 -50', eff: { wood: -80, stone: -50, repair: 1 } },
      { label: '被害を受け入れる', hint: '幸福度 -6', eff: { happy: -6 } },
    ] },
  { id: 'tax_revolt', name: '税金への不満', icon: '⚖️', min: 12, w: 7, taxMin: 0.18,
    text: '重税に不満を抱く住民が集会を開いています。',
    choices: [
      { label: '減税を約束', hint: '幸福度 +8 / 税収見込み-15%', eff: { happy: 8, taxPromise: -0.15 } },
      { label: '強硬姿勢を貫く', hint: '幸福度 -10 / 治安 +5', eff: { happy: -10, order: 5 } },
    ] },
  { id: 'wedding', name: '貴族の婚礼', icon: '💍', min: 20, w: 6, once: true,
    text: '有力貴族家の婚礼が盛大に執り行われます。',
    choices: [
      { label: '王室から祝金を贈る', hint: '金貨 -200 / 幸福度 +10 / 関係+8', eff: { gold: -200, happy: 10, rel: 8 } },
      { label: '見送り', hint: '幸福度 -2', eff: { happy: -2 } },
    ] },
];

// ── quests ──
export const QUESTS = [
  { id: 'q_pop10', name: '人口10人を達成', icon: '👥', check: s => s.residents.length >= 10, reward: { gold: 100, wood: 50 }, desc: '住民を増やし定着させよう。' },
  { id: 'q_build5', name: '建物を5棟完成させる', icon: '🏗️', check: s => s.buildings.filter(b => b.built).length >= 5, reward: { gold: 150 }, desc: '街を基礎から発展させよう。' },
  { id: 'q_pop30', name: '人口30人を達成', icon: '🏙️', check: s => s.residents.length >= 30, reward: { gold: 300, stone: 100 }, desc: '小さな村落から町へ。' },
  { id: 'q_food200', name: '食料200を備蓄', icon: '🍞', check: s => s.res.food >= 200, reward: { gold: 200 }, desc: '飢饉に備えて食料を蓄えよう。' },
  { id: 'q_tech3', name: '技術を3つ研究する', icon: '🔬', check: s => s.research.done.length >= 3, reward: { gold: 400 }, desc: '知識は王国の力。' },
  { id: 'q_mil10', name: '兵士を10人雇う', icon: '⚔️', check: s => totalSoldiers(s) >= 10, reward: { gold: 500, food: 100 }, desc: '国防の基盤を築こう。' },
  { id: 'q_ally1', name: '同盟を1つ結ぶ', icon: '🤝', check: s => s.nations.some(n => n.ally), reward: { gold: 600 }, desc: '外交で味方を得よう。' },
  { id: 'q_pop100', name: '人口100人を達成', icon: '🌟', check: s => s.residents.length >= 100, reward: { gold: 1000, stone: 300 }, desc: '繁荣した都市へ。' },
  { id: 'q_age3', name: '中世時代に到達', icon: '🏰', check: s => s.age >= 2, reward: { gold: 800 }, desc: '時代を乗り越え発展せよ。' },
  { id: 'q_def100', name: '防御力100を達成', icon: '🛡️', check: s => defensePower(s) >= 100, reward: { gold: 700 }, desc: '鉄壁の国防を築こう。' },
  { id: 'q_pop300', name: '人口300人を達成', icon: '👑', check: s => s.residents.length >= 300, reward: { gold: 3000 }, desc: '大都市の誕生。' },
  { id: 'q_age5', name: '帝国時代に到達', icon: ' Eagle', check: s => s.age >= 4, reward: { gold: 10000 }, desc: '文明の頂点へ。' },
];
export function totalSoldiers(s) {
  return Object.values(s.army).reduce((a, b) => a + b, 0);
}
export function defensePower(s) {
  let d = 0;
  for (const b of s.buildings) {
    if (!b.built) continue;
    const def = BUILDINGS[b.type].def || 0;
    if (def) d += def;
  }
  d += totalSoldiers(s) * 2;
  return Math.round(d);
}

// ── achievements ──
export const ACHIEVEMENTS = [
  { id: 'a_first', name: '最初の一歩', icon: '🌱', check: s => s.buildings.length >= 1, desc: '最初の建物を建設する' },
  { id: 'a_pop50', name: '小さな町', icon: '🏘️', check: s => s.residents.length >= 50, desc: '人口50人を作る' },
  { id: 'a_gold1k', name: '財宝庫', icon: '💰', check: s => s.res.gold >= 1000, desc: '金貨1000を保有する' },
  { id: 'a_gold10k', name: '富の大君主', icon: '👑', check: s => s.res.gold >= 10000, desc: '金貨10000を保有する' },
  { id: 'a_tech10', name: '博識者', icon: '📚', check: s => s.research.done.length >= 10, desc: '技術を10個研究する' },
  { id: 'a_alltech', name: '全知全能', icon: '🧠', check: s => s.research.done.length >= TECHS.length, desc: '全ての技術を研究する' },
  { id: 'a_army50', name: '常備軍', icon: '💂', check: s => totalSoldiers(s) >= 50, desc: '兵士を50人雇う' },
  { id: 'a_winwar', name: '戦争の勝者', icon: '🏆', check: s => s.stats.warsWon >= 1, desc: '戦争に勝利する' },
  { id: 'a_castle', name: '王の座', icon: '🏰', check: s => s.buildings.some(b => b.type === 'castle' && b.built), desc: '王城を建設する' },
  { id: 'a_happy80', name: '幸福の国', icon: '😊', check: s => s.avgHappy >= 80, desc: '平均幸福度80を達成する' },
  { id: 'a_year5', name: '五年の治世', icon: '📅', check: s => s.time.year >= 5, desc: '5年間統治する' },
  { id: 'a_pop500', name: '百万都市への道', icon: '🌆', check: s => s.residents.length >= 500, desc: '人口500人を作る' },
];

// ── names ──
export const FIRST_M = ['アルン', 'ベルンハルト', 'セドリック', 'ダリウス', 'エドワード', 'ファレル', 'ギルバート', 'ハインリヒ', 'イヴァン', 'ヨアヒム', 'カイル', 'レオン', 'マルクス', 'ノーマン', 'オズワルド', 'ペーター', 'クエンティン', 'ルドルフ', 'シグヴァルト', 'ティモシー', 'ウルリッヒ', 'ヴァレリウス', 'ヴィルヘルム', 'ウォルター', 'ゼノン'];
export const FIRST_F = ['アデル', 'ブリジット', 'クラリス', 'ドロシー', 'エレナ', 'フローレンス', 'ギネヴィア', 'ヘレナ', 'イザベル', 'ユリアナ', 'カタリナ', 'リリアナ', 'マーガレット', 'ナタリー', 'オフィーリア', 'ペネロペ', 'ロザリン', 'ソフィー', 'ティアナ', 'ウルスラ', 'ヴァレリア', 'ヴィクトリア', 'イレーネ', 'ジョセフィン', 'ケイト'];
export const LAST = ['アシュフォード', 'ブラッドフォード', 'チェスター', 'ダーウェル', 'イーストウィック', 'フォーブス', 'グリーンヒル', 'ホイットモア', 'アーヴィング', 'ケニルワース', 'ローレンス', 'モントフォート', 'ノーウッド', 'オーウェル', 'ペンブローク', 'クインシー', 'レッドメイン', 'ストラットフォード', 'サマセット', 'タワーズ', 'アッペンダール', 'ヴァンヌス', 'ウェリントン', 'ゼーマン', 'ブラックウッド'];
export const PLACE_NAMES = ['グレンモア', 'エルドリバー', 'スティルウォーター', 'ミルフィールド', 'ホローピーク', 'ウィンターフォール', 'サンダーブリッジ', 'ダークウッド', 'ホイスパーデール', 'ゴールドベイン', 'アイアンフォージ', 'ローズブロム', 'ムーンフェル', 'スターライト', 'クリムゾンリーチ'];

// terrain types for new game
export const TERRAIN_TYPES = [
  { id: 'plains', name: '平原', icon: '🌾', desc: '広大な草原。バランスに優れた地形。', food: 1.15, wood: 1.0, stone: 0.9 },
  { id: 'forest', name: '森林', icon: '🌲', desc: '豊かな森。木材に恵まれる。', food: 0.9, wood: 1.5, stone: 0.9 },
  { id: 'highland', name: '高地', icon: '⛰️', desc: '山に囲まれた地。石材と鉄に恵まれる。', food: 0.85, wood: 0.9, stone: 1.5 },
  { id: 'coast', name: '海岸', icon: '🌊', desc: '川と海が近い漁業の地。交易に有利。', food: 1.1, wood: 1.0, stone: 1.0, fish: 1.5 },
  { id: 'riverland', name: '川沿い', icon: '🏞️', desc: '肥沃な川岸。農業に最適。', food: 1.3, wood: 1.1, stone: 1.0 },
];

export const DIFFICULTIES = [
  { id: 'easy', name: '平和', icon: '🕊️', desc: '開始資源多め・イベント被害軽減。', gold: 1200, wood: 300, stone: 200, food: 400, eventMul: 0.7, aiPower: 0.8 },
  { id: 'normal', name: '標準', icon: '⚖️', desc: '標準的なバランス。', gold: 800, wood: 200, stone: 120, food: 300, eventMul: 1.0, aiPower: 1.0 },
  { id: 'hard', name: '苦難', icon: '🔥', desc: '開始資源少なめ・AI強気・イベント頻発。', gold: 500, wood: 120, stone: 60, food: 200, eventMul: 1.4, aiPower: 1.3 },
];
