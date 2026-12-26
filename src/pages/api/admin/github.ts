import type { APIRoute } from 'astro';

export const prerender = false;

/**
 * O acesso genérico ao GitHub Contents API foi desativado na migração Cloudflare.
 * Configurações e conteúdo devem usar as rotas tipadas D1/R2.
 */
export const POST: APIRoute = async () => new Response(JSON.stringify({
  error: 'A API genérica do GitHub foi desativada nesta versão. Use os recursos administrativos conectados ao banco D1.',
  code: 'LEGACY_GITHUB_API_DISABLED',
}), {
  status: 410,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
