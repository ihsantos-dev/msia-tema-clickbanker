import { env as cloudflareEnv } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
export const prerender = false;
export const GET: APIRoute = async ({ request, locals }) => {
  const env = cloudflareEnv;
  const cookie = request.headers.get('cookie')?.split(';').map(v => v.trim())
    .find(v => v.startsWith('admin_session='))?.slice('admin_session='.length);
  const { validateSession } = await import('../../../lib/auth');
  if (!await validateSession(cookie, env.ADMIN_SESSION_SECRET)) {
    return new Response(JSON.stringify({ error: 'Não autorizado.' }), {
      status: 401, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  return new Response(JSON.stringify({ state: 'idle', provider: 'github-actions' }), {
    status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
};
