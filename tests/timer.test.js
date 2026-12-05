import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS, normalizeSettings, createState, start, pause, reset, switchMode,
  remaining, advance, tick, formatTime, dayKey,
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

test('作業を終えると短い休憩、4回目で長い休憩になり、長い休憩のあとカウントが戻る', () => {
  let st = createState(S);
  const seen = [];
  for (let i = 0; i < 8; i++) {
    const r = advance(st, S, 0);
    seen.push(`${r.state.mode}:${r.state.completedInCycle}`);
    st = r.state;
  }
  // 長い休憩中は 4（点がすべて埋まる）、長い休憩のあとで 0
  assert.deepEqual(seen, ['short:1', 'work:1', 'short:2', 'work:2', 'short:3', 'work:3', 'long:4', 'work:0']);
});

test('自動開始オンなら、時間切れだけで 4回目の後に長い休憩が始まり、終わると作業に戻る（2周）', () => {
  const on = normalizeSettings({ autoStartBreaks: true, autoStartWork: true });
  let st = start(createState(on), 0);
  let now = 0;
  const log = [];
  let works = 0;
  for (let i = 0; i < 16; i++) {
    now = st.endAt + 300; // 少し遅れて終了を検知する（裏タブなど）
    const r = tick(st, on, now);
    assert.ok(r, `${i}回目で次へ進まなかった`);
    if (r.finishedWork) works++;
    st = r.state;
    assert.equal(st.running, true, `${st.mode} が自動で始まっていない`);
    // 次の時間は検知した時刻から満タンで始まる
    assert.equal(st.endAt - now, on[st.mode] * MIN);
    log.push(st.mode);
  }
  assert.deepEqual(log, [
    'short', 'work', 'short', 'work', 'short', 'work', 'long', 'work',
    'short', 'work', 'short', 'work', 'short', 'work', 'long', 'work',
  ]);
  assert.equal(works, 8);
});

test('自動開始オフなら、長い休憩には移るが止まったまま。作業への戻りも止まったまま', () => {
  let st = createState(S);
  for (let i = 0; i < 6; i++) st = advance(st, S, 0).state;
  const r = tick(start(st, 0), S, 25 * MIN);
  assert.equal(r.state.mode, 'long');
  assert.equal(r.state.running, false);
  assert.equal(r.state.remainingMs, 15 * MIN);
  const back = tick(start(r.state, 0), S, 15 * MIN);
  assert.equal(back.state.mode, 'work');
  assert.equal(back.state.running, false);
  assert.equal(back.state.completedInCycle, 0);
});

test('休憩だけ自動・作業は手動の組み合わせも、長い休憩まで正しく進む', () => {
  const half = normalizeSettings({ autoStartBreaks: true, autoStartWork: false });
  let st = createState(half);
  let now = 0;
  for (let i = 0; i < 4; i++) {
    st = start(st, now); // 作業は手で始める
    now = st.endAt;
    st = tick(st, half, now).state; // → 休憩（自動で開始）
    assert.equal(st.running, true);
    assert.equal(st.mode, i === 3 ? 'long' : 'short');
    now = st.endAt;
    st = tick(st, half, now).state; // → 作業（止まったまま）
    assert.equal(st.mode, 'work');
    assert.equal(st.running, false);
  }
  assert.equal(st.completedInCycle, 0);
});

test('タブで手動で長い休憩にしても、終われば1周やり直しになる', () => {
  let st = createState(S);
  st = advance(st, S, 0).state; // 作業1回 → 短い休憩
  st = switchMode(st, 'long', S);
  const r = advance(st, S, 0);
  assert.equal(r.state.mode, 'work');
  assert.equal(r.state.completedInCycle, 0);
});

test('長い休憩までの回数を途中で減らしても、次の作業後に長い休憩になる', () => {
  let st = createState(S);
  for (let i = 0; i < 6; i++) st = advance(st, S, 0).state; // 作業3回済み・作業中
  assert.equal(st.mode, 'work');
  const two = normalizeSettings({ longEvery: 2 });
  assert.equal(advance(st, two, 0).state.mode, 'long');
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

test('dayKey はローカル日付', () => {
  assert.equal(dayKey(new Date(2026, 11, 6, 23, 59)), '2026-12-06');
  assert.equal(dayKey(new Date(2026, 0, 1, 0, 0)), '2026-01-01');
});
