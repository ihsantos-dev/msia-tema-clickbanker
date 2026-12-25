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
  const env = (locals as any).runtime?.env ?? {};
  const cookie = request.headers.get('cookie')?.split(';').map(v => v.trim())
    .find(v => v.startsWith('admin_session='))?.slice('admin_session='.length);
  if (!await validateSession(cookie, env.ADMIN_SESSION_SECRET)) {
    return json({ success: false, message: 'Não autorizado.' }, 401);
  }

  const db = env.DB as D1 | undefined;
  if (!db) return json({ success: false, message: 'Banco D1 indisponível.' }, 503);

  try {
    const result = await db.prepare(
      'SELECT CAST(sequence_key AS INTEGER) AS sequenceIndex, SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END) AS sent, SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) AS failed, MAX(sent_at) AS lastSentAt FROM email_sequence_sends GROUP BY sequence_key ORDER BY CAST(sequence_key AS INTEGER)'
    ).bind().all<{ sequenceIndex: number; sent: number; failed: number; lastSentAt: string }>();
    const rows = result.results ?? [];
    const lastRunAt = rows.reduce((max, row) => row.lastSentAt > max ? row.lastSentAt : max, '') || null;
    return json({
      stats: rows.map(row => ({
        sequenceIndex: Number(row.sequenceIndex),
        sent: Number(row.sent),
        failed: Number(row.failed),
        lastSentAt: row.lastSentAt,
      })),
      lastRunAt,
    });
  } catch {
    return json({ success: false, message: 'Erro ao consultar o histórico no D1.' }, 500);
  }
};
