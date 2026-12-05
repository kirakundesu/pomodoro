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
  examName: '基本情報技術者試験',
  examDate: '', // 'YYYY-MM-DD'。空なら出さない
});

function cleanDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return '';
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  // 2月30日のような日付ははじく
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? v : '';
}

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
    examName: (typeof s.examName === 'string' ? s.examName.trim() : '').slice(0, 30) || DEFAULT_SETTINGS.examName,
    examDate: cleanDate(s.examDate),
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
    // 長い休憩のあいだは回数を残しておき（画面の点がすべて埋まる）、長い休憩を終えたら 0 に戻す
    next = { ...switchMode(state, brk, settings), completedInCycle: count };
    if (completed && settings.autoStartBreaks) next = start(next, now);
  } else {
    next = switchMode(state, 'work', settings);
    // タブから手で長い休憩にした場合も、長い休憩を終えたら1周やり直す
    if (state.mode === 'long') next.completedInCycle = 0;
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
