// ═══════════════════════════════════════════════════════════
// KINGDOMS main — bootstrap, screens, game loop, input
// ═══════════════════════════════════════════════════════════
import { bus, clamp, Camera } from './core.js';
import { createState, deserialize } from './state.js';
import { Renderer } from './render.js';
import { UI, drawFlag } from './ui.js';
import {
  tickHour, updateMovement, currentSeason, SEASONS,
  canPlace, placeBuilding, demolishBuilding, upgradeBuilding,
} from './sim.js';
import { TERRAIN_TYPES, DIFFICULTIES, LAWS, PLACE_NAMES, BUILDINGS as BUILDINGS_ } from './defs.js';
import {
  listSaves, saveGame, loadGame, deleteSave, autosave, loadAutosave, autosaveMeta,
  loadSettings, saveSettings, hasAnySave, wipeAllSaves, SLOTS,
} from './save.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

class Game {
  constructor() {
    this.state = null;
    this.settings = loadSettings();
    this.renderer = new Renderer($('#world'));
    this.ui = new UI(this);
    this.frame = 0;
    this.running = false;
    this.lastTs = 0;
    this.hourAcc = 0;
    this.autoSaveAcc = 0;
    this.weatherTimer = 0;
    this.bindTitle();
    this.bindNewGame();
    $('#load-back').onclick = () => this.showScreen('screen-title');
    this.bindSettings();
    this.bindInput();
    this.updateContinueBtn();
    window.addEventListener('resize', () => this.renderer.resize());
    window.addEventListener('beforeunload', () => {
      if (this.state && !this.state.gameOver) autosave(this.state);
    });
    // auto quality
    this.applyQuality(this.settings.quality);
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // ───────── title screen ─────────
  bindTitle() {
    $('#btn-new').onclick = () => this.showScreen('screen-new');
    $('#btn-continue').onclick = () => {
      const st = loadAutosave();
      if (st && !st.error) this.startLoaded(st);
      else alert('続きから再開できるデータがありません。');
    };
    $('#btn-load').onclick = () => { this.renderLoadList(); this.showScreen('screen-load'); };
    $('#btn-settings').onclick = () => this.showScreen('screen-settings');
  }

  updateContinueBtn() {
    const btn = $('#btn-continue');
    const has = hasAnySave();
    btn.classList.toggle('disabled', !has);
    const meta = autosaveMeta();
    if (has && meta) {
      btn.querySelector('.tb-jp').textContent = `${meta.kingdom} · 第${meta.year}年 から再開`;
    }
  }

  showScreen(id) {
    $$('.screen').forEach(s => s.classList.add('hidden'));
    if (id) $('#' + id).classList.remove('hidden');
    $('#hud').classList.toggle('hidden', !!id);
  }

  // ───────── new game ─────────
  bindNewGame() {
    $('#btn-rand-name').onclick = () => { $('#inp-kingdom').value = this.randomKingdomName(); };
    $('#inp-kingdom').value = this.randomKingdomName();

    // flag controls
    const patSel = $('#flag-pattern');
    [['cross', '十字'], ['stripes', '横縞'], ['vstripes', '縦縞'], ['saltire', '斜十字'], ['quarter', '四分割'], ['emblem', '紋章']].forEach(([v, n]) => {
      const o = document.createElement('option'); o.value = v; o.textContent = n; patSel.appendChild(o);
    });
    const emSel = $('#flag-emblem');
    [['star', '星'], ['crown', '王冠'], ['lion', '獅子'], ['sword', '剣']].forEach(([v, n]) => {
      const o = document.createElement('option'); o.value = v; o.textContent = n; emSel.appendChild(o);
    });
    const redrawFlag = () => drawFlag($('#flag-preview'), {
      pattern: patSel.value, emblem: emSel.value,
      c1: $('#flag-c1').value, c2: $('#flag-c2').value,
    });
    ['flag-c1', 'flag-c2'].forEach(id => $('#' + id).oninput = redrawFlag);
    patSel.onchange = redrawFlag; emSel.onchange = redrawFlag;
    redrawFlag();

    // nation colors
    const colors = ['#2e6fd4', '#c0392b', '#27ae60', '#8e44ad', '#e67e22', '#16a085', '#d4ac0d', '#e84393'];
    const crow = $('#nation-colors');
    colors.forEach((c, i) => {
      const b = document.createElement('button');
      b.className = 'color-dot' + (i === 0 ? ' active' : '');
      b.style.background = c;
      b.onclick = () => { $$('.color-dot').forEach(x => x.classList.remove('active')); b.classList.add('active'); };
      crow.appendChild(b);
    });

    // terrain options
    const topt = $('#terrain-options');
    TERRAIN_TYPES.forEach((t, i) => {
      const b = document.createElement('button');
      b.className = 'opt-card' + (i === 0 ? ' active' : '');
      b.innerHTML = `<span class="oc-ic">${t.icon}</span><b>${t.name}</b><small>${t.desc}</small>`;
      b.onclick = () => { $$('#terrain-options .opt-card').forEach(x => x.classList.remove('active')); b.classList.add('active'); };
      topt.appendChild(b);
    });

    // difficulty
    const dopt = $('#diff-options');
    DIFFICULTIES.forEach((d, i) => {
      const b = document.createElement('button');
      b.className = 'opt-card' + (i === 1 ? ' active' : '');
      b.innerHTML = `<span class="oc-ic">${d.icon}</span><b>${d.name}</b><small>${d.desc}</small>`;
      b.onclick = () => { $$('#diff-options .opt-card').forEach(x => x.classList.remove('active')); b.classList.add('active'); };
      dopt.appendChild(b);
    });

    $('#start-list').innerHTML = `
      <li>🏠 小さな集落と6人の住民からスタート</li>
      <li>🌾 限られた資金と資源のみ</li>
      <li>📈 住民を増やし経済を発展させよう</li>
      <li>⚔️ 外交・戦争で大陸制覇を目指せ</li>
      <li>💾 自動セーブ＆複数スロット対応</li>`;

    $('#new-back').onclick = () => this.showScreen('screen-title');
    $('#btn-start-game').onclick = () => this.startNewGame();
  }

  randomKingdomName() {
    const a = ['アストリア', 'ヴァルディア', 'エルドラ', 'ノーブル', 'セレスティア', 'ゴルディア', 'ルミナス', 'テラノヴァ', 'ベアルン', 'オルテリア'];
    return a[Math.floor(Math.random() * a.length)];
  }

  startNewGame() {
    const kingdom = ($('#inp-kingdom').value || '').trim() || this.randomKingdomName();
    const flag = {
      pattern: $('#flag-pattern').value,
      emblem: $('#flag-emblem').value,
      c1: $('#flag-c1').value,
      c2: $('#flag-c2').value,
    };
    const color = $('.color-dot.active')?.style.background || '#2e6fd4';
    const terrain = $$('#terrain-options .opt-card').findIndex(x => x.classList.contains('active'));
    const diff = $$('#diff-options .opt-card').findIndex(x => x.classList.contains('active'));
    const config = {
      kingdom, flag, color,
      terrain: TERRAIN_TYPES[terrain < 0 ? 0 : terrain].id,
      difficulty: DIFFICULTIES[diff < 0 ? 1 : diff].id,
      seed: Math.floor(Math.random() * 1e9),
    };
    const state = createState(config);
    this.startLoaded(state);
    this.ui.toast('👑', `${kingdom}の歴史が始まりました！`, 'story');
  }

  // ───────── load screen ─────────
  renderLoadList() {
    const saves = listSaves();
    const box = $('#load-slots');
    box.innerHTML = saves.map(rec => {
      if (rec.empty) return `<div class="slot-card empty"><b>スロット ${rec.slot}</b><span>空のスロット</span></div>`;
      const m = rec.meta;
      return `<div class="slot-card">
        <div class="sl-flag"><canvas width="48" height="32" data-flag='${JSON.stringify(m.flag || {})}' data-color="${m.color || ''}"></canvas></div>
        <div class="sl-info">
          <b>${m.kingdom}</b>
          <span>第${m.year}年 · ${['春', '夏', '秋', '冬'][m.season ?? 0]} · 人口${m.pop} · 🪙${m.gold}</span>
          <small>${new Date(rec.savedAt).toLocaleString()} · セーブ v${rec.version}</small>
        </div>
        <div class="sl-btns">
          <button class="btn primary tiny" data-load="${rec.slot}">読込</button>
          <button class="btn danger tiny" data-del="${rec.slot}">削除</button>
        </div>
      </div>`;
    }).join('');
    box.querySelectorAll('.sl-flag canvas').forEach(c => {
      try { drawFlag(c, JSON.parse(c.dataset.flag), c.dataset.color); } catch { /* ignore */ }
    });
    box.querySelectorAll('[data-load]').forEach(b => b.onclick = () => {
      const st = loadGame(+b.dataset.load);
      if (!st) return;
      if (st.error) { alert(st.error); return; }
      this.startLoaded(st);
    });
    box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      if (confirm(`スロット${b.dataset.del}を削除しますか？`)) {
        deleteSave(+b.dataset.del);
        this.renderLoadList();
        this.updateContinueBtn();
      }
    });
    $('#load-back').onclick = () => this.showScreen('screen-title');
  }

  // ───────── settings ─────────
  bindSettings() {
    const sync = () => {
      const set = (id, v) => $$(id + ' button').forEach(b => b.classList.toggle('active', b.dataset.v === String(v)));
      set('#set-quality', this.settings.quality);
      set('#set-speed', this.settings.speed);
      set('#set-autosave', this.settings.autosave);
      set('#set-sound', this.settings.sound);
      set('#set-hints', this.settings.hints);
    };
    $$('#set-quality button').forEach(b => b.onclick = () => { this.settings.quality = b.dataset.v; this.applyQuality(b.dataset.v); saveSettings(this.settings); sync(); });
    $$('#set-speed button').forEach(b => b.onclick = () => { this.settings.speed = +b.dataset.v; saveSettings(this.settings); sync(); });
    $$('#set-autosave button').forEach(b => b.onclick = () => { this.settings.autosave = +b.dataset.v; saveSettings(this.settings); sync(); });
    $$('#set-sound button').forEach(b => b.onclick = () => { this.settings.sound = +b.dataset.v; saveSettings(this.settings); sync(); this.beep(600); });
    $$('#set-hints button').forEach(b => b.onclick = () => { this.settings.hints = +b.dataset.v; saveSettings(this.settings); sync(); });
    $('#btn-wipe-saves').onclick = () => {
      if (confirm('この端末の全てのセーブデータを削除しますか？この操作は取り消せません。')) {
        wipeAllSaves();
        this.updateContinueBtn();
        alert('セーブデータを削除しました。');
      }
    };
    $('#set-back').onclick = () => {
      if (this.state) { this.showScreen(null); this.ui.showGameMenu(); }
      else this.showScreen('screen-title');
    };
    this._syncSettings = sync;
    sync();
  }

  openSettings(fromGame) {
    this.showScreen('screen-settings');
    this._settingsFromGame = !!fromGame;
  }

  applyQuality(q) {
    this.renderer.quality = q;
    this.renderer.resize();
  }

  // ───────── start / stop ─────────
  startLoaded(state) {
    this.state = state;
    // restore camera
    if (state.camera) {
      // ok
    }
    this.renderer.cam = new Camera(state.map.w, state.map.h);
    this.renderer.selected = null;
    this.ui.closePanel();
    this.showScreen(null);
    $('#hud').classList.remove('hidden');
    this.ui.updateHUD(true);
    this.ui.setSpeed(state.time.speed ?? this.settings.speed ?? 1);
    this.running = true;
    // init season multiplier etc.
    bus.emit('changed');
    // hint toast
    setTimeout(() => this.ui.toast('📜', '目標を確認しよう：右側に進行中の任務が表示されます', 'info'), 500);
  }

  quitToTitle() {
    if (this.state) autosave(this.state);
    this.state = null;
    this.running = false;
    $('#modal-root').innerHTML = '';
    this.ui.closePanel();
    this.updateContinueBtn();
    this.showScreen('screen-title');
  }

  selectResident(r) {
    this.renderer.selected = { kind: 'res', id: r.id };
    this.ui.showSelection();
  }

  rotateCam(d) {
    if (!this.state) return;
    this.state.camera.rot = ((this.state.camera.rot + d) % 4 + 4) % 4;
  }
  zoomCam(f) {
    if (!this.state) return;
    this.state.camera.zoom = clamp(this.state.camera.zoom * f, 0.35, 2.4);
  }

  // ───────── input ─────────
  bindInput() {
    const canvas = $('#world');
    let dragging = false, moved = 0, lastX = 0, lastY = 0, button = 0;
    let pinchDist = 0;

    const getPos = (e) => {
      if (e.touches && e.touches.length) return [e.touches[0].clientX, e.touches[0].clientY];
      return [e.clientX, e.clientY];
    };

    canvas.addEventListener('pointerdown', (e) => {
      if (!this.state) return;
      dragging = true; moved = 0; lastX = e.clientX; lastY = e.clientY; button = e.button;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.state) return;
      const [x, y] = [e.clientX, e.clientY];
      this.updateHover(x, y);
      if (!dragging) return;
      const dx = x - lastX, dy = y - lastY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 6) {
        // pan
        const cam = this.state.camera;
        const camObj = this.renderer.cam;
        camObj.fx = cam.fx; camObj.fy = cam.fy; camObj.zoom = cam.zoom; camObj.rot = cam.rot;
        camObj.panScreen(-dx, -dy);
        cam.fx = camObj.fx; cam.fy = camObj.fy;
        lastX = x; lastY = y;
      }
    });
    canvas.addEventListener('pointerup', (e) => {
      if (!this.state) return;
      dragging = false;
      if (moved <= 6) this.handleClick(e.clientX, e.clientY, e.button);
    });
    canvas.addEventListener('pointercancel', () => dragging = false);
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.ui.placeType) this.ui.exitPlace();
    });
    canvas.addEventListener('wheel', (e) => {
      if (!this.state) return;
      e.preventDefault();
      const cam = this.state.camera;
      const camObj = this.renderer.cam;
      camObj.fx = cam.fx; camObj.fy = cam.fy; camObj.zoom = cam.zoom; camObj.rot = cam.rot;
      camObj.zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.12 : 1 / 1.12);
      cam.fx = camObj.fx; cam.fy = camObj.fy; cam.zoom = camObj.zoom;
    }, { passive: false });

    // touch pinch
    canvas.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        pinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      }
    }, { passive: true });
    canvas.addEventListener('touchmove', (e) => {
      if (!this.state) return;
      if (e.touches.length === 2) {
        e.preventDefault();
        const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        if (pinchDist > 0) {
          const cam = this.state.camera;
          const camObj = this.renderer.cam;
          camObj.fx = cam.fx; camObj.fy = cam.fy; camObj.zoom = cam.zoom; camObj.rot = cam.rot;
          const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2;
          const my = (e.touches[0].clientY + e.touches[1].clientY) / 2;
          camObj.zoomAt(mx, my, d / pinchDist);
          cam.fx = camObj.fx; cam.fy = camObj.fy; cam.zoom = camObj.zoom;
        }
        pinchDist = d;
      }
    }, { passive: false });
    canvas.addEventListener('touchend', () => pinchDist = 0, { passive: true });

    // keyboard
    window.addEventListener('keydown', (e) => {
      if (!this.state) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      const cam = this.state.camera;
      const pan = 1.5 / cam.zoom;
      switch (e.key) {
        case ' ': e.preventDefault(); this.ui.setSpeed(this.state.time.speed === 0 ? 1 : 0); break;
        case '1': this.ui.setSpeed(1); break;
        case '2': this.ui.setSpeed(2); break;
        case '3': this.ui.setSpeed(3); break;
        case 'r': case 'R': this.rotateCam(1); break;
        case '+': case '=': this.zoomCam(1.15); break;
        case '-': case '_': this.zoomCam(1 / 1.15); break;
        case 'Escape':
          if (this.ui.placeType) this.ui.exitPlace();
          else if (this.ui.panel) this.ui.closePanel();
          else this.ui.showGameMenu();
          break;
        case 'b': case 'B': this.ui.togglePanel('build'); break;
        case 'ArrowLeft': cam.fx -= pan; break;
        case 'ArrowRight': cam.fx += pan; break;
        case 'ArrowUp': cam.fy -= pan; break;
        case 'ArrowDown': cam.fy += pan; break;
        case 'w': case 'W': cam.fy -= pan; break;
        case 's': case 'S': cam.fy += pan; break;
        case 'a': case 'A': cam.fx -= pan; break;
        case 'd': case 'D': cam.fx += pan; break;
      }
    });
  }

  updateHover(sx, sy) {
    if (!this.state) return;
    const camObj = this.renderer.cam;
    const cam = this.state.camera;
    camObj.fx = cam.fx; camObj.fy = cam.fy; camObj.zoom = cam.zoom; camObj.rot = cam.rot;
    const [wx, wy] = camObj.s2w(sx, sy);
    const tx = Math.floor(wx), ty = Math.floor(wy);
    const map = this.state.map;
    if (tx >= 0 && ty >= 0 && tx < map.w && ty < map.h) {
      this.renderer.hoverTile = [tx, ty];
      if (this.ui.placeType) {
        // find top-left of footprint centered on cursor
        const d = BUILDINGS_[this.ui.placeType];
        const px = tx - Math.floor(d.size[0] / 2);
        const py = ty - Math.floor(d.size[1] / 2);
        const chk = canPlace(this.state, this.ui.placeType, px, py);
        this.renderer.preview = { type: this.ui.placeType, x: px, y: py, ok: chk.ok };
        this.renderer._placeChk = chk;
      } else this.renderer.preview = null;
    } else {
      this.renderer.hoverTile = null;
      if (this.ui.placeType) this.renderer.preview = null;
    }
  }

  handleClick(sx, sy, button) {
    if (!this.state) return;
    const camObj = this.renderer.cam;
    const cam = this.state.camera;
    camObj.fx = cam.fx; camObj.fy = cam.fy; camObj.zoom = cam.zoom; camObj.rot = cam.rot;

    // placement mode
    if (this.ui.placeType && button === 0) {
      const [wx, wy] = camObj.s2w(sx, sy);
      const tx = Math.floor(wx), ty = Math.floor(wy);
      const d = BUILDINGS_[this.ui.placeType];
      const px = tx - Math.floor(d.size[0] / 2);
      const py = ty - Math.floor(d.size[1] / 2);
      if (this.ui.moveB) {
        const b = this.ui.moveB;
        const chk = canPlaceExcept(this.state, b.type, px, py, b.id);
        if (chk.ok) {
          b.x = px; b.y = py;
          this.ui.toast('✥', `${d.name}を移動しました`, 'good');
          this.ui.exitPlace();
          bus.emit('changed');
        } else this.ui.toast('⚠️', chk.why, 'warn');
        return;
      }
      const r = placeBuilding(this.state, this.ui.placeType, px, py);
      if (r.ok) {
        this.renderer.addFloater(px, py, '🏗️ 着工!', '#7fd45a');
        this.beep(500);
        // keep placement mode if shift held for repeat? exit:
        this.ui.exitPlace();
        bus.emit('changed');
      } else {
        this.ui.toast('⚠️', r.why, 'warn');
        this.beep(200);
      }
      return;
    }
    if (this.ui.placeType && button === 2) { this.ui.exitPlace(); return; }

    // selection
    const [wx, wy] = camObj.s2w(sx, sy);
    // pick building (topmost containing tile)
    let best = null, bestD = 1e9;
    for (const b of this.state.buildings) {
      const d = BUILDINGS_[b.type];
      if (wx >= b.x && wx < b.x + d.size[0] && wy >= b.y && wy < b.y + d.size[1]) {
        const dd = b.x + b.y + d.size[0] + d.size[1];
        if (dd < bestD) { bestD = dd; best = b; }
      }
    }
    if (best) {
      this.renderer.selected = { kind: 'building', id: best.id };
      this.ui.showSelection();
      this.beep(700, 0.04);
      return;
    }
    // pick resident
    let bestR = null, bestRD = 0.6 * 0.6;
    for (const r of this.state.residents) {
      const dd = (r.x - wx) ** 2 + (r.y - wy) ** 2;
      if (dd < bestRD) { bestRD = dd; bestR = r; }
    }
    if (bestR) {
      this.renderer.selected = { kind: 'res', id: bestR.id };
      this.ui.showSelection();
      return;
    }
    this.renderer.selected = null;
    $('#select-card').classList.add('hidden');
  }

  // ───────── simple sound ─────────
  beep(freq = 600, dur = 0.07) {
    if (!this.settings.sound) return;
    try {
      if (!this._ac) this._ac = new (window.AudioContext || window.webkitAudioContext)();
      const ac = this._ac;
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.value = freq;
      g.gain.value = 0.05 * (this.settings.sound / 3);
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
      o.connect(g); g.connect(ac.destination);
      o.start(); o.stop(ac.currentTime + dur);
    } catch { /* audio unavailable */ }
  }

  // ───────── main loop ─────────
  loop(ts) {
    requestAnimationFrame(this.loop);
    const dt = Math.min((ts - this.lastTs) / 1000 || 0, 0.1);
    this.lastTs = ts;
    this.frame++;

    if (this.state && this.running) {
      const s = this.state;
      const speed = s.time.speed || 0;

      if (speed > 0) {
        // 1 game-hour per real second at speed 1
        const hours = dt * speed;
        this.hourAcc += hours;
        // simulate in <=1h steps
        let guard = 0;
        while (this.hourAcc >= 0.25 && guard++ < 40) {
          const step = Math.min(0.25, this.hourAcc);
          tickHour(s, step);
          this.hourAcc -= step;
        }
        updateMovement(s, dt, speed);

        // weather changes occasionally
        this.weatherTimer += dt * speed;
        if (this.weatherTimer > 30) {
          this.weatherTimer = 0;
          const roll = Math.random();
          const season = s.time.season;
          if (season === 3) s.flags.weather = roll < 0.35 ? 'snow' : 'clear';
          else s.flags.weather = roll < 0.12 ? 'rain' : roll < 0.17 ? 'storm' : 'clear';
        }

        // autosave every N game days
        const every = this.settings.autosave;
        if (every > 0 && s.time.day >= s.time.autosaveAt + every) {
          s.time.autosaveAt = s.time.day;
          autosave(s);
        }
      }

      // camera follows state
      this.renderer.cam.fx = s.camera.fx;
      this.renderer.cam.fy = s.camera.fy;
      this.renderer.cam.zoom = s.camera.zoom;
      this.renderer.cam.rot = s.camera.rot;

      this.renderer.draw(s, dt);

      // HUD refresh ~4x/sec
      if (this.frame % 15 === 0) this.ui.updateHUD();
    } else {
      // title screen: draw ambient particles? just clear
      const ctx = this.renderer.ctx;
      ctx.save();
      ctx.scale(this.renderer.dpr, this.renderer.dpr);
      ctx.clearRect(0, 0, this.renderer.vw, this.renderer.vh);
      ctx.restore();
    }
  }
}

function canPlaceExcept(state, type, x, y, exceptId) {
  // temporarily remove building for occupancy check
  const idx = state.buildings.findIndex(b => b.id === exceptId);
  if (idx < 0) return canPlace(state, type, x, y);
  const [b] = state.buildings.splice(idx, 1);
  const r = canPlace(state, type, x, y);
  state.buildings.splice(idx, 0, b);
  return r;
}

// boot
function boot() {
  if (window.game) return;
  window.game = new Game();
}
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
