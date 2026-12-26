import { env as cloudflareEnv } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { validateSession } from '../../../../../lib/auth';

export const prerender = false;

export const GET: APIRoute = async ({ request, locals }) => {
  const env = cloudflareEnv;
  const cookie = request.headers.get('cookie')?.split(';').map(value => value.trim())
    .find(value => value.startsWith('admin_session='))?.slice('admin_session='.length);
  if (!await validateSession(cookie, env.ADMIN_SESSION_SECRET)) {
    return new Response(JSON.stringify({ error: 'Não autorizado.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  return new Response(JSON.stringify({
    configured: Boolean(env.AI),
    model: typeof env.AI_TEXT_MODEL === 'string' && env.AI_TEXT_MODEL.trim()
      ? env.AI_TEXT_MODEL.trim()
      : '@cf/google/gemma-4-26b-a4b-it',
  }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
};
