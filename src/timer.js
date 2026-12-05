// ポモドーロの状態遷移（画面に依存しない純粋なロジック）
// 残り時間は「終了予定時刻」から計算するので、タブが裏に回って setInterval が遅れても狂わない。

export const MODES = /** @type {const} */ (['work', 'short', 'long']);

export const DEFAULT_SETTINGS = Object.freeze({
  work: 25, // 分
  short: 5,
  long: 15,
  longEvery: 4, // 何ポモドーロごとに長い休憩にするか
  autoStartBreaks: false,
  autoStartWork: false,
  sound: true,
  notify: true,
});

const MINUTE = 60 * 1000;

/** 設定値を安全な範囲に丸める */
export function normalizeSettings(input = {}) {
  const s = { ...DEFAULT_SETTINGS, ...input };
  const clampInt = (v, min, max, fallback) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };
  return {
    work: clampInt(s.work, 1, 180, DEFAULT_SETTINGS.work),
    short: clampInt(s.short, 1, 60, DEFAULT_SETTINGS.short),
    long: clampInt(s.long, 1, 120, DEFAULT_SETTINGS.long),
    longEvery: clampInt(s.longEvery, 1, 12, DEFAULT_SETTINGS.longEvery),
    autoStartBreaks: Boolean(s.autoStartBreaks),
    autoStartWork: Boolean(s.autoStartWork),
    sound: Boolean(s.sound),
    notify: Boolean(s.notify),
  };
}

export function durationMs(mode, settings) {
  return settings[mode] * MINUTE;
}

export function createState(settings) {
  return {
    mode: 'work',
    remainingMs: durationMs('work', settings),
    running: false,
    endAt: null, // 実行中のときだけ値が入る
    completedInCycle: 0, // 長い休憩までに終えた作業回数
  };
}

export function remaining(state, now) {
  if (!state.running) return state.remainingMs;
  return Math.max(0, state.endAt - now);
}

export function start(state, now) {
  if (state.running) return state;
  return { ...state, running: true, endAt: now + state.remainingMs };
}

export function pause(state, now) {
  if (!state.running) return state;
  return { ...state, running: false, remainingMs: remaining(state, now), endAt: null };
}

/** 現在のモードを最初からやり直す（停止状態にする） */
export function reset(state, settings) {
  return { ...state, running: false, endAt: null, remainingMs: durationMs(state.mode, settings) };
}

/** 任意のモードへ切り替える（停止状態にする） */
export function switchMode(state, mode, settings) {
  return { ...state, mode, running: false, endAt: null, remainingMs: durationMs(mode, settings) };
}

/** 作業の次に来る休憩の種類 */
export function nextBreak(completedInCycle, settings) {
  return completedInCycle >= settings.longEvery ? 'long' : 'short';
}

/**
 * 今のモードを終えて次へ進む。
 * completed=true は時間切れで終わった場合、false は「スキップ」の場合。
 * 戻り値の finishedWork が true なら作業1回分として記録する。
 */
export function advance(state, settings, now, { completed = true } = {}) {
  let next;
  let finishedWork = false;
  if (state.mode === 'work') {
    finishedWork = completed;
    const count = state.completedInCycle + (completed ? 1 : 0);
    const brk = completed ? nextBreak(count, settings) : 'short';
    next = {
      ...switchMode(state, brk, settings),
      completedInCycle: brk === 'long' ? 0 : count,
    };
    if (completed && settings.autoStartBreaks) next = start(next, now);
  } else {
    next = switchMode(state, 'work', settings);
    if (completed && settings.autoStartWork) next = start(next, now);
  }
  return { state: next, finishedWork, finishedMode: state.mode };
}

/** 実行中に時間切れになっていれば次へ進める。なっていなければ null */
export function tick(state, settings, now) {
  if (!state.running || remaining(state, now) > 0) return null;
  // 次のモードは終了を検知した時刻から始める（PC がスリープしていた分を次に食い込ませない）。
  return advance(state, settings, now, { completed: true });
}

/** ミリ秒を mm:ss に */
export function formatTime(ms) {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** ローカル日付のキー（YYYY-MM-DD） */
export function dayKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 作業記録に1回分を足した新しい記録を返す */
export function addRecord(history, date, minutes) {
  const key = dayKey(date);
  const prev = history[key] ?? { count: 0, minutes: 0 };
  return { ...history, [key]: { count: prev.count + 1, minutes: prev.minutes + minutes } };
}

/** 今日を最後とする直近 n 日分の記録（古い順） */
export function recentDays(history, today, n = 7) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const key = dayKey(d);
    out.push({ key, date: d, ...(history[key] ?? { count: 0, minutes: 0 }) });
  }
  return out;
}
