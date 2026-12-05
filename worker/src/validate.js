// リクエストの検証（Workers にも Node のテストにも依存しない）

export const ALLOWED_ORIGINS = ['https://kirakundesu.github.io'];
// ローカル開発（wrangler dev）のときだけ許す
export const DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

export const MAX_RECORDS_PER_REQUEST = 500;
export const MAX_RECORDS_PER_CODE = 10000; // 1日12回でも2年以上もつ
export const MAX_BODY_BYTES = 256 * 1024;

export class BadRequest extends Error {}

// 同期コードは端末が作る 20 文字（見間違えやすい i l o 0 1 を除いた英小文字と数字）だけを受け付ける。
// 「aaaa…」のような推測しやすいコードを手で作られないようにするため。
export const CODE_RE = /^[a-hjkmnp-z2-9]{20}$/;

/** 同期コード: 区切りや大文字をそろえてから形式を確かめる */
export function parseCode(value) {
  if (typeof value !== 'string') throw new BadRequest('同期コードがありません');
  const code = value.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!CODE_RE.test(code)) throw new BadRequest('同期コードの形式が正しくありません');
  // ランダムに作った 20 文字なら、ふつう 12〜18 種類の文字が出る。8 種類未満は手で作ったものとみなす
  if (new Set(code).size < 8) throw new BadRequest('同期コードが単純すぎます');
  return code;
}

/** 同期コードの SHA-256（D1 にはコードそのものではなくこれを保存する） */
export async function hashCode(code) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`pomodoro-sync:${code}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const DAY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ID_RE = /^[A-Za-z0-9-]{1,64}$/;

function isInt(v, min, max) {
  return Number.isInteger(v) && v >= min && v <= max;
}

export function parseRecord(r, now) {
  if (!r || typeof r !== 'object') throw new BadRequest('記録の形式が正しくありません');
  const { id, day, endedAt, minutes, count } = r;
  if (typeof id !== 'string' || !ID_RE.test(id)) throw new BadRequest('記録の id が正しくありません');
  if (typeof day !== 'string' || !DAY_RE.test(day)) throw new BadRequest('記録の日付が正しくありません');
  // 端末の時計のずれを見込んで、未来は2日先まで許す
  if (!isInt(endedAt, 0, now + 2 * 86400000)) throw new BadRequest('記録の時刻が正しくありません');
  // 「これまでの分」（id が past- で始まる）だけは 1000 時間まで。ほかは 1日分の 24 時間まで
  const maxMinutes = id.startsWith('past-') ? 1000 * 60 : 24 * 60;
  if (!isInt(minutes, 0, maxMinutes)) throw new BadRequest('記録の分数が正しくありません');
  if (!isInt(count, 0, 200)) throw new BadRequest('記録の回数が正しくありません');
  return { id, day, endedAt, minutes, count };
}

/** POST /api/sync の本文 { code, records: [...] } */
export function parseSyncBody(body, now) {
  if (!body || typeof body !== 'object') throw new BadRequest('本文が JSON ではありません');
  const code = parseCode(body.code);
  const since = body.since ?? 0;
  if (!isInt(since, 0, Number.MAX_SAFE_INTEGER)) throw new BadRequest('since が正しくありません');
  const list = body.records ?? [];
  if (!Array.isArray(list)) throw new BadRequest('records は配列にしてください');
  if (list.length > MAX_RECORDS_PER_REQUEST) throw new BadRequest(`一度に送れる記録は ${MAX_RECORDS_PER_REQUEST} 件までです`);
  return { code, since, records: list.map((r) => parseRecord(r, now)) };
}

export const MAX_DELETE_IDS = 100;

/** POST /api/delete の本文 { code, ids: [...] }。消せるのは手入力の記録だけ */
export function parseDeleteBody(body) {
  if (!body || typeof body !== 'object') throw new BadRequest('本文が JSON ではありません');
  const code = parseCode(body.code);
  if (!Array.isArray(body.ids) || body.ids.length === 0) throw new BadRequest('消す記録を指定してください');
  if (body.ids.length > MAX_DELETE_IDS) throw new BadRequest(`一度に消せる記録は ${MAX_DELETE_IDS} 件までです`);
  const ids = body.ids.map((id) => {
    if (typeof id !== 'string' || !ID_RE.test(id)) throw new BadRequest('記録の id が正しくありません');
    if (!id.startsWith('manual-') && !id.startsWith('past-')) throw new BadRequest('消せるのは手入力した記録だけです');
    return id;
  });
  return { code, ids: [...new Set(ids)] };
}

export function corsHeaders(origin, allowDev = false) {
  const h = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  const allowed = allowDev ? [...ALLOWED_ORIGINS, ...DEV_ORIGINS] : ALLOWED_ORIGINS;
  if (origin && allowed.includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}
