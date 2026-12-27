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
  const env = ((locals as any).cloudflareEnv ?? {});
  if (!await validateSession(getCookie(request, 'admin_session'), env.ADMIN_SESSION_SECRET)) {
    return json({ error: 'Não autorizado.' }, 401);
  }
  // Os workflows atuais validam e compilam, mas não publicam o Worker.
  return json({
    hookConfigured: false,
    pendingCommits: null,
    building: false,
    deploymentProvider: 'not-configured',
    message: 'Nenhum fluxo de publicação está configurado. A integração atual executa apenas validações e builds sem deploy.',
  });
};

export const POST: APIRoute = async ({ request, locals }) => {
  const env = ((locals as any).cloudflareEnv ?? {});
  if (!await validateSession(getCookie(request, 'admin_session'), env.ADMIN_SESSION_SECRET)) {
    return json({ error: 'Não autorizado.' }, 401);
  }
  return json({
    error: 'A publicação do Cloudflare Worker ainda não está configurada. Os workflows atuais não fazem deploy.',
    code: 'DEPLOY_NOT_CONFIGURED',
  }, 410);
};
