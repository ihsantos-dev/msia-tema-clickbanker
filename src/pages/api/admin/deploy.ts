import { env as cloudflareEnv } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { validateSession } from '../../../lib/auth';

export const prerender = false;

function getCookie(request: Request, name: string) {
  return request.headers.get('cookie')?.split(';').map(v => v.trim())
    .find(v => v.startsWith(name + '='))?.slice(name.length + 1);
}
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

export const GET: APIRoute = async ({ request, locals }) => {
  const env = cloudflareEnv;
  if (!await validateSession(getCookie(request, 'admin_session'), env.ADMIN_SESSION_SECRET)) {
    return json({ error: 'Não autorizado.' }, 401);
  }
  // O deploy é executado pelo pipeline de CI/CD do GitHub Actions, não por Deploy Hook da Vercel.
  return json({
    hookConfigured: false,
    pendingCommits: 0,
    building: false,
    deploymentProvider: 'github-actions',
    message: 'O deploy do Cloudflare Workers é controlado pelo pipeline do GitHub Actions.',
  });
};

export const POST: APIRoute = async ({ request, locals }) => {
  const env = cloudflareEnv;
  if (!await validateSession(getCookie(request, 'admin_session'), env.ADMIN_SESSION_SECRET)) {
    return json({ error: 'Não autorizado.' }, 401);
  }
  return json({
    error: 'Deploy manual pela Vercel foi removido. O ClickBanker usa o pipeline do GitHub Actions para Cloudflare Workers.',
    code: 'USE_GITHUB_ACTIONS',
  }, 410);
};
