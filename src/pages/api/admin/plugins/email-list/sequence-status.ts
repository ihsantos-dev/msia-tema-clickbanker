import { env as cloudflareEnv } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { validateSession } from '../../../../../lib/auth';

export const prerender = false;

type D1 = {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      all<T = unknown>(): Promise<{ results?: T[] }>;
      first<T = unknown>(): Promise<T | null>;
    };
  };
};

export const GET: APIRoute = async ({ request, locals }) => {
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
  const env = cloudflareEnv;
  const cookie = request.headers.get('cookie')?.split(';').map(v => v.trim())
    .find(v => v.startsWith('admin_session='))?.slice('admin_session='.length);
  if (!await validateSession(cookie, env.ADMIN_SESSION_SECRET)) {
    return json({ success: false, message: 'Não autorizado.' }, 401);
  }

  const db = env.DB as D1 | undefined;
  if (!db) return json({ success: false, message: 'Banco D1 indisponível.' }, 503);

  try {
    const result = await db.prepare(
      `SELECT sequence_key AS sequenceKey, SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END) AS sent, SUM(CASE WHEN success = 0 AND (error_message IS NULL OR error_message <> 'processing') AND (error_message IS NULL OR error_message NOT LIKE 'delivery_unknown:%') THEN 1 ELSE 0 END) AS failed, SUM(CASE WHEN success = 0 AND error_message LIKE 'delivery_unknown:%' THEN 1 ELSE 0 END) AS unknown, MAX(sent_at) AS lastSentAt FROM email_sequence_sends GROUP BY sequence_key ORDER BY MAX(sent_at) DESC`
    ).bind().all<{ sequenceKey: string; sent: number; failed: number; unknown: number; lastSentAt: string }>();
    const rows = result.results ?? [];
    const lastRunAt = rows.reduce((max, row) => row.lastSentAt > max ? row.lastSentAt : max, '') || null;
    return json({
      stats: rows.map(row => ({
        sequenceKey: String(row.sequenceKey),
        sent: Number(row.sent),
        failed: Number(row.failed),
        unknown: Number(row.unknown),
        lastSentAt: row.lastSentAt,
      })),
      lastRunAt,
    });
  } catch {
    return json({ success: false, message: 'Erro ao consultar o histórico no D1.' }, 500);
  }
};
