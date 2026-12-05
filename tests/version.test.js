import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// キャッシュ対策のバージョン（?v=…）が全ファイルでそろっているか
test('画面のファイルのバージョンがそろっている', () => {
  const text = ['index.html', 'src/app.js', 'src/records.js'].map((f) => readFileSync(f, 'utf8')).join('\n');
  const versions = new Set([...text.matchAll(/\?v=([0-9a-z]+)/g)].map((m) => m[1]));
  assert.equal(versions.size, 1, `バージョンがばらばら: ${[...versions].join(', ')}`);
  // ローカルのモジュール読み込みにはすべてバージョンが付いている
  assert.doesNotMatch(text, /from '\.\/[a-z]+\.js'/);
});
