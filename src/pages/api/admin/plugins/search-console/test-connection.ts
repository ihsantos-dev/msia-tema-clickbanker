/**
 * api/admin/plugins/search-console/test-connection.ts
 *
 * POST — Testa as credenciais do Service Account e acesso ao site no GSC.
 */

import type { APIRoute } from 'astro';
import { validateSession } from '../../../../../lib/auth';
import { parseServiceAccountJson, getAccessToken, verifySiteAccess } from '../../../../../plugins/search-console/gsc-api';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
    const env = (locals as any).runtime?.env ?? {};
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
                status: 401, headers: { 'Content-Type': 'application/json' },
            });
        }

        const { siteUrl } = await request.json();
        if (typeof env.GSC_SERVICE_ACCOUNT_JSON !== 'string' || !env.GSC_SERVICE_ACCOUNT_JSON.trim()) {
            return new Response(JSON.stringify({ success: false, message: 'Configure o Secret GSC_SERVICE_ACCOUNT_JSON na Cloudflare antes de testar.' }), {
                status: 503, headers: { 'Content-Type': 'application/json' },
            });
        }
        if (!siteUrl?.trim()) {
            return new Response(JSON.stringify({ success: false, message: 'Informe a URL do site.' }), {
                status: 400, headers: { 'Content-Type': 'application/json' },
            });
        }

        const credentials = parseServiceAccountJson(env.GSC_SERVICE_ACCOUNT_JSON);
        const token = await getAccessToken(credentials);
        const permissionLevel = await verifySiteAccess(siteUrl.trim(), token);

        return new Response(JSON.stringify({
            success: true,
            message: `Conectado com sucesso! Nível de acesso: ${permissionLevel}.`,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });

    } catch (err: any) {
        return new Response(JSON.stringify({ success: false, message: err.message }), {
            status: 400, headers: { 'Content-Type': 'application/json' },
        });
    }
};
