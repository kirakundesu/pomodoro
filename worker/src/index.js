// ポモドーロの作業記録を端末間で同期する Worker
//   POST /api/sync  { code, since?, records }
//        → 送った記録を保存し、since 以降に届いた記録と、そのコードの記録の総数を返す
//   POST /api/clear { code }  → そのコードの記録をすべて消す
// 同期コードは D1 にそのまま置かず、SHA-256 にして保存する。
import {
  BadRequest, parseCode, parseSyncBody, corsHeaders, hashCode, MAX_BODY_BYTES, MAX_RECORDS_PER_CODE,
} from './validate.js';

class TooManyRequests extends Error {}

// since の境目で取りこぼさないよう、少しさかのぼって返す（重複は端末側で id で除く）
const SINCE_OVERLAP_MS = 5000;

function json(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...cors,
    },
  });
}

async function readJson(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_BODY_BYTES) throw new BadRequest('本文が大きすぎます');
  const buf = await request.arrayBuffer();
  if (buf.byteLength > MAX_BODY_BYTES) throw new BadRequest('本文が大きすぎます');
  try {
    return JSON.parse(new TextDecoder().decode(buf));
  } catch {
    throw new BadRequest('本文が JSON ではありません');
  }
}

async function rateLimit(request, env) {
  if (!env.RATE_LIMITER) return; // ローカルでバインディングがないときは素通し
  const key = request.headers.get('CF-Connecting-IP') || 'unknown';
  const { success } = await env.RATE_LIMITER.limit({ key });
  if (!success) throw new TooManyRequests();
}

async function sync(request, env) {
  const now = Date.now();
  const { code, since, records } = parseSyncBody(await readJson(request), now);
  const h = await hashCode(code);
  const countStmt = env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE code_hash = ?').bind(h);

  if (records.length > 0) {
    const before = (await countStmt.first())?.n ?? 0;
    if (before + records.length > MAX_RECORDS_PER_CODE) throw new BadRequest('記録の件数が上限を超えます');
    const stmt = env.DB.prepare(
      'INSERT OR IGNORE INTO sessions (code_hash, id, day, ended_at, minutes, count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    await env.DB.batch(records.map((r) => stmt.bind(h, r.id, r.day, r.endedAt, r.minutes, r.count, now)));
  }

  const from = since > 0 ? since - SINCE_OVERLAP_MS : 0;
  const [list, total] = await env.DB.batch([
    env.DB.prepare(
      'SELECT id, day, ended_at AS endedAt, minutes, count FROM sessions WHERE code_hash = ? AND created_at >= ? ORDER BY ended_at',
    ).bind(h, from),
    countStmt,
  ]);
  return { records: list.results, total: total.results[0]?.n ?? 0, full: from === 0, serverTime: now };
}

async function clear(request, env) {
  const body = await readJson(request);
  const h = await hashCode(parseCode(body?.code));
  const res = await env.DB.prepare('DELETE FROM sessions WHERE code_hash = ?').bind(h).run();
  return { deleted: res.meta?.changes ?? 0 };
}

export default {
  async fetch(request, env) {
    // Worker 自身が localhost で動いている（wrangler dev）ときだけ、開発用のオリジンも許す。
    // 本番は workers.dev のホスト名で動くので、ここは必ず false になる。
    const { hostname } = new URL(request.url);
    const isDev = hostname === 'localhost' || hostname === '127.0.0.1';
    const cors = corsHeaders(request.headers.get('Origin'), isDev);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const { pathname } = new URL(request.url);
    try {
      if (pathname === '/api/health') return json({ ok: true }, 200, cors);
      if (request.method === 'POST' && (pathname === '/api/sync' || pathname === '/api/clear')) {
        await rateLimit(request, env);
        const data = pathname === '/api/sync' ? await sync(request, env) : await clear(request, env);
        return json(data, 200, cors);
      }
      return json({ error: '見つかりません' }, 404, cors);
    } catch (err) {
      if (err instanceof BadRequest) return json({ error: err.message }, 400, cors);
      if (err instanceof TooManyRequests) return json({ error: 'アクセスが多すぎます。少し待ってください' }, 429, cors);
      console.error(err);
      return json({ error: 'サーバーでエラーが起きました' }, 500, cors);
    }
  },
};
