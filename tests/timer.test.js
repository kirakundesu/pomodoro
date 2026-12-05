import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS, normalizeSettings, createState, start, pause, reset, switchMode,
  remaining, advance, tick, formatTime, dayKey, addRecord, recentDays,
} from '../src/timer.js';

const S = normalizeSettings();
const MIN = 60_000;

test('初期状態は作業25分・停止中', () => {
  const st = createState(S);
  assert.equal(st.mode, 'work');
  assert.equal(st.remainingMs, 25 * MIN);
  assert.equal(st.running, false);
});

test('開始すると終了予定時刻から残りを計算し、一時停止で残りを保持する', () => {
  let st = start(createState(S), 1000);
  assert.equal(remaining(st, 1000 + 10 * MIN), 15 * MIN);
  st = pause(st, 1000 + 10 * MIN);
  assert.equal(st.running, false);
  assert.equal(remaining(st, 999_999_999), 15 * MIN);
  st = start(st, 5000);
  assert.equal(remaining(st, 5000 + 15 * MIN), 0);
});

test('二重に start / pause しても状態が変わらない', () => {
  const st = start(createState(S), 0);
  assert.equal(start(st, 999), st);
  const p = pause(st, 10);
  assert.equal(pause(p, 20), p);
});

test('作業を終えると短い休憩、4回目で長い休憩になりカウントが戻る', () => {
  let st = createState(S);
  const seen = [];
  for (let i = 0; i < 8; i++) {
    const r = advance(st, S, 0);
    seen.push(r.state.mode);
    st = r.state;
  }
  // work→short, short→work, work→short, …, 4回目の work→long
  assert.deepEqual(seen, ['short', 'work', 'short', 'work', 'short', 'work', 'long', 'work']);
  assert.equal(st.completedInCycle, 0);
});

test('作業をスキップしても記録されず、回数も増えない', () => {
  const r = advance(createState(S), S, 0, { completed: false });
  assert.equal(r.finishedWork, false);
  assert.equal(r.state.mode, 'short');
  assert.equal(r.state.completedInCycle, 0);
});

test('自動開始がオフなら次は停止、オンなら走り出す', () => {
  const off = advance(createState(S), S, 0);
  assert.equal(off.state.running, false);
  const on = normalizeSettings({ autoStartBreaks: true, autoStartWork: true });
  const r1 = advance(createState(on), on, 100);
  assert.equal(r1.state.running, true);
  assert.equal(r1.state.endAt, 100 + 5 * MIN);
  const r2 = advance(r1.state, on, 200);
  assert.equal(r2.state.mode, 'work');
  assert.equal(r2.state.running, true);
});

test('スキップでは自動開始しない', () => {
  const on = normalizeSettings({ autoStartBreaks: true });
  const r = advance(createState(on), on, 0, { completed: false });
  assert.equal(r.state.running, false);
});

test('tick は時間切れのときだけ次へ進む', () => {
  const st = start(createState(S), 0);
  assert.equal(tick(st, S, 25 * MIN - 1), null);
  const r = tick(st, S, 25 * MIN + 5000);
  assert.equal(r.finishedWork, true);
  assert.equal(r.state.mode, 'short');
  assert.equal(tick(createState(S), S, 1e12), null); // 停止中は何もしない
});

test('reset と switchMode は停止して満タンに戻す', () => {
  const st = start(createState(S), 0);
  const r = reset(st, S);
  assert.equal(r.running, false);
  assert.equal(r.remainingMs, 25 * MIN);
  const l = switchMode(st, 'long', S);
  assert.equal(l.mode, 'long');
  assert.equal(l.remainingMs, 15 * MIN);
});

test('設定値は範囲内に丸められ、不正値は既定値になる', () => {
  const s = normalizeSettings({ work: '0', short: 999, long: 'abc', longEvery: 2.6 });
  assert.equal(s.work, 1);
  assert.equal(s.short, 60);
  assert.equal(s.long, DEFAULT_SETTINGS.long);
  assert.equal(s.longEvery, 3);
});

test('formatTime は切り上げで mm:ss', () => {
  assert.equal(formatTime(25 * MIN), '25:00');
  assert.equal(formatTime(59_001), '01:00');
  assert.equal(formatTime(1), '00:01');
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(120 * MIN), '120:00');
});

test('作業記録は日ごとに回数と分を足す', () => {
  const d = new Date(2026, 11, 6, 23, 59);
  assert.equal(dayKey(d), '2026-12-06');
  let h = addRecord({}, d, 25);
  h = addRecord(h, d, 25);
  assert.deepEqual(h['2026-12-06'], { count: 2, minutes: 50 });
});

test('recentDays は月をまたいでも直近7日を古い順に返す', () => {
  const h = { '2026-11-30': { count: 3, minutes: 75 } };
  const days = recentDays(h, new Date(2026, 11, 3), 7);
  assert.equal(days.length, 7);
  assert.equal(days[0].key, '2026-11-27');
  assert.equal(days[6].key, '2026-12-03');
  assert.equal(days.find((x) => x.key === '2026-11-30').count, 3);
});
