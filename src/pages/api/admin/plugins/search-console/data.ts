/**
 * api/admin/plugins/search-console/data.ts
 *
 * GET — Retorna dados da Search Analytics API do GSC.
 *
 * Query params:
 *   days=28      (7 | 28 | 90)
 */

import type { APIRoute } from 'astro';
import { validateSession } from '../../../../../lib/auth';
import { parseServiceAccountJson, querySearchAnalytics } from '../../../../../plugins/search-console/gsc-api';

export const prerender = false;

export const GET: APIRoute = async ({ request, locals }) => {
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
            return new Response(JSON.stringify({ error: 'Não autorizado.' }), {
                status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
            });
        }

        const url = new URL(request.url);
        const requestedDays = Number.parseInt(url.searchParams.get('days') || '28', 10);
        const days = Number.isFinite(requestedDays) ? Math.min(90, Math.max(1, requestedDays)) : 28;

        if (!env.DB) return new Response(JSON.stringify({ error: 'Banco D1 indisponível.' }), { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
        if (typeof env.GSC_SERVICE_ACCOUNT_JSON !== 'string' || !env.GSC_SERVICE_ACCOUNT_JSON.trim()) {
            return new Response(JSON.stringify({ error: 'Configure o Secret GSC_SERVICE_ACCOUNT_JSON na Cloudflare.' }), { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
        }
        const row = await env.DB.prepare('SELECT setting_json FROM app_settings WHERE setting_key=?').bind('search_console_settings').first();
        const settings = row?.setting_json ? JSON.parse(row.setting_json) : {};
        if (typeof settings.siteUrl !== 'string' || !settings.siteUrl.trim()) {
            return new Response(JSON.stringify({ error: 'Informe e salve a URL da propriedade do Search Console.' }), { status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
        }
        const credentials = parseServiceAccountJson(env.GSC_SERVICE_ACCOUNT_JSON);
        const siteUrl = settings.siteUrl.trim();

        // GSC tem ~3 dias de lag — ajusta endDate
        const endDate = new Date(Date.now() - 3 * 86400000).toISOString().split('T')[0];
        const startDate = new Date(Date.now() - (days + 3) * 86400000).toISOString().split('T')[0];

        const [queryRows, pageRows] = await Promise.all([
            querySearchAnalytics(siteUrl, credentials, { dimensions: ['query'], startDate, endDate, rowLimit: 10 }),
            querySearchAnalytics(siteUrl, credentials, { dimensions: ['page'], startDate, endDate, rowLimit: 10 }),
        ]);

        // Totais para os cards de resumo
        // Sem dimensões, a API retorna a linha agregada do período, sem truncar
        // os totais ao limite de 25 mil consultas individuais.
        const totals = await querySearchAnalytics(siteUrl, credentials, {
            dimensions: [], startDate, endDate, rowLimit: 1,
        });
        const aggregate = totals[0];
        const totalClicks = aggregate?.clicks ?? 0;
        const totalImpressions = aggregate?.impressions ?? 0;
        const avgCtr = aggregate?.ctr ?? 0;
        const avgPosition = aggregate?.position ?? 0;

        return new Response(JSON.stringify({
            summary: { totalClicks, totalImpressions, avgCtr, avgPosition },
            queries: queryRows,
            pages: pageRows,
            period: { startDate, endDate, days },
        }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

    } catch (err: any) {
        return new Response(JSON.stringify({ error: err.message }), {
            status: 500, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
    }
};
