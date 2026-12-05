import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysUntil, examMessage } from '../src/exam.js';
import { normalizeSettings } from '../src/timer.js';

const today = new Date(2026, 11, 6, 23, 50); // 夜遅くでも日付で数える

test('試験日までの日数は日付だけで数える', () => {
  assert.equal(daysUntil('2026-12-07', today), 1);
  assert.equal(daysUntil('2026-12-06', today), 0);
  assert.equal(daysUntil('2026-12-01', today), -5);
  assert.equal(daysUntil('2027-04-18', today), 133);
  assert.equal(daysUntil('', today), null);
});

test('残り日数に応じた文', () => {
  assert.deepEqual(examMessage('基本情報技術者試験', '2026-12-20', today), { lead: '基本情報技術者試験まで あと', num: '14', unit: '日' });
  assert.equal(examMessage('基本情報', '2026-12-06', today).lead, '今日は基本情報の日です。');
  assert.equal(examMessage('基本情報', '2026-12-04', today).num, '2');
  assert.equal(examMessage('基本情報', '', today), null);
});

test('試験の設定は形を確かめて丸める', () => {
  const s = normalizeSettings({ examName: '  ', examDate: '2026-02-30' });
  assert.equal(s.examName, '基本情報技術者試験');
  assert.equal(s.examDate, '');
  assert.equal(normalizeSettings({ examDate: '2027-04-18' }).examDate, '2027-04-18');
  assert.equal(normalizeSettings({ examDate: '<script>' }).examDate, '');
  assert.equal(normalizeSettings({ examName: 'あ'.repeat(50) }).examName.length, 30);
});
