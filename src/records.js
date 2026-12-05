// 作業記録（1回ごとのレコード）の集計。画面にも保存先にも依存しない。
// レコード: { id, day: 'YYYY-MM-DD', endedAt: ミリ秒, minutes, count }
//   通常は count=1。旧形式（日ごとの合計）から移したものだけ count に複数回分が入る。

import { dayKey } from './timer.js?v=202612051636';

export function newId() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function makeRecord(date, minutes) {
  return { id: newId(), day: dayKey(date), endedAt: date.getTime(), minutes, count: 1 };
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
    && Number.isInteger(r.minutes) && r.minutes >= 0 && r.minutes <= 1440
    && Number.isInteger(r.count) && r.count >= 0 && r.count <= 200;
}

/** id で重ねて合わせる（同じ id は先にある方を残す） */
export function mergeRecords(a, b) {
  const map = new Map();
  for (const r of [...a, ...b]) if (r && r.id && !map.has(r.id)) map.set(r.id, r);
  return [...map.values()].sort((x, y) => x.endedAt - y.endedAt);
}

/** 日ごとの合計 { day: { count, minutes } } */
export function byDay(records) {
  const out = {};
  for (const r of records) {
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
    if (r.count > 0 || r.minutes > 0) days.add(r.day);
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

/** カレンダーの色の濃さ 0〜4（ポモドーロ数で決める） */
export function level(count) {
  if (count <= 0) return 0;
  if (count <= 2) return 1;
  if (count <= 4) return 2;
  if (count <= 7) return 3;
  return 4;
}
