import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCode, parseRecord, parseSyncBody, parseDeleteBody, corsHeaders, hashCode, BadRequest, MAX_RECORDS_PER_REQUEST,
} from '../worker/src/validate.js';

const NOW = Date.UTC(2026, 11, 6);
const ok = { id: 'abc123', day: '2026-12-06', endedAt: NOW - 1000, minutes: 25, count: 1 };

test('同期コードは区切りや大文字を取り除いてそろえる', () => {
  assert.equal(parseCode('ABCD-efgh-2345-6789-jkmn'), 'abcdefgh23456789jkmn');
  assert.throws(() => parseCode('short'), BadRequest);
  assert.throws(() => parseCode(123), BadRequest);
  assert.throws(() => parseCode('a'.repeat(21)), BadRequest);
});

test('端末が作らない文字（i l o 0 1）を含むコードははじく', () => {
  for (const c of ['abcdefgh23456789jkm1', 'abcdefgh23456789jkmo', 'abcdefgh23456789jkmi', 'abcdefgh23456789jkml', 'abcdefgh23456789jkm0']) {
    assert.throws(() => parseCode(c), BadRequest, c);
  }
});

test('同じ文字ばかりの単純なコードははじく', () => {
  assert.throws(() => parseCode('aaaaaaaaaaaaaaaaaaaa'), BadRequest);
  assert.throws(() => parseCode('abababababababababab'), BadRequest);
  assert.throws(() => parseCode('abcdabcdabcdabcdabcd'), BadRequest);
});

test('hashCode は同じコードに同じ 64 桁の値を返し、コードを含まない', async () => {
  const a = await hashCode('abcdefgh23456789jkmn');
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, await hashCode('abcdefgh23456789jkmn'));
  assert.notEqual(a, await hashCode('abcdefgh23456789jkmp'));
  assert.ok(!a.includes('abcdefgh'));
});

test('正しい記録は通し、余計な項目は落とす', () => {
  assert.deepEqual(parseRecord({ ...ok, extra: 'x' }, NOW), ok);
  assert.deepEqual(parseRecord({ ...ok, id: 'legacy-2026-12-05' }, NOW).id, 'legacy-2026-12-05');
});

test('おかしな記録ははじく', () => {
  const bad = [
    { ...ok, id: '' },
    { ...ok, id: 'a b' },
    { ...ok, id: "x'; DROP TABLE" },
    { ...ok, day: '2026-13-01' },
    { ...ok, day: '2026/12/06' },
    { ...ok, endedAt: NOW + 3 * 86400000 },
    { ...ok, endedAt: 1.5 },
    { ...ok, minutes: -1 },
    { ...ok, minutes: 2000 },
    { ...ok, count: '1' },
    null,
  ];
  for (const r of bad) assert.throws(() => parseRecord(r, NOW), BadRequest, JSON.stringify(r));
});

test('sync の本文: 件数の上限と配列チェック', () => {
  const body = parseSyncBody({ code: 'abcdefgh23456789jkmn', records: [ok] }, NOW);
  assert.equal(body.records.length, 1);
  assert.deepEqual(parseSyncBody({ code: 'abcdefgh23456789jkmn' }, NOW).records, []);
  assert.equal(parseSyncBody({ code: 'abcdefgh23456789jkmn' }, NOW).since, 0);
  assert.equal(parseSyncBody({ code: 'abcdefgh23456789jkmn', since: 123 }, NOW).since, 123);
  assert.throws(() => parseSyncBody({ code: 'abcdefgh23456789jkmn', since: -1 }, NOW), BadRequest);
  assert.throws(() => parseSyncBody({ code: 'abcdefgh23456789jkmn', since: '1' }, NOW), BadRequest);
  assert.throws(() => parseSyncBody({ code: 'abcdefgh23456789jkmn', records: {} }, NOW), BadRequest);
  const many = Array.from({ length: MAX_RECORDS_PER_REQUEST + 1 }, (_, i) => ({ ...ok, id: `r${i}` }));
  assert.throws(() => parseSyncBody({ code: 'abcdefgh23456789jkmn', records: many }, NOW), BadRequest);
});

test('CORS は許可したオリジンにだけ返し、localhost は開発時だけ', () => {
  assert.equal(corsHeaders('https://kirakundesu.github.io')['Access-Control-Allow-Origin'], 'https://kirakundesu.github.io');
  assert.equal(corsHeaders('http://localhost:5173')['Access-Control-Allow-Origin'], undefined);
  assert.equal(corsHeaders('http://localhost:5173', true)['Access-Control-Allow-Origin'], 'http://localhost:5173');
  assert.equal(corsHeaders('https://evil.example')['Access-Control-Allow-Origin'], undefined);
  assert.equal(corsHeaders(null)['Access-Control-Allow-Origin'], undefined);
});

test('これまでの分（past-）だけ 1000 時間まで受け付ける', () => {
  assert.equal(parseRecord({ ...ok, id: 'past-abc', minutes: 60000, count: 0 }, NOW).minutes, 60000);
  assert.throws(() => parseRecord({ ...ok, id: 'past-abc', minutes: 60001 }, NOW), BadRequest);
  assert.throws(() => parseRecord({ ...ok, id: 'manual-abc', minutes: 1441 }, NOW), BadRequest);
});

test('delete の本文: 手入力の記録だけ、100 件まで、重複は 1 つに', () => {
  const code = 'abcdefgh23456789jkmn';
  assert.deepEqual(parseDeleteBody({ code, ids: ['manual-a', 'past-b', 'manual-a'] }), { code, ids: ['manual-a', 'past-b'] });
  assert.throws(() => parseDeleteBody({ code, ids: ['abc123'] }), /手入力/); // ポモドーロの記録は消せない
  assert.throws(() => parseDeleteBody({ code, ids: [] }), BadRequest);
  assert.throws(() => parseDeleteBody({ code, ids: 'manual-a' }), BadRequest);
  assert.throws(() => parseDeleteBody({ code, ids: ["manual-a' OR 1=1"] }), BadRequest);
  assert.throws(() => parseDeleteBody({ code, ids: Array.from({ length: 101 }, (_, i) => `manual-${i}`) }), BadRequest);
  assert.throws(() => parseDeleteBody({ code: 'aaaaaaaaaaaaaaaaaaaa', ids: ['manual-a'] }), BadRequest);
});
