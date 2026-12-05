// ═══════════════════════════════════════════════════════════
// KINGDOMS ui — HUD, panels, dialogs, toasts, selection
// ═══════════════════════════════════════════════════════════
import { fmt, bus, clamp } from './core.js';
import { BUILDINGS, CATS, RES, RES_KEYS, TECHS, TECH_FIELDS, LAWS, TAX_LEVELS, UNITS, AGES, QUESTS, ACHIEVEMENTS, totalSoldiers, defensePower } from './defs.js';
import {
  avgHappy, housingCap, employed, totalUpkeep, taxRateOf, techMul,
  canPlace, placeBuilding, cancelBuilding, demolishBuilding, upgradeBuilding,
  startResearch, trainUnits, diplomacyAction, resolveEvent, advanceAge,
  ageRequirements, sendExpedition, getWarnings, defensePower as defPow, attackPower,
  productionRates,
} from './sim.js';
import { popOf } from './sim.js';
import { listSaves, saveGame, loadGame, deleteSave, SLOTS } from './save.js';
import { SEASONS } from './sim.js';

const $ = (s) => document.querySelector(s);

export class UI {
  constructor(game) {
    this.game = game;
    this.panel = null;          // current panel id
    this.placeType = null;      // building type in placement mode
    this.moveB = null;          // building being moved
    this.hintTimer = 0;
    this.buildLeft = 0;         // budget slider temp
    this.bindStatic();
    this.buildLeftbar();
    this.lastHud = 0;
  }

  // ── static bindings ──
  bindStatic() {
    $('#spd-0').onclick = () => this.setSpeed(0);
    $('#spd-1').onclick = () => this.setSpeed(1);
    $('#spd-2').onclick = () => this.setSpeed(2);
    $('#spd-3').onclick = () => this.setSpeed(3);
    $('#cam-rot').onclick = () => { this.game.rotateCam(1); };
    $('#cam-in').onclick = () => { const c = this.game.state?.camera; if (c) this.game.zoomCam(1.2); };
    $('#cam-out').onclick = () => { this.game.zoomCam(1 / 1.2); };

    bus.on('day', () => this.updateHUD(true));
    bus.on('changed', () => this.updateHUD(true));
    bus.on('econ', () => this.updateHUD(true));
    bus.on('event', (ev) => this.showEvent(ev));
    bus.on('quest', () => { this.updateQuests(); this.toast('🎯', `目標達成！`, 'good'); });
    bus.on('ach', (a) => this.toast(a.icon, `実績解除：${a.name}`, 'story'));
    bus.on('gameover', (g) => this.showGameOver(g));
    bus.on('victory', () => this.showVictory());
    bus.on('nation', () => { if (this.panel === 'diplomacy') this.renderPanel(); this.updateHUD(true); });
    bus.on('tech', () => { if (this.panel === 'research') this.renderPanel(); });
    bus.on('age', () => { this.updateHUD(true); if (this.panel === 'kingdom') this.renderPanel(); });
    bus.on('army', () => { if (this.panel === 'military') this.renderPanel(); });
    bus.on('built', () => { if (this.panel === 'build') this.renderPanel(); this.updateQuests(); });
  }

  setSpeed(v) {
    if (!this.game.state) return;
    this.game.state.time.speed = v;
    for (const i of [0, 1, 2, 3]) $('#spd-' + i).classList.toggle('active', i === v);
  }

  // ── left menu ──
  buildLeftbar() {
    const items = [
      { id: 'build', icon: '🏗️', name: '建築' },
      { id: 'residents', icon: '👥', name: '住民' },
      { id: 'economy', icon: '💰', name: '経済' },
      { id: 'military', icon: '⚔️', name: '軍事' },
      { id: 'diplomacy', icon: '🤝', name: '外交' },
      { id: 'research', icon: '🔬', name: '研究' },
      { id: 'policy', icon: '📜', name: '政策' },
      { id: 'kingdom', icon: '👑', name: '王国' },
      { id: 'menu', icon: '⚙️', name: 'メニュー' },
    ];
    const bar = $('#leftbar');
    bar.innerHTML = '';
    for (const it of items) {
      const b = document.createElement('button');
      b.className = 'lbtn';
      b.dataset.panel = it.id;
      b.innerHTML = `<span class="lb-ic">${it.icon}</span><span class="lb-tx">${it.name}</span>`;
      b.onclick = () => this.togglePanel(it.id);
      bar.appendChild(b);
    }
  }

  togglePanel(id) {
    if (id === 'menu') { this.showGameMenu(); return; }
    if (this.panel === id) { this.closePanel(); return; }
    this.panel = id;
    document.querySelectorAll('.lbtn').forEach(b => b.classList.toggle('active', b.dataset.panel === id));
    this.renderPanel();
  }

  closePanel() {
    this.panel = null;
    $('#panel-root').innerHTML = '';
    document.querySelectorAll('.lbtn').forEach(b => b.classList.remove('active'));
    this.exitPlace();
  }

  renderPanel() {
    const root = $('#panel-root');
    const s = this.game.state;
    if (!s) return;
    const renderers = {
      build: () => this.renderBuild(s),
      residents: () => this.renderResidents(s),
      economy: () => this.renderEconomy(s),
      military: () => this.renderMilitary(s),
      diplomacy: () => this.renderDiplomacy(s),
      research: () => this.renderResearch(s),
      policy: () => this.renderPolicy(s),
      kingdom: () => this.renderKingdom(s),
    };
    const fn = renderers[this.panel];
    if (!fn) return;
    root.innerHTML = `<div class="panel" id="panel"><div class="panel-head"><h3>${this.panelTitle()}</h3><button class="p-close" id="p-close">✕</button></div><div class="panel-body" id="panel-body"></div></div>`;
    $('#p-close').onclick = () => this.closePanel();
    fn();
  }

  panelTitle() {
    return {
      build: '🏗️ 建築メニュー', residents: '👥 住民', economy: '💰 経済',
      military: '⚔️ 軍事', diplomacy: '🤝 外交', research: '🔬 研究',
      policy: '📜 政策・法律', kingdom: '👑 王国概況',
    }[this.panel] || '';
  }

  // ─────────────── BUILD PANEL ───────────────
  renderBuild(s) {
    const body = $('#panel-body');
    let html = '<div class="cat-tabs" id="cat-tabs">';
    for (const c of CATS) html += `<button class="cat-tab" data-cat="${c.id}">${c.icon} ${c.name}</button>`;
    html += '</div><div class="build-grid" id="build-grid"></div>';
    body.innerHTML = html;
    const tabs = body.querySelectorAll('.cat-tab');
    const show = (cat) => {
      tabs.forEach(t => t.classList.toggle('active', t.dataset.cat === cat));
      const grid = $('#build-grid');
      grid.innerHTML = '';
      for (const [id, d] of Object.entries(BUILDINGS)) {
        if (d.cat !== cat) continue;
        const locked = (d.era || 0) > s.age;
        const uniqueTaken = d.unique && s.buildings.some(b => b.type === id);
        const afford = Object.keys(d.cost).every(k => (s.res[k] || 0) >= d.cost[k]);
        const el = document.createElement('button');
        el.className = 'bcard' + (locked || uniqueTaken ? ' locked' : '') + (!afford && !locked ? ' poor' : '');
        const cost = Object.keys(d.cost).map(k => `<span class="${(s.res[k] || 0) >= d.cost[k] ? '' : 'neg'}">${RES[k].icon}${fmt(d.cost[k])}</span>`).join(' ');
        el.innerHTML = `
          <div class="bc-top"><span class="bc-ic">${d.icon}</span>
          <span class="bc-name">${d.name}</span>${d.unique ? '<span class="bc-uniq">唯一</span>' : ''}</div>
          <div class="bc-cost">${cost}</div>
          <div class="bc-meta">${d.size[0]}×${d.size[1]} · 着工${d.time}h${d.jobs ? ` · 働${d.jobs}人` : ''}${d.pop ? ` · 住${d.pop}人` : ''}${d.upkeep ? ` · 維持${d.upkeep}g` : ''}</div>
          <div class="bc-desc">${d.desc}</div>
          ${locked ? `<div class="bc-lock">🔒 ${AGES[d.era].name}以降</div>` : ''}`;
        el.onclick = () => {
          if (locked) { this.toast('🔒', `${AGES[d.era].name}以降に解禁されます`, 'warn'); return; }
          if (uniqueTaken) { this.toast('🔒', '一棟しか建てられない建物です', 'warn'); return; }
          this.startPlace(id);
        };
        el.onmouseenter = (e) => this.showTip(e, `${d.name}\n${d.desc}`);
        el.onmouseleave = () => this.hideTip();
        grid.appendChild(el);
      }
    };
    tabs.forEach(t => t.onclick = () => show(t.dataset.cat));
    show('housing');
  }

  startPlace(type) {
    this.placeType = type;
    this.moveB = null;
    const d = BUILDINGS[type];
    const bar = $('#place-bar');
    bar.classList.remove('hidden');
    bar.innerHTML = `<b>${d.icon} ${d.name}</b> を配置 — タップ/クリックで設置、右ドラッグで移動、<kbd>Esc</kbd>/<kbd>右クリック</kbd>でキャンセル`;
    $('#hint-line').textContent = `${d.name}: ${d.desc}`;
    document.body.classList.add('placing');
  }

  startMove(b) {
    this.moveB = b;
    this.placeType = b.type;
    const bar = $('#place-bar');
    bar.classList.remove('hidden');
    bar.innerHTML = `<b>移動モード:</b> ${BUILDINGS[b.type].name} — 設置場所をクリック。<kbd>Esc</kbd>でキャンセル`;
    document.body.classList.add('placing');
  }

  exitPlace() {
    this.placeType = null;
    this.moveB = null;
    $('#place-bar').classList.add('hidden');
    document.body.classList.remove('placing');
    if (this.game.renderer) this.game.renderer.preview = null;
  }

  // ─────────────── RESIDENTS PANEL ───────────────
  renderResidents(s) {
    const body = $('#panel-body');
    const pop = popOf(s), cap = housingCap(s), emp = employed(s);
    const jobCount = {};
    for (const r of s.residents) jobCount[r.job] = (jobCount[r.job] || 0) + 1;
    const avgH = Math.round(avgHappy(s));
    const sick = s.residents.filter(r => r.sick > 0).length;
    const hungry = s.residents.filter(r => r.hunger > 70).length;

    let html = `<div class="stat-grid">
      <div class="stat"><b>${pop}</b><span>人口</span></div>
      <div class="stat"><b>${cap}</b><span>住宅数</span></div>
      <div class="stat"><b>${emp}</b><span>就職</span></div>
      <div class="stat"><b>${avgH}</b><span>幸福度</span></div>
      <div class="stat ${sick ? 'bad' : ''}"><b>${sick}</b><span>病人</span></div>
      <div class="stat ${hungry ? 'bad' : ''}"><b>${hungry}</b><span>空腹</span></div>
    </div>`;
    html += '<div class="job-chips">';
    const jobNames = { farmer: '農民', lumberjack: '木こり', miner: '鉱夫', craftsman: '職人', merchant: '商人', soldier: '兵士', doctor: '医師', priest: '聖職者', teacher: '教師', idle: '無職' };
    for (const [j, n] of Object.entries(jobNames)) {
      if (jobCount[j]) html += `<span class="chip">${n} ${jobCount[j]}</span>`;
    }
    html += '</div>';
    html += '<div class="res-list" id="res-list"></div>';
    body.innerHTML = html;

    const list = $('#res-list');
    // sort: unhappy first, then by name
    const sorted = [...s.residents].sort((a, b) => a.happy - b.happy);
    const frag = document.createDocumentFragment();
    for (const r of sorted) {
      const home = s.buildings.find(b => b.id === r.homeId);
      const work = s.buildings.find(b => b.id === r.workId);
      const el = document.createElement('div');
      el.className = 'res-row' + (r.happy < 35 ? ' unhappy' : '') + (r.sick > 0 ? ' sick' : '');
      el.innerHTML = `
        <span class="rr-av">${r.gender === 'f' ? '👩' : '👨'}</span>
        <span class="rr-name"><b>${r.name}</b><small>${r.age}歳 · ${jobNames[r.job] || r.job}</small></span>
        <span class="rr-bars">
          <span class="bar" title="幸福度"><i style="width:${r.happy}%;background:${barColor(r.happy)}"></i></span>
          <span class="bar" title="健康"><i style="width:${r.health}%;background:#6dc06d"></i></span>
          <span class="bar" title="満腹"><i style="width:${100 - r.hunger}%;background:#e0a94e"></i></span>
        </span>
        <span class="rr-info" title="住居/職場">${home ? BUILDINGS[home.type].icon : '🚫'} ${work ? BUILDINGS[work.type].icon : ''}</span>`;
      el.onclick = () => this.game.selectResident(r);
      frag.appendChild(el);
    }
    list.appendChild(frag);
    list.onscroll = () => {};
  }

  // ─────────────── ECONOMY PANEL ───────────────
  renderEconomy(s) {
    const body = $('#panel-body');
    const e = s._lastEcon || { income: 0, upkeep: 0, net: 0, tax: 0, market: 0, trade: 0, budget: 0 };
    const tr = taxRateOf(s);
    let html = `<div class="stat-grid">
      <div class="stat"><b>${fmt(s.res.gold)}</b><span>金貨</span></div>
      <div class="stat"><b class="${e.net >= 0 ? 'pos' : 'neg'}">${e.net >= 0 ? '+' : ''}${fmt(e.net)}</b><span>日次収支</span></div>
      <div class="stat"><b>${fmt(e.income)}</b><span>日次収入</span></div>
      <div class="stat"><b>${fmt(e.upkeep)}</b><span>日次維持費</span></div>
      <div class="stat"><b>${fmt(s.resCap)}</b><span>保管容量</span></div>
      <div class="stat"><b>${s.buildings.filter(b => b.type === 'market' && b.built).length}</b><span>市場</span></div>
    </div>`;

    html += `<div class="econ-break">
      <div class="eb-row"><span>🪙 税収（${tr.name} ${Math.round(tr.rate * 100)}%）</span><b>${fmt(e.tax)}</b></div>
      <div class="eb-row"><span>🛒 市場売上</span><b>${fmt(e.market)}</b></div>
      <div class="eb-row"><span>🐫 交易収入</span><b>${fmt(e.trade)}</b></div>
      <div class="eb-row neg-row"><span>🏗️ 施設維持費</span><b>-${fmt(e.upkeep)}</b></div>
      <div class="eb-row neg-row"><span>📊 政策予算</span><b>-${fmt(e.budget)}</b></div>
    </div>`;

    html += `<h4>資源ストック</h4><div class="res-stock">`;
    for (const k of RES_KEYS) {
      const v = s.res[k] || 0;
      const pct = clamp(v / s.resCap * 100, 0, 100);
      html += `<div class="rs-row"><span>${RES[k].icon} ${RES[k].name}</span>
        <span class="rs-bar"><i style="width:${pct}%"></i></span><b>${fmt(v)}</b></div>`;
    }
    html += '</div>';

    // 資源ごとの日次収支
    const rates = productionRates(s);
    html += '<h4>資源収支（1日あたり）</h4><div class="res-stock">';
    for (const k of RES_KEYS) {
      const r = rates[k] || { prod: 0, cons: 0 };
      const net = r.prod - r.cons;
      if (r.prod === 0 && r.cons === 0) continue;
      html += `<div class="rs-row"><span>${RES[k].icon} ${RES[k].name}</span>
        <span class="rs-bar"><i class="${net >= 0 ? 'pos-bar' : 'neg-bar'}" style="width:${Math.min(100, Math.abs(net) * 4)}%"></i></span>
        <b class="${net >= 0 ? 'pos' : 'neg'}">${net >= 0 ? '+' : ''}${net.toFixed(1)}</b></div>`;
    }
    html += '</div>';

    html += `<h4>生産チェーン</h4><div class="chains">
      <div class="chain">🌾小麦畑 → 🌀風車/🏚製粉所 → 🥖パン屋 → 🍞食料 → 🛒市場で売却</div>
      <div class="chain">🥬野菜畑/🍎果樹園 → 🍞食料</div>
      <div class="chain">🐄牧場 → 🍖肉・🧵布 → 🛒市場</div>
      <div class="chain">🪓木こり → 🪵木材 → 🪚製材所 / 🏗️建設</div>
      <div class="chain">⛏️採石場→🪨石材 · ⛏️鉱山→⛓️鉄 → 🔨鍛冶屋→🔨道具</div>
      <div class="chain">⛵漁港 → 🐟魚</div>
    </div>`;
    body.innerHTML = html;
  }

  // ─────────────── MILITARY PANEL ───────────────
  renderMilitary(s) {
    const body = $('#panel-body');
    const total = totalSoldiers(s);
    const def = defPow(s), atk = attackPower(s);
    let html = `<div class="stat-grid">
      <div class="stat"><b>${total}</b><span>兵士総数</span></div>
      <div class="stat"><b>${def}</b><span>防御力</span></div>
      <div class="stat"><b>${atk}</b><span>攻撃力</span></div>
      <div class="stat"><b>${fmt(totalUpkeep(s))}</b><span>日次維持</span></div>
    </div>`;

    html += '<div class="unit-grid">';
    for (const [id, u] of Object.entries(UNITS)) {
      const have = s.army[id] || 0;
      const hasB = s.buildings.some(b => b.type === u.req && b.built);
      const locked = s.age < u.era;
      const afford = Object.keys(u.cost).every(k => (s.res[k] || 0) >= u.cost[k]);
      html += `<div class="unit-card ${locked || !hasB ? 'locked' : ''}">
        <div class="uc-head"><span>${u.icon}</span><b>${u.name}</b><span class="uc-have">${have}</span></div>
        <div class="uc-stats">攻${u.atk} 防${u.def} 維持${u.up}g</div>
        <div class="uc-cost">${Object.keys(u.cost).map(k => `<span class="${(s.res[k] || 0) >= u.cost[k] ? '' : 'neg'}">${RES[k].icon}${u.cost[k] * 5}</span>`).join('')}</div>
        <div class="uc-desc">${u.desc}</div>
        <button class="btn tiny train-btn" ${locked || !hasB ? 'disabled' : ''}>${locked ? `🔒${AGES[u.era].name}` : !hasB ? `要${BUILDINGS[u.req].name}` : '5人訓練'}</button>
      </div>`;
    }
    html += '</div>';

    if (s.training.length) {
      html += '<h4>訓練中</h4>';
      for (const t of s.training) {
        const u = UNITS[t.unit];
        const pct = Math.round((1 - t.left / t.total) * 100);
        html += `<div class="train-row"><span>${u.icon} ${u.name}×${t.count}</span><span class="rs-bar"><i style="width:${pct}%"></i></span></div>`;
      }
    }

    // expeditions
    const wars = s.nations.filter(n => n.war && !n.defeated);
    html += '<h4>軍事作戦</h4>';
    if (!wars.length) {
      html += '<div class="hint-box">戦争中の国はありません。外交メニューから宣戦布告できます。</div>';
    } else {
      for (const n of wars) {
        html += `<div class="war-row">
          <span style="color:${n.color}">⚑ ${n.name}</span>
          <span class="war-pow">敵戦力 約${Math.round(n.power)}</span>
          <button class="btn danger tiny" data-exp="${n.id}">出征（200g·150食料）</button>
        </div>`;
      }
      html += '<div class="hint-box">出征は兵士を前線に送ります。防御力と兵種相性が勝敗を分けます。</div>';
    }

    body.innerHTML = html;
    body.querySelectorAll('.train-btn').forEach((btn, i) => {
      const id = Object.keys(UNITS)[i];
      btn.onclick = () => {
        const r = trainUnits(s, id, 5);
        if (!r.ok) this.toast('⚔️', r.why || '訓練できません', 'warn');
        else this.renderPanel();
      };
    });
    body.querySelectorAll('[data-exp]').forEach(btn => {
      btn.onclick = () => {
        const r = sendExpedition(s, +btn.dataset.exp);
        if (!r.ok) this.toast('⚠️', r.why, 'warn');
        else {
          const n = s.nations.find(x => x.id === +btn.dataset.exp);
          if (r.victory) this.toast('🏆', `${n.name}を撃破！領土を併合しました`, 'story');
          else this.toast('🏳️', '遠征は失敗しました…', 'bad');
          this.renderPanel();
        }
      };
    });
  }

  // ─────────────── DIPLOMACY PANEL ───────────────
  renderDiplomacy(s) {
    const body = $('#panel-body');
    let html = '';
    for (const n of s.nations) {
      const rel = n.relation;
      const stance = n.defeated ? '滅亡' : n.war ? '⚔️ 戦争中' : n.ally ? '🤝 同盟国' : n.trade ? '🐫 交易国' : n.nap ? '🕊️ 不可侵' : rel > 40 ? '😊 友好的' : rel > 0 ? '😐 中立' : '😠 異議';
      html += `<div class="nation-card ${n.war ? 'at-war' : ''} ${n.defeated ? 'dead' : ''}">
        <div class="nc-head">
          <canvas class="nc-flag" width="42" height="28" data-flag='${JSON.stringify(n.flag)}'></canvas>
          <div class="nc-titles"><b style="color:${n.color}">${n.name}</b><small>国王: ${n.king} · ${stance}</small></div>
        </div>
        <div class="nc-rel"><span>関係</span><span class="rs-bar"><i style="width:${(rel + 100) / 2}%;background:${rel >= 0 ? '#6dc06d' : '#d4574e'}"></i></span><b>${rel > 0 ? '+' : ''}${rel}</b></div>
        <div class="nc-stats">
          <span>⚔️ 軍事 ${Math.round(n.power)}</span>
          <span>💰 経済 ${Math.round(n.eco)}</span>
          <span>${n.policy === 'aggressive' ? '🔥 好戦的' : n.policy === 'trade' ? '🐫 交易重視' : n.policy === 'military' ? '🛡️ 軍国主義' : '⛪ 神権'}</span>
        </div>
        <div class="nc-actions">
          <button class="btn tiny" data-n="${n.id}" data-a="improve" ${n.defeated ? 'disabled' : ''}>改善（100g）</button>
          <button class="btn tiny" data-n="${n.id}" data-a="trade" ${n.defeated || n.trade || n.war ? 'disabled' : ''}>交易協定</button>
          <button class="btn tiny" data-n="${n.id}" data-a="nap" ${n.defeated || n.nap || n.war ? 'disabled' : ''}>不可侵</button>
          <button class="btn tiny" data-n="${n.id}" data-a="ally" ${n.defeated || n.ally || n.war ? 'disabled' : ''}>同盟</button>
          ${n.war
        ? `<button class="btn tiny" data-n="${n.id}" data-a="peace">停戦</button>`
        : `<button class="btn danger tiny" data-n="${n.id}" data-a="war" ${n.defeated ? 'disabled' : ''}>宣戦布告</button>`}
        </div>
      </div>`;
    }
    if (!s.nations.length) html = '<div class="hint-box">この世界に他の国はありません。</div>';
    body.innerHTML = html;
    body.querySelectorAll('.nc-flag').forEach(c => {
      try { drawFlag(c, JSON.parse(c.dataset.flag)); } catch { /* ignore */ }
    });
    body.querySelectorAll('[data-a]').forEach(btn => {
      btn.onclick = () => {
        const r = diplomacyAction(s, +btn.dataset.n, btn.dataset.a);
        if (!r.ok && r.why) this.toast('🤝', r.why, 'warn');
        this.renderPanel();
        this.updateHUD(true);
      };
    });
  }

  // ─────────────── RESEARCH PANEL ───────────────
  renderResearch(s) {
    const body = $('#panel-body');
    const schools = s.buildings.filter(b => b.built && (b.type === 'school' || b.type === 'library') && b.jobs > 0).length;
    let html = `<div class="stat-grid">
      <div class="stat"><b>${s.research.done.length}/${TECHS.length}</b><span>研究済み</span></div>
      <div class="stat"><b>${schools}</b><span>研究施設</span></div>
      <div class="stat"><b>${Math.round((s.policies.budgets.education / 30) * techMul(s, 'research') * 100)}%</b><span>研究速度</span></div>
    </div>`;
    if (s.research.current) {
      const t = TECHS.find(x => x.id === s.research.current);
      const pct = Math.round(s.research.progress / t.time * 100);
      html += `<div class="research-now"><b>${t.icon} ${t.name}</b><span class="rs-bar"><i style="width:${pct}%"></i></span><small>${pct}% — ${t.desc}</small></div>`;
    } else {
      html += '<div class="hint-box">研究する技術を選択してください（金貨を消費し、学校と教育予算で進行します）。</div>';
    }
    TECH_FIELDS.forEach((f, fi) => {
      html += `<h4>${f}</h4><div class="tech-row">`;
      for (const t of TECHS.filter(t => t.f === fi)) {
        const done = s.research.done.includes(t.id);
        const avail = t.req.every(r => s.research.done.includes(r));
        const cur = s.research.current === t.id;
        html += `<button class="tech-chip ${done ? 'done' : ''} ${!done && !avail ? 'lock' : ''} ${cur ? 'cur' : ''}" data-t="${t.id}">
          <span class="tc-ic">${t.icon}</span><span class="tc-n">${t.name}</span>
          <span class="tc-c">${done ? '✓' : `🪙${fmt(t.cost)}`}</span></button>`;
      }
      html += '</div>';
      // show descriptions on hover via title
    });
    body.innerHTML = html;
    body.querySelectorAll('.tech-chip').forEach(btn => {
      const t = TECHS.find(x => x.id === btn.dataset.t);
      btn.title = `${t.desc}\n費用: 金貨${t.cost} · 時間${t.time}`;
      btn.onclick = () => {
        const r = startResearch(s, t.id);
        if (!r.ok) this.toast('🔬', r.why || '研究できません', 'warn');
        this.renderPanel();
      };
    });
  }

  // ─────────────── POLICY PANEL ───────────────
  renderPolicy(s) {
    const body = $('#panel-body');
    const tr = taxRateOf(s);
    let html = `<h4>税率</h4><div class="tax-row">`;
    for (const t of TAX_LEVELS) {
      html += `<button class="tax-btn ${s.policies.tax === t.id ? 'active' : ''}" data-tax="${t.id}">
        <b>${t.name}</b><small>${Math.round(t.rate * 100)}% · 幸福${t.happy > 0 ? '+' : ''}${t.happy}</small></button>`;
    }
    html += '</div>';

    html += `<h4>政策予算（収入に占める割合）</h4><div class="budgets">`;
    const bdefs = [
      { k: 'public', n: '🏗️ 公共事業', d: '建設速度・公共施設の効果' },
      { k: 'military', n: '⚔️ 軍事', d: '訓練速度・士気' },
      { k: 'education', n: '📚 教育', d: '研究速度' },
      { k: 'health', n: '🏥 医療', d: '治療効果・健康' },
    ];
    for (const b of bdefs) {
      html += `<div class="budget-row">
        <span class="br-name">${b.n}<small>${b.d}</small></span>
        <input type="range" min="0" max="100" step="5" value="${s.policies.budgets[b.k]}" data-bud="${b.k}">
        <b class="br-val">${s.policies.budgets[b.k]}%</b>
      </div>`;
    }
    html += '</div>';

    html += `<h4>食料備蓄政策</h4><div class="tax-row">`;
    for (const [v, n, d] of [[0.1, '最小', '売りやすいが飢餓リスク'], [0.3, '標準', 'ほどよい備蓄'], [0.6, '厚め', '安全だが売上減'], [0.9, '最大', '飢饉に備える']]) {
      html += `<button class="tax-btn ${Math.abs(s.policies.foodReserve - v) < 0.01 ? 'active' : ''}" data-res="${v}"><b>${n}</b><small>${d}</small></button>`;
    }
    html += '</div>';

    html += `<h4>交易政策</h4><div class="tax-row">`;
    for (const [v, n, d] of [['protectionist', '保護主義', '売上-20%だが安定'], ['open', '自由貿易', '標準'], ['mercantile', '重商主義', '売上+30%・幸福-']]) {
      html += `<button class="tax-btn ${s.policies.tradePolicy === v ? 'active' : ''}" data-trade="${v}"><b>${n}</b><small>${d}</small></button>`;
    }
    html += '</div>';

    html += `<h4>法律（同時制定: ${s.policies.laws.length}/5）</h4><div class="law-grid">`;
    for (const L of LAWS) {
      const on = s.policies.laws.includes(L.id);
      html += `<button class="law-card ${on ? 'on' : ''}" data-law="${L.id}">
        <span class="lc-ic">${L.icon}</span><b>${L.name}</b>
        <small>${L.desc}</small>
        <span class="lc-cost">${on ? '✓ 制定中' : `🪙${L.cost}`}</span></button>`;
    }
    html += '</div>';
    body.innerHTML = html;

    body.querySelectorAll('[data-tax]').forEach(b => b.onclick = () => { s.policies.tax = b.dataset.tax; this.renderPanel(); this.updateHUD(true); });
    body.querySelectorAll('[data-res]').forEach(b => b.onclick = () => { s.policies.foodReserve = +b.dataset.res; this.renderPanel(); });
    body.querySelectorAll('[data-trade]').forEach(b => b.onclick = () => { s.policies.tradePolicy = b.dataset.trade; this.renderPanel(); this.updateHUD(true); });
    body.querySelectorAll('[data-bud]').forEach(inp => inp.oninput = () => {
      s.policies.budgets[inp.dataset.bud] = +inp.value;
      inp.parentElement.querySelector('.br-val').textContent = inp.value + '%';
    });
    body.querySelectorAll('[data-law]').forEach(b => b.onclick = () => {
      const id = b.dataset.law;
      const L = LAWS.find(x => x.id === id);
      if (s.policies.laws.includes(id)) {
        s.policies.laws = s.policies.laws.filter(x => x !== id);
        this.toast('📜', `${L.name}を廃止しました`, 'info');
      } else {
        if (s.policies.laws.length >= 5) { this.toast('📜', '法律は同時制定できません（上限5）', 'warn'); return; }
        if (s.res.gold < L.cost) { this.toast('🪙', '金貨が不足しています', 'warn'); return; }
        if (s.buildings.some(b2 => b2.type === 'council') === false && s.age >= 2) { /* council not strictly required */ }
        s.res.gold -= L.cost;
        s.policies.laws.push(id);
        this.toast('📜', `${L.name}を制定しました`, 'good');
      }
      this.renderPanel();
      this.updateHUD(true);
    });
  }

  // ─────────────── KINGDOM PANEL ───────────────
  renderKingdom(s) {
    const body = $('#panel-body');
    const req = ageRequirements(s);
    let html = `<div class="king-head" style="border-color:${s.config.color}">
      <canvas id="k-flag" width="84" height="56"></canvas>
      <div><b style="font-size:18px">${s.config.kingdom}</b>
      <small>${AGES[s.age].name} · 第${s.time.year}年 ${SEASONS[s.time.season].name} · ${s.difficulty.name}難易度</small></div>
    </div>`;

    html += `<div class="stat-grid">
      <div class="stat"><b>${popOf(s)}</b><span>人口</span></div>
      <div class="stat"><b>${Math.round(avgHappy(s))}</b><span>幸福度</span></div>
      <div class="stat"><b>${s.buildings.length}</b><span>建物</span></div>
      <div class="stat"><b>${s.achievements.length}/${ACHIEVEMENTS.length}</b><span>実績</span></div>
    </div>`;

    if (req) {
      html += `<h4>次の時代へ：${AGES[req.next].name}</h4><div class="age-reqs">`;
      for (const c of req.checks) {
        html += `<div class="ar-row ${c.ok ? 'ok' : ''}"><span>${c.ok ? '✅' : '⭕'} ${c.label}</span><b>${fmt(c.cur)}</b></div>`;
      }
      html += `</div><button class="btn primary big" id="btn-age" ${req.allOk ? '' : 'disabled'}>🏛️ 時代を進める</button>`;
    } else {
      html += '<div class="hint-box">👑 あなたは時代の頂点、帝国時代に到達しました！</div>';
    }

    html += '<h4>実績</h4><div class="ach-grid">';
    for (const a of ACHIEVEMENTS) {
      const got = s.achievements.includes(a.id);
      html += `<div class="ach ${got ? 'got' : ''}" title="${a.desc}">${a.icon}<b>${a.name}</b></div>`;
    }
    html += '</div>';

    html += '<h4>統計</h4><div class="econ-break">';
    const st = s.stats;
    html += `<div class="eb-row"><span>最高人口</span><b>${st.peakPop}</b></div>`;
    html += `<div class="eb-row"><span>建設総数</span><b>${st.builtTotal}</b></div>`;
    html += `<div class="eb-row"><span>総収入 / 総支出</span><b>${fmt(st.earned)} / ${fmt(st.spent)}</b></div>`;
    html += `<div class="eb-row"><span>戦争 勝利/敗北</span><b>${st.warsWon} / ${st.warsLost}</b></div>`;
    html += `<div class="eb-row"><span>戦闘数</span><b>${st.battles}</b></div>`;
    html += '</div>';
    body.innerHTML = html;

    try { drawFlag($('#k-flag'), s.config.flag, s.config.color); } catch { /* ignore */ }
    const btn = $('#btn-age');
    if (btn) btn.onclick = () => {
      const r = advanceAge(s);
      if (!r.ok) this.toast('🏛️', r.why, 'warn');
      else { this.toast('🏛️', `「${AGES[s.age].name}」へ到達！`, 'story'); this.renderPanel(); }
    };
  }

  // ─────────────── selection card ───────────────
  showSelection() {
    const card = $('#select-card');
    const s = this.game.state;
    const sel = this.game.renderer.selected;
    if (!sel || !s) { card.classList.add('hidden'); return; }
    card.classList.remove('hidden');

    if (sel.kind === 'building') {
      const b = s.buildings.find(x => x.id === sel.id);
      if (!b) { card.classList.add('hidden'); return; }
      const d = BUILDINGS[b.type];
      const workers = s.residents.filter(r => r.workId === b.id);
      const residents = s.residents.filter(r => r.homeId === b.id);
      const level = b.level || 1;
      const prod = d.out ? Object.keys(d.out).map(k => `${RES[k].icon}${(d.out[k] * (b.jobs || 0)).toFixed(2)}/h`).join(' ') : '';
      card.innerHTML = `
        <div class="sc-head"><span class="sc-ic">${d.icon}</span>
          <div><b>${d.name}</b><small>Lv.${level} · ${b.built ? '完成' : `建設中 ${Math.round((b.progress || 0) * 100)}%`}</small></div>
          <button class="p-close" id="sc-close">✕</button></div>
        <div class="sc-body">
          <div class="sc-desc">${d.desc}</div>
          <div class="sc-stats">
            ${d.pop ? `<span>🏠 定員 ${Math.round(d.pop * (1 + (level - 1) * 0.3))}人（${residents.length}人在住）</span>` : ''}
            ${d.jobs ? `<span>🔨 職 ${b.jobs || 0}/${d.jobs}（${workers.length}人働中）</span>` : ''}
            ${prod ? `<span>📦 生産 ${prod}</span>` : ''}
            ${d.upkeep ? `<span>🪙 維持 ${d.upkeep}g/日</span>` : ''}
            ${d.aura ? `<span>✨ 幸福 aura ${d.aura}半径</span>` : ''}
            ${d.def ? `<span>🛡️ 防御 ${d.def}</span>` : ''}
            <span>❤️ 耐久 ${Math.round(b.hp)}%</span>
          </div>
          <div class="sc-actions">
            ${b.built ? `<button class="btn tiny" id="sc-up">⬆️ 強化</button>` : `<button class="btn tiny" id="sc-cancel">✖️ 中止</button>`}
            <button class="btn tiny" id="sc-move">✥ 移動</button>
            <button class="btn danger tiny" id="sc-demo">🗑️ 撤去</button>
            ${d.jobs ? `<button class="btn tiny" id="sc-active">${b.active ? '⏸ 停止' : '▶ 再開'}</button>` : ''}
          </div>
        </div>`;
      $('#sc-close').onclick = () => { this.game.renderer.selected = null; card.classList.add('hidden'); };
      const up = $('#sc-up');
      if (up) up.onclick = () => {
        const r = upgradeBuilding(s, b.id);
        if (!r.ok) this.toast('⬆️', r.why, 'warn');
        else this.showSelection();
      };
      const cancel = $('#sc-cancel');
      if (cancel) cancel.onclick = () => { cancelBuilding(s, b.id); this.game.renderer.selected = null; card.classList.add('hidden'); };
      $('#sc-move').onclick = () => this.startMove(b);
      $('#sc-demo').onclick = () => {
        if (confirm(`${d.name}を取り壊しますか？（戻りは40%）`)) {
          demolishBuilding(s, b.id);
          this.game.renderer.selected = null;
          card.classList.add('hidden');
        }
      };
      const act = $('#sc-active');
      if (act) act.onclick = () => { b.active = !b.active; this.showSelection(); };
    } else if (sel.kind === 'res') {
      const r = s.residents.find(x => x.id === sel.id);
      if (!r) { card.classList.add('hidden'); return; }
      const home = s.buildings.find(b => b.id === r.homeId);
      const work = s.buildings.find(b => b.id === r.workId);
      const jobNames = { farmer: '農民', lumberjack: '木こり', miner: '鉱夫', craftsman: '職人', merchant: '商人', soldier: '兵士', doctor: '医師', priest: '聖職者', teacher: '教師', idle: '無職' };
      const fam = s.residents.filter(x => x !== r && x.homeId === r.homeId && x.last === r.last);
      card.innerHTML = `
        <div class="sc-head"><span class="sc-ic">${r.gender === 'f' ? '👩' : '👨'}</span>
          <div><b>${r.name}</b><small>${r.age}歳 · ${jobNames[r.job] || r.job}</small></div>
          <button class="p-close" id="sc-close">✕</button></div>
        <div class="sc-body">
          <div class="sc-bars">
            ${barRow('😊 幸福', r.happy, barColor(r.happy))}
            ${barRow('💪 健康', r.health, '#6dc06d')}
            ${barRow('🍽️ 満腹', 100 - r.hunger, '#e0a94e')}
            ${barRow('💰 財産', Math.min(100, r.wealth / 5), '#f0c040')}
          </div>
          <div class="sc-stats">
            <span>🏠 住居: ${home ? BUILDINGS[home.type].icon + BUILDINGS[home.type].name : 'なし'}</span>
            <span>🔨 職場: ${work ? BUILDINGS[work.type].icon + BUILDINGS[work.type].name : 'なし'}</span>
            <span>👪 家族: ${fam.length ? fam.map(f => f.name).join('、') : '独身'}</span>
            <span>${r.sick > 0 ? '🤒 病気中' : '🙂 健康'}</span>
          </div>
        </div>`;
      $('#sc-close').onclick = () => { this.game.renderer.selected = null; card.classList.add('hidden'); };
    }
  }

  // ─────────────── right bar ───────────────
  updateQuests() {
    const s = this.game.state;
    if (!s) return;
    const box = $('#quest-box'), list = $('#quest-list');
    const active = QUESTS.slice(s.quests.current, s.quests.current + 3);
    if (!active.length) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    list.innerHTML = active.map(q => {
      // partial progress display: show check state
      const done = q.check(s);
      return `<div class="quest ${done ? 'done' : ''}"><span>${q.icon}</span><div><b>${q.name}</b><small>${q.desc}</small></div></div>`;
    }).join('');
  }

  updateWarnings() {
    const s = this.game.state;
    if (!s) return;
    const box = $('#warn-box'), list = $('#warn-list');
    const w = getWarnings(s);
    if (!w.length) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    list.innerHTML = w.slice(0, 5).map(x => `<div class="warn ${x.lv}">${x.icon} ${x.text}</div>`).join('');
  }

  updateNotifications() {
    const s = this.game.state;
    if (!s) return;
    const list = $('#notif-list');
    list.innerHTML = s.log.slice(0, 14).map(l =>
      `<div class="notif ${l.type}"><small>第${l.y}年 ${l.d}日</small> ${l.icon} ${l.text}</div>`
    ).join('');
  }

  updateHUD(force = false) {
    const s = this.game.state;
    if (!s) return;
    const bar = $('#res-bar');
    // rebuild if resource keys changed (never) — update in place
    if (!bar.dataset.built) {
      bar.dataset.built = '1';
      bar.innerHTML = RES_KEYS.map(k =>
        `<div class="rchip" data-res="${k}"><span class="rc-ic">${RES[k].icon}</span><span class="rc-v" id="rv-${k}">0</span></div>`
      ).join('') + `
      <div class="rchip sep" data-res="pop"><span class="rc-ic">👥</span><span class="rc-v" id="rv-pop">0</span></div>
      <div class="rchip" data-res="happy"><span class="rc-ic">😊</span><span class="rc-v" id="rv-happy">0</span></div>`;
      bar.querySelectorAll('.rchip').forEach(ch => {
        const k = ch.dataset.res;
        if (RES[k]) {
          ch.onmouseenter = (e) => this.showTip(e, `${RES[k].name}\n保管上限: ${fmt(s.resCap)}`);
          ch.onmouseleave = () => this.hideTip();
        }
      });
    }
    for (const k of RES_KEYS) {
      const el = $('#rv-' + k);
      if (el) {
        const v = Math.floor(s.res[k] || 0);
        if (el.textContent !== fmt(v)) el.textContent = fmt(v);
        el.classList.toggle('low', k === 'food' && v < popOf(s) * 2);
      }
    }
    const rp = $('#rv-pop'); if (rp) rp.textContent = `${popOf(s)}/${housingCap(s)}`;
    const rh = $('#rv-happy'); if (rh) {
      const h = Math.round(avgHappy(s));
      rh.textContent = h;
      rh.style.color = barColor(h);
    }
    // date chip
    const season = SEASONS[s.time.season];
    $('#season-icon').textContent = season.icon;
    $('#date-text').textContent = `第${s.time.year}年 ${season.name}${((s.time.day - 1) % 15) + 1}日`;
    const hh = Math.floor(s.time.hour), mm = Math.floor((s.time.hour % 1) * 60);
    const period = hh < 5 ? '深夜' : hh < 8 ? '朝' : hh < 12 ? '午前' : hh < 17 ? '午後' : hh < 20 ? '夕方' : '夜';
    $('#clock-text').textContent = `${period} — ${hh}:${String(mm).padStart(2, '0')}`;
    $('#chip-name').textContent = s.config.kingdom;
    $('#chip-age').textContent = AGES[s.age].name;
    try { drawFlag($('#chip-flag'), s.config.flag, s.config.color); } catch { /* ignore */ }

    this.updateQuests();
    this.updateWarnings();
    this.updateNotifications();
    this.showSelection();
    this.updateHint();
  }

  updateHint() {
    if (!this.game.settings.hints) { $('#hint-line').textContent = ''; return; }
    if (this.placeType) return;
    const el = $('#hint-line');
    const tips = [
      'ドラッグで移動 · ホイール/ピンチで拡大縮小 · Rで回転',
      '建物をクリックで詳細・強化・移動・撤去',
      'Spaceで一時停止、1/2/3で速度変更',
      '食料が不足すると住民が去ります。畑と市場を確保しましょう。',
      '幸福度が低いと人口が増えません。公共施設と低税率を。',
      '左の🔬研究と📜政策で王国の力を強化できます。',
    ];
    el.textContent = tips[this.game.frame % tips.length];
  }

  // ─────────────── event modal ───────────────
  showEvent(ev) {
    const root = $('#modal-root');
    const prevSpeed = this.game.state.time.speed;
    this.game.state.time.speed = 0;
    root.innerHTML = `<div class="modal-back"><div class="modal event-modal">
      <div class="ev-ic">${ev.icon}</div>
      <h3>${ev.name}</h3>
      <p>${ev.text}</p>
      <div class="ev-choices" id="ev-choices"></div>
    </div></div>`;
    const box = $('#ev-choices');
    ev.choices.forEach((c, i) => {
      const b = document.createElement('button');
      b.className = 'btn choice';
      b.innerHTML = `<b>${c.label}</b><small>${c.hint}</small>`;
      b.onclick = () => {
        resolveEvent(this.game.state, i);
        root.innerHTML = '';
        this.game.state.time.speed = prevSpeed;
        this.updateHUD(true);
      };
      box.appendChild(b);
    });
  }

  showGameOver(g) {
    const root = $('#modal-root');
    this.game.state.time.speed = 0;
    root.innerHTML = `<div class="modal-back"><div class="modal end-modal">
      <div class="ev-ic">💀</div><h3>王国の終焉</h3><p>${g.text}</p>
      <div class="ev-choices">
        <button class="btn choice" id="go-title"><b>タイトルへ戻る</b></button>
      </div>
    </div></div>`;
    $('#go-title').onclick = () => location.reload();
  }

  showVictory() {
    const root = $('#modal-root');
    const s = this.game.state;
    const prevSpeed = s.time.speed;
    root.innerHTML = `<div class="modal-back"><div class="modal end-modal win">
      <div class="ev-ic">👑</div><h3>統一の祝祭</h3>
      <p>${s.victory.type === '統一'
        ? '全ての国を征服し、大陸統一を成し遂げました！'
        : '帝国時代を迎え、あなたの王国は永く語り継がれる大帝国となりました！'}</p>
      <p>第${s.victory.year}年 · 人口${popOf(s)} · 実績${s.achievements.length}/${ACHIEVEMENTS.length}</p>
      <div class="ev-choices">
        <button class="btn choice" id="v-continue"><b>引き続き遊ぶ</b></button>
        <button class="btn choice" id="v-title"><b>タイトルへ</b></button>
      </div>
    </div></div>`;
    $('#v-continue').onclick = () => { root.innerHTML = ''; s.time.speed = prevSpeed || 1; };
    $('#v-title').onclick = () => location.reload();
  }

  // ─────────────── game menu (pause) ───────────────
  showGameMenu() {
    const root = $('#modal-root');
    const s = this.game.state;
    const prev = s.time.speed;
    s.time.speed = 0;
    const render = () => {
      root.innerHTML = `<div class="modal-back"><div class="modal menu-modal">
        <h3>⚙️ メニュー</h3>
        <div class="ev-choices">
          <button class="btn choice" id="m-resume"><b>▶ 再開</b></button>
          <button class="btn choice" id="m-save"><b>💾 セーブ</b><small>スロットを選択</small></button>
          <button class="btn choice" id="m-load"><b>📂 ロード</b></button>
          <button class="btn choice" id="m-settings"><b>🎛️ 設定</b></button>
          <button class="btn choice" id="m-title"><b>🏠 タイトルへ戻る</b><small>自動保存されます</small></button>
        </div>
      </div></div>`;
      $('#m-resume').onclick = () => { root.innerHTML = ''; s.time.speed = prev; };
      $('#m-save').onclick = () => this.showSaveDialog('save', () => { root.innerHTML = ''; s.time.speed = prev; });
      $('#m-load').onclick = () => this.showSaveDialog('load', (st) => {
        if (st) { this.game.startLoaded(st); root.innerHTML = ''; }
      });
      $('#m-settings').onclick = () => { root.innerHTML = ''; this.game.openSettings(true); };
      $('#m-title').onclick = () => { this.game.quitToTitle(); };
    };
    render();
  }

  showSaveDialog(mode, cb) {
    const root = $('#modal-root');
    const saves = listSaves();
    const rows = saves.map(rec => {
      if (rec.empty) return `<div class="save-row empty"><b>スロット ${rec.slot}</b><span>空</span>${mode === 'save' ? '<button class="btn tiny" data-save="' + rec.slot + '">保存</button>' : ''}</div>`;
      const m = rec.meta;
      return `<div class="save-row"><b>スロット ${rec.slot}</b>
        <span>${m.kingdom} · 第${m.year}年${(m.season != null ? ' ' + ['春', '夏', '秋', '冬'][m.season] : '')} · 人口${m.pop} · 🪙${fmt(m.gold)}</span>
        <small>${new Date(rec.savedAt).toLocaleString()} · v${rec.version}</small>
        <span class="sr-btns">
          <button class="btn tiny primary" data-load="${rec.slot}">読込</button>
          ${mode === 'save' ? `<button class="btn tiny" data-save="${rec.slot}">上書き</button>` : ''}
          <button class="btn tiny danger" data-del="${rec.slot}">削除</button>
        </span></div>`;
    }).join('');
    root.innerHTML = `<div class="modal-back"><div class="modal save-modal">
      <h3>${mode === 'save' ? '💾 セーブ' : '📂 ロード'}</h3>
      <div class="save-list">${rows}</div>
      <div class="ev-choices"><button class="btn choice" id="sv-close"><b>閉じる</b></button></div>
    </div></div>`;
    $('#sv-close').onclick = () => cb(null);
    root.querySelectorAll('[data-save]').forEach(b => b.onclick = () => {
      if (saveGame(this.game.state, +b.dataset.save)) {
        this.toast('💾', `スロット${b.dataset.save}に保存しました`, 'good');
        cb(null);
      } else this.toast('💾', '保存に失敗しました', 'bad');
    });
    root.querySelectorAll('[data-load]').forEach(b => b.onclick = () => {
      const st = loadGame(+b.dataset.load);
      if (!st) return;
      if (st.error) { this.toast('📂', st.error, 'bad'); return; }
      cb(st);
    });
    root.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      if (confirm(`スロット${b.dataset.del}を削除しますか？`)) {
        deleteSave(+b.dataset.del);
        this.showSaveDialog(mode, cb);
      }
    });
  }

  // ─────────────── toasts & tips ───────────────
  toast(icon, text, type = 'info') {
    const root = $('#toast-root');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `<span>${icon}</span> ${text}`;
    root.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, 3600);
    while (root.children.length > 5) root.firstChild.remove();
    // also push to log if game state exists
    if (this.game.state && type !== 'info') {
      // already logged by sim mostly
    }
  }

  showTip(e, text) {
    const tip = $('#tooltip');
    tip.classList.remove('hidden');
    tip.textContent = text;
    tip.style.whiteSpace = 'pre-line';
    const x = e.clientX, y = e.clientY;
    tip.style.left = Math.min(x + 14, window.innerWidth - 240) + 'px';
    tip.style.top = (y + 16) + 'px';
  }
  hideTip() { $('#tooltip').classList.add('hidden'); }
}

// ── helpers ──
function barColor(v) {
  if (v > 65) return '#6dc06d';
  if (v > 40) return '#e0c040';
  return '#d4574e';
}
function barRow(label, v, color) {
  return `<div class="sbar"><span>${label}</span><span class="rs-bar"><i style="width:${clamp(v, 0, 100)}%;background:${color}"></i></span><b>${Math.round(v)}</b></div>`;
}

// ── flag drawing ──
export function drawFlag(canvas, flag, baseColor) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  const c1 = flag?.c1 || baseColor || '#1d4e89';
  const c2 = flag?.c2 || '#f2d06b';
  const pat = flag?.pattern || 'cross';
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = c1;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = c2;
  switch (pat) {
    case 'cross':
      ctx.fillRect(w * 0.42, 0, w * 0.16, h);
      ctx.fillRect(0, h * 0.4, w, h * 0.2);
      break;
    case 'stripes':
      for (let i = 0; i < 4; i += 2) ctx.fillRect(0, i * h / 4, w, h / 4);
      break;
    case 'vstripes':
      for (let i = 0; i < 3; i += 2) ctx.fillRect(i * w / 3, 0, w / 3, h);
      break;
    case 'saltire': {
      ctx.strokeStyle = c2; ctx.lineWidth = w * 0.12;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w, h); ctx.moveTo(w, 0); ctx.lineTo(0, h); ctx.stroke();
      break;
    }
    case 'quarter':
      ctx.fillRect(0, 0, w / 2, h / 2);
      ctx.fillRect(w / 2, h / 2, w / 2, h / 2);
      break;
    case 'emblem':
      // base already c1, emblem drawn below
      break;
    default:
      ctx.fillRect(0, h * 0.4, w, h * 0.2);
  }
  // emblem
  ctx.fillStyle = pat === 'emblem' ? c2 : (c2 === c1 ? '#fff' : c2);
  ctx.strokeStyle = ctx.fillStyle;
  const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.22;
  if (pat === 'emblem' || flag?.emblem) {
    const em = flag?.emblem || 'star';
    ctx.save();
    ctx.translate(cx, cy);
    if (em === 'star') {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rr = i % 2 === 0 ? r : r * 0.45;
        const a = -Math.PI / 2 + i * Math.PI / 5;
        ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath(); ctx.fill();
    } else if (em === 'crown') {
      ctx.beginPath();
      ctx.moveTo(-r, r * 0.5); ctx.lineTo(-r, -r * 0.2); ctx.lineTo(-r * 0.45, r * 0.15);
      ctx.lineTo(0, -r * 0.65); ctx.lineTo(r * 0.45, r * 0.15); ctx.lineTo(r, -r * 0.2);
      ctx.lineTo(r, r * 0.5); ctx.closePath(); ctx.fill();
    } else if (em === 'lion') {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = c1;
      ctx.beginPath(); ctx.arc(0, 0, r * 0.4, 0, Math.PI * 2); ctx.fill();
    } else { // sword / default
      ctx.fillRect(-r * 0.12, -r, r * 0.24, r * 1.6);
      ctx.fillRect(-r * 0.5, r * 0.2, r, r * 0.2);
    }
    ctx.restore();
  } else if (pat === 'cross') {
    // center shield
    ctx.save(); ctx.translate(cx, cy);
    ctx.fillStyle = c1;
    ctx.beginPath();
    ctx.moveTo(-r * 0.7, -r * 0.8); ctx.lineTo(r * 0.7, -r * 0.8);
    ctx.lineTo(r * 0.7, r * 0.2); ctx.quadraticCurveTo(0, r * 1.2, -r * 0.7, r * 0.2);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = c2; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
  }
  // border
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);
}
