// 構文 + ESM リンク検査: すべての js/*.js が import 可能か確認
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js')).sort();

let bad = 0;
for (const f of files) {
  try {
    // main.js は DOM を要求するのでリンク検査のみ（import は boot するためスキップ）
    if (f === 'main.js') {
      const src = fs.readFileSync(path.join(root, 'js', f), 'utf8');
      const re = /from\s+['"]\.\/([\w.-]+\.js)['"]/g;
      let m;
      while ((m = re.exec(src))) {
        if (!fs.existsSync(path.join(root, 'js', m[1]))) throw new Error(`missing module ./${m[1]}`);
      }
      console.log(`  ✅ ${f} (import パス検査)`);
      continue;
    }
    await import(pathToFileURL(path.join(root, 'js', f)).href);
    console.log(`  ✅ ${f}`);
  } catch (e) {
    bad++;
    console.error(`  ❌ ${f}: ${e.message}`);
  }
}
if (bad) process.exit(1);
