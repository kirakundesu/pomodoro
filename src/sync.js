// 同期用の Worker とのやりとり

const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
export const API_BASE = LOCAL_HOSTS.includes(globalThis.location?.hostname)
  ? 'http://localhost:8787'
  : 'https://pomodoro-sync.kira-buzz.workers.dev';

const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // 見間違えやすい i l o 0 1 を除く
const CHUNK = 500;
const TIMEOUT_MS = 15000;

/** 20文字（約99ビット）のランダムな同期コード */
export function generateCode() {
  for (;;) {
    const code = randomCode();
    if (isValidCode(code)) return code; // 単純すぎるコード（実際にはまず出ない）は作り直す
  }
}

function randomCode() {
  const out = [];
  const buf = new Uint8Array(1);
  while (out.length < 20) {
    crypto.getRandomValues(buf);
    // 偏りが出ないよう 248 以上は捨てる（31 × 8 = 248）
    if (buf[0] < 248) out.push(CODE_ALPHABET[buf[0] % CODE_ALPHABET.length]);
  }
  return out.join('');
}

export function normalizeCode(text) {
  return String(text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** 端末が作った形のコード（20文字・上の文字だけ）か */
export function isValidCode(code) {
  return /^[a-hjkmnp-z2-9]{20}$/.test(code) && new Set(code).size >= 8;
}

export function formatCode(code) {
  return code.match(/.{1,4}/g)?.join('-') ?? '';
}

async function post(path, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `通信エラー（${res.status}）`);
    return data;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('サーバーが応答しません');
    if (err instanceof TypeError) throw new Error('サーバーにつながりません');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

const strip = ({ id, day, endedAt, minutes, count }) => ({ id, day, endedAt, minutes, count });

/**
 * まだ送っていない記録を送り、since 以降にサーバーへ届いた記録を受け取る。
 * 戻り値 { records, total, full, serverTime }
 *   full=true なら records はそのコードの全記録。total はサーバー上の総数。
 */
export async function pushAndPull(code, unsynced, since = 0) {
  const chunks = [];
  for (let i = 0; i < unsynced.length; i += CHUNK) chunks.push(unsynced.slice(i, i + CHUNK).map(strip));
  if (chunks.length === 0) chunks.push([]);
  const got = [];
  let last = null;
  for (const records of chunks) {
    last = await post('/api/sync', { code, since, records });
    if (Array.isArray(last.records)) got.push(...last.records);
  }
  return {
    records: got,
    total: Number.isInteger(last?.total) ? last.total : null,
    full: last?.full === true,
    serverTime: Number.isInteger(last?.serverTime) ? last.serverTime : null,
  };
}

export async function clearRemote(code) {
  return post('/api/clear', { code });
}

/** 手入力した記録を消す（サーバー側でも manual- / past- 以外は消せない） */
export async function deleteRemote(code, ids) {
  return post('/api/delete', { code, ids });
}
