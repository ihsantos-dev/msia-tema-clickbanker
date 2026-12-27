import type { APIRoute } from 'astro';

export const prerender = false;

/**
 * Endpoint legado desativado.
 * A geração do ClickBanker utiliza Cloudflare Workers AI e não recebe
 * chaves de provedores externos pelo painel administrativo.
 */
export const POST: APIRoute = async () => new Response(JSON.stringify({
    success: false,
    message: 'Este endpoint foi desativado. Configure o binding Workers AI diretamente no ambiente Cloudflare.',
}), {
    status: 410,
    headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
    },
});
