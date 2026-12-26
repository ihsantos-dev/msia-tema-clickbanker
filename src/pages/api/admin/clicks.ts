import { env as cloudflareEnv } from 'cloudflare:workers';
import type { APIRoute } from 'astro';

export const prerender = false;

type D1Database = {
  prepare(query: string): {
    bind(...values: unknown[]): {
      all<T = unknown>(): Promise<{ results?: T[] }>;
      first<T = unknown>(): Promise<T | null>;
    };
  };
};

export const GET: APIRoute = async ({ url, locals }) => {
  const db = cloudflareEnv.DB as D1Database | undefined;
  if (!db) {
    return new Response(JSON.stringify({
      error: 'Banco D1 indisponível. Configure o binding DB no Worker.',
    }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  try {
    const requestedLimit = Number(url.searchParams.get('limit') || '50');
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(500, Math.max(1, Math.trunc(requestedLimit)))
      : 50;
    const slug = url.searchParams.get('slug');

    const totalsResult = await db.prepare(
      'SELECT product_slug AS slug, COUNT(*) AS total FROM clicks GROUP BY product_slug'
    ).bind().all<{ slug: string; total: number }>();

    const totals: Record<string, number> = {};
    for (const row of totalsResult.results ?? []) totals[row.slug] = Number(row.total);

    const recentResult = slug
      ? await db.prepare(
          'SELECT product_slug AS slug, clicked_at AS ts, referer, user_agent AS ua FROM clicks WHERE product_slug = ? ORDER BY id DESC LIMIT ?'
        ).bind(slug, limit).all()
      : await db.prepare(
          'SELECT product_slug AS slug, clicked_at AS ts, referer, user_agent AS ua FROM clicks ORDER BY id DESC LIMIT ?'
        ).bind(limit).all();

    return new Response(JSON.stringify({
      totals,
      recent: recentResult.results ?? [],
      totalAllTime: Object.values(totals).reduce((sum, count) => sum + count, 0),
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Erro ao consultar os cliques no D1.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }
};
