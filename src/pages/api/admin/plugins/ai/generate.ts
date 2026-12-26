import type { APIRoute } from 'astro';

export const prerender = false;

/**
 * Endpoint legado desativado.
 * A geração atual usa /api/admin/plugins/ai/generate-draft, com Workers AI,
 * sem persistir ou publicar automaticamente o conteúdo.
 */
export const POST: APIRoute = async () => new Response(JSON.stringify({
    success: false,
    error: 'Endpoint legado desativado. Use o gerador de rascunhos do painel administrativo.',
}), {
    status: 410,
    headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
    },
});
