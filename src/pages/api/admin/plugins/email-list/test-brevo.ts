import { env as cloudflareEnv } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { validateSession } from '../../../../../lib/auth';
import { testConnection } from '../../../../../plugins/email-list/brevo-api';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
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
  if (!env.BREVO_API_KEY) {
    return json({ success: false, message: 'Configure o Secret BREVO_API_KEY no Worker.' }, 503);
  }
  const result = await testConnection(env.BREVO_API_KEY);
  return json(result, result.success ? 200 : 400);
};
