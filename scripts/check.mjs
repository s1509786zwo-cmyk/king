#!/usr/bin/env node
// KINGDOMS — 一括検証スクリプト
//   node scripts/check.mjs
// 1) ESLint (no-undef / 構文ミス)  2) ロジック統合テスト  3) UI統合テスト
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const step = (name, cmd, args) => {
  process.stdout.write(`\n▶ ${name}\n`);
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: false });
  if (r.status !== 0) {
    console.error(`\n✖ ${name} 失敗 (exit ${r.status})`);
    process.exit(1);
  }
};

const files = fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js')).map(f => `js/${f}`);

step('構文チェック (node --check / ESM import)', process.execPath, ['scripts/syntax.mjs']);
step('ESLint (no-undef, 重複キー, 到達不能コード)', 'npx', ['eslint', '--no-eslintrc', '-c', 'scripts/eslintrc.json', ...files]);
step('ロジック統合テスト', process.execPath, ['scripts/test.mjs']);
step('UI統合テスト (jsdom)', process.execPath, ['scripts/test-ui.mjs']);
console.log('\n✅ すべてのチェックに合格しました');
