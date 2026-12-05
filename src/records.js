// 作業記録（1回ごとのレコード）の集計。画面にも保存先にも依存しない。
// レコード: { id, day: 'YYYY-MM-DD', endedAt: ミリ秒, minutes, count }
//   通常は count=1。旧形式（日ごとの合計）から移したものだけ count に複数回分が入る。
//   手入力の記録は id の頭で見分ける（サーバーの表を変えずに済むように）
//     manual-… その日の勉強時間として手で足したもの（count=0）
//     past-…   日付の分からない「これまでの分」。累計にだけ入れ、日ごとの集計には入れない

import { dayKey } from './timer.js?v=202612051713';

export function newId() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function makeRecord(date, minutes) {
  return { id: newId(), day: dayKey(date), endedAt: date.getTime(), minutes, count: 1 };
}

export const MAX_DAY_MINUTES = 24 * 60;
export const MAX_PAST_MINUTES = 1000 * 60;

export const isManual = (r) => r.id.startsWith('manual-') || r.id.startsWith('past-');
export const isPast = (r) => r.id.startsWith('past-');

/** その日の勉強時間を手で足す記録 */
export function makeManualRecord(day, minutes) {
  const [y, m, d] = day.split('-').map(Number);
  return { id: `manual-${newId()}`, day, endedAt: new Date(y, m - 1, d, 12).getTime(), minutes, count: 0 };
}

/** 日付の分からない「これまでの分」。day には入力した日（今日）を入れておく */
export function makePastRecord(date, minutes) {
  return { id: `past-${newId()}`, day: dayKey(date), endedAt: date.getTime(), minutes, count: 0 };
}

/** 旧形式 { 'YYYY-MM-DD': { count, minutes } } を 1日1レコードに移す */
export function migrateHistory(history) {
  if (!history || typeof history !== 'object') return [];
  return Object.entries(history)
    .filter(([day, v]) => /^\d{4}-\d{2}-\d{2}$/.test(day) && v && v.count > 0)
    .map(([day, v]) => {
      const [y, m, d] = day.split('-').map(Number);
      return {
        id: `legacy-${day}`,
        day,
        endedAt: new Date(y, m - 1, d, 12).getTime(),
        minutes: Math.max(0, Math.round(v.minutes) || 0),
        count: Math.max(0, Math.round(v.count) || 0),
      };
    });
}

/** 保存先やサーバーから読んだ記録が正しい形か（壊れた・おかしな値を画面に出さない） */
export function isValidRecord(r) {
  return Boolean(r)
    && typeof r.id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(r.id)
    && typeof r.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.day)
    && Number.isInteger(r.endedAt) && r.endedAt >= 0
    && Number.isInteger(r.minutes) && r.minutes >= 0
    && r.minutes <= (r.id.startsWith('past-') ? MAX_PAST_MINUTES : MAX_DAY_MINUTES)
    && Number.isInteger(r.count) && r.count >= 0 && r.count <= 200;
}

/** id で重ねて合わせる（同じ id は先にある方を残す） */
export function mergeRecords(a, b) {
  const map = new Map();
  for (const r of [...a, ...b]) if (r && r.id && !map.has(r.id)) map.set(r.id, r);
  return [...map.values()].sort((x, y) => x.endedAt - y.endedAt);
}

/** 日ごとの合計 { day: { count, minutes } }（「これまでの分」は入れない） */
export function byDay(records) {
  const out = {};
  for (const r of records) {
    if (isPast(r)) continue;
    const cur = out[r.day] ?? (out[r.day] = { count: 0, minutes: 0 });
    cur.count += r.count;
    cur.minutes += r.minutes;
  }
  return out;
}

export function totals(records) {
  let count = 0;
  let minutes = 0;
  const days = new Set();
  for (const r of records) {
    count += r.count;
    minutes += r.minutes;
    if (!isPast(r) && (r.count > 0 || r.minutes > 0)) days.add(r.day);
  }
  return { count, minutes, days: days.size };
}

/** today を含む直近 n 日の合計 */
export function lastNDays(daily, today, n) {
  let count = 0;
  let minutes = 0;
  for (let i = 0; i < n; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const v = daily[dayKey(d)];
    if (v) { count += v.count; minutes += v.minutes; }
  }
  return { count, minutes };
}

/** 分を「3時間20分」「45分」「0分」に */
export function formatDuration(minutes) {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r}分`;
  return r === 0 ? `${h}時間` : `${h}時間${r}分`;
}

/**
 * 月のカレンダー（日曜始まり）。前後の月の日は null で埋める。
 * month は 0 始まり。
 */
export function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < first.getDay(); i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/** カレンダーの色の濃さ 0〜4。手入力の時間も入るよう、勉強時間（分）で決める */
export function level(minutes) {
  if (minutes <= 0) return 0;
  if (minutes <= 60) return 1;
  if (minutes <= 120) return 2;
  if (minutes <= 200) return 3;
  return 4;
}

/** カレンダーのマスに出す短い時間（45分 → "45m"、100分 → "1.7h"、600分 → "10h"） */
export function shortDuration(minutes) {
  if (minutes <= 0) return '';
  if (minutes < 60) return `${minutes}m`;
  const h = minutes / 60;
  return h >= 10 ? `${Math.round(h)}h` : `${Math.round(h * 10) / 10}h`;
}

/**
 * 手入力の時間を分にする。間違った値なら日本語の理由を投げる。
 * past=true は「これまでの分」（1000時間まで）、false はその日の分（24時間まで）
 */
export function parseManualMinutes(hours, mins, past) {
  const h = hours === '' || hours == null ? 0 : Number(hours);
  const m = mins === '' || mins == null ? 0 : Number(mins);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || m < 0 || m > 59) {
    throw new Error('時間は 0 以上の整数、分は 0〜59 の整数で入れてください');
  }
  const total = h * 60 + m;
  if (total <= 0) throw new Error('1分以上を入れてください');
  const max = past ? MAX_PAST_MINUTES : MAX_DAY_MINUTES;
  if (total > max) throw new Error(past ? '一度に追加できるのは 1000 時間までです' : '1日に追加できるのは 24 時間までです');
  return total;
}
