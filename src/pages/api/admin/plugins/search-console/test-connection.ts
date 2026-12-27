/**
 * api/admin/plugins/search-console/test-connection.ts
 *
 * POST — Testa as credenciais do Service Account e acesso ao site no GSC.
 */

import type { APIRoute } from 'astro';
import { validateSession } from '../../../../../lib/auth';
import { parseServiceAccountJson, getAccessToken, verifySiteAccess } from '../../../../../plugins/search-console/gsc-api';


async function readJsonLimited(request: Request): Promise<any | null> {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > 4096) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 4096) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
}

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
    const env = ((locals as any).cloudflareEnv ?? {});
    try {
        const cookieHeader = request.headers.get('cookie') || '';
        const cookies = Object.fromEntries(
            cookieHeader.split(';').map(c => {
                const [k, ...v] = c.trim().split('=');
                return [k, decodeURIComponent(v.join('='))];
            })
        );
        if (!await validateSession(cookies['admin_session'], env.ADMIN_SESSION_SECRET)) {
            return new Response(JSON.stringify({ success: false, message: 'Não autorizado.' }), {
                status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
            });
        }

        const body = await readJsonLimited(request);
        if (!body) return new Response(JSON.stringify({ success: false, message: 'Corpo JSON inválido ou maior que 4 KB.' }), { status: 413, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
        const { siteUrl } = body;
        if (typeof env.GSC_SERVICE_ACCOUNT_JSON !== 'string' || !env.GSC_SERVICE_ACCOUNT_JSON.trim()) {
            return new Response(JSON.stringify({ success: false, message: 'Configure o Secret GSC_SERVICE_ACCOUNT_JSON na Cloudflare antes de testar.' }), {
                status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
            });
        }
        if (!siteUrl?.trim()) {
            return new Response(JSON.stringify({ success: false, message: 'Informe a URL do site.' }), {
                status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
            });
        }

        const credentials = parseServiceAccountJson(env.GSC_SERVICE_ACCOUNT_JSON);
        const token = await getAccessToken(credentials);
        const permissionLevel = await verifySiteAccess(siteUrl.trim(), token);

        return new Response(JSON.stringify({
            success: true,
            message: `Conectado com sucesso! Nível de acesso: ${permissionLevel}.`,
        }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

    } catch (err: any) {
        return new Response(JSON.stringify({ success: false, message: err.message }), {
            status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
    }
};
