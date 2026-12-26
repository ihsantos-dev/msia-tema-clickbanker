import { env as cloudflareEnv } from 'cloudflare:workers';
/**
 * API Route: /api/admin/plugins/redirects/test
 *
 * GET ?path=/old-url — testa o redirect publicado no próprio Worker.
 * Não aceita URLs externas: além de evitar SSRF, usa a URL do ambiente atual.
 */
import type { APIRoute } from 'astro';

export const prerender = false;

type RuntimeEnv = { SITE_URL?: string };

export const GET: APIRoute = async ({ url, locals }) => {
    const path = url.searchParams.get('path')?.trim();
    if (!path) {
        return new Response(JSON.stringify({ error: 'path obrigatório' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
    }

    // O teste deve atingir somente o próprio site, nunca um host fornecido pelo cliente.
    if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) {
        return new Response(JSON.stringify({ error: 'Informe apenas um caminho interno, iniciado por /.' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
    }

    try {
        const env = cloudflareEnv as unknown as RuntimeEnv;
        const configuredOrigin = env.SITE_URL || url.origin;
        const origin = new URL(configuredOrigin).origin;
        const testUrl = new URL(path, origin);

        if (testUrl.origin !== origin) {
            return new Response(JSON.stringify({ error: 'Destino de teste inválido.' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
            });
        }

        const response = await fetch(testUrl, {
            method: 'HEAD',
            redirect: 'manual',
            headers: { 'User-Agent': 'ClickBanker-RedirectTester/1.0' },
        });

        const location = response.headers.get('location') || '';
        const isRedirect = response.status >= 300 && response.status < 400;

        return new Response(JSON.stringify({
            ok: isRedirect,
            status: response.status,
            location,
            tested: testUrl.toString(),
        }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
    } catch (err: any) {
        return new Response(JSON.stringify({
            ok: false,
            status: 0,
            error: err?.message || 'Falha ao testar o redirecionamento.',
        }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
    }
};
