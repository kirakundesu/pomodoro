import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeRecord, migrateHistory, mergeRecords, byDay, totals, lastNDays, formatDuration, monthGrid, level,
} from '../src/records.js';

test('makeRecord は 1回分のレコードを作り、id は毎回ちがう', () => {
  const d = new Date(2026, 11, 6, 9, 30);
  const a = makeRecord(d, 25);
  const b = makeRecord(d, 25);
  assert.equal(a.day, '2026-12-06');
  assert.equal(a.count, 1);
  assert.equal(a.minutes, 25);
  assert.equal(a.endedAt, d.getTime());
  assert.notEqual(a.id, b.id);
  assert.match(a.id, /^[0-9a-f]{24}$/);
});

test('旧形式の日ごとの記録を移せる。壊れた値は捨てる', () => {
  const recs = migrateHistory({
    '2026-12-05': { count: 3, minutes: 75 },
    '2026-12-06': { count: 0, minutes: 0 },
    'bad': { count: 1, minutes: 25 },
  });
  assert.equal(recs.length, 1);
  assert.deepEqual({ ...recs[0], endedAt: undefined }, {
    id: 'legacy-2026-12-05', day: '2026-12-05', endedAt: undefined, minutes: 75, count: 3,
  });
  assert.deepEqual(migrateHistory(null), []);
});

test('mergeRecords は id で重複を除き、終了時刻順に並べる', () => {
  const r1 = { id: 'a', day: '2026-12-06', endedAt: 2, minutes: 25, count: 1 };
  const r2 = { id: 'b', day: '2026-12-06', endedAt: 1, minutes: 25, count: 1 };
  const merged = mergeRecords([r1], [r2, { ...r1, minutes: 99 }]);
  assert.deepEqual(merged.map((r) => r.id), ['b', 'a']);
  assert.equal(merged[1].minutes, 25);
});

test('日ごと・累計・直近7日を集計する', () => {
  const recs = [
    { id: '1', day: '2026-12-06', endedAt: 1, minutes: 25, count: 1 },
    { id: '2', day: '2026-12-06', endedAt: 2, minutes: 25, count: 1 },
    { id: '3', day: '2026-11-30', endedAt: 0, minutes: 50, count: 2 },
    { id: '4', day: '2026-11-20', endedAt: 0, minutes: 25, count: 1 },
  ];
  const daily = byDay(recs);
  assert.deepEqual(daily['2026-12-06'], { count: 2, minutes: 50 });
  assert.deepEqual(totals(recs), { count: 5, minutes: 125, days: 3 });
  assert.deepEqual(lastNDays(daily, new Date(2026, 11, 6), 7), { count: 4, minutes: 100 });
  assert.deepEqual(lastNDays(daily, new Date(2026, 11, 6), 1), { count: 2, minutes: 50 });
});

test('formatDuration', () => {
  assert.equal(formatDuration(0), '0分');
  assert.equal(formatDuration(45), '45分');
  assert.equal(formatDuration(60), '1時間');
  assert.equal(formatDuration(200), '3時間20分');
  assert.equal(formatDuration(6000), '100時間');
});

test('monthGrid は日曜始まりで週単位に埋める', () => {
  // 2026年12月1日は火曜
  const cells = monthGrid(2026, 11);
  assert.equal(cells.length % 7, 0);
  assert.equal(cells[0], null);
  assert.equal(cells[1], null);
  assert.equal(cells[2].getDate(), 1);
  assert.equal(cells.filter(Boolean).length, 31);
  // 2026年2月は28日
  assert.equal(monthGrid(2026, 1).filter(Boolean).length, 28);
});

test('level はポモドーロ数で 0〜4', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 7, 8, 20].map(level), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
});
