import { env as cloudflareEnv } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { validateSession } from '../../../../../lib/auth';

export const prerender = false;

type D1 = {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      all<T = unknown>(): Promise<{ results?: T[] }>;
    };
  };
};

export const GET: APIRoute = async ({ request, locals }) => {
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

  const env = cloudflareEnv;
  if (!await validateSession(
    request.headers.get('cookie')?.split(';').map(v => v.trim()).find(v => v.startsWith('admin_session='))?.slice('admin_session='.length),
    env.ADMIN_SESSION_SECRET,
  )) return json({ error: 'Não autorizado.' }, 401);

  const db = env.DB as D1 | undefined;
  if (!db) return json({ error: 'Banco D1 indisponível.' }, 503);

  try {
    const result = await db.prepare(
      "SELECT email, name, subscribed_at AS subscribedAt, source, tags_json FROM subscribers WHERE status = 'active' ORDER BY subscribed_at DESC"
    ).bind().all<{
      email: string; name: string; subscribedAt: string; source: string; tags_json: string;
    }>();

    const subscribers = (result.results ?? []).map(row => ({
      email: row.email,
      name: row.name,
      subscribedAt: row.subscribedAt,
      source: row.source,
      tags: (() => { try { return JSON.parse(row.tags_json || '[]'); } catch { return []; } })(),
    }));
    return json({ subscribers });
  } catch {
    return json({ error: 'Não foi possível consultar os inscritos no D1.' }, 500);
  }
};
