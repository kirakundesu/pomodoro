// 画面のファイルの URL に付けるバージョン（?v=…）を一斉に書き換える。
// GitHub Pages は JS/CSS を最大10分キャッシュするので、公開のたびに実行して古いファイルが混ざらないようにする。
//   node scripts/bump-version.js        → 今の日時をバージョンにする
//   node scripts/bump-version.js 20261206a
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const version = process.argv[2] || new Date().toISOString().replace(/\D/g, '').slice(0, 12);
if (!/^[0-9a-z]+$/.test(version)) throw new Error('バージョンは英小文字と数字だけにしてください');

const files = ['index.html', 'src/app.js', 'src/records.js'];
const re = /((?:href|src)="(?:style\.css|src\/app\.js)|from '\.\/(?:timer|records|sync|exam)\.js)(?:\?v=[0-9a-z]+)?/g;
for (const f of files) {
  const path = root + f;
  const before = readFileSync(path, 'utf8');
  const after = before.replace(re, `$1?v=${version}`);
  writeFileSync(path, after);
  console.log(`${f}: ${(after.match(/\?v=/g) || []).length} 箇所`);
}
console.log(`version = ${version}`);
