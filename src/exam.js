// 試験日までのカウントダウン（画面に依存しない）

/** 今日（ローカル日付）から試験日までの日数。試験日当日は 0、過ぎたらマイナス。日付がなければ null */
export function daysUntil(examDate, today) {
  if (!examDate) return null;
  const [y, m, d] = examDate.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((target - base) / 86400000);
}

/**
 * 表示用の文。{ lead, num, unit } に分けて返す（num だけ大きく見せるため）。
 * 試験日が未設定なら null。
 */
export function examMessage(name, examDate, today) {
  const days = daysUntil(examDate, today);
  if (days === null) return null;
  if (days > 0) return { lead: `${name}まで あと`, num: String(days), unit: '日' };
  if (days === 0) return { lead: `今日は${name}の日です。`, num: '', unit: 'がんばって！' };
  return { lead: `${name}から`, num: String(-days), unit: '日たちました' };
}
