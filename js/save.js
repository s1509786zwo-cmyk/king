// ═══════════════════════════════════════════════════════════
// KINGDOMS save — versioned localStorage save/load with slots
// ═══════════════════════════════════════════════════════════
import { serialize, deserialize, SAVE_VERSION } from './state.js';

const KEY = 'kingdoms_saves_v1';
const AUTO_KEY = 'kingdoms_autosave_v1';
const SETTINGS_KEY = 'kingdoms_settings_v1';

export const SLOTS = 6;

function readAll() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch (e) {
    console.error('save read error', e);
    return {};
  }
}
function writeAll(obj) {
  try {
    localStorage.setItem(KEY, JSON.stringify(obj));
    return true;
  } catch (e) {
    console.error('save write error', e);
    return false;
  }
}

export function saveGame(state, slot) {
  const data = serialize(state);
  const all = readAll();
  const pop = state.residents.length;
  all[slot] = {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    meta: {
      kingdom: state.config.kingdom,
      year: state.time.year,
      day: state.time.day,
      season: state.time.season,
      pop,
      gold: Math.floor(state.res.gold),
      age: state.age,
      color: state.config.color,
      flag: state.config.flag,
      difficulty: state.config.difficulty,
    },
    data,
  };
  return writeAll(all);
}

export function loadGame(slot) {
  const all = readAll();
  const rec = all[slot];
  if (!rec) return null;
  try {
    // versioned data — migrate inside deserialize; never destroy original on failure
    return deserialize(rec.data);
  } catch (e) {
    console.error('load error', e);
    return { error: 'セーブデータの読込に失敗しました（データが破損している可能性があります）' };
  }
}

export function deleteSave(slot) {
  const all = readAll();
  delete all[slot];
  writeAll(all);
}

export function listSaves() {
  const all = readAll();
  const out = [];
  for (let i = 1; i <= SLOTS; i++) out.push(all[i] ? { slot: i, ...all[i] } : { slot: i, empty: true });
  return out;
}

export function hasAnySave() {
  const all = readAll();
  return Object.keys(all).length > 0 || !!localStorage.getItem(AUTO_KEY);
}

// ── autosave ──
export function autosave(state) {
  try {
    const data = serialize(state);
    localStorage.setItem(AUTO_KEY, JSON.stringify({
      version: SAVE_VERSION,
      savedAt: Date.now(),
      meta: {
        kingdom: state.config.kingdom,
        year: state.time.year,
        day: state.time.day,
        season: state.time.season,
        pop: state.residents.length,
        gold: Math.floor(state.res.gold),
        age: state.age,
        color: state.config.color,
        flag: state.config.flag,
        difficulty: state.config.difficulty,
      },
      data,
    }));
    return true;
  } catch (e) {
    console.error('autosave error', e);
    return false;
  }
}

export function loadAutosave() {
  try {
    const raw = localStorage.getItem(AUTO_KEY);
    if (!raw) return null;
    const rec = JSON.parse(raw);
    return deserialize(rec.data);
  } catch (e) {
    console.error('autosave load error', e);
    return null;
  }
}

export function autosaveMeta() {
  try {
    const raw = localStorage.getItem(AUTO_KEY);
    if (!raw) return null;
    return JSON.parse(raw).meta || null;
  } catch { return null; }
}

// ── settings ──
const DEFAULT_SETTINGS = { quality: 'high', speed: 1, autosave: 14, sound: 2, hints: 1 };
export function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')) };
  } catch { return { ...DEFAULT_SETTINGS }; }
}
export function saveSettings(s) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

export function wipeAllSaves() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(AUTO_KEY);
  } catch { /* ignore */ }
}
