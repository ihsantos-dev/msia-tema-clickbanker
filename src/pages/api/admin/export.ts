import type { APIRoute } from 'astro';

export const prerender = false;

/**
 * Exportação ZIP legada lia Markdown e uploads do repositório.
 * A nova implementação precisa exportar artigos D1 e objetos R2.
 */
export const GET: APIRoute = async () => new Response(JSON.stringify({
  error: 'A exportação ZIP está temporariamente indisponível durante a migração para D1 e R2.',
  code: 'ZIP_EXPORT_NOT_MIGRATED',
}), {
  status: 503,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
